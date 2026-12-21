import Link from "next/link";
import { notFound } from "next/navigation";
import FirmwarePanel, { type FirmwareView } from "@/components/modules/Firmware";
import { ModuleHardware } from "@/components/modules/Hardware";
import ItemsPanel, { type ItemView } from "@/components/modules/ItemsPanel";
import MeasurePanel, { type MeasureView } from "@/components/modules/MeasurePanel";
import { EditModuleButton } from "@/components/modules/ModuleActions";
import { ModulePrints, ModuleSteps } from "@/components/modules/ModuleChecks";
import ModulesNav, { SetupNotice } from "@/components/modules/Nav";
import { ReviewList, type ReviewView } from "@/components/modules/Review";
import { ModuleWiring, PinTable, sharedPins, type PinRow } from "@/components/modules/Wiring";
import { Meter } from "@/components/project/ui";
import { LIFT_MODULES } from "@/lib/modules/smart-workbench";
import { MODULE_STATUS_BADGE, MODULE_STATUS_LABEL, SECTIONS, SECTION_LABEL, type Section } from "@/lib/modules/types";
import { isMissing } from "@/lib/server/modules-common";
import { loadModules, loadParts } from "@/lib/server/modules-data";
import { loadProjectName } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await params;
  if (!uuid.test(id)) return { title: "Module" };
  const supabase = await createClient();
  const { data } = await supabase.from("project_modules").select("name").eq("project_id", id).eq("key", key).maybeSingle();
  return { title: data?.name ?? "Module" };
}

const itemView = (r: Record<string, unknown>): ItemView => ({ result: (r.result as ItemView["result"] | undefined), observed: (r.observed as string | null | undefined) ?? null, operator: (r.operator as string | null | undefined) ?? null, testedOn: (r.tested_on as string | null | undefined) ?? null, firmwareVersion: (r.firmware_version as string | null | undefined) ?? null, evidenceUrl: (r.evidence_url as string | null | undefined) ?? null, group: (r.group_label as string | null | undefined) ?? null, id: r.id as string, title: r.title as string, detail: (r.detail as string | null) ?? null, extra: (r.extra as string | null) ?? null, url: (r.url as string | null) ?? null, done: Boolean(r.done_at) });

export default async function ModulePage({ params, searchParams }: { params: Promise<{ id: string; key: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id, key } = await params;
  const sp = await searchParams;
  if (!uuid.test(id)) notFound();
  const supabase = await createClient();
  const project = await loadProjectName(supabase, id);
  if (!project) notFound();
  const mods = await loadModules(supabase, id);
  if (!mods.ok) return <SetupNotice message={mods.error} />;
  const mod = mods.data.find((m) => m.key === key);
  if (!mod) notFound();
  const refs = mods.data.map(({ id: i, key: k, name }) => ({ id: i, key: k, name }));
  const tab: Section = (SECTIONS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as Section) : "overview";
  const href = (t: Section) => `/projects/${id}/modules/${key}?tab=${t}`;
  const fail = (what: string, e: { message: string }) => <div className="error" role="alert">Could not load {what}: {e.message}</div>;

  let body: React.ReactNode = null;
  if (tab === "overview") {
    const [t, s, meas, rv, pr, parts] = await Promise.all([
      supabase.from("module_items").select("kind,done_at").eq("module_id", mod.id),
      supabase.from("build_steps").select("completed_at").eq("module_id", mod.id),
      supabase.from("module_measurements").select("status").eq("module_id", mod.id),
      supabase.from("review_items").select("id,module_id,kind,subject,detail,source,resolved_at,resolution,bom_parts(name)").eq("project_id", id).eq("module_id", mod.id).order("sort_order"),
      supabase.from("print_parts").select("completed_at").eq("module_id", mod.id),
      loadParts(supabase, id),
    ]);
    const e = [t, s, meas, rv, pr].find((r) => r.error);
    if (e?.error) return fail("this module", e.error);
    const tests = (t.data ?? []).filter((x) => x.kind === "test"), steps = s.data ?? [], prints = pr.data ?? [];
    const done = tests.filter((x) => x.done_at).length + steps.filter((x) => x.completed_at).length, total = tests.length + steps.length;
    const reviews: ReviewView[] = (rv.data ?? []).map((r) => ({ id: r.id as string, moduleId: (r.module_id as string | null) ?? null, partName: ((r.bom_parts as unknown as { name: string } | null)?.name) ?? null, kind: r.kind as ReviewView["kind"], subject: r.subject as string, detail: (r.detail as string | null) ?? null, source: (r.source as string | null) ?? null, resolved: Boolean(r.resolved_at), resolution: (r.resolution as string | null) ?? null }));
    const mine = parts.ok ? parts.data.filter((p) => !p.archived && p.allocations.some((a) => a.moduleId === mod.id)) : [];
    body = (
      <div className="stack">
        <div className="sum-grid">
          <Link className="sum-tile" href={href("assembly")}><span className="label">Assembly steps</span><strong>{steps.filter((x) => x.completed_at).length} of {steps.length}</strong></Link>
          <Link className="sum-tile" href={href("testing")}><span className="label">Checks passed</span><strong>{tests.filter((x) => x.done_at).length} of {tests.length}</strong></Link>
          <Link className="sum-tile" href={href("hardware")}><span className="label">Components</span><strong>{mine.length}</strong></Link>
          <Link className="sum-tile" href={href("parts")}><span className="label">Printed parts done</span><strong>{prints.filter((x) => x.completed_at).length} of {prints.length}</strong></Link>
          <Link className="sum-tile" href={href("measurements")}><span className="label">Still to measure</span><strong>{(meas.data ?? []).filter((x) => x.status === "to_measure").length}</strong></Link>
        </div>
        <div><Meter done={done} total={total} label={`${mod.name} progress`} /><p className="hint">{done} of {total} steps and checks done</p></div>
        {mod.overview ? <p className="prewrap">{mod.overview}</p> : <p className="empty-inline">No overview written yet. Use Edit module.</p>}
        <h3>Review for this module</h3>
        <ReviewList projectId={id} items={reviews} modules={refs} moduleId={mod.id} />
      </div>
    );
  } else if (tab === "hardware") {
    const parts = await loadParts(supabase, id);
    if (!parts.ok) return <SetupNotice message={parts.error} />;
    const hold = await supabase.from("review_items").select("id").eq("module_id", mod.id).eq("kind", "hold").is("resolved_at", null).limit(1);
    body = <ModuleHardware projectId={id} moduleId={mod.id} parts={parts.data} modules={refs} holdNote={Boolean(hold.data?.length)} />;
  } else if (tab === "assembly" || tab === "parts") {
    const [st, pr, cut] = await Promise.all([
      tab === "assembly" ? supabase.from("build_steps").select("id,title,instructions,completed_at,sort_order,build_phases(name,sort_order)").eq("module_id", mod.id).order("sort_order") : Promise.resolve({ data: [], error: null }),
      tab === "parts" ? supabase.from("print_parts").select("id,name,quantity,material,notes,completed_at,sort_order").eq("module_id", mod.id).order("sort_order") : Promise.resolve({ data: [], error: null }),
      tab === "assembly" ? supabase.from("cut_list_items").select("id", { count: "exact", head: true }).eq("project_id", id) : Promise.resolve({ count: 0, error: null }),
    ]);
    if (st.error) return fail("the steps", st.error);
    if (pr.error) return fail("the printed parts", pr.error);
    body = tab === "assembly" ? (
      <div className="stack">
        {(cut.count ?? 0) > 0 ? <div className="notice" role="note">This project has a cut list. <Link href={`/projects/${id}/workbench`}>Workbench</Link> · <Link href={`/projects/${id}#cut-list`}>Cut list</Link> · <Link href={`/projects/${id}/optimizer`}>Optimize cuts</Link> · <Link href={`/projects/${id}/cut-sheet`}>Print cut sheet</Link></div> : null}
        <ModuleSteps projectId={id} steps={(st.data ?? []).map((s) => ({ id: s.id as string, title: s.title as string, instructions: (s.instructions as string | null) ?? null, done: Boolean(s.completed_at), phase: ((s.build_phases as unknown as { name: string } | null)?.name) ?? null }))} />
        <p className="hint"><Link href={`/projects/${id}/sequence`}>See all phases and what waits on what</Link></p>
      </div>
    ) : (
      <ModulePrints projectId={id} parts={(pr.data ?? []).map((p) => ({ id: p.id as string, name: p.name as string, quantity: (p.quantity as number | null) ?? null, material: (p.material as string | null) ?? null, notes: (p.notes as string | null) ?? null, done: Boolean(p.completed_at) }))} />
    );
  } else if (tab === "wiring" || tab === "gpio") {
    const [pins, all] = await Promise.all([
      supabase.from("gpio_assignments").select("id,board_id,gpio,header_pin,signal_name,function,logic_voltage,pull,boot_state,wire_color,status,is_draft,notes,created_at,electronics_project_boards(name)").eq("module_id", mod.id).order("created_at"),
      supabase.from("gpio_assignments").select("id,board_id,gpio").eq("project_id", id),
    ]);
    if (pins.error && !isMissing(pins.error)) return fail("the connections", pins.error);
    const rows: PinRow[] = (pins.data ?? []).map((r) => ({ id: r.id as string, board: ((r.electronics_project_boards as unknown as { name: string } | null)?.name) ?? "Board", boardId: r.board_id as string, gpio: (r.gpio as number | null) ?? null, headerPin: (r.header_pin as string | null) ?? null, signal: r.signal_name as string, fn: (r.function as string | null) ?? null, logicVoltage: r.logic_voltage === null ? null : Number(r.logic_voltage), pull: r.pull as string, bootState: r.boot_state as string, wireColor: (r.wire_color as string | null) ?? null, status: r.status as string, draft: Boolean(r.is_draft), notes: (r.notes as string | null) ?? null }));
    const clashes = sharedPins((all.data ?? []) as { id: string; board_id: string; gpio: number | null }[]);
    body = tab === "gpio" ? <PinTable projectId={id} rows={rows} clashes={clashes} /> : <ModuleWiring projectId={id} moduleName={mod.name} rows={rows} />;
  } else if (tab === "firmware") {
    const f = await supabase.from("firmware_configs").select("id,name,kind,filename,notes,updated_at,firmware_versions(version,content,note,created_at)").eq("project_id", id).eq("module_id", mod.id).order("created_at");
    if (f.error) return fail("the firmware", f.error);
    const configs: FirmwareView[] = (f.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string, kind: c.kind as FirmwareView["kind"], filename: c.filename as string, notes: (c.notes as string | null) ?? null, versions: ((c.firmware_versions ?? []) as { version: number; content: string; note: string | null; created_at: string }[]).map((v) => ({ version: v.version, content: v.content, note: v.note, at: v.created_at })).sort((a, b) => b.version - a.version) }));
    body = <FirmwarePanel projectId={id} moduleId={mod.id} configs={configs} />;
  } else if (tab === "measurements") {
    const m = await supabase.from("module_measurements").select("id,kind,label,value_mm,value_in,value_text,unit,status,note").eq("module_id", mod.id).order("sort_order").order("created_at");
    if (m.error) return fail("the measurements", m.error);
    const measures: MeasureView[] = (m.data ?? []).map((r) => ({ id: r.id as string, kind: r.kind as MeasureView["kind"], label: r.label as string, mm: r.value_mm === null ? null : Number(r.value_mm), inch: r.value_in === null ? null : Number(r.value_in), text: (r.value_text as string | null) ?? null, unit: (r.unit as string | null) ?? null, status: r.status as MeasureView["status"], note: (r.note as string | null) ?? null }));
    body = <MeasurePanel projectId={id} moduleId={mod.id} measures={measures} lift={(LIFT_MODULES as readonly string[]).includes(mod.key)} />;
  } else {
    const kinds = tab === "testing" ? ["test"] : tab === "troubleshooting" ? ["troubleshooting"] : tab === "files" ? ["reference"] : ["note", "revision"];
    // Result fields and groups are from migration 0011; before it the checklist loads without them.
    const itemCols = "id,kind,title,detail,extra,url,done_at";
    const itemQ = (cols: string) => supabase.from("module_items").select(cols).eq("module_id", mod.id).in("kind", kinds).order("sort_order").order("created_at");
    let r = await itemQ(`${itemCols},group_label,result,observed,operator,tested_on,firmware_version,evidence_url`);
    if (r.error && isMissing(r.error)) r = await itemQ(itemCols);
    if (r.error) return fail("this section", r.error);
    const rows = (r.data ?? []) as unknown as Record<string, unknown>[];
    body = tab === "notes" ? (
      <div className="stack"><h3>Notes</h3><ItemsPanel projectId={id} moduleId={mod.id} kind="note" items={rows.filter((x) => x.kind === "note").map(itemView)} /><h3>Revisions</h3><ItemsPanel projectId={id} moduleId={mod.id} kind="revision" items={rows.filter((x) => x.kind === "revision").map(itemView)} /></div>
    ) : tab === "files" ? (
      <div className="stack"><p className="hint">Upload photos, PDFs and drawings under Files on the <Link href={`/projects/${id}#summary`}>project page</Link>; they are shared by every module. Links for this module go here.</p><ItemsPanel projectId={id} moduleId={mod.id} kind="reference" items={rows.map(itemView)} /></div>
    ) : <ItemsPanel projectId={id} moduleId={mod.id} kind={tab === "testing" ? "test" : "troubleshooting"} items={rows.map(itemView)} />;
  }

  return (
    <>
      <div className="crumbs"><Link href="/projects">Projects</Link> / <Link href={`/projects/${id}`}>{project.name}</Link> / <Link href={`/projects/${id}/modules`}>Modules</Link> / {mod.name}</div>
      <div className="page-head">
        <div><h1>{mod.name}</h1>{mod.purpose ? <p className="lede">{mod.purpose}</p> : null}<div className="row" style={{ marginTop: 10 }}><span className={`badge ${MODULE_STATUS_BADGE[mod.status]}`}>{MODULE_STATUS_LABEL[mod.status]}</span>{mod.inactive ? <span className="badge badge-warn">Set aside (inactive)</span> : null}</div></div>
        <div className="row no-print"><EditModuleButton projectId={id} module={{ id: mod.id, name: mod.name, purpose: mod.purpose, overview: mod.overview, status: mod.status }} /></div>
      </div>
      <ModulesNav projectId={id} current="modules" />
      <nav className="jump no-print" aria-label="Module sections">{SECTIONS.map((s) => <Link key={s} href={href(s)} aria-current={tab === s ? "page" : undefined} style={tab === s ? { borderColor: "var(--accent)", color: "var(--accent)" } : undefined}>{SECTION_LABEL[s]}</Link>)}</nav>
      <section className="card section" aria-labelledby="h-sec"><h2 id="h-sec">{SECTION_LABEL[tab]}</h2>{body}</section>
    </>
  );
}
