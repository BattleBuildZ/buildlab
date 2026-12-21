"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DEV_STATUSES, DIFFICULTIES, EXPERIMENT_STATUSES, FIRMWARES, nextCode, PLATFORMS, TABS, TEMPLATES, toSteps } from "@/lib/elec-project";
import type { ActionResult } from "@/lib/result";
import { createClient } from "@/lib/supabase/server";

const id = z.string().uuid("Unknown item.");
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";
const SETUP = "Electronics projects are not set up yet. Run migration 0007 in the Supabase SQL editor, then reload.";
const missing = (e: { code?: string; message?: string } | null) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || /Could not find the table|does not exist/i.test(e.message ?? "")));

function refresh(projectId?: string) {
  revalidatePath("/electronics/projects");
  revalidatePath("/v2/projects/[id]", "layout"); // the same parts, experiments, criteria and details are in the 2.0 tabs
  revalidatePath("/projects");
  revalidatePath("/");
  if (projectId) { revalidatePath(`/electronics/projects/${projectId}`); revalidatePath(`/projects/${projectId}`); }
}

const newSchema = z.object({
  name: z.string().trim().min(1, "Give the project a name.").max(120, "Keep the name under 120 characters."),
  template: z.string().max(40),
  platform: z.enum(PLATFORMS),
  firmware: z.enum(FIRMWARES),
  difficulty: z.enum(DIFFICULTIES),
  category: z.string().trim().max(80).optional(),
});

// Makes the project, its electronics details and (for a template) its experiments and completion criteria. If any part
// fails the whole project is removed again, so a half-made project is never left behind.
export async function createElectronicsProject(input: unknown): Promise<ActionResult<{ id: string; code: string }>> {
  const p = newSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const tpl = TEMPLATES.find((t) => t.id === p.data.template);
  if (p.data.template !== "blank" && !tpl) return fail("Unknown template.");
  const supabase = await createClient();
  const used = await supabase.from("electronics_projects").select("code");
  if (used.error) return fail(missing(used.error) ? SETUP : used.error.message);
  const code = nextCode((used.data ?? []).map((r) => r.code as string));

  const proj = await supabase.from("projects").insert({ name: p.data.name, description: tpl?.description ?? null, type: "custom" }).select("id");
  if (proj.error || (proj.data ?? []).length !== 1) return fail(proj.error?.message ?? "The project was not saved.");
  const projectId = proj.data![0].id as string;
  const undo = async (why: string) => { await supabase.from("projects").delete().eq("id", projectId); return fail(why); };

  const ep = await supabase.from("electronics_projects").insert({
    project_id: projectId, code, platform: p.data.platform, firmware: p.data.firmware, difficulty: p.data.difficulty,
    category: p.data.category || tpl?.category || null, microcontroller: tpl?.microcontroller ?? null, power_requirements: tpl?.power ?? null,
    objective: tpl?.objective ?? null, template: tpl?.id ?? null,
  }).select("project_id");
  if (ep.error) return undo(ep.error.code === "23505" ? "Another project took that code at the same moment. Try again." : ep.error.message);
  if ((ep.data ?? []).length !== 1) return undo("The electronics details were not saved.");

  if (tpl) {
    const ex = await supabase.from("project_experiments").insert(tpl.experiments.map((e) => ({ project_id: projectId, number: e.number, name: e.name, objective: e.objective || null, steps: toSteps(e.steps) }))).select("id");
    if (ex.error || (ex.data ?? []).length !== tpl.experiments.length) return undo(ex.error?.message ?? "The experiments were not saved.");
    const cr = await supabase.from("project_criteria").insert(tpl.criteria.map((text, i) => ({ project_id: projectId, text, sort_order: i }))).select("id");
    if (cr.error || (cr.data ?? []).length !== tpl.criteria.length) return undo(cr.error?.message ?? "The completion criteria were not saved.");
  }
  refresh(projectId);
  return { ok: true, data: { id: projectId, code } };
}

const detailsSchema = z.object({
  platform: z.enum(PLATFORMS), firmware: z.enum(FIRMWARES), difficulty: z.enum(DIFFICULTIES), dev_status: z.enum(DEV_STATUSES),
  category: z.string().trim().max(80), microcontroller: z.string().trim().max(160), power_requirements: z.string().trim().max(300), objective: z.string().trim().max(6000),
  enabled_tabs: z.array(z.enum(TABS)),
});
export async function updateElectronicsDetails(projectId: string, input: unknown): Promise<ActionResult> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const p = detailsSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const { data, error } = await supabase.from("electronics_projects").update({
    ...p.data, category: p.data.category || null, microcontroller: p.data.microcontroller || null, power_requirements: p.data.power_requirements || null, objective: p.data.objective || null,
  }).eq("project_id", projectId).select("project_id");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("That project no longer exists.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ experiments */

const stepsSchema = z.array(z.object({ text: z.string().trim().min(1).max(300), done: z.boolean() })).max(60);
const expSchema = z.object({
  name: z.string().trim().min(1, "Give the experiment a name.").max(160),
  objective: z.string().trim().max(2000), expected_result: z.string().trim().max(4000), actual_result: z.string().trim().max(4000), notes: z.string().trim().max(4000),
  status: z.enum(EXPERIMENT_STATUSES), steps: stepsSchema,
});
export async function saveExperiment(projectId: string, experimentId: string, input: unknown): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(experimentId).success) return fail("Unknown experiment.");
  const p = expSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const e = p.data;
  const { data, error } = await supabase.from("project_experiments").update({ ...e, objective: e.objective || null, expected_result: e.expected_result || null, actual_result: e.actual_result || null, notes: e.notes || null })
    .eq("id", experimentId).eq("project_id", projectId).select("id");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("That experiment no longer exists.");
  refresh(projectId);
  return { ok: true };
}
export async function addExperiment(projectId: string, name: string): Promise<ActionResult> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const n = z.string().trim().min(1, "Give the experiment a name.").max(160).safeParse(name);
  if (!n.success) return fail(first(n.error));
  const supabase = await createClient();
  const { data: rows, error: e0 } = await supabase.from("project_experiments").select("number").eq("project_id", projectId);
  if (e0) return fail(e0.message);
  const number = Math.max(0, ...(rows ?? []).map((r) => r.number as number)) + 1;
  const { data, error } = await supabase.from("project_experiments").insert({ project_id: projectId, number, name: n.data }).select("id");
  if (error) return fail(error.code === "23505" ? "Another experiment was added at the same moment. Try again." : error.message);
  if ((data ?? []).length !== 1) return fail("The experiment was not saved.");
  refresh(projectId);
  return { ok: true };
}
export async function deleteExperiment(projectId: string, experimentId: string): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(experimentId).success) return fail("Unknown experiment.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("project_experiments").delete().eq("id", experimentId).eq("project_id", projectId).select("id");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("That experiment no longer exists.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ completion criteria */

export async function addCriterion(projectId: string, text: string): Promise<ActionResult> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const t = z.string().trim().min(1, "Write the criterion.").max(500).safeParse(text);
  if (!t.success) return fail(first(t.error));
  const supabase = await createClient();
  const { count } = await supabase.from("project_criteria").select("id", { count: "exact", head: true }).eq("project_id", projectId);
  const { data, error } = await supabase.from("project_criteria").insert({ project_id: projectId, text: t.data, sort_order: count ?? 0 }).select("id");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("The criterion was not saved.");
  refresh(projectId);
  return { ok: true };
}
export async function setCriterion(projectId: string, criterionId: string, met: boolean): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(criterionId).success) return fail("Unknown criterion.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("project_criteria").update({ met }).eq("id", criterionId).eq("project_id", projectId).select("id,met");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1 || data![0].met !== met) return fail("The change was not saved.");
  refresh(projectId);
  return { ok: true };
}
export async function deleteCriterion(projectId: string, criterionId: string): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(criterionId).success) return fail("Unknown criterion.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("project_criteria").delete().eq("id", criterionId).eq("project_id", projectId).select("id");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("That criterion no longer exists.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ components the project needs */

const qty = z.number().int("Use a whole number.").min(1, "Use 1 or more.").max(10000, "That is too many.");
export async function setProjectComponent(projectId: string, componentId: string, quantity: number): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(componentId).success) return fail("Unknown item.");
  const q = qty.safeParse(quantity);
  if (!q.success) return fail(first(q.error));
  const supabase = await createClient();
  const have = await supabase.from("project_components").select("id").eq("project_id", projectId).eq("component_id", componentId).is("hardware_item_id", null);
  if (have.error) return fail(have.error.message);
  if ((have.data ?? []).length > 0) {
    const up = await supabase.from("project_components").update({ quantity_required: q.data }).eq("id", have.data![0].id as string).select("id");
    if (up.error || (up.data ?? []).length !== 1) return fail(up.error?.message ?? "The quantity was not saved.");
  } else {
    const ins = await supabase.from("project_components").insert({ project_id: projectId, component_id: componentId, quantity_required: q.data }).select("id");
    if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error?.message ?? "The component was not added.");
  }
  refresh(projectId);
  return { ok: true };
}
export async function removeProjectComponent(projectId: string, rowId: string, alsoRemoveConnections = false): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(rowId).success) return fail("Unknown item.");
  const supabase = await createClient();
  // Pin connections that use this component are removed with it, but only after the person confirmed. Before migration 0008 there are none.
  const uses = await supabase.from("gpio_assignments").select("id").eq("project_component_id", rowId);
  if (!uses.error && (uses.data ?? []).length > 0) {
    if (!alsoRemoveConnections) return fail(`This component has ${uses.data!.length} pin connection${uses.data!.length === 1 ? "" : "s"} on the GPIO tab. Confirm to remove ${uses.data!.length === 1 ? "it" : "them"} too.`);
    const del = await supabase.from("gpio_assignments").delete().eq("project_component_id", rowId).select("id");
    if (del.error || (del.data ?? []).length !== uses.data!.length) return fail(del.error?.message ?? "The pin connections were not removed, so the component was kept.");
  }
  const { data, error } = await supabase.from("project_components").delete().eq("id", rowId).eq("project_id", projectId).select("id");
  if (error) return fail(error.message);
  if ((data ?? []).length !== 1) return fail("That row no longer exists.");
  refresh(projectId);
  return { ok: true };
}
