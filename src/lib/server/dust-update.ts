// Reads a project, works out what revision `dust-selector-uno-v2` would change, and (apply) makes those changes.
// Not a "use server" file: the page calls `buildPlan`, the action calls `applyPlan`. Both run as the signed-in user, so row-level
// security decides what is visible; nothing here uses a service key.
import { FN_INFO } from "@/lib/gpio/functions";
import { wouldLoop, type Dep } from "@/lib/modules/phases";
import { slugOf } from "@/lib/modules/types";
import type { ApplyReport, Fuzzy, PlanEntity, PlanView } from "@/lib/updates/plan-types";
import { changes, normName, reconcile, tally, type Action, type Existing, type Json, type Spec } from "@/lib/updates/reconcile";
import * as D from "@/lib/updates/dust-selector-v2";
import { bad, isMissing, refreshModules } from "@/lib/server/modules-common";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;
type Row = Record<string, unknown>;
export class Stop extends Error {}
export const NEED_0011 = "This update needs migration 0011. Run it in the Supabase SQL editor (after 0010), then reload.";

const must = (r: { data: unknown; error: { code?: string; message?: string } | null }, what: string): Row[] => {
  if (r.error) throw new Stop(isMissing(r.error) ? NEED_0011 : `${what}: ${r.error.message ?? "failed"}`);
  return (r.data ?? []) as Row[];
};
const s = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/* ------------------------------------------------------------------ the record types this revision maintains */

type Ent = { table: string; content: string[]; initial: string[]; meta?: string[]; all: boolean };
const ENT = {
  parts: { table: "bom_parts", all: true, meta: ["archived_at", "name", "model"], content: ["name", "manufacturer", "model", "datasheet_url", "sharing", "supply_volts", "logic_volts", "current_a", "peak_current_a", "spec_status", "spec_source", "compat_note", "notes"], initial: ["qty_owned", "status", "hold_purchase", "product_url", "pack_size", "compat_status"] },
  items: { table: "module_items", all: false, content: ["kind", "title", "detail", "extra", "url", "group_label"], initial: [] },
  measures: { table: "module_measurements", all: false, content: ["kind", "label", "unit", "note"], initial: ["value_mm", "value_text", "status"] },
  reviews: { table: "review_items", all: false, content: ["kind", "subject", "detail", "source"], initial: [] },
  phases: { table: "build_phases", all: true, content: ["name", "completion_criteria"], initial: [] },
  steps: { table: "build_steps", all: false, content: ["title", "instructions"], initial: [] },
  prints: { table: "print_parts", all: true, content: ["name", "quantity", "notes"], initial: [] },
  cuts: { table: "cut_list_items", all: true, content: ["name", "quantity", "fabrication_note", "review_note"], initial: ["needs_review"] },
  pins: { table: "gpio_assignments", all: false, content: ["signal_name", "function", "direction", "signal_type", "logic_voltage", "pull", "inverted", "active_low", "boot_state", "notes"], initial: ["gpio", "status", "is_draft"] },
} satisfies Record<string, Ent>;
type EntId = keyof typeof ENT;
const LABEL: Record<EntId, string> = { parts: "Hardware list", items: "Checklists, notes and links", measures: "Measurements and calibration", reviews: "Review list", phases: "Build phases", steps: "Build steps", prints: "Printed parts", cuts: "Wood parts (cut list)", pins: "Uno wiring (GPIO)" };

async function load(db: Db, pid: string, id: EntId): Promise<Existing[]> {
  const e: Ent = ENT[id];
  const cols = ["id", "import_key", "import_hash", ...(e.meta ?? []), ...e.content, ...e.initial];
  let q = db.from(e.table).select([...new Set(cols)].join(",")).eq("project_id", pid);
  if (!e.all) q = q.not("import_key", "is", null);
  return must(await q, LABEL[id]).map((r) => ({ id: r.id as string, importKey: (r.import_key as string | null) ?? null, importHash: (r.import_hash as string | null) ?? null, vals: Object.fromEntries(cols.map((c) => [c, (r[c] ?? null) as Json])) }));
}
const sameName = (e: Existing, name: string, col = "name") => normName(String(e.vals[col] ?? "")) === normName(name);
const key = (rev: string, k: string) => `${rev}:${k}`;

/* ------------------------------------------------------------------ the plan */

type Plan = {
  view: PlanView; pid: string;
  mods: { spec: D.ModuleSpec; op: "create" | "match" | "exists"; id: string | null; row?: Row }[];
  inactive: { id: string; name: string }[];
  acts: Record<EntId, Action[]>; specs: Record<EntId, Spec[]>;
  archive: { id: string; name: string; reason: string }[];
  allocMissing: string[]; assemblyId: string | null | "new"; configId: string | null | "new"; boardId: string | null | "new";
  oldGpio: number; link: { projectId: string; moduleId: string | null } | null; linkDone: boolean;
};

export async function buildPlan(db: Db, pid: string, skip: Set<string> = new Set()): Promise<Plan | { error: string }> {
  const proj = await db.from("projects").select("id,name").eq("id", pid).is("deleted_at", null);
  if (proj.error || (proj.data ?? []).length !== 1) return { error: "That project was not found." };
  const p10 = await db.from("project_modules").select("id", { head: true, count: "exact" }).eq("project_id", pid);
  if (p10.error) return { error: isMissing(p10.error) ? "Modules are not set up yet. Run migrations 0010 and 0011 in the Supabase SQL editor, then reload." : p10.error.message ?? "Could not read the project." };
  const p11 = await db.from("bom_parts").select("import_key", { head: true, count: "exact" }).eq("project_id", pid);
  if (p11.error) return { error: isMissing(p11.error) ? NEED_0011 : p11.error.message ?? "Could not read the project." };
  try {
    const rev = D.REVISION;
    // modules
    const modRows = must(await db.from("project_modules").select("id,key,name,purpose,overview,inactive_at").eq("project_id", pid).order("sort_order"), "Modules");
    const taken = new Set<string>();
    const mods: Plan["mods"] = D.MODULES.map((spec) => {
      const exact = modRows.find((m) => m.key === spec.key && !taken.has(m.id as string));
      const fuzzy = !exact && spec.scope !== "selector" && !skip.has(`module:${spec.scope}`) ? modRows.find((m) => !taken.has(m.id as string) && !D.INACTIVE_MODULES.test(String(m.name)) && spec.match.test(String(m.name))) : undefined;
      const row = exact ?? fuzzy;
      if (row) taken.add(row.id as string);
      return { spec, op: exact ? "exists" : fuzzy ? "match" : "create", id: (row?.id as string | undefined) ?? null, row };
    });
    const inactive = modRows.filter((m) => !taken.has(m.id as string) && !m.inactive_at && D.INACTIVE_MODULES.test(String(m.name)) && !skip.has(`inactive:${m.id}`)).map((m) => ({ id: m.id as string, name: String(m.name) }));

    // parts
    const partsEx = await load(db, pid, "parts");
    const partSpecs: Spec[] = D.PARTS.map((p) => ({
      key: key(rev, `part:${p.key}`), label: p.name, force: ["sharing"],
      content: { name: p.name, manufacturer: p.manufacturer ?? null, model: p.model ?? null, datasheet_url: p.datasheetUrl ?? null, sharing: p.sharing, supply_volts: p.supplyVolts ?? null, logic_volts: p.logicVolts ?? null, current_a: p.currentA ?? null, peak_current_a: p.peakA ?? null, spec_status: p.spec, spec_source: p.specSource ?? null, compat_note: p.compatNote ?? null, notes: p.notes },
      initial: { qty_owned: p.owned ?? 0, status: p.owned ? "received" : "planned", hold_purchase: p.hold ?? false, product_url: p.productUrl ?? null, pack_size: p.packSize ?? null, compat_status: p.compat ?? "unchecked" },
      match: skip.has(`adopt:parts:${p.key}`) ? undefined : (e) => !e.vals.archived_at && p.match.test(normName(`${e.vals.name ?? ""} ${e.vals.model ?? ""}`)),
    }));
    const parts = reconcile(partsEx, partSpecs, [...ENT.parts.content]);
    const archive: Plan["archive"] = [];
    for (const e of parts.unclaimed) {
      if (e.importKey || e.vals.archived_at || skip.has(`archive:${e.id}`)) continue;
      const hay = normName(`${e.vals.name ?? ""} ${e.vals.model ?? ""}`);
      const hit = D.SUPERSEDED.find((x) => x.match.test(hay));
      if (hit) archive.push({ id: e.id, name: String(e.vals.name), reason: hit.reason });
    }
    const allocs = must(await db.from("bom_allocations").select("part_id,module_id").eq("project_id", pid), "Allocations");
    const selectorId = mods.find((m) => m.spec.scope === "selector")!.id;
    const partIdByKey = new Map(parts.actions.filter((a) => a.op !== "create").map((a) => [a.key, (a as { id: string }).id]));
    const allocMissing = D.PARTS.filter((p) => { const id = partIdByKey.get(key(rev, `part:${p.key}`)); return !id || !selectorId || !allocs.some((a) => a.part_id === id && a.module_id === selectorId); }).map((p) => p.key);

    // checklists, notes, links, measurements
    const items = reconcile(await load(db, pid, "items"), [...D.TESTS, ...D.NOTES].map<Spec>((i) => ({
      key: key(rev, `item:${i.key}`), label: i.title,
      content: { kind: i.kind, title: i.title, detail: i.detail ?? null, extra: i.expected ?? null, url: i.url ?? null, group_label: i.group ?? null },
    })), [...ENT.items.content]);
    const measures = reconcile(await load(db, pid, "measures"), D.MEASURES.map<Spec>((m) => ({
      key: key(rev, `measure:${m.key}`), label: m.label,
      content: { kind: m.kind, label: m.label, unit: m.unit ?? null, note: m.note ?? null },
      initial: { value_mm: m.mm ?? null, value_text: m.text ?? null, status: m.status },
    })), [...ENT.measures.content]);
    // Fit dimensions for each printed part, one row each, empty.
    const fit = reconcile(await load(db, pid, "measures").then((x) => x.filter((e) => String(e.importKey).startsWith(key(rev, "fit:")))), D.PRINTS.map<Spec>((p) => ({
      key: key(rev, `fit:${p.key}`), label: `${p.name}: key dimensions`,
      content: { kind: "measure", label: `${p.name}: key dimensions`, unit: "mm", note: "Add the dimensions that matter for fit, one row per dimension if you like. Left empty on purpose." },
      initial: { value_mm: null, value_text: null, status: "to_measure" },
    })), [...ENT.measures.content]);
    // phases, steps
    const phases = reconcile(await load(db, pid, "phases"), D.PHASES.map<Spec>((p) => ({ key: key(rev, `phase:${p.key}`), label: p.name, content: { name: p.name, completion_criteria: p.criteria }, match: skip.has(`adopt:phases:${p.key}`) ? undefined : (e) => sameName(e, p.name) })), [...ENT.phases.content]);
    const steps = reconcile(await load(db, pid, "steps"), D.PHASES.flatMap((p) => p.steps.map<Spec>((x) => ({ key: key(rev, `step:${p.key}:${x.key}`), label: x.title, content: { title: x.title, instructions: x.instructions } }))), [...ENT.steps.content]);
    const prints = reconcile(await load(db, pid, "prints"), D.PRINTS.map<Spec>((p) => ({ key: key(rev, `print:${p.key}`), label: p.name, content: { name: p.name, quantity: p.quantity, notes: p.notes }, match: skip.has(`adopt:prints:${p.key}`) ? undefined : (e) => sameName(e, p.name) })), [...ENT.prints.content]);
    const cuts = reconcile(await load(db, pid, "cuts"), D.CUTS.map<Spec>((c) => ({ key: key(rev, `cut:${c.key}`), label: c.name, content: { name: c.name, quantity: c.quantity, fabrication_note: c.note, review_note: D.CUT_REVIEW }, initial: { needs_review: true }, match: skip.has(`adopt:cuts:${c.key}`) ? undefined : (e) => sameName(e, c.name) })), [...ENT.cuts.content]);
    const pins = reconcile(await load(db, pid, "pins"), D.PINS.map<Spec>((p) => ({
      key: key(rev, `pin:${p.key}`), label: `${p.label}: ${p.signal}`,
      content: { signal_name: p.signal, function: p.fn, direction: FN_INFO[p.fn].dir, signal_type: FN_INFO[p.fn].type, logic_voltage: 5, pull: p.pull ?? "none", inverted: false, active_low: p.activeLow ?? false, boot_state: p.boot ?? "unknown", notes: p.notes },
      initial: { gpio: p.gpio, status: "assigned", is_draft: true },
    })), [...ENT.pins.content]);

    // assemblies / boards / configuration
    const asm = must(await db.from("assemblies").select("id,name,fabrication_type").eq("project_id", pid), "Assemblies");
    const assemblyId = (asm.find((a) => a.fabrication_type === "woodworking" && normName(String(a.name)) === normName(D.CUT_ASSEMBLY))?.id as string | undefined) ?? "new";
    const cfg = must(await db.from("gpio_configurations").select("id,name").eq("project_id", pid), "GPIO configurations");
    const configId = (cfg.find((c) => c.name === D.GPIO_CONFIG)?.id as string | undefined) ?? "new";
    const boards = must(await db.from("electronics_project_boards").select("id,board_key").eq("project_id", pid), "Boards");
    const boardId = (boards.find((b) => b.board_key === D.BOARD.boardKey)?.id as string | undefined) ?? "new";
    const oldGpio = (await db.from("gpio_assignments").select("id", { count: "exact", head: true }).eq("project_id", pid).is("import_key", null)).count ?? 0;

    // reviews, plus the pointer in a Smart Workbench project when there is exactly one
    const reviewSpecs: Spec[] = [...D.REVIEWS, ...(oldGpio > 0 ? [D.OLD_GPIO_REVIEW] : [])].map((r) => ({ key: key(rev, `review:${r.key}`), label: r.subject, content: { kind: r.kind, subject: r.subject, detail: r.detail, source: D.SOURCE } }));
    const reviews = reconcile(await load(db, pid, "reviews"), reviewSpecs, [...ENT.reviews.content]);
    let link: Plan["link"] = null, linkDone = false;
    if (!skip.has("link:workbench")) {
      const sw = must(await db.from("electronics_projects").select("project_id").eq("template", "smart-workbench").neq("project_id", pid), "Smart Workbench");
      if (sw.length === 1) {
        const wid = sw[0].project_id as string;
        const wm = must(await db.from("project_modules").select("id,name").eq("project_id", wid), "Smart Workbench modules");
        link = { projectId: wid, moduleId: (wm.find((m) => /dust/i.test(String(m.name)))?.id as string | undefined) ?? null };
        linkDone = must(await db.from("review_items").select("id").eq("project_id", wid).eq("import_key", key(rev, D.WORKBENCH_REVIEW.key)), "Smart Workbench review").length > 0;
      }
    }

    const acts = { parts: parts.actions, items: items.actions, measures: [...measures.actions, ...fit.actions], reviews: reviews.actions, phases: phases.actions, steps: steps.actions, prints: prints.actions, cuts: cuts.actions, pins: pins.actions } as Record<EntId, Action[]>;
    const specs = { parts: partSpecs, items: [], measures: [], reviews: reviewSpecs, phases: [], steps: [], prints: [], cuts: [], pins: [] } as Record<EntId, Spec[]>;
    const entities: PlanEntity[] = (Object.keys(acts) as EntId[]).map((id) => ({
      id, label: LABEL[id], tally: tally(acts[id]),
      kept: acts[id].flatMap((a) => (a.op === "keep" ? [{ label: a.label, fields: a.edited }] : [])),
      filled: acts[id].flatMap((a) => (a.op === "adopt" ? [{ label: a.label, fields: a.filled, kept: a.kept }] : [])),
    }));
    const fuzzy: Fuzzy[] = [
      ...mods.filter((m) => m.op === "match").map((m) => ({ id: `module:${m.spec.scope}`, kind: "module" as const, text: `Use your existing module “${m.row?.name}” as route ${m.spec.name}` })),
      ...entities.flatMap((e) => acts[e.id as EntId].flatMap((a) => (a.op === "adopt" ? [{ id: `adopt:${e.id}:${a.key.split(":").slice(-1)[0]}`, kind: "adopt" as const, text: `${LABEL[e.id as EntId]}: treat your existing “${a.label}” row as this one (fills only blanks${a.kept.length ? `; keeps your ${a.kept.join(", ")}` : ""})` }] : []))),
      ...archive.map((a) => ({ id: `archive:${a.id}`, kind: "archive" as const, text: `Archive “${a.name}” (earlier plan: ${a.reason}). Kept with its price and history, left out of estimates.` })),
      ...inactive.map((m) => ({ id: `inactive:${m.id}`, kind: "inactive" as const, text: `Set the route “${m.name}” aside (inactive)` })),
      ...(link && !linkDone ? [{ id: "link:workbench", kind: "link" as const, text: "Add a note to your Smart Workbench review list saying the standalone Dust Collection project replaces its dust module (nothing else there changes)" }] : []),
    ];
    // adopt ids for phases/prints/cuts/parts use the entity id plus the last key segment; make sure they match the spec keys used above
    const prev = must(await db.from("import_runs").select("created_at,summary").eq("project_id", pid).eq("revision", rev).order("created_at", { ascending: false }).limit(5), "Update history");
    const willChange = entities.reduce((n, e) => n + changes(e.tally), 0) + allocMissing.length + archive.length + inactive.length + mods.filter((m) => m.op === "create").length + (link && !linkDone ? 1 : 0) + (assemblyId === "new" ? 1 : 0) + (configId === "new" ? 1 : 0) + (boardId === "new" ? 1 : 0);
    const view: PlanView = {
      projectId: pid, projectName: String(proj.data![0].name), revision: rev, title: D.REVISION_TITLE, setup: null, entities, fuzzy,
      notes: [
        "Nothing is priced and no spec is marked verified. Only the Uno R3, NEMA 17 and 5 V 28BYJ-48 are marked owned.",
        "Prices, owned counts, statuses, measured values and test results you already entered are never overwritten.",
        "Nothing here can start equipment. BuildLab only records; all machine operation stays local.",
      ],
      modules: mods.map((m) => ({ scope: m.spec.scope, name: m.spec.name, op: m.op, found: m.row ? String(m.row.name) : null })),
      previous: prev.map((r) => ({ at: String(r.created_at), summary: (r.summary ?? {}) as Record<string, unknown> })),
      willChange,
    };
    return { view, pid, mods, inactive, acts, specs, archive, allocMissing, assemblyId, configId, boardId, oldGpio, link, linkDone };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not read the project." };
  }
}

/* ------------------------------------------------------------------ apply */

async function nextSort(db: Db, table: string, pid: string): Promise<number> {
  const r = must(await db.from(table).select("sort_order").eq("project_id", pid).order("sort_order", { ascending: false }).limit(1), table);
  return ((r[0]?.sort_order as number | undefined) ?? -1) + 1;
}
// Writes one record type. Returns key -> row id for every row this revision owns (created, adopted or already there).
async function write(db: Db, pid: string, id: EntId, actions: Action[], extra: (key: string) => Row, report: Counter): Promise<Map<string, string>> {
  const table = ENT[id].table as string;
  const ids = new Map<string, string>();
  const creates = actions.filter((a): a is Extract<Action, { op: "create" }> => a.op === "create");
  if (creates.length) {
    // gpio_assignments has no sort_order column
    const sorted = table !== "gpio_assignments";
    let n = sorted ? await nextSort(db, table, pid) : 0;
    const rows = creates.map((c) => ({ ...c.values, ...extra(c.key), project_id: pid, import_key: c.key, import_hash: c.hash, ...(sorted ? { sort_order: n++ } : {}) }));
    const res = must(await db.from(table).insert(rows).select("id,import_key"), LABEL[id]);
    if (res.length !== rows.length) throw new Stop(`${LABEL[id]}: not every row was saved. Run the update again to finish.`);
    for (const r of res) ids.set(r.import_key as string, r.id as string);
    report.created += res.length;
  }
  for (const a of actions) {
    if (a.op === "same" || a.op === "keep") { ids.set(a.key, a.id); if (a.op === "keep") report.kept++; continue; }
    if (a.op === "update" || a.op === "adopt") {
      const patch = { ...a.patch, ...(a.op === "adopt" ? { import_key: a.key } : {}), import_hash: a.hash };
      const res = must(await db.from(table).update(patch).eq("id", a.id).eq("project_id", pid).select("id"), LABEL[id]);
      if (res.length !== 1) throw new Stop(`${LABEL[id]}: “${a.label}” was not saved. Run the update again to finish.`);
      ids.set(a.key, a.id);
      if (a.op === "update") report.updated++; else report.adopted++;
    }
  }
  return ids;
}
type Counter = { created: number; updated: number; adopted: number; kept: number };

export async function applyPlan(db: Db, pid: string, skip: Set<string>): Promise<{ ok: true; report: ApplyReport } | { ok: false; error: string }> {
  const plan = await buildPlan(db, pid, skip);
  if ("error" in plan) return { ok: false, error: plan.error };
  const rev = D.REVISION;
  const c: Counter = { created: 0, updated: 0, adopted: 0, kept: 0 };
  const lines: string[] = [];
  let archived = 0, setAside = 0;
  try {
    // 1. modules
    const modId = new Map<string, string>();
    let sort = await nextSort(db, "project_modules", pid);
    for (const m of plan.mods) {
      if (m.id) {
        modId.set(m.spec.scope, m.id);
        if (m.spec.scope === "selector" && m.row) {
          const patch: Row = {};
          if (!s(m.row.purpose)) patch.purpose = m.spec.purpose;
          if (!s(m.row.overview) && m.spec.overview) patch.overview = m.spec.overview;
          if (Object.keys(patch).length) must(await db.from("project_modules").update(patch).eq("id", m.id).eq("project_id", pid).select("id"), "Module");
        }
        continue;
      }
      const r = must(await db.from("project_modules").insert({ project_id: pid, key: m.spec.key, name: m.spec.name, purpose: m.spec.purpose, overview: m.spec.overview ?? null, sort_order: sort++ }).select("id"), "Module");
      if (r.length !== 1) throw new Stop(`Module ${m.spec.name} was not saved.`);
      modId.set(m.spec.scope, r[0].id as string);
      c.created++; lines.push(`Created module “${m.spec.name}”.`);
    }
    for (const m of plan.inactive) { must(await db.from("project_modules").update({ inactive_at: new Date().toISOString() }).eq("id", m.id).eq("project_id", pid).select("id"), "Module"); setAside++; lines.push(`Set “${m.name}” aside (inactive).`); }
    const mid = (scope: string) => { const v = modId.get(scope); if (!v) throw new Stop(`The ${scope} module is missing.`); return v; };

    // 2. hardware list
    const partIds = await write(db, pid, "parts", plan.acts.parts, () => ({}), c);
    const wantAlloc = D.PARTS.filter((p) => plan.allocMissing.includes(p.key));
    if (wantAlloc.length) {
      const res = must(await db.from("bom_allocations").upsert(wantAlloc.map((p) => ({ project_id: pid, part_id: partIds.get(key(rev, `part:${p.key}`)), module_id: mid("selector"), qty: p.qty })), { onConflict: "part_id,module_id", ignoreDuplicates: true }).select("id"), "Part quantities");
      c.created += res.length;
    }
    const now = new Date().toISOString();
    for (const a of plan.archive) {
      must(await db.from("bom_parts").update({ archived_at: now, archive_reason: `Replaced by ${rev}: ${a.reason}` }).eq("id", a.id).eq("project_id", pid).select("id"), "Archive");
      archived++; lines.push(`Archived “${a.name}” (${a.reason}).`);
    }

    // 3. checklists, notes, links, measurements
    const scopeOf = new Map<string, D.Scope>([...D.TESTS, ...D.NOTES].map((i) => [key(rev, `item:${i.key}`), i.scope]));
    await write(db, pid, "items", plan.acts.items, (k) => ({ module_id: mid(scopeOf.get(k) ?? "selector") }), c);
    const mScope = new Map<string, D.Scope>(D.MEASURES.map((m) => [key(rev, `measure:${m.key}`), m.scope]));
    await write(db, pid, "measures", plan.acts.measures, (k) => ({ module_id: mid(mScope.get(k) ?? "selector") }), c);

    // 4. build sequence
    const phaseIds = await write(db, pid, "phases", plan.acts.phases, () => ({}), c);
    const stepPhase = new Map(D.PHASES.flatMap((p) => p.steps.map((x) => [key(rev, `step:${p.key}:${x.key}`), key(rev, `phase:${p.key}`)] as const)));
    await write(db, pid, "steps", plan.acts.steps, (k) => ({ phase_id: phaseIds.get(stepPhase.get(k) ?? ""), module_id: mid("selector") }), c);
    const deps = must(await db.from("build_phase_deps").select("phase_id,depends_on_phase_id").eq("project_id", pid), "Dependencies");
    const have: Dep[] = deps.map((d) => ({ phaseId: d.phase_id as string, dependsOn: d.depends_on_phase_id as string }));
    const newDeps: Row[] = [];
    for (const p of D.PHASES) for (const d of p.dependsOn) {
      const a = phaseIds.get(key(rev, `phase:${p.key}`)), b = phaseIds.get(key(rev, `phase:${d}`));
      if (!a || !b || have.some((x) => x.phaseId === a && x.dependsOn === b)) continue;
      if (wouldLoop(have, a, b)) { lines.push(`Skipped “${p.name} waits on ${d}”: it would make a loop with a dependency you set.`); continue; }
      have.push({ phaseId: a, dependsOn: b }); newDeps.push({ project_id: pid, phase_id: a, depends_on_phase_id: b });
    }
    if (newDeps.length) { must(await db.from("build_phase_deps").insert(newDeps).select("id"), "Dependencies"); c.created += newDeps.length; }

    // 5. printed parts, wood parts
    await write(db, pid, "prints", plan.acts.prints, () => ({ module_id: mid("selector") }), c);
    let assembly = plan.assemblyId;
    if (assembly === "new") {
      const r = must(await db.from("assemblies").insert({ project_id: pid, name: D.CUT_ASSEMBLY, fabrication_type: "woodworking", sort_order: await nextSort(db, "assemblies", pid) }).select("id"), "Assembly");
      assembly = r[0].id as string; c.created++;
    }
    await write(db, pid, "cuts", plan.acts.cuts, () => ({ assembly_id: assembly }), c);

    // 6. Uno wiring (a draft proposal)
    let config = plan.configId;
    if (config === "new") { const r = must(await db.from("gpio_configurations").insert({ project_id: pid, name: D.GPIO_CONFIG, notes: "Proposal from revision 2 of the dust selector brief. Pins are drafts until wired and tested." }).select("id"), "GPIO configuration"); config = r[0].id as string; c.created++; }
    let board = plan.boardId;
    if (board === "new") { const r = must(await db.from("electronics_project_boards").insert({ project_id: pid, name: D.BOARD.name, board_key: D.BOARD.boardKey, reference_url: D.BOARD.referenceUrl, sort_order: await nextSort(db, "electronics_project_boards", pid) }).select("id"), "Board"); board = r[0].id as string; c.created++; }
    const pinScope = new Map(D.PINS.map((p) => [key(rev, `pin:${p.key}`), p.scope]));
    await write(db, pid, "pins", plan.acts.pins, (k) => ({ configuration_id: config, board_id: board, module_id: mid(pinScope.get(k) ?? "selector") }), c);

    // 7. review list
    const revScope = new Map<string, { scope: D.Scope; part?: string }>([...D.REVIEWS, D.OLD_GPIO_REVIEW].map((r) => [key(rev, `review:${r.key}`), { scope: r.scope, part: r.part }]));
    await write(db, pid, "reviews", plan.acts.reviews, (k) => { const r = revScope.get(k); return { module_id: mid(r?.scope ?? "selector"), part_id: r?.part ? partIds.get(key(rev, `part:${r.part}`)) ?? null : null }; }, c);

    // 8. pointer in Smart Workbench
    if (plan.link && !plan.linkDone) {
      must(await db.from("review_items").insert({ project_id: plan.link.projectId, module_id: plan.link.moduleId, kind: "verify", subject: D.WORKBENCH_REVIEW.subject, detail: D.WORKBENCH_REVIEW.detail, source: D.SOURCE, import_key: key(rev, D.WORKBENCH_REVIEW.key), sort_order: await nextSort(db, "review_items", plan.link.projectId) }).select("id"), "Smart Workbench note");
      c.created++; lines.push("Added a note to your Smart Workbench review list.");
      refreshModules(plan.link.projectId);
    }

    const report: ApplyReport = { created: c.created, updated: c.updated, adopted: c.adopted, kept: c.kept, archived, setAside, lines };
    must(await db.from("import_runs").insert({ project_id: pid, revision: rev, summary: { ...report, skipped: [...skip] } }).select("id"), "Update history");
    refreshModules(pid);
    return { ok: true, report };
  } catch (e) {
    refreshModules(pid);
    return { ok: false, error: e instanceof Stop ? `${e.message} Nothing was lost; run the update again to finish.` : bad(e as { message?: string }, "The update stopped. Run it again to finish.") };
  }
}
export { slugOf };
