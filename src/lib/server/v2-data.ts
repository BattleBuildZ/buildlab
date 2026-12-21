import { notFound } from "next/navigation";
import { featuresForPresets, isFeature, isPreset, type Feature, type Preset } from "@/lib/v2/features";
import { formatLocator, type Locator } from "@/lib/v2/guide";
import type { ExBlock, ExCheck, ExResource, ExStep, ImportState, MapRow } from "@/lib/v2/merge";
import { v2Enabled, writeTarget } from "@/lib/v2/target";
import type { V2Build, V2Group, V2Module, V2Project, V2Resource, V2Result, V2Review, V2Step } from "@/lib/v2/types";
import { createClient } from "@/lib/supabase/server";
import { isMissing } from "./modules-common";
import { reviewView } from "./modules-data";

export type Supa = Awaited<ReturnType<typeof createClient>>;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SETUP_V2 = "BuildLab 2.0 is not set up on this database yet. Take a backup, then run migration 0012 (see docs/buildlab-v2.md).";

// Every V2 page starts here. With the flag off the whole area does not exist.
export function requireV2() { if (!v2Enabled()) notFound(); }
export const writeState = () => writeTarget();

type Err = { code?: string; message?: string; details?: string | null } | null;
export type Missing = { setup: true };

// Reads the whole build for a project. Returns null when the project does not exist, or { setup: true } when migration 0012 is not applied.
export async function loadBuild(supabase: Supa, projectId: string, opts: { archived?: boolean } = {}): Promise<V2Build | Missing | null> {
  if (!UUID.test(projectId)) return null;
  const { data: p } = await supabase.from("projects").select("id,name,description,status").eq("id", projectId).is("deleted_at", null).maybeSingle();
  if (!p) return null;
  const settings = await supabase.from("project_v2_settings").select("presets,features").eq("project_id", projectId).maybeSingle();
  if (settings.error) { if (isMissing(settings.error)) return { setup: true }; throw new Error(settings.error.message); }
  const presets = ((settings.data?.presets ?? []) as string[]).filter(isPreset);
  const features = settings.data ? ((settings.data.features ?? []) as string[]).filter(isFeature) : featuresForPresets(presets);
  const project: V2Project = { id: p.id, name: p.name, description: p.description, status: p.status, presets, features, hasSettings: !!settings.data };

  const [ph, st, bl, ck, dp, rs, run, nt] = await Promise.all([
    supabase.from("build_phases").select("id,name,sort_order").eq("project_id", projectId).order("sort_order"),
    supabase.from("build_steps").select("id,title,instructions,notes,est_minutes,optional,phase_id,sort_key,sort_order,revision,archived_at,completed_at,created_at").eq("project_id", projectId),
    supabase.from("step_blocks").select("id,step_id,sort_key,type,text,payload,resource_id,captured_revision,locator,quantity,qty_kind").eq("project_id", projectId),
    supabase.from("step_checks").select("id,step_id,sort_key,kind,text,required,unit,min_value,max_value").eq("project_id", projectId),
    supabase.from("step_dependencies").select("step_id,requires_step_id").eq("project_id", projectId),
    supabase.from("resources").select("id,kind,title,url,path,current_revision,archived_at,ref_table,ref_id").eq("project_id", projectId).order("created_at"),
    supabase.from("build_runs").select("id").eq("project_id", projectId).eq("is_primary", true).maybeSingle(),
    supabase.from("step_notes").select("step_id,kind").eq("project_id", projectId),
  ]);
  for (const r of [ph, st, bl, ck, dp, rs, run, nt]) if (r.error) { if (isMissing(r.error)) return { setup: true }; throw new Error(r.error.message); }
  // Smart Workbench data that Build now shows: phase criteria, phase dependencies, step-to-module links. Read tolerantly, because
  // the columns and tables come from migration 0010; without them Build simply has nothing extra to show.
  const [crit, pdeps, mods, smod, rev] = await Promise.all([
    supabase.from("build_phases").select("id,completion_criteria").eq("project_id", projectId),
    supabase.from("build_phase_deps").select("phase_id,depends_on_phase_id").eq("project_id", projectId),
    supabase.from("project_modules").select("id,key,name,sort_order").eq("project_id", projectId).order("sort_order"),
    supabase.from("build_steps").select("id,module_id").eq("project_id", projectId).not("module_id", "is", null),
    supabase.from("review_items").select("id,module_id,kind,subject,detail,source,resolved_at,resolution,bom_parts(name)").eq("project_id", projectId).order("sort_order"),
  ]);
  // Open review items from the Smart Workbench are shown in Build as reminders; the review_items rows stay the single record.
  const reviews: V2Review[] = rev.error ? [] : ((rev.data ?? []) as unknown as Record<string, unknown>[]).map(reviewView);
  const criteriaOf = new Map<string, string | null>(crit.error ? [] : (crit.data ?? []).map((r) => [r.id as string, (r.completion_criteria as string | null) ?? null]));
  const moduleOf = new Map<string, string>(smod.error ? [] : (smod.data ?? []).map((r) => [r.id as string, r.module_id as string]));
  const modules: V2Module[] = mods.error ? [] : (mods.data ?? []).map((m) => ({ id: m.id as string, key: m.key as string, name: m.name as string }));

  const byKey = <T extends { sort_key: string; id: string }>(a: T, b: T) => (a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : a.id < b.id ? -1 : 1);
  const blocksOf = new Map<string, ExBlock[]>();
  for (const b of [...(bl.data ?? [])].sort(byKey)) {
    const row: ExBlock = { id: b.id, type: b.type, text: b.text, resourceId: b.resource_id, locator: formatLocator(b.locator as Locator | null), payload: (b.payload ?? {}) as Record<string, unknown>, quantity: b.quantity === null ? null : Number(b.quantity), qtyKind: b.qty_kind, captured: b.captured_revision };
    blocksOf.set(b.step_id, [...(blocksOf.get(b.step_id) ?? []), row]);
  }
  const checksOf = new Map<string, ExCheck[]>();
  for (const c of [...(ck.data ?? [])].sort(byKey)) {
    const row: ExCheck = { id: c.id, text: c.text, required: c.required, kind: c.kind, unit: c.unit, min: c.min_value === null ? null : Number(c.min_value), max: c.max_value === null ? null : Number(c.max_value) };
    checksOf.set(c.step_id, [...(checksOf.get(c.step_id) ?? []), row]);
  }
  const reqOf = new Map<string, string[]>();
  for (const d of dp.data ?? []) reqOf.set(d.step_id, [...(reqOf.get(d.step_id) ?? []), d.requires_step_id]);

  const groups: V2Group[] = (ph.data ?? []).map((g) => ({ id: g.id, name: g.name, sortOrder: g.sort_order, criteria: criteriaOf.get(g.id) ?? null, dependsOn: pdeps.error ? [] : (pdeps.data ?? []).filter((d) => d.phase_id === g.id).map((d) => d.depends_on_phase_id as string) }));
  const rank = new Map(groups.map((g) => [g.id, g.sortOrder]));
  const rows = (st.data ?? []).filter((s) => opts.archived || !s.archived_at);
  const keysReady = rows.every((s) => s.sort_key !== null);
  const steps: V2Step[] = rows
    .sort((a, b) => {
      const ga = a.phase_id ? rank.get(a.phase_id) ?? 0 : -1, gb = b.phase_id ? rank.get(b.phase_id) ?? 0 : -1;
      if (ga !== gb) return ga - gb;
      if (keysReady) { if (a.sort_key !== b.sort_key) return (a.sort_key as string) < (b.sort_key as string) ? -1 : 1; }
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return a.created_at < b.created_at ? -1 : 1;
    })
    .map((s) => ({ id: s.id, title: s.title, instructions: s.instructions, notes: s.notes, estMinutes: s.est_minutes, optional: s.optional, groupId: s.phase_id, moduleId: moduleOf.get(s.id) ?? null, sortKey: s.sort_key, revision: s.revision, archived: !!s.archived_at, blocks: blocksOf.get(s.id) ?? [], checks: checksOf.get(s.id) ?? [], requires: reqOf.get(s.id) ?? [], completedInV1: !!s.completed_at }));

  const resources: V2Resource[] = (rs.data ?? []).map((r) => ({ id: r.id, kind: r.kind, title: r.title, url: r.url, path: r.path, currentRevision: r.current_revision, archived: !!r.archived_at, refTable: r.ref_table, refId: r.ref_id }));

  let results: Record<string, V2Result> = {}; let cursor: string | null = null;
  const runId = run.data?.id ?? null;
  if (runId) {
    const [rr, cu] = await Promise.all([
      supabase.from("step_results").select("step_id,status,checks,readings,step_revision,source,skip_reason,blocked_reason,completed_at").eq("run_id", runId),
      supabase.from("build_cursors").select("step_id").eq("run_id", runId).maybeSingle(),
    ]);
    for (const r of rr.data ?? []) results[r.step_id] = { status: r.status, checks: (r.checks ?? {}) as Record<string, boolean>, readings: (r.readings ?? {}) as V2Result["readings"], stepRevision: r.step_revision, source: r.source, skipReason: r.skip_reason, blockedReason: r.blocked_reason, completedAt: r.completed_at };
    cursor = cu.data?.step_id ?? null;
  } else {
    // No run yet (it is created the first time Workshop Mode opens). V1 completions still count.
    results = {};
    for (const s of steps) if (s.completedInV1) results[s.id] = { status: "done", checks: {}, readings: {}, stepRevision: s.revision, source: "v1", skipReason: null, blockedReason: null, completedAt: null };
  }
  const notes: V2Build["notes"] = {};
  for (const n of nt.data ?? []) { const e = (notes[n.step_id] ??= { notes: 0, issues: 0 }); if (n.kind === "issue") e.issues++; else e.notes++; }
  return { project, groups, modules, reviews, steps, resources, runId, results, cursor, notes, keysReady };
}
export const isSetup = (b: V2Build | Missing | null): b is Missing => !!b && "setup" in b;

// The step Workshop Mode and the Overview button go to: the saved position if it is still open, else the first step not done or skipped.
export function resumeStep(b: V2Build): V2Step | null {
  const open = (s: V2Step) => !["done", "skipped"].includes(b.results[s.id]?.status ?? "");
  const saved = b.steps.find((s) => s.id === b.cursor);
  if (saved && open(saved)) return saved;
  return b.steps.find(open) ?? null;
}
export function progressOf(b: V2Build) {
  const total = b.steps.length;
  const done = b.steps.filter((s) => ["done", "skipped"].includes(b.results[s.id]?.status ?? "")).length;
  return { total, done };
}

// ---------------------------------------------------------------- the lists on Home and Projects
export type ProjectRow = { id: string; name: string; status: string; updatedAt: string; steps: number; done: number; presets: Preset[]; next: string | null };
export async function listProjects(supabase: Supa): Promise<ProjectRow[] | Missing> {
  const { data: ps, error } = await supabase.from("projects").select("id,name,status,updated_at").is("deleted_at", null).order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  const ids = (ps ?? []).map((p) => p.id);
  if (!ids.length) return [];
  const [st, se, rs] = await Promise.all([
    supabase.from("build_steps").select("id,project_id,title,completed_at,sort_order,archived_at").in("project_id", ids).is("archived_at", null).order("sort_order"),
    supabase.from("project_v2_settings").select("project_id,presets").in("project_id", ids),
    supabase.from("step_results").select("project_id,step_id,status").in("project_id", ids).in("status", ["done", "skipped"]),
  ]);
  if (se.error && isMissing(se.error)) return { setup: true };
  const doneV2 = new Map<string, Set<string>>();
  for (const r of rs.data ?? []) { if (!doneV2.has(r.project_id)) doneV2.set(r.project_id, new Set()); doneV2.get(r.project_id)!.add(r.step_id); }
  return (ps ?? []).map((p) => {
    const steps = (st.data ?? []).filter((s) => s.project_id === p.id);
    const d = doneV2.get(p.id) ?? new Set<string>();
    const isDone = (s: { id: string; completed_at: string | null }) => !!s.completed_at || d.has(s.id);
    return { id: p.id, name: p.name, status: p.status, updatedAt: p.updated_at, steps: steps.length, done: steps.filter(isDone).length, presets: ((se.data ?? []).find((x) => x.project_id === p.id)?.presets ?? []) as Preset[], next: steps.find((s) => !isDone(s))?.title ?? null };
  });
}

// ---------------------------------------------------------------- what the import planner needs
export async function loadImportState(supabase: Supa, projectId: string, sourceKey: string): Promise<ImportState> {
  const b = await loadBuild(supabase, projectId, { archived: true });
  if (!b || isSetup(b)) throw new Error(SETUP_V2);
  const [mp, rs, bt] = await Promise.all([
    supabase.from("import_map").select("item_type,external_id,internal_id,last_snapshot,digest").eq("project_id", projectId).eq("source_key", sourceKey),
    supabase.from("resources").select("id,kind,title,url,path,current_revision,archived_at").eq("project_id", projectId),
    supabase.from("import_batches").select("source_digest").eq("project_id", projectId).eq("source_key", sourceKey).eq("status", "applied").order("applied_at", { ascending: false }).limit(1),
  ]);
  for (const r of [mp, rs, bt]) if (r.error) throw new Error(r.error.message);
  const withBody = (rs.data ?? []).filter((r) => (r.kind === "code" || r.kind === "file") && r.current_revision > 0);
  const bodies = new Map<string, string | null>();
  if (withBody.length) {
    const { data, error } = await supabase.from("resource_revisions").select("resource_id,revision,body").in("resource_id", withBody.map((r) => r.id));
    if (error) throw new Error(error.message);
    for (const x of data ?? []) { const r = withBody.find((q) => q.id === x.resource_id); if (r && r.current_revision === x.revision) bodies.set(x.resource_id, x.body); }
  }
  const names = new Map(b.groups.map((g) => [g.id, g.name]));
  const steps: ExStep[] = b.steps.map((s) => ({ id: s.id, revision: s.revision, title: s.title, group: s.groupId ? names.get(s.groupId) ?? null : null, groupId: s.groupId, instructions: s.instructions, optional: s.optional, archived: s.archived, sortKey: s.sortKey, blocks: s.blocks, checks: s.checks, requires: s.requires }));
  const resources: ExResource[] = (rs.data ?? []).map((r) => ({ id: r.id, kind: r.kind, title: r.title, url: r.url, path: r.path, currentRevision: r.current_revision, body: bodies.get(r.id) ?? null, archived: !!r.archived_at }));
  const map: MapRow[] = (mp.data ?? []).map((m) => ({ type: m.item_type, externalId: m.external_id, internalId: m.internal_id, snapshot: m.last_snapshot, digest: m.digest }));
  return { steps, resources, groups: b.groups.map((g) => ({ id: g.id, name: g.name })), map, lastDigest: bt.data?.[0]?.source_digest ?? null };
}

// How a Postgres refusal from a v2_* function reads on screen.
export function rpcMessage(e: Err): { message: string; conflict: boolean; detail?: string } {
  if (!e) return { message: "The change was not saved.", conflict: false };
  if (isMissing(e)) return { message: SETUP_V2, conflict: false };
  const m = e.message ?? "The change was not saved.";
  return { message: m.replace(/^conflict:\s*/i, "Someone changed this first: "), conflict: /^conflict:/i.test(m), detail: e.details ?? undefined };
}
export type { Feature };
