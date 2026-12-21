"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseInch, parseMm } from "@/lib/dimensions";
import { inputHash } from "@/lib/optimizer/hash";
import { OFFERED_METHODS, OFFERED_OBJECTIVES, type Plan, type Problem } from "@/lib/optimizer/types";
import { validatePlan } from "@/lib/optimizer/validate";
import type { ActionResult } from "@/lib/result";
import { isMissing, loadProblem, SETUP } from "@/lib/server/optimizer-data";
import { createClient } from "@/lib/supabase/server";

const id = z.string().uuid("Unknown item.");
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";
const bad = (e: { code?: string; message?: string }) => (isMissing(e) ? SETUP : e.message ?? "The change was not saved.");
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).optional().transform((v) => (v ? v : null));
const optUrl = z.string().trim().max(2000).optional().transform((v) => (v ? v : null)).refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "Links must start with http:// or https://");

// Blank is "not entered" (null). Anything else must be a plain number in range: no guessing at what was meant.
const num = (label: string, max: number, places: number, int = false) =>
  z.union([z.string(), z.number()]).optional().transform((v, ctx) => {
    const s = String(v ?? "").trim().replace(/^\$/, "").replace(/,/g, "");
    if (s === "") return null;
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0 || n > max || (int && !Number.isInteger(n))) {
      ctx.addIssue({ code: "custom", message: `${label} must be ${int ? "a whole number" : "a number"} from 0 to ${max}.` });
      return z.NEVER;
    }
    const f = 10 ** places;
    return Math.round(n * f) / f;
  });

function refresh(projectId?: string) {
  if (projectId) { revalidatePath(`/projects/${projectId}/optimizer`); revalidatePath(`/projects/${projectId}`); revalidatePath("/v2/projects/[id]", "layout"); }
}

/* ------------------------------------------------------------------ stock */

const DIMS = ["thickness", "width", "length", "billing_thickness"] as const;
const DIM_LABEL: Record<(typeof DIMS)[number], string> = { thickness: "Thickness", width: "Width", length: "Length", billing_thickness: "Billing thickness" };

const stockInput = z.object({
  material: text(160).min(1, "Enter the material, spelled the same as on your cut list."),
  supplier: optText(120),
  product_url: optUrl,
  quantity_available: num("Quantity available", 100000, 0, true),
  pricing_method: z.enum(OFFERED_METHODS as [string, ...string[]]),
  unit_price: num("Price", 10_000_000, 4),
  package_qty: num("Pieces per package", 100000, 0, true),
  min_purchase: num("Minimum purchase", 100000, 0, true),
  shipping_cost: num("Shipping", 10_000_000, 2),
  tax_percent: num("Tax", 100, 3),
  discount_percent: num("Discount", 100, 3),
  owned: z.boolean().optional().default(false),
  condition: optText(200),
  location: optText(120),
  notes: optText(2000),
}).passthrough();

export async function saveStock(stockId: string | null, input: unknown): Promise<ActionResult<{ id: string }>> {
  if (stockId !== null && !id.safeParse(stockId).success) return fail("Unknown stock.");
  const p = stockInput.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const raw = input as Record<string, unknown>;
  const dims: Record<string, number | null> = {};
  for (const d of DIMS) {
    const mm = parseMm(raw[`${d}_mm`]);
    if (!mm.ok) return fail(`${DIM_LABEL[d]} (mm): ${mm.error}`);
    const inch = parseInch(raw[`${d}_in`]);
    if (!inch.ok) return fail(`${DIM_LABEL[d]} (in): ${inch.error}`);
    dims[`${d}_mm`] = mm.value;
    dims[`${d}_in`] = inch.value;
  }
  const v = p.data;
  if (dims.length_mm === null && dims.length_in === null) return fail("Enter the stock length in mm or in.");
  if (v.owned && v.quantity_available === null) return fail("Enter how many you own.");
  if (v.pricing_method === "package" && (v.package_qty === null || v.package_qty < 1)) return fail("Enter how many pieces come in a package.");
  if (v.min_purchase === 0) return fail("Minimum purchase must be at least 1, or leave it blank.");
  const row = {
    material: v.material, kind: "linear", supplier: v.supplier, product_url: v.product_url, quantity_available: v.quantity_available, pricing_method: v.pricing_method,
    unit_price: v.unit_price, package_qty: v.package_qty, min_purchase: v.min_purchase, shipping_cost: v.shipping_cost, tax_percent: v.tax_percent, discount_percent: v.discount_percent,
    owned: v.owned, condition: v.condition, location: v.location, notes: v.notes, ...dims,
  };
  const supabase = await createClient();
  const res = stockId
    ? await supabase.from("material_stock").update(row).eq("id", stockId).select("id")
    : await supabase.from("material_stock").insert(row).select("id");
  if (res.error) return fail(bad(res.error));
  if ((res.data ?? []).length !== 1) return fail(stockId ? "That stock no longer exists." : "The stock was not saved.");
  revalidatePath("/projects");
  return { ok: true, data: { id: (res.data![0] as { id: string }).id } };
}

export async function setStockActive(projectId: string, stockId: string, active: boolean): Promise<ActionResult> {
  if (!id.safeParse(stockId).success) return fail("Unknown stock.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("material_stock").update({ is_active: active }).eq("id", stockId).select("id,is_active");
  if (error) return fail(bad(error));
  if ((data ?? []).length !== 1 || (data![0] as { is_active: boolean }).is_active !== active) return fail("The change was not saved.");
  refresh(projectId);
  return { ok: true };
}

export async function deleteStock(projectId: string, stockId: string): Promise<ActionResult> {
  if (!id.safeParse(stockId).success) return fail("Unknown stock.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("material_stock").delete().eq("id", stockId).select("id");
  if (error) return fail(bad(error));
  if ((data ?? []).length !== 1) return fail("That stock no longer exists.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ settings */

const settingsInput = z.object({
  objective: z.enum(OFFERED_OBJECTIVES as [string, ...string[]]),
  kerf_mm: num("Saw kerf", 50, 3),
  end_trim_mm: num("End trim", 500, 3),
  min_offcut_mm: num("Minimum offcut length", 100000, 3),
  prefer_owned: z.boolean(),
});

// Settings are entered in mm (the unit the optimizer works in); the screen shows the inch value beside the field.
export async function saveSettings(projectId: string, input: unknown): Promise<ActionResult> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const s = settingsInput.safeParse(input);
  if (!s.success) return fail(first(s.error));
  const supabase = await createClient();
  const row = { project_id: projectId, objective: s.data.objective, kerf_mm: s.data.kerf_mm ?? 0, end_trim_mm: s.data.end_trim_mm ?? 0, min_offcut_mm: s.data.min_offcut_mm ?? 0, prefer_owned: s.data.prefer_owned };
  const { data, error } = await supabase.from("cut_optimizer_settings").upsert(row, { onConflict: "project_id" }).select("id");
  if (error) return fail(bad(error));
  if ((data ?? []).length !== 1) return fail("The settings were not saved.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ runs */

const MAX_BYTES = 2_500_000;

// The server rebuilds the inputs from the database and checks the plan against them before anything is stored.
export async function saveRun(projectId: string, input: { name: string; plan: Plan }): Promise<ActionResult<{ id: string }>> {
  if (!id.safeParse(projectId).success) return fail("Unknown project.");
  const name = z.string().trim().min(1, "Give the plan a name.").max(120).safeParse(input?.name);
  if (!name.success) return fail(first(name.error));
  const supabase = await createClient();
  const loaded = await loadProblem(supabase, projectId);
  if (!loaded.ok) return fail(loaded.error);
  const problem: Problem = { ...loaded.problem, stock: loaded.problem.stock.filter((s) => s.active) };
  const plan = input.plan;
  if (!plan || !Array.isArray(plan.bins) || !Array.isArray(plan.lines)) return fail("That plan could not be read.");
  const problems = validatePlan(problem, plan);
  if (problems.length) return fail(`The plan did not pass its checks and was not saved: ${problems[0]}`);
  const result = JSON.stringify(plan);
  const snapshot = JSON.stringify(problem);
  if (result.length > MAX_BYTES || snapshot.length > MAX_BYTES) return fail("This plan is too large to save.");
  const { data, error } = await supabase
    .from("cut_optimizer_runs")
    .insert({ project_id: projectId, name: name.data, mode: "linear", objective: plan.objective, settings: problem.settings, input_snapshot: problem, input_hash: inputHash(problem), result: plan, proof: plan.proof })
    .select("id");
  if (error) return fail(bad(error));
  if ((data ?? []).length !== 1) return fail("The plan was not saved.");
  refresh(projectId);
  return { ok: true, data: { id: (data![0] as { id: string }).id } };
}

export async function deleteRun(projectId: string, runId: string): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(runId).success) return fail("Unknown plan.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("cut_optimizer_runs").delete().eq("id", runId).eq("project_id", projectId).select("id");
  if (error) return fail(bad(error));
  if ((data ?? []).length !== 1) return fail("That plan no longer exists.");
  refresh(projectId);
  return { ok: true };
}

// Approving makes this plan the one to build from: it becomes the purchasing list and the cutting steps. An older approved
// plan is kept, marked superseded. A plan made from outdated inputs cannot be approved.
export async function approveRun(projectId: string, runId: string): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(runId).success) return fail("Unknown plan.");
  const supabase = await createClient();
  const run = await supabase.from("cut_optimizer_runs").select("id,status,input_hash,result").eq("id", runId).eq("project_id", projectId).maybeSingle();
  if (run.error) return fail(bad(run.error));
  if (!run.data) return fail("That plan no longer exists.");
  if (run.data.status === "approved") return { ok: true };
  const loaded = await loadProblem(supabase, projectId);
  if (!loaded.ok) return fail(loaded.error);
  const problem: Problem = { ...loaded.problem, stock: loaded.problem.stock.filter((s) => s.active) };
  if (inputHash(problem) !== run.data.input_hash) return fail("The cut list, stock, prices or settings have changed since this plan was made. Run the optimizer again, then approve the new plan.");
  const plan = run.data.result as Plan;
  const problems = validatePlan(problem, plan);
  if (problems.length) return fail(`This plan no longer passes its checks: ${problems[0]}`);
  if (plan.unassigned.length) return fail("Some parts are not placed on any stock. Fix those first, then approve.");

  const old = await supabase.from("cut_optimizer_runs").select("id").eq("project_id", projectId).eq("status", "approved");
  if (old.error) return fail(bad(old.error));
  const oldIds = (old.data ?? []).map((r) => r.id as string);
  const restore = async () => { if (oldIds.length) await supabase.from("cut_optimizer_runs").update({ status: "approved" }).in("id", oldIds); };
  if (oldIds.length) {
    const sup = await supabase.from("cut_optimizer_runs").update({ status: "superseded" }).in("id", oldIds).select("id");
    if (sup.error || (sup.data ?? []).length !== oldIds.length) { await restore(); return fail(sup.error ? bad(sup.error) : "The earlier approved plan could not be replaced."); }
  }
  const ok = await supabase.from("cut_optimizer_runs").update({ status: "approved", approved_at: new Date().toISOString() }).eq("id", runId).select("id,status");
  if (ok.error || (ok.data ?? []).length !== 1) { await restore(); return fail(ok.error ? bad(ok.error) : "The plan was not approved."); }

  const rows = plan.lines.map((l, i) => ({
    project_id: projectId, run_id: runId, stock_id: l.stockId, material: l.material, supplier: l.supplier, product_url: l.url, stock_label: l.label,
    qty_needed: l.used, qty_purchase: l.purchase, pricing_method: l.method, owned: l.owned,
    est_material: l.material$, est_discount: l.discount$, est_shipping: l.shipping$, est_tax: l.tax$, est_total: l.total$,
    status: l.owned ? "owned" : "needed", sort_order: i,
  }));
  if (rows.length) {
    const ins = await supabase.from("cut_purchases").insert(rows).select("id");
    if (ins.error || (ins.data ?? []).length !== rows.length) {
      await supabase.from("cut_optimizer_runs").update({ status: "draft", approved_at: null }).eq("id", runId);
      await restore();
      return fail(ins.error ? bad(ins.error) : "The purchasing list was not saved, so the plan was not approved.");
    }
  }
  refresh(projectId);
  return { ok: true };
}

const stepKey = z.string().regex(/^[A-Za-z0-9:_.-]{1,80}$/, "Unknown step.");

// Cutting steps ticked off on an approved plan are stored on the run, so they survive reloads and show on every device.
export async function setCutStep(projectId: string, runId: string, key: string, done: boolean): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(runId).success) return fail("Unknown plan.");
  const k = stepKey.safeParse(key);
  if (!k.success) return fail(first(k.error));
  const supabase = await createClient();
  const cur = await supabase.from("cut_optimizer_runs").select("progress").eq("id", runId).eq("project_id", projectId).maybeSingle();
  if (cur.error) return fail(bad(cur.error));
  if (!cur.data) return fail("That plan no longer exists.");
  const progress = { ...(cur.data.progress as Record<string, boolean>) };
  if (done) progress[k.data] = true; else delete progress[k.data];
  const { data, error } = await supabase.from("cut_optimizer_runs").update({ progress }).eq("id", runId).eq("project_id", projectId).select("progress");
  if (error) return fail(bad(error));
  if ((data ?? []).length !== 1 || Boolean((data![0] as { progress: Record<string, boolean> }).progress[k.data]) !== done) return fail("The change was not saved.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ purchasing list */

const purchaseInput = z.object({
  status: z.enum(["needed", "owned", "ordered", "received", "cancelled"]),
  actual_total: num("Actual cost", 10_000_000, 2),
  actual_note: optText(500),
});

// Only the status and the actual cost change. The estimate stays exactly as planned.
export async function updatePurchase(projectId: string, purchaseId: string, input: unknown): Promise<ActionResult> {
  if (!id.safeParse(projectId).success || !id.safeParse(purchaseId).success) return fail("Unknown item.");
  const p = purchaseInput.safeParse(input);
  if (!p.success) return fail(first(p.error));
  const supabase = await createClient();
  const { data, error } = await supabase.from("cut_purchases").update(p.data).eq("id", purchaseId).eq("project_id", projectId).select("id,status");
  if (error) return fail(bad(error));
  if ((data ?? []).length !== 1 || (data![0] as { status: string }).status !== p.data.status) return fail("The change was not saved.");
  refresh(projectId);
  return { ok: true };
}
