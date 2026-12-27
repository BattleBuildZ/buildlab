"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/result";
import { createClient } from "@/lib/supabase/server";
import { computeImport, type ImportInput } from "@/lib/server/build-import";
import { UUID, loadBuild, isSetup, rpcMessage, BUILD_SETUP, type Supa } from "@/lib/server/build-data";
import { featuresForPresets, isFeature, isPreset } from "@/lib/build/features";
import { parseLocator } from "@/lib/build/guide";
import type { PlanView } from "@/lib/build/merge";
import { between, keyAt } from "@/lib/build/sortkey";
import { wouldLoop } from "@/lib/build/phases";
import { FULL_MESSAGE, MAX_ACTIVE, isLocked, lockedMessage } from "@/lib/projects";

const id = z.string().uuid("Unknown item.");
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

// Every action gets its database client here.
async function gate(): Promise<{ ok: true; supabase: Supa } | { ok: false; error: string }> {
  return { ok: true, supabase: await createClient() };
}
const refresh = (projectId?: string) => { revalidatePath("/", "layout"); if (projectId) revalidatePath(`/projects/${projectId}`, "layout"); };
type Pg = { code?: string; message?: string; details?: string | null } | null;
const rpcFail = (e: Pg) => { const m = rpcMessage(e); return fail(m.message); };

async function projectOf(supabase: Supa, table: "build_steps" | "resources" | "build_runs" | "import_batches", rowId: string): Promise<string | null> {
  const { data } = await supabase.from(table).select("project_id").eq("id", rowId).maybeSingle();
  return data?.project_id ?? null;
}

// Planning and Completed projects keep planning open but cannot be built until they are started (or reopened).
async function lockedProject(supabase: Supa, projectId: string | null): Promise<string | null> {
  if (!projectId) return null;
  const { data } = await supabase.from("projects").select("status").eq("id", projectId).maybeSingle();
  return data && isLocked(data.status) ? lockedMessage(data.status) : null;
}
async function lockedRun(supabase: Supa, runId: string): Promise<string | null> {
  return lockedProject(supabase, await projectOf(supabase, "build_runs", runId));
}

/* ------------------------------------------------------------------ projects */

const createSchema = z.object({
  name: z.string().trim().min(1, "Give the project a name.").max(120, "Keep the name under 120 characters."),
  presets: z.array(z.string()).max(6).default([]),
  start: z.enum(["blank", "template", "import"]).default("blank"),
  templateId: z.string().max(80).optional(),
  // Planning (locked, the default) or Active (starts now, needs a free slot).
  stage: z.enum(["backlog", "active"]).default("backlog"),
});
export async function createBuildProject(input: unknown): Promise<ActionResult<{ id: string; next: "overview" | "import" }>> {
  const g = await gate(); if (!g.ok) return g;
  const p = createSchema.safeParse(input); if (!p.success) return fail(first(p.error));
  const { supabase } = g;
  const presets = p.data.presets.filter(isPreset);
  const probe = await supabase.from("project_v2_settings").select("project_id").limit(1);
  if (probe.error) return fail(rpcMessage(probe.error).message);
  if (p.data.stage === "active") {
    const act = await supabase.from("projects").select("id,name").eq("status", "in_progress").is("deleted_at", null);
    if (act.error) return fail(act.error.message);
    if ((act.data ?? []).length >= MAX_ACTIVE) return fail(`${FULL_MESSAGE} Active now: ${(act.data ?? []).map((x) => x.name).join(", ")}. You can still create it in Planning.`);
  }
  const { data: project, error } = await supabase.from("projects").insert({ name: p.data.name, type: "custom", status: p.data.stage === "active" ? "in_progress" : "planning" }).select("id");
  if (error?.code === "23514") return fail(FULL_MESSAGE);
  if (error || (project ?? []).length !== 1) return fail(error?.message ?? "The project was not saved.");
  const pid = project![0].id as string;
  const undoCreate = async () => { await supabase.from("projects").delete().eq("id", pid); };
  const s = await supabase.from("project_v2_settings").insert({ project_id: pid, presets, features: featuresForPresets(presets) }).select("project_id");
  if (s.error || (s.data ?? []).length !== 1) { await undoCreate(); return fail(s.error?.message ?? "The project settings were not saved."); }
  if (p.data.start === "template") {
    if (!p.data.templateId) { await undoCreate(); return fail("Choose a template."); }
    const r = await applyImport(pid, { kind: "template", templateId: p.data.templateId });
    if (!r.ok) { await undoCreate(); return fail(r.error); }
  }
  refresh(pid);
  return { ok: true, data: { id: pid, next: p.data.start === "import" ? "import" : "overview" } };
}

export async function setProjectFeatures(projectId: string, presetsIn: unknown, featuresIn: unknown): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const presets = (Array.isArray(presetsIn) ? presetsIn : []).filter((x): x is string => typeof x === "string").filter(isPreset);
  const features = (Array.isArray(featuresIn) ? featuresIn : []).filter((x): x is string => typeof x === "string").filter(isFeature);
  // Hiding a workspace only changes this setting. Nothing in it is deleted.
  const { data, error } = await g.supabase.from("project_v2_settings").upsert({ project_id: projectId, presets, features }, { onConflict: "project_id" }).select("project_id");
  if (error) return rpcFail(error);
  if ((data ?? []).length !== 1) return fail("That project no longer exists.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ steps */

const blockSchema = z.object({
  id: z.string().uuid().optional(),
  type: z.enum(["text", "action", "warning", "troubleshooting", "resource", "media", "note"]),
  text: z.string().max(8000, "A block can hold up to 8,000 characters.").default(""),
  payload: z.record(z.string(), z.unknown()).default({}),
  resource_id: z.string().uuid().nullable().optional(),
  locator: z.union([z.string().max(300), z.record(z.string(), z.unknown())]).nullable().optional(),
  quantity: z.number().min(0).max(1_000_000).nullable().optional(),
  qty_kind: z.enum(["reference", "additional"]).optional(),
  captured_revision: z.number().int().min(0).nullable().optional(),
});
const checkSchema = z.object({
  id: z.string().uuid().optional(),
  kind: z.enum(["check", "reading", "count"]).default("check"),
  text: z.string().trim().min(1, "A check needs some text.").max(500),
  required: z.boolean().default(true),
  unit: z.string().trim().max(20).nullable().optional(),
  min_value: z.number().nullable().optional(),
  max_value: z.number().nullable().optional(),
}).refine((c) => c.min_value == null || c.max_value == null || c.min_value <= c.max_value, "The smallest allowed reading is above the largest.")
  .refine((c) => c.kind !== "count" || (c.min_value != null && Number.isInteger(c.min_value) && c.min_value >= 1 && c.min_value <= 9999), "A counter needs a whole number target from 1 to 9999.");
const stepDoc = z.object({
  title: z.string().trim().min(1, "A step needs a title.").max(200).optional(),
  instructions: z.string().max(8000).nullable().optional(),
  notes: z.string().max(8000).nullable().optional(),
  est_minutes: z.number().int().min(0).max(100000).nullable().optional(),
  optional: z.boolean().optional(),
  group_id: z.string().uuid().nullable().optional(),
  blocks: z.array(blockSchema).max(200).optional(),
  checks: z.array(checkSchema).max(100).optional(),
  requires: z.array(z.string().uuid()).max(50).optional(),
});

function cleanDoc(d: z.infer<typeof stepDoc>): { doc: Record<string, unknown>; requires?: string[]; error?: string } {
  const doc: Record<string, unknown> = {};
  for (const k of ["title", "instructions", "notes", "est_minutes", "optional", "group_id"] as const) if (d[k] !== undefined) doc[k] = d[k];
  if (d.blocks) {
    const out: Record<string, unknown>[] = [];
    for (const b of d.blocks) {
      let loc: unknown = b.locator ?? null;
      if (typeof loc === "string") { if (loc.trim() === "") loc = null; else { loc = parseLocator(loc); if (!loc) return { doc, error: "A location could not be read. Use page=4, t=1:30-2:00, lines=10-20, section=name or pins=D2,D3." }; } }
      out.push({ ...(b.id ? { id: b.id } : {}), type: b.type, text: b.text, payload: b.payload, resource_id: b.resource_id ?? null, locator: loc, quantity: b.quantity ?? null, qty_kind: b.qty_kind ?? "reference", captured_revision: b.captured_revision ?? null });
    }
    doc.blocks = out;
  }
  if (d.checks) doc.checks = d.checks.map((c) => ({ ...(c.id ? { id: c.id } : {}), kind: c.kind, text: c.text, required: c.required, unit: c.unit ?? null, min_value: c.min_value ?? null, max_value: c.max_value ?? null }));
  return { doc, requires: d.requires };
}

export type SaveStepResult = { revision: number };
export async function saveStep(stepId: string, docIn: unknown, expectedRevision: number): Promise<ActionResult<SaveStepResult> & { conflict?: boolean }> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(stepId).success) return fail("Unknown step.");
  const p = stepDoc.safeParse(docIn); if (!p.success) return fail(first(p.error));
  const c = cleanDoc(p.data); if (c.error) return fail(c.error);
  const { supabase } = g;
  const pid = await projectOf(supabase, "build_steps", stepId);
  if (!pid) return fail("That step no longer exists.");
  const w = await supabase.rpc("v2_write_step", { p_step: stepId, p_doc: c.doc, p_expected: expectedRevision, p_reason: "edit" });
  if (w.error) { const m = rpcMessage(w.error); return { ok: false, error: m.message, conflict: m.conflict }; }
  if (c.requires) {
    const r = await supabase.rpc("v2_set_requires", { p_step: stepId, p_req: c.requires });
    if (r.error) { refresh(pid); return fail(`The step was saved, but the "waits for" list was not: ${rpcMessage(r.error).message}`); }
  }
  // Read back what is stored so the editor shows the truth.
  const { data } = await supabase.from("build_steps").select("revision").eq("id", stepId).maybeSingle();
  refresh(pid);
  return { ok: true, data: { revision: data?.revision ?? (w.data as number) } };
}

async function ensureKeys(supabase: Supa, projectId: string) {
  const r = await supabase.rpc("v2_ensure_sort_keys", { p_project: projectId });
  return r.error ? rpcMessage(r.error).message : null;
}
type Row = { id: string; phase_id: string | null; sort_key: string };
async function groupKeys(supabase: Supa, projectId: string, groupId: string | null, except?: string): Promise<Row[]> {
  let q = supabase.from("build_steps").select("id,phase_id,sort_key").eq("project_id", projectId).is("archived_at", null).not("sort_key", "is", null);
  q = groupId ? q.eq("phase_id", groupId) : q.is("phase_id", null);
  const { data } = await q;
  return ((data ?? []) as Row[]).filter((r) => r.id !== except).sort((a, b) => (a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : 0));
}

export async function createStep(projectId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await gate(); if (!g.ok) return g;
  const p = z.object({ title: z.string().trim().min(1, "A step needs a title.").max(200), groupId: z.string().uuid().nullable().optional(), afterStepId: z.string().uuid().nullable().optional() }).safeParse(input);
  if (!p.success) return fail(first(p.error));
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const { supabase } = g;
  const e = await ensureKeys(supabase, projectId); if (e) return fail(e);
  let group = p.data.groupId ?? null, key: string;
  const after = p.data.afterStepId ? (await supabase.from("build_steps").select("id,phase_id,sort_key,project_id").eq("id", p.data.afterStepId).maybeSingle()).data : null;
  if (p.data.afterStepId && (!after || after.project_id !== projectId)) return fail("The step to add after no longer exists.");
  if (after) group = after.phase_id;
  const keys = await groupKeys(supabase, projectId, group);
  try {
    if (after) { const i = keys.findIndex((k) => k.id === after.id); key = keyAt(keys.map((k) => k.sort_key), i + 1); }
    else key = between(keys.length ? keys[keys.length - 1].sort_key : null, null);
  } catch (x) { return fail((x as Error).message); }
  const { data, error } = await supabase.from("build_steps").insert({ project_id: projectId, phase_id: group, title: p.data.title, sort_key: key, sort_order: 1_000_000 }).select("id");
  if (error || (data ?? []).length !== 1) return fail(error?.message ?? "The step was not saved.");
  await supabase.rpc("v2_renumber", { p_project: projectId });
  refresh(projectId);
  return { ok: true, data: { id: data![0].id } };
}

export async function moveBuildStep(stepId: string, input: unknown): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  const p = z.object({ groupId: z.string().uuid().nullable(), index: z.number().int().min(0).max(100000) }).safeParse(input);
  if (!p.success || !id.safeParse(stepId).success) return fail("Unknown step.");
  const { supabase } = g;
  const pid = await projectOf(supabase, "build_steps", stepId); if (!pid) return fail("That step no longer exists.");
  const e = await ensureKeys(supabase, pid); if (e) return fail(e);
  const keys = await groupKeys(supabase, pid, p.data.groupId, stepId);
  let key: string;
  try { key = keyAt(keys.map((k) => k.sort_key), p.data.index); } catch (x) { return fail((x as Error).message); }
  const r = await supabase.rpc("v2_move_step", { p_step: stepId, p_group: p.data.groupId, p_sort_key: key });
  if (r.error) return rpcFail(r.error);
  refresh(pid);
  return { ok: true };
}

export async function duplicateStep(stepId: string): Promise<ActionResult<{ id: string }>> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(stepId).success) return fail("Unknown step.");
  const { supabase } = g;
  const { data: s } = await supabase.from("build_steps").select("id,project_id,phase_id").eq("id", stepId).maybeSingle();
  if (!s) return fail("That step no longer exists.");
  const e = await ensureKeys(supabase, s.project_id); if (e) return fail(e);
  const keys = await groupKeys(supabase, s.project_id, s.phase_id);
  const i = keys.findIndex((k) => k.id === stepId);
  let key: string;
  try { key = keyAt(keys.map((k) => k.sort_key), i + 1); } catch (x) { return fail((x as Error).message); }
  const r = await supabase.rpc("v2_duplicate_step", { p_step: stepId, p_sort_key: key });
  if (r.error || !r.data) return rpcFail(r.error);
  refresh(s.project_id);
  return { ok: true, data: { id: r.data as string } };
}

export async function setStepArchived(stepId: string, archived: boolean): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(stepId).success) return fail("Unknown step.");
  const { supabase } = g;
  const { data, error } = await supabase.from("build_steps").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", stepId).select("id,project_id");
  if (error) return rpcFail(error);
  if ((data ?? []).length !== 1) return fail("That step no longer exists.");
  await supabase.rpc("v2_renumber", { p_project: data![0].project_id });
  refresh(data![0].project_id);
  return { ok: true };
}

// Permanent delete. Only a step that is already archived can be deleted, so a step in use is never removed by one stray click.
// Everything that belongs to the step (content, checks, notes, results, history) goes with it; attached files stay in Files.
export async function deleteStep(stepId: string): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(stepId).success) return fail("Unknown step.");
  const { supabase } = g;
  const { data: step } = await supabase.from("build_steps").select("id,project_id,archived_at").eq("id", stepId).maybeSingle();
  if (!step) return fail("That step no longer exists.");
  if (!step.archived_at) return fail("Archive the step first. Only archived steps can be deleted.");
  const { data, error } = await supabase.from("build_steps").delete().eq("id", stepId).not("archived_at", "is", null).select("id");
  if (error) return rpcFail(error);
  if ((data ?? []).length !== 1) return fail("The step was not deleted.");
  await supabase.rpc("v2_renumber", { p_project: step.project_id });
  refresh(step.project_id);
  return { ok: true };
}

export async function restoreStepRevision(stepId: string, revision: number): Promise<ActionResult<{ revision: number }>> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(stepId).success || !Number.isInteger(revision)) return fail("Unknown revision.");
  const { supabase } = g;
  const { data: r } = await supabase.from("step_revisions").select("snapshot").eq("step_id", stepId).eq("revision", revision).maybeSingle();
  if (!r) return fail("That version is no longer available.");
  const snap = r.snapshot as { requires?: string[] } & Record<string, unknown>;
  const { requires, ...doc } = snap;
  const w = await supabase.rpc("v2_write_step", { p_step: stepId, p_doc: doc, p_expected: null, p_reason: `restored version ${revision}` });
  if (w.error) return rpcFail(w.error);
  if (requires) await supabase.rpc("v2_set_requires", { p_step: stepId, p_req: requires });
  const { data } = await supabase.from("build_steps").select("revision,project_id").eq("id", stepId).maybeSingle();
  refresh(data?.project_id);
  return { ok: true, data: { revision: data?.revision ?? 0 } };
}

export async function createGroup(projectId: string, name: string): Promise<ActionResult<{ id: string }>> {
  const g = await gate(); if (!g.ok) return g;
  const n = z.string().trim().min(1, "Give the group a name.").max(120).safeParse(name);
  if (!n.success || !id.safeParse(projectId).success) return fail(n.success ? "Unknown project." : first(n.error));
  const { data: mx } = await g.supabase.from("build_phases").select("sort_order").eq("project_id", projectId).order("sort_order", { ascending: false }).limit(1);
  const { data, error } = await g.supabase.from("build_phases").insert({ project_id: projectId, name: n.data, sort_order: (mx?.[0]?.sort_order ?? 0) + 1 }).select("id");
  if (error || (data ?? []).length !== 1) return fail(error?.message ?? "The group was not saved.");
  refresh(projectId);
  return { ok: true, data: { id: data![0].id } };
}

/* ------------------------------------------------------------------ resources (code and files) */

export async function createCodeResource(projectId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await gate(); if (!g.ok) return g;
  const p = z.object({ title: z.string().trim().min(1, "Give the file a name.").max(200), kind: z.enum(["code", "board"]).default("code"), path: z.string().trim().max(300).optional(), body: z.string().max(600000).optional() }).safeParse(input);
  if (!p.success || !id.safeParse(projectId).success) return fail(p.success ? "Unknown project." : first(p.error));
  const { supabase } = g;
  const path = p.data.path || null;
  const { data, error } = await supabase.from("resources").insert({ project_id: projectId, kind: p.data.kind, title: p.data.title, path, source: "manual" }).select("id");
  if (error || (data ?? []).length !== 1) return fail(error?.message ?? "The file was not saved.");
  const rid = data![0].id as string;
  if (p.data.body) {
    const r = await supabase.rpc("v2_add_revision", { p_resource: rid, p_body: p.data.body, p_expected: 0, p_note: "first version" });
    if (r.error) { await supabase.from("resources").delete().eq("id", rid); return rpcFail(r.error); }
  }
  refresh(projectId);
  return { ok: true, data: { id: rid } };
}

export async function saveCodeRevision(resourceId: string, body: string, expectedRevision: number, note?: string): Promise<ActionResult<{ revision: number }> & { conflict?: boolean }> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(resourceId).success || typeof body !== "string" || body.length > 600000) return fail("That file could not be saved. It may be too large (limit 600 KB).");
  const r = await g.supabase.rpc("v2_add_revision", { p_resource: resourceId, p_body: body, p_expected: expectedRevision, p_note: note?.slice(0, 500) || null });
  if (r.error) { const m = rpcMessage(r.error); return { ok: false, error: m.message, conflict: m.conflict }; }
  const pid = await projectOf(g.supabase, "resources", resourceId);
  refresh(pid ?? undefined);
  return { ok: true, data: { revision: r.data as number } };
}

export async function restoreCodeRevision(resourceId: string, revision: number, expectedRevision: number): Promise<ActionResult<{ revision: number }>> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(resourceId).success || !Number.isInteger(revision)) return fail("Unknown version.");
  const { data: old } = await g.supabase.from("resource_revisions").select("body").eq("resource_id", resourceId).eq("revision", revision).maybeSingle();
  if (!old) return fail("That version is no longer available.");
  // Restoring never rewinds history: it saves the old text as a new version.
  return saveCodeRevision(resourceId, old.body ?? "", expectedRevision, `restored version ${revision}`);
}

// "Use in build step": appends a resource block to a step, with an optional location inside the resource.
export async function addResourceToStep(stepId: string, input: unknown): Promise<ActionResult<{ revision: number }>> {
  const g = await gate(); if (!g.ok) return g;
  const p = z.object({ resourceId: z.string().uuid(), locator: z.string().max(300).optional(), text: z.string().max(500).optional() }).safeParse(input);
  if (!p.success || !id.safeParse(stepId).success) return fail("Unknown item.");
  const { supabase } = g;
  const { data: doc, error } = await supabase.rpc("v2_step_doc", { p_step: stepId });
  if (error || !doc) return rpcFail(error);
  const { data: cur } = await supabase.from("build_steps").select("revision,project_id").eq("id", stepId).maybeSingle();
  if (!cur) return fail("That step no longer exists.");
  const loc = p.data.locator?.trim() ? parseLocator(p.data.locator) : null;
  if (p.data.locator?.trim() && !loc) return fail("The location could not be read. Use page=4, t=1:30-2:00, lines=10-20, section=name or pins=D2,D3.");
  const d = doc as { blocks: Record<string, unknown>[] };
  const blocks = [...d.blocks, { type: "resource", text: p.data.text ?? "", payload: {}, resource_id: p.data.resourceId, locator: loc, qty_kind: "reference" }];
  const w = await supabase.rpc("v2_write_step", { p_step: stepId, p_doc: { blocks }, p_expected: cur.revision, p_reason: "linked resource" });
  if (w.error) return rpcFail(w.error);
  refresh(cur.project_id);
  return { ok: true, data: { revision: w.data as number } };
}

/* ------------------------------------------------------------------ imports */

export type PreviewResult =
  | { ok: true; mode: "sequence"; sourceKey: string; docTitle: string; stepCount: number; unstructured: boolean; warnings: string[]; view: PlanView }
  | { ok: true; mode: "step"; sourceKey: string; docTitle: string; stepCount: number; unstructured: boolean; warnings: string[]; stepTitle: string; blocks: number; checks: number; newResources: number }
  | { ok: false; error: string; errors?: { path: string; message: string; stepId?: string }[] };

// Nothing is written. Cancelling after this leaves the project exactly as it was.
export async function previewImport(projectId: string, input: ImportInput): Promise<PreviewResult> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const supabase = await createClient();
  const b = await loadBuild(supabase, projectId);
  if (!b) return fail("That project no longer exists.");
  if (isSetup(b)) return fail(BUILD_SETUP);
  let c;
  try { c = await computeImport(supabase, projectId, input); } catch (e) { return fail((e as Error).message); }
  if (!c.ok) return { ok: false, error: c.errors[0]?.message ?? "That could not be read.", errors: c.errors };
  const common = { sourceKey: c.prepared.sourceKey, docTitle: c.prepared.doc.projectTitle, stepCount: c.prepared.doc.steps.length, unstructured: !!c.prepared.doc.unstructured, warnings: c.prepared.doc.warnings ?? [] };
  if (c.mode === "step") return { ok: true, mode: "step", ...common, warnings: c.append.view.warnings, stepTitle: c.stepTitle, blocks: c.append.view.blocks, checks: c.append.view.checks, newResources: c.append.view.newResources };
  return { ok: true, mode: "sequence", ...common, view: c.plan.view };
}

export async function applyImport(projectId: string, input: ImportInput): Promise<ActionResult<{ batchId: string; summary: Record<string, number> }>> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const { supabase } = g;
  let c;
  try { c = await computeImport(supabase, projectId, input); } catch (e) { return fail((e as Error).message); }
  if (!c.ok) return fail(c.errors[0]?.message ?? "That could not be read.");
  const rpc = c.mode === "step" ? c.append.rpc : c.plan.rpc;
  if (c.mode === "sequence") {
    if (!c.plan.view.canApply || !rpc) return fail(c.plan.view.blockers[0] ?? "There is nothing new to apply.");
  }
  if (!rpc) return fail("This import needs your decisions first.");
  const files = Object.entries(c.prepared.files).map(([path, content]) => ({ path, content }));
  const { data: bt, error } = await supabase.from("import_batches").insert({
    project_id: projectId, source_key: c.mode === "step" ? "append-" + c.prepared.sourceKey.slice(0, 60) : c.prepared.sourceKey, source_kind: c.prepared.kind, source_text: c.prepared.text,
    source_digest: c.prepared.digest, files, options: { dest: input.dest ?? { mode: "sequence", after: "end" }, split: input.split ?? null },
  }).select("id");
  if (error || (bt ?? []).length !== 1) return fail(error ? rpcMessage(error).message : "The import was not saved.");
  const batchId = bt![0].id as string;
  const r = await supabase.rpc("v2_apply_import", { p_batch: batchId, p_plan: rpc });
  if (r.error) {
    // All-or-nothing: the database rolled everything back. Remove the draft record too.
    await supabase.from("import_batches").delete().eq("id", batchId);
    return rpcFail(r.error);
  }
  refresh(projectId);
  return { ok: true, data: { batchId, summary: rpc.summary } };
}

export async function undoImport(batchId: string): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(batchId).success) return fail("Unknown import.");
  const pid = await projectOf(g.supabase, "import_batches", batchId);
  const r = await g.supabase.rpc("v2_undo_import", { p_batch: batchId });
  if (r.error) return rpcFail(r.error);
  refresh(pid ?? undefined);
  return { ok: true };
}

/* ------------------------------------------------------------------ Workshop Mode */

export async function startBuildRun(projectId: string): Promise<ActionResult<{ runId: string }>> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const lk = await lockedProject(g.supabase, projectId); if (lk) return fail(lk);
  const r = await g.supabase.rpc("v2_primary_run", { p_project: projectId });
  if (r.error || !r.data) return rpcFail(r.error);
  refresh(projectId);
  return { ok: true, data: { runId: r.data as string } };
}

export async function saveProgress(runId: string, stepId: string, checks: Record<string, boolean>, readings: Record<string, { value: string } | null>): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  const p = z.object({ r: z.string().uuid(), s: z.string().uuid(), c: z.record(z.string().uuid(), z.boolean()), q: z.record(z.string().uuid(), z.object({ value: z.string().max(40) }).nullable()) }).safeParse({ r: runId, s: stepId, c: checks, q: readings });
  if (!p.success) return fail("That could not be saved.");
  const lk = await lockedRun(g.supabase, p.data.r); if (lk) return fail(lk);
  const r = await g.supabase.rpc("v2_save_progress", { p_run: runId, p_step: stepId, p_checks: p.data.c, p_readings: p.data.q });
  if (r.error) return rpcFail(r.error);
  return { ok: true };
}

export async function moveCursor(runId: string, stepId: string): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(runId).success || !id.safeParse(stepId).success) return fail("Unknown step.");
  const r = await g.supabase.rpc("v2_move_cursor", { p_run: runId, p_step: stepId });
  return r.error ? rpcFail(r.error) : { ok: true };
}

export async function completeStep(runId: string, stepId: string, skipReason?: string): Promise<ActionResult<{ next: string | null; inventory?: string }> & { blockedBy?: string }> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(runId).success || !id.safeParse(stepId).success) return fail("Unknown step.");
  const lk = await lockedRun(g.supabase, runId); if (lk) return fail(lk);
  const r = await g.supabase.rpc("v2_complete_step", { p_run: runId, p_step: stepId, p_skip_reason: skipReason?.trim() || null });
  if (r.error) { const m = rpcMessage(r.error); return { ok: false, error: m.message, blockedBy: m.detail && UUID.test(m.detail) ? m.detail : undefined }; }
  const pid = await projectOf(g.supabase, "build_runs", runId);
  // Take what the step lists from inventory. This never blocks or undoes the step: before the inventory SQL is run, or
  // if anything goes wrong here, the step is still done and nothing is taken.
  let inventory: string | undefined;
  if (!skipReason?.trim()) {
    try {
      const inv = await g.supabase.rpc("inventory_apply_step", { p_run: runId, p_step: stepId });
      const list = Array.isArray(inv.data) ? (inv.data as { name: string; wanted: number; taken: number; error?: string }[]) : [];
      const short = list.filter((x) => x.error || x.taken < x.wanted);
      if (short.length) inventory = short.map((x) => (x.error ? `${x.name}: not taken (${x.error})` : `${x.name}: took ${x.taken} of ${x.wanted}`)).join("; ");
      if (list.length) revalidatePath("/inventory");
    } catch { /* inventory is optional */ }
  }
  refresh(pid ?? undefined);
  return { ok: true, data: { next: (r.data as { next_step_id: string | null }).next_step_id, inventory } as { next: string | null; inventory?: string } };
}

export async function reopenStep(runId: string, stepId: string): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(runId).success || !id.safeParse(stepId).success) return fail("Unknown step.");
  const lk = await lockedRun(g.supabase, runId); if (lk) return fail(lk);
  const r = await g.supabase.rpc("v2_reopen_step", { p_run: runId, p_step: stepId });
  if (r.error) return rpcFail(r.error);
  try { const u = await g.supabase.rpc("inventory_undo_step", { p_run: runId, p_step: stepId }); if (!u.error) revalidatePath("/inventory"); } catch { /* inventory is optional */ }
  const pid = await projectOf(g.supabase, "build_runs", runId);
  refresh(pid ?? undefined);
  return { ok: true };
}

export async function reportIssue(runId: string, stepId: string, body: string, block: boolean): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  const b = z.string().trim().min(1, "Say what went wrong.").max(4000).safeParse(body);
  if (!b.success) return fail(first(b.error));
  const lk = await lockedRun(g.supabase, runId); if (lk) return fail(lk);
  const r = await g.supabase.rpc("v2_report_issue", { p_run: runId, p_step: stepId, p_body: b.data, p_block: block });
  if (r.error) return rpcFail(r.error);
  const pid = await projectOf(g.supabase, "build_runs", runId);
  refresh(pid ?? undefined);
  return { ok: true };
}

export async function addNote(runId: string | null, stepId: string, body: string): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  const b = z.string().trim().min(1, "Write a note first.").max(4000).safeParse(body);
  if (!b.success || !id.safeParse(stepId).success) return fail(b.success ? "Unknown step." : first(b.error));
  const { data: s } = await g.supabase.from("build_steps").select("project_id,revision").eq("id", stepId).maybeSingle();
  if (!s) return fail("That step no longer exists.");
  const { data, error } = await g.supabase.from("step_notes").insert({ project_id: s.project_id, run_id: runId, step_id: stepId, step_revision: s.revision, kind: "note", body: b.data }).select("id");
  if (error || (data ?? []).length !== 1) return fail(error ? rpcMessage(error).message : "The note was not saved.");
  refresh(s.project_id);
  return { ok: true };
}

/* ------------------------------------------------------------------ resources made from links and project files */

function kindForUrl(url: string): "video" | "pdf" | "image" | "link" {
  if (/(youtube\.com|youtu\.be|vimeo\.com)/i.test(url)) return "video";
  if (/\.pdf(\?|#|$)/i.test(url)) return "pdf";
  if (/\.(png|jpe?g|gif|webp|avif)(\?|#|$)/i.test(url)) return "image";
  return "link";
}
export async function createLinkResource(projectId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await gate(); if (!g.ok) return g;
  const p = z.object({ title: z.string().trim().min(1, "Give the link a name.").max(200), url: z.string().trim().max(500).refine((v) => /^https?:\/\//i.test(v), "A link must start with http:// or https://") }).safeParse(input);
  if (!p.success || !id.safeParse(projectId).success) return fail(p.success ? "Unknown project." : first(p.error));
  const { data, error } = await g.supabase.from("resources").insert({ project_id: projectId, kind: kindForUrl(p.data.url), title: p.data.title, url: p.data.url, source: "manual" }).select("id");
  if (error || (data ?? []).length !== 1) return fail(error ? rpcMessage(error).message : "The link was not saved.");
  refresh(projectId);
  return { ok: true, data: { id: data![0].id } };
}

// Makes a file from the project's Files tab usable inside steps. The file itself is not copied.
export async function linkAssetResource(projectId: string, assetId: string): Promise<ActionResult<{ id: string }>> {
  const g = await gate(); if (!g.ok) return g;
  if (!id.safeParse(projectId).success || !id.safeParse(assetId).success) return fail("Unknown file.");
  const { supabase } = g;
  const { data: a } = await supabase.from("project_assets").select("id,original_filename,mime_type").eq("id", assetId).eq("project_id", projectId).maybeSingle();
  if (!a) return fail("That file no longer exists.");
  const { data: have } = await supabase.from("resources").select("id").eq("project_id", projectId).eq("ref_table", "project_assets").eq("ref_id", assetId).is("archived_at", null).maybeSingle();
  if (have) return { ok: true, data: { id: have.id } };
  const kind = a.mime_type?.startsWith("image/") ? "image" : a.mime_type === "application/pdf" ? "pdf" : "file";
  const { data, error } = await supabase.from("resources").insert({ project_id: projectId, kind, title: a.original_filename.slice(0, 200), ref_table: "project_assets", ref_id: assetId, source: "files" }).select("id");
  if (error || (data ?? []).length !== 1) return fail(error ? rpcMessage(error).message : "The file could not be linked.");
  refresh(projectId);
  return { ok: true, data: { id: data![0].id } };
}

/* ------------------------------------------------------------------ phases: finish rule and what a phase waits on */

type Written = { data: unknown[] | null; error: { message?: string } | null };
function written(res: Written, projectId: string, gone: string): { ok: true } | { ok: false; error: string } {
  if (res.error) return fail(res.error.message ?? "The change was not saved.");
  if ((res.data ?? []).length !== 1) return fail(gone);
  refresh(projectId);
  return { ok: true };
}
const ids = (...v: string[]) => v.every((x) => id.safeParse(x).success);

export async function savePhaseCriteria(projectId: string, phaseId: string, criteria: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!ids(projectId, phaseId)) return fail("Unknown phase.");
  const c = z.string().trim().max(4000).safeParse(criteria);
  if (!c.success) return fail("Keep the completion criteria under 4000 characters.");
  const g = await gate(); if (!g.ok) return g;
  return written(await g.supabase.from("build_phases").update({ completion_criteria: c.data || null }).eq("id", phaseId).eq("project_id", projectId).select("id"), projectId, "That phase no longer exists.");
}
export async function addPhaseDep(projectId: string, phaseId: string, dependsOn: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!ids(projectId, phaseId, dependsOn)) return fail("Unknown phase.");
  if (phaseId === dependsOn) return fail("A phase cannot wait on itself.");
  const g = await gate(); if (!g.ok) return g;
  const all = await g.supabase.from("build_phase_deps").select("phase_id,depends_on_phase_id").eq("project_id", projectId);
  if (all.error) return fail(all.error.message);
  const deps = (all.data ?? []).map((d) => ({ phaseId: d.phase_id as string, dependsOn: d.depends_on_phase_id as string }));
  if (deps.some((d) => d.phaseId === phaseId && d.dependsOn === dependsOn)) return fail("That dependency is already there.");
  if (wouldLoop(deps, phaseId, dependsOn)) return fail("That would make the phases wait on each other in a loop.");
  return written(await g.supabase.from("build_phase_deps").insert({ project_id: projectId, phase_id: phaseId, depends_on_phase_id: dependsOn }).select("id"), projectId, "The dependency was not saved.");
}
export async function removePhaseDep(projectId: string, phaseId: string, dependsOn: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!ids(projectId, phaseId, dependsOn)) return fail("Unknown phase.");
  const g = await gate(); if (!g.ok) return g;
  return written(await g.supabase.from("build_phase_deps").delete().eq("phase_id", phaseId).eq("depends_on_phase_id", dependsOn).eq("project_id", projectId).select("id"), projectId, "That dependency no longer exists.");
}
