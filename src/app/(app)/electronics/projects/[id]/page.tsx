import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ComponentsTab, { type NeedRow, type Option } from "@/components/elec/ComponentsTab";
import CriteriaList, { type Criterion } from "@/components/elec/CriteriaList";
import DetailsForm from "@/components/elec/DetailsForm";
import ExperimentCard, { type Experiment } from "@/components/elec/ExperimentCard";
import NewExperiment from "@/components/elec/NewExperiment";
import { DEV_STATUS_LABEL, DIFFICULTY_LABEL, FIRMWARE_LABEL, PLATFORM_LABEL, progress, TABS, TAB_LABEL, type DevStatus, type Difficulty, type Firmware, type Platform, type Step, type Tab } from "@/lib/elec-project";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: PageProps<"/electronics/projects/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!uuid.test(id)) return { title: "Electronics project" };
  const supabase = await createClient();
  const { data } = await supabase.from("projects").select("name").eq("id", id).is("deleted_at", null).maybeSingle();
  return { title: data?.name ?? "Electronics project" };
}

export default async function ElectronicsProjectPage({ params, searchParams }: PageProps<"/electronics/projects/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const [proj, ep] = await Promise.all([
    supabase.from("projects").select("id,name,description").eq("id", id).is("deleted_at", null).maybeSingle(),
    supabase.from("electronics_projects").select("code,platform,firmware,difficulty,category,dev_status,microcontroller,power_requirements,objective,enabled_tabs").eq("project_id", id).maybeSingle(),
  ]);
  if (ep.error) return <div className="error" role="alert">Could not load this electronics project: {ep.error.message}</div>;
  if (!proj.data || !ep.data) notFound();
  const d = ep.data;

  const [ex, cr, pc, inv] = await Promise.all([
    supabase.from("project_experiments").select("id,number,name,objective,steps,expected_result,actual_result,notes,status").eq("project_id", id).order("number"),
    supabase.from("project_criteria").select("id,text,met,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
    supabase.from("project_components").select("id,component_id,quantity_required,electronic_components(id,name,part_number,quantity_on_hand)").eq("project_id", id).is("hardware_item_id", null).not("component_id", "is", null),
    supabase.from("electronic_components").select("id,name,part_number").is("archived_at", null).order("name").limit(1000),
  ]);
  const failed = [ex, cr, pc, inv].find((r) => r.error);
  if (failed?.error) return <div className="error" role="alert">Could not load this project: {failed.error.message}</div>;

  const experiments = (ex.data ?? []).map((e) => ({ ...e, steps: Array.isArray(e.steps) ? (e.steps as Step[]) : [] })) as unknown as Experiment[];
  const criteria = (cr.data ?? []) as unknown as Criterion[];
  const need: NeedRow[] = ((pc.data ?? []) as unknown as { id: string; component_id: string; quantity_required: number; electronic_components: { name: string; part_number: string | null; quantity_on_hand: number } | null }[])
    .map((r) => ({ id: r.id, componentId: r.component_id, name: r.electronic_components?.name ?? "Removed component", partNumber: r.electronic_components?.part_number ?? null, required: r.quantity_required, onHand: r.electronic_components?.quantity_on_hand ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const options: Option[] = (inv.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string, partNumber: (c.part_number as string | null) ?? null }));

  const enabled = (d.enabled_tabs as Tab[]).filter((t) => TABS.includes(t));
  const shown = enabled.length ? enabled : [...TABS];
  const asked = typeof sp.tab === "string" ? sp.tab : "";
  const tab: Tab | "details" = asked === "details" ? "details" : (shown as string[]).includes(asked) ? (asked as Tab) : shown[0];
  const p = progress(experiments, criteria);
  const link = (t: string) => `/electronics/projects/${id}?tab=${t}`;

  return (
    <>
      <div className="crumbs"><Link href="/electronics/projects">Electronics Projects</Link> / {d.code}</div>
      <div className="page-head">
        <div>
          <h1>{proj.data.name}</h1>
          <div className="row" style={{ marginTop: 10 }}>
            <span className="badge badge-type">{d.code}</span>
            <span className="badge badge-type">{DEV_STATUS_LABEL[d.dev_status as DevStatus]}</span>
            <span className="badge badge-type">{PLATFORM_LABEL[d.platform as Platform]} · {FIRMWARE_LABEL[d.firmware as Firmware]}</span>
            <span className="badge badge-type">{DIFFICULTY_LABEL[d.difficulty as Difficulty]}</span>
          </div>
          <p className="hint" style={{ marginTop: 10 }}>{p.passed} of {p.experiments} experiments passed · {p.met} of {p.criteria} completion criteria met</p>
        </div>
        <div className="row no-print"><Link className="btn" href={`/projects/${id}`}>Build steps, files and cut list</Link></div>
      </div>

      <nav className="tabs" aria-label="Project sections">
        {shown.map((t) => <Link key={t} href={link(t)} aria-current={tab === t ? "page" : undefined}>{TAB_LABEL[t]}</Link>)}
        <Link href={link("details")} aria-current={tab === "details" ? "page" : undefined}>Details</Link>
      </nav>

      {tab === "components" ? <ComponentsTab projectId={id} rows={need} options={options} /> : null}
      {tab === "experiments" ? (
        <div className="stack">
          {experiments.length === 0 ? <div className="empty"><h2>No experiments yet</h2><p>Add the first one below.</p></div> : experiments.map((e) => <ExperimentCard key={e.id} projectId={id} exp={e} />)}
          <NewExperiment projectId={id} />
        </div>
      ) : null}
      {tab === "criteria" ? <CriteriaList projectId={id} items={criteria} /> : null}
      {tab === "details" ? (
        <DetailsForm
          projectId={id}
          initial={{ platform: d.platform as Platform, firmware: d.firmware as Firmware, difficulty: d.difficulty as Difficulty, dev_status: d.dev_status as DevStatus, category: d.category ?? "", microcontroller: d.microcontroller ?? "", power_requirements: d.power_requirements ?? "", objective: d.objective ?? "", enabled_tabs: shown }}
        />
      ) : null}
    </>
  );
}
