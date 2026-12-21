import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ComponentsTab from "@/components/elec/ComponentsTab";
import CriteriaList, { type Criterion } from "@/components/elec/CriteriaList";
import DetailsForm from "@/components/elec/DetailsForm";
import ExperimentCard from "@/components/elec/ExperimentCard";
import NewExperiment from "@/components/elec/NewExperiment";
import GpioTab from "@/components/gpio/GpioTab";
import { DEV_STATUS_LABEL, DIFFICULTY_LABEL, FIRMWARE_LABEL, PLATFORM_LABEL, progress, TABS, TAB_LABEL, type DevStatus, type Difficulty, type Firmware, type Platform, type Tab } from "@/lib/elec-project";
import { loadElecLookups, loadGpioBase } from "@/lib/server/elec-data";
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
    supabase.from("electronics_projects").select("code,platform,firmware,difficulty,category,dev_status,microcontroller,power_requirements,objective,enabled_tabs,template").eq("project_id", id).maybeSingle(),
  ]);
  if (ep.error) return <div className="error" role="alert">Could not load this electronics project: {ep.error.message}</div>;
  if (!proj.data || !ep.data) notFound();
  const d = ep.data;

  const [look, cr] = await Promise.all([
    loadElecLookups(supabase, id),
    supabase.from("project_criteria").select("id,text,met,sort_order").eq("project_id", id).order("sort_order").order("created_at"),
  ]);
  const failed = look.error ?? cr.error?.message ?? null;
  if (look.error !== null || failed) return <div className="error" role="alert">Could not load this project: {failed}</div>;

  const { experiments, need, options } = look;
  const criteria = (cr.data ?? []) as unknown as Criterion[];

  const enabled = TABS.filter((t) => (d.enabled_tabs as Tab[]).includes(t));
  const shown = enabled.length ? enabled : [...TABS];
  const asked = typeof sp.tab === "string" ? sp.tab : "";
  const tab: Tab | "details" = asked === "details" ? "details" : (shown as string[]).includes(asked) ? (asked as Tab) : shown[0];
  const p = progress(experiments, criteria);

  // GPIO data (shared reader; tolerant of migration 0008 not being run yet).
  const needGpio = tab === "gpio" || tab === "components";
  const gpio = needGpio ? await loadGpioBase(supabase, id, tab === "gpio") : null;
  const gpioMissing = Boolean(gpio?.missing);
  const gpioRows = gpio?.rows ?? [];
  const connectionsBy = new Map<string, number>();
  for (const r of gpioRows) if (r.project_component_id) connectionsBy.set(r.project_component_id, (connectionsBy.get(r.project_component_id) ?? 0) + 1);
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
        <div className="row no-print">{d.template === "smart-workbench" ? <Link className="btn btn-primary" href={`/projects/${id}/modules`}>Modules</Link> : null}<Link className="btn" href={`/projects/${id}`}>Build steps, files and cut list</Link></div>
      </div>

      <nav className="tabs" aria-label="Project sections">
        {shown.map((t) => <Link key={t} href={link(t)} aria-current={tab === t ? "page" : undefined}>{TAB_LABEL[t]}</Link>)}
        <Link href={link("details")} aria-current={tab === "details" ? "page" : undefined}>Details</Link>
      </nav>

      {tab === "components" ? <ComponentsTab projectId={id} rows={need.map((n) => ({ ...n, connections: connectionsBy.get(n.id) ?? 0 }))} options={options} /> : null}
      {tab === "experiments" ? (
        <div className="stack">
          {experiments.length === 0 ? <div className="empty"><h2>No experiments yet</h2><p>Add the first one below.</p></div> : experiments.map((e) => <ExperimentCard key={e.id} projectId={id} exp={e} />)}
          <NewExperiment projectId={id} />
        </div>
      ) : null}
      {tab === "gpio" ? (
        gpioMissing ? (
          <div className="notice" role="status">The GPIO Manager is not set up yet. Run migration 0008 in the Supabase SQL editor, then reload this page.</div>
        ) : (
          <GpioTab
            projectId={id}
            boards={gpio?.boards ?? []}
            configName={gpio?.configName ?? null}
            rows={gpioRows}
            tests={gpio?.tests ?? []}
            components={need.map((n) => ({ id: n.id, name: n.name }))}
            experiments={experiments.map((e) => ({ id: e.id, number: e.number, name: e.name }))}
            inventory={options.map((o) => ({ id: o.id, name: o.name }))}
            isVacuum={d.template === "vacuum-center"}
          />
        )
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
