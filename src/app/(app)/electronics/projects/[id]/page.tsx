import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ComponentsTab, { type NeedRow, type Option } from "@/components/elec/ComponentsTab";
import CriteriaList, { type Criterion } from "@/components/elec/CriteriaList";
import DetailsForm from "@/components/elec/DetailsForm";
import ExperimentCard, { type Experiment } from "@/components/elec/ExperimentCard";
import NewExperiment from "@/components/elec/NewExperiment";
import GpioTab from "@/components/gpio/GpioTab";
import type { BoardRow, Row as GpioRow, TestRow } from "@/lib/gpio/rows";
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
    supabase.from("electronics_projects").select("code,platform,firmware,difficulty,category,dev_status,microcontroller,power_requirements,objective,enabled_tabs,template").eq("project_id", id).maybeSingle(),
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

  const enabled = TABS.filter((t) => (d.enabled_tabs as Tab[]).includes(t));
  const shown = enabled.length ? enabled : [...TABS];
  const asked = typeof sp.tab === "string" ? sp.tab : "";
  const tab: Tab | "details" = asked === "details" ? "details" : (shown as string[]).includes(asked) ? (asked as Tab) : shown[0];
  const p = progress(experiments, criteria);

  // GPIO data. Read tolerantly: before migration 0008 the tables do not exist and the rest of the page keeps working.
  const GPIO_COLS = "id,board_id,gpio,header_pin,project_component_id,terminal,signal_name,function,direction,signal_type,logic_voltage,pull,inverted,active_low,boot_state,wire_color,bus,pwm_hz,adc_atten,experiment_id,is_draft,acknowledged,status,notes";
  const needGpio = tab === "gpio" || tab === "components";
  const [gb, gc, ga, gt] = needGpio
    ? await Promise.all([
        supabase.from("electronics_project_boards").select("id,name,board_key,custom_definition,esphome_board,reference_url,inventory_component_id").eq("project_id", id).order("sort_order").order("created_at"),
        supabase.from("gpio_configurations").select("id,name").eq("project_id", id).order("created_at").limit(1),
        supabase.from("gpio_assignments").select(GPIO_COLS).eq("project_id", id).order("created_at"),
        tab === "gpio" ? supabase.from("gpio_test_results").select("id,assignment_id,outcome,tested_at,firmware_version,expected_result,actual_result,measured_voltage,measured_state,notes").eq("project_id", id).order("tested_at", { ascending: false }).limit(500) : Promise.resolve({ data: [], error: null }),
      ])
    : [null, null, null, null];
  const gpioMissing = Boolean(gb?.error);
  const gpioRows = (ga?.data ?? []) as unknown as GpioRow[];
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
            boards={(gb?.data ?? []) as unknown as BoardRow[]}
            configName={(gc?.data?.[0]?.name as string | undefined) ?? null}
            rows={gpioRows}
            tests={(gt?.data ?? []) as unknown as TestRow[]}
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
