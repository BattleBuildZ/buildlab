"use server";

import { z } from "zod";
import { parseInch, parseMm } from "@/lib/dimensions";
import { wouldLoop } from "@/lib/modules/phases";
import { COMPAT_STATUSES, FIRMWARE_KINDS, MEASURE_KINDS, MEASURE_STATUSES, MODULE_STATUSES, PART_STATUSES, REVIEW_KINDS, SHARING, SPEC_STATUSES, TEST_RESULTS, slugOf } from "@/lib/modules/types";
import { bad, done, fail, first, isMissing, optionalUrl, refreshModules, uuid } from "@/lib/server/modules-common";
import type { ActionResult } from "@/lib/result";
import { createClient } from "@/lib/supabase/server";

const text = (max: number) => z.string().trim().max(max);
const num = (label: string, max: number) => z.union([z.number(), z.string()]).transform((v) => (v === "" || v === null ? null : Number(v))).refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= max), `${label} must be a number from 0 to ${max}.`);
const ids = (...v: string[]) => v.every((x) => uuid.safeParse(x).success);

/* ------------------------------------------------------------------ modules */

const moduleSchema = z.object({ name: text(120).min(1, "Give the module a name."), purpose: text(1000), overview: text(8000), status: z.enum(MODULE_STATUSES) });

export async function addModule(projectId: string, input: unknown): Promise<ActionResult<{ key: string }>> {
  if (!ids(projectId)) return fail("Unknown project.");
  const p = moduleSchema.pick({ name: true, purpose: true }).safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const have = await supabase.from("project_modules").select("key,sort_order").eq("project_id", projectId);
  if (have.error) return fail(bad(have.error));
  const base = slugOf(p.data.name) || "module";
  const taken = new Set((have.data ?? []).map((r) => r.key as string));
  let key = base, n = 2;
  while (taken.has(key)) key = `${base.slice(0, 36)}-${n++}`;
  const order = Math.max(-1, ...(have.data ?? []).map((r) => r.sort_order as number)) + 1;
  const r = await supabase.from("project_modules").insert({ project_id: projectId, key, name: p.data.name, purpose: p.data.purpose || null, sort_order: order }).select("id");
  const res = done(r, projectId, "The module was not saved.");
  return res.ok ? { ok: true, data: { key } } : res;
}

export async function updateModule(projectId: string, moduleId: string, input: unknown): Promise<ActionResult> {
  if (!ids(projectId, moduleId)) return fail("Unknown module.");
  const p = moduleSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const r = await supabase.from("project_modules").update({ name: p.data.name, purpose: p.data.purpose || null, overview: p.data.overview || null, status: p.data.status }).eq("id", moduleId).eq("project_id", projectId).select("id");
  return done(r, projectId, "That module no longer exists.");
}

export async function deleteModule(projectId: string, moduleId: string): Promise<ActionResult> {
  if (!ids(projectId, moduleId)) return fail("Unknown module.");
  const supabase = await createClient();
  const r = await supabase.from("project_modules").delete().eq("id", moduleId).eq("project_id", projectId).select("id");
  return done(r, projectId, "That module no longer exists.");
}

/* ------------------------------------------------------------------ checklist, troubleshooting, notes, references */

const itemSchema = z.object({
  kind: z.enum(["test", "troubleshooting", "note", "revision", "reference"]),
  title: text(300).min(1, "Write the item first."), detail: text(6000), extra: text(6000), url: optionalUrl,
});
export async function saveItem(projectId: string, moduleId: string, itemId: string | null, input: unknown): Promise<ActionResult> {
  if (!ids(projectId, moduleId) || (itemId !== null && !ids(itemId))) return fail("Unknown item.");
  const p = itemSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const row = { title: p.data.title, detail: p.data.detail || null, extra: p.data.extra || null, url: p.data.url || null };
  if (itemId) return done(await supabase.from("module_items").update(row).eq("id", itemId).eq("project_id", projectId).select("id"), projectId, "That item no longer exists.");
  const last = await supabase.from("module_items").select("sort_order").eq("module_id", moduleId).order("sort_order", { ascending: false }).limit(1);
  return done(await supabase.from("module_items").insert({ ...row, kind: p.data.kind, project_id: projectId, module_id: moduleId, sort_order: ((last.data?.[0]?.sort_order as number | undefined) ?? -1) + 1 }).select("id"), projectId, "The item was not saved.");
}
export async function setItemDone(projectId: string, itemId: string, value: boolean, result?: string): Promise<ActionResult> {
  if (!ids(projectId, itemId)) return fail("Unknown item.");
  const supabase = await createClient();
  const patch: Record<string, unknown> = { done_at: value ? new Date().toISOString() : null };
  if (result !== undefined) patch.detail = result.trim().slice(0, 6000) || null;
  // A ticked test is a pass; unticking returns it to pending. (result is from migration 0011; before it only the tick is saved.)
  let r = await supabase.from("module_items").update({ ...patch, result: value ? "pass" : "pending" }).eq("id", itemId).eq("project_id", projectId).select("id,done_at");
  if (r.error && isMissing(r.error)) r = await supabase.from("module_items").update(patch).eq("id", itemId).eq("project_id", projectId).select("id,done_at");
  if (!r.error && (r.data ?? []).length === 1 && Boolean(r.data![0].done_at) !== value) return fail("The change was not saved.");
  return done(r, projectId, "That item no longer exists.");
}

const resultSchema = z.object({
  result: z.enum(TEST_RESULTS), observed: text(2000), operator: text(120), testedOn: z.string().trim().refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a date like 2026-12-21."),
  firmwareVersion: text(80), evidenceUrl: optionalUrl,
});
// Record how a test went: Pending, Pass, Fail or Blocked, with what was observed, who ran it, when, on which firmware, and where the evidence is.
export async function setTestResult(projectId: string, itemId: string, input: unknown): Promise<ActionResult> {
  if (!ids(projectId, itemId)) return fail("Unknown item.");
  const p = resultSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const d = p.data;
  const supabase = await createClient();
  const r = await supabase.from("module_items").update({
    result: d.result, observed: d.observed || null, operator: d.operator || null, tested_on: d.testedOn || null, firmware_version: d.firmwareVersion || null, evidence_url: d.evidenceUrl || null,
    done_at: d.result === "pass" ? new Date().toISOString() : null,
  }).eq("id", itemId).eq("project_id", projectId).eq("kind", "test").select("id");
  return done(r, projectId, "That check no longer exists.");
}
export async function deleteItem(projectId: string, itemId: string): Promise<ActionResult> {
  if (!ids(projectId, itemId)) return fail("Unknown item.");
  const supabase = await createClient();
  return done(await supabase.from("module_items").delete().eq("id", itemId).eq("project_id", projectId).select("id"), projectId, "That item no longer exists.");
}

/* ------------------------------------------------------------------ measurements: mm and in are typed and kept separately */

const measureSchema = z.object({
  kind: z.enum(MEASURE_KINDS), label: text(200).min(1, "Name what is measured."), mm: z.string().max(30), inch: z.string().max(30), text: text(80), unit: text(20),
  status: z.enum(MEASURE_STATUSES), note: text(1000),
});
export async function saveMeasurement(projectId: string, moduleId: string, measureId: string | null, input: unknown): Promise<ActionResult> {
  if (!ids(projectId, moduleId) || (measureId !== null && !ids(measureId))) return fail("Unknown item.");
  const p = measureSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const mm = parseMm(p.data.mm), inch = parseInch(p.data.inch);
  if (!mm.ok) return fail(mm.error);
  if (!inch.ok) return fail(inch.error);
  const supabase = await createClient();
  const row = { kind: p.data.kind, label: p.data.label, value_mm: mm.value, value_in: inch.value, value_text: p.data.text || null, unit: p.data.unit || null, status: p.data.status, note: p.data.note || null };
  if (measureId) return done(await supabase.from("module_measurements").update(row).eq("id", measureId).eq("project_id", projectId).select("id"), projectId, "That measurement no longer exists.");
  const last = await supabase.from("module_measurements").select("sort_order").eq("module_id", moduleId).order("sort_order", { ascending: false }).limit(1);
  return done(await supabase.from("module_measurements").insert({ ...row, project_id: projectId, module_id: moduleId, sort_order: ((last.data?.[0]?.sort_order as number | undefined) ?? -1) + 1 }).select("id"), projectId, "The measurement was not saved.");
}
export async function deleteMeasurement(projectId: string, measureId: string): Promise<ActionResult> {
  if (!ids(projectId, measureId)) return fail("Unknown item.");
  const supabase = await createClient();
  return done(await supabase.from("module_measurements").delete().eq("id", measureId).eq("project_id", projectId).select("id"), projectId, "That measurement no longer exists.");
}

/* ------------------------------------------------------------------ master hardware */

const partSchema = z.object({
  name: text(200).min(1, "Name the component."), imageUrl: optionalUrl, manufacturer: text(120), model: text(160), productUrl: optionalUrl, datasheetUrl: optionalUrl,
  sharing: z.enum(SHARING), qtyOwned: num("Quantity owned", 100000), unitPrice: num("Unit price", 10000000), supplyVolts: num("Supply voltage", 1000), logicVolts: num("Logic voltage", 60),
  currentA: num("Current", 100000), peakA: num("Peak current", 100000), specStatus: z.enum(SPEC_STATUSES), specSource: text(300), compat: z.enum(COMPAT_STATUSES), compatNote: text(1000),
  status: z.enum(PART_STATUSES), holdPurchase: z.boolean(), notes: text(2000),
  packSize: z.union([z.number(), z.string()]).optional().transform((v) => (v === undefined || v === "" || v === null ? null : Number(v))).refine((v) => v === null || (Number.isFinite(v) && v > 0 && v <= 100000), "Pack size must be a number above 0, or left blank."),
  measuredFit: z.string().trim().max(1000).optional(),
});
const partRow = (d: z.infer<typeof partSchema>) => ({
  name: d.name, image_url: d.imageUrl || null, manufacturer: d.manufacturer || null, model: d.model || null, product_url: d.productUrl || null, datasheet_url: d.datasheetUrl || null,
  sharing: d.sharing, qty_owned: d.qtyOwned ?? 0, unit_price: d.unitPrice, supply_volts: d.supplyVolts, logic_volts: d.logicVolts, current_a: d.currentA, peak_current_a: d.peakA,
  spec_status: d.specStatus, spec_source: d.specSource || null, compat_status: d.compat, compat_note: d.compatNote || null, status: d.status, hold_purchase: d.holdPurchase, notes: d.notes || null,
  pack_size: d.packSize, measured_fit: d.measuredFit || null,
});
export async function savePart(projectId: string, partId: string | null, input: unknown, moduleId?: string | null, qty?: number): Promise<ActionResult<{ id: string }>> {
  if (!ids(projectId) || (partId !== null && !ids(partId)) || (moduleId && !ids(moduleId))) return fail("Unknown item.");
  const p = partSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const row = partRow(p.data);
  if (partId) {
    const r = await supabase.from("bom_parts").update(row).eq("id", partId).eq("project_id", projectId).select("id");
    const res = done(r, projectId, "That component no longer exists.");
    return res.ok ? { ok: true, data: { id: partId } } : res;
  }
  const last = await supabase.from("bom_parts").select("sort_order").eq("project_id", projectId).order("sort_order", { ascending: false }).limit(1);
  const ins = await supabase.from("bom_parts").insert({ ...row, project_id: projectId, sort_order: ((last.data?.[0]?.sort_order as number | undefined) ?? -1) + 1 }).select("id");
  const res = done(ins, projectId, "The component was not saved.");
  if (!res.ok) return res;
  const newId = ins.data![0].id as string;
  if (moduleId) {
    const a = await setAllocation(projectId, newId, moduleId, qty && qty > 0 ? qty : 1);
    if (!a.ok) return a;
  }
  return { ok: true, data: { id: newId } };
}
// Archive a part replaced by a newer plan (or bring it back). Archived parts keep their price and history and are left out of every total.
export async function setPartArchived(projectId: string, partId: string, archived: boolean, reason?: string): Promise<ActionResult> {
  if (!ids(projectId, partId)) return fail("Unknown item.");
  const supabase = await createClient();
  const patch = archived ? { archived_at: new Date().toISOString(), archive_reason: (reason ?? "").trim().slice(0, 500) || "Set aside by you" } : { archived_at: null, archive_reason: null };
  return done(await supabase.from("bom_parts").update(patch).eq("id", partId).eq("project_id", projectId).select("id"), projectId, "That component no longer exists.");
}
export async function deletePart(projectId: string, partId: string): Promise<ActionResult> {
  if (!ids(projectId, partId)) return fail("Unknown item.");
  const supabase = await createClient();
  return done(await supabase.from("bom_parts").delete().eq("id", partId).eq("project_id", projectId).select("id"), projectId, "That component no longer exists.");
}
export async function setPartStatus(projectId: string, partId: string, status: string): Promise<ActionResult> {
  if (!ids(projectId, partId)) return fail("Unknown item.");
  const s = z.enum(PART_STATUSES).safeParse(status);
  if (!s.success) return fail("Choose a status from the list.");
  const supabase = await createClient();
  return done(await supabase.from("bom_parts").update({ status: s.data }).eq("id", partId).eq("project_id", projectId).select("id"), projectId, "That component no longer exists.");
}
export async function setPartOwned(projectId: string, partId: string, owned: number): Promise<ActionResult> {
  if (!ids(projectId, partId)) return fail("Unknown item.");
  if (!Number.isFinite(owned) || owned < 0 || owned > 100000) return fail("Quantity owned must be a number from 0 to 100000.");
  const supabase = await createClient();
  return done(await supabase.from("bom_parts").update({ qty_owned: owned }).eq("id", partId).eq("project_id", projectId).select("id"), projectId, "That component no longer exists.");
}
// qty 0 removes the module from the part.
export async function setAllocation(projectId: string, partId: string, moduleId: string, qty: number): Promise<ActionResult> {
  if (!ids(projectId, partId, moduleId)) return fail("Unknown item.");
  if (!Number.isFinite(qty) || qty < 0 || qty > 100000) return fail("Quantity must be a number from 0 to 100000.");
  const supabase = await createClient();
  if (qty === 0) {
    const r = await supabase.from("bom_allocations").delete().eq("part_id", partId).eq("module_id", moduleId).eq("project_id", projectId).select("id");
    if (r.error) return fail(bad(r.error));
    refreshModules(projectId);
    return { ok: true };
  }
  const r = await supabase.from("bom_allocations").upsert({ project_id: projectId, part_id: partId, module_id: moduleId, qty }, { onConflict: "part_id,module_id" }).select("id");
  return done(r, projectId, "The quantity was not saved.");
}

/* ------------------------------------------------------------------ review items */

const reviewSchema = z.object({ kind: z.enum(REVIEW_KINDS), subject: text(200).min(1, "Say what needs review."), detail: text(2000), source: text(200), moduleId: z.string().uuid().nullable() });
export async function addReview(projectId: string, input: unknown): Promise<ActionResult> {
  if (!ids(projectId)) return fail("Unknown project.");
  const p = reviewSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const last = await supabase.from("review_items").select("sort_order").eq("project_id", projectId).order("sort_order", { ascending: false }).limit(1);
  return done(await supabase.from("review_items").insert({ project_id: projectId, module_id: p.data.moduleId, kind: p.data.kind, subject: p.data.subject, detail: p.data.detail || null, source: p.data.source || null, sort_order: ((last.data?.[0]?.sort_order as number | undefined) ?? -1) + 1 }).select("id"), projectId, "The review item was not saved.");
}
export async function resolveReview(projectId: string, reviewId: string, resolved: boolean, resolution?: string): Promise<ActionResult> {
  if (!ids(projectId, reviewId)) return fail("Unknown item.");
  const supabase = await createClient();
  const r = await supabase.from("review_items").update({ resolved_at: resolved ? new Date().toISOString() : null, resolution: resolved ? (resolution ?? "").trim().slice(0, 2000) || null : null }).eq("id", reviewId).eq("project_id", projectId).select("id,resolved_at");
  if (!r.error && (r.data ?? []).length === 1 && Boolean(r.data![0].resolved_at) !== resolved) return fail("The change was not saved.");
  return done(r, projectId, "That review item no longer exists.");
}
export async function deleteReview(projectId: string, reviewId: string): Promise<ActionResult> {
  if (!ids(projectId, reviewId)) return fail("Unknown item.");
  const supabase = await createClient();
  return done(await supabase.from("review_items").delete().eq("id", reviewId).eq("project_id", projectId).select("id"), projectId, "That review item no longer exists.");
}

/* ------------------------------------------------------------------ firmware: every save is a new version, old ones are kept */

const fileSchema = z.string().trim().regex(/^[A-Za-z0-9._-]{1,80}$/, "Use letters, numbers, dots, dashes and underscores only, for example servo-test.yaml.");
const fwSchema = z.object({ name: text(120).min(1, "Name the firmware file."), kind: z.enum(FIRMWARE_KINDS), filename: fileSchema, notes: text(2000), content: z.string().min(1, "Paste the file contents.").max(200000, "That file is too large (200,000 characters at most)."), versionNote: text(500), moduleId: z.string().uuid().nullable() });
export async function createFirmware(projectId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  if (!ids(projectId)) return fail("Unknown project.");
  const p = fwSchema.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const c = await supabase.from("firmware_configs").insert({ project_id: projectId, module_id: p.data.moduleId, name: p.data.name, kind: p.data.kind, filename: p.data.filename, notes: p.data.notes || null }).select("id");
  if (c.error) return fail(c.error.code === "23505" ? "A firmware file with that name already exists in this project." : bad(c.error));
  if ((c.data ?? []).length !== 1) return fail("The firmware file was not saved.");
  const id = c.data![0].id as string;
  const v = await supabase.rpc("add_firmware_version", { p_config: id, p_content: p.data.content, p_note: p.data.versionNote });
  if (v.error) { await supabase.from("firmware_configs").delete().eq("id", id); return fail(bad(v.error)); }
  refreshModules(projectId);
  return { ok: true, data: { id } };
}
export async function addFirmwareVersion(projectId: string, configId: string, content: string, note: string): Promise<ActionResult<{ version: number }>> {
  if (!ids(projectId, configId)) return fail("Unknown firmware file.");
  const c = z.string().min(1, "Paste the file contents.").max(200000, "That file is too large (200,000 characters at most).").safeParse(content);
  if (!c.success) return fail(first(c.error));
  const supabase = await createClient();
  const own = await supabase.from("firmware_configs").select("id").eq("id", configId).eq("project_id", projectId).maybeSingle();
  if (own.error) return fail(bad(own.error));
  if (!own.data) return fail("That firmware file no longer exists.");
  const last = await supabase.from("firmware_versions").select("content").eq("config_id", configId).order("version", { ascending: false }).limit(1);
  if (last.data?.[0]?.content === content) return fail("This is the same as the latest version. Change something first.");
  const v = await supabase.rpc("add_firmware_version", { p_config: configId, p_content: c.data, p_note: note.trim().slice(0, 500) });
  if (v.error) return fail(bad(v.error));
  refreshModules(projectId);
  return { ok: true, data: { version: v.data as number } };
}
export async function deleteFirmware(projectId: string, configId: string): Promise<ActionResult> {
  if (!ids(projectId, configId)) return fail("Unknown firmware file.");
  const supabase = await createClient();
  return done(await supabase.from("firmware_configs").delete().eq("id", configId).eq("project_id", projectId).select("id"), projectId, "That firmware file no longer exists.");
}

/* ------------------------------------------------------------------ build sequence */

export async function savePhaseCriteria(projectId: string, phaseId: string, criteria: string): Promise<ActionResult> {
  if (!ids(projectId, phaseId)) return fail("Unknown phase.");
  const c = text(4000).safeParse(criteria);
  if (!c.success) return fail("Keep the completion criteria under 4000 characters.");
  const supabase = await createClient();
  return done(await supabase.from("build_phases").update({ completion_criteria: c.data || null }).eq("id", phaseId).eq("project_id", projectId).select("id"), projectId, "That phase no longer exists.");
}
export async function addPhaseDep(projectId: string, phaseId: string, dependsOn: string): Promise<ActionResult> {
  if (!ids(projectId, phaseId, dependsOn)) return fail("Unknown phase.");
  if (phaseId === dependsOn) return fail("A phase cannot wait on itself.");
  const supabase = await createClient();
  const all = await supabase.from("build_phase_deps").select("phase_id,depends_on_phase_id").eq("project_id", projectId);
  if (all.error) return fail(bad(all.error));
  const deps = (all.data ?? []).map((d) => ({ phaseId: d.phase_id as string, dependsOn: d.depends_on_phase_id as string }));
  if (deps.some((d) => d.phaseId === phaseId && d.dependsOn === dependsOn)) return fail("That dependency is already there.");
  if (wouldLoop(deps, phaseId, dependsOn)) return fail("That would make the phases wait on each other in a loop.");
  return done(await supabase.from("build_phase_deps").insert({ project_id: projectId, phase_id: phaseId, depends_on_phase_id: dependsOn }).select("id"), projectId, "The dependency was not saved.");
}
export async function removePhaseDep(projectId: string, phaseId: string, dependsOn: string): Promise<ActionResult> {
  if (!ids(projectId, phaseId, dependsOn)) return fail("Unknown phase.");
  const supabase = await createClient();
  return done(await supabase.from("build_phase_deps").delete().eq("phase_id", phaseId).eq("depends_on_phase_id", dependsOn).eq("project_id", projectId).select("id"), projectId, "That dependency no longer exists.");
}
export async function setStepModule(projectId: string, stepId: string, moduleId: string | null): Promise<ActionResult> {
  if (!ids(projectId, stepId) || (moduleId && !ids(moduleId))) return fail("Unknown item.");
  const supabase = await createClient();
  return done(await supabase.from("build_steps").update({ module_id: moduleId }).eq("id", stepId).eq("project_id", projectId).select("id"), projectId, "That step no longer exists.");
}
