"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { INVENTORY_SETUP, ITEM_CATEGORIES, splitKey } from "@/lib/inventory";
import type { ActionResult } from "@/lib/result";
import { loadMovements } from "@/lib/server/inventory-data";
import { isMissing } from "@/lib/server/optimizer-data";
import { createClient } from "@/lib/supabase/server";

const uuid = z.string().uuid("Unknown item.");
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";
type Pg = { code?: string; message?: string } | null;
const pgFail = (e: NonNullable<Pg>) => fail(isMissing(e) || e.code === "PGRST202" || e.code === "42883" ? INVENTORY_SETUP : e.message ?? "The change was not saved.");
const refresh = (projectId?: string) => { revalidatePath("/inventory"); if (projectId) revalidatePath(`/projects/${projectId}`, "layout"); };
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).optional().transform((v) => (v ? v : null));

// A plain number, blank = not entered. Up to 3 decimals.
const qty = (label: string, { min = 0, required = false }: { min?: number; required?: boolean } = {}) =>
  z.union([z.string(), z.number()]).optional().transform((v, ctx) => {
    const s = String(v ?? "").trim().replace(/,/g, "");
    if (s === "") { if (required) ctx.addIssue({ code: "custom", message: `Enter ${label.toLowerCase()}.` }); return required ? z.NEVER : null; }
    const n = Number(s);
    if (!Number.isFinite(n) || n < min || n > 100_000_000) { ctx.addIssue({ code: "custom", message: `${label} must be a number from ${min} to 100000000.` }); return z.NEVER; }
    return Math.round(n * 1000) / 1000;
  });

const itemInput = z.object({
  category: z.enum(ITEM_CATEGORIES.map((c) => c.key) as [string, ...string[]], { message: "Pick a category." }),
  name: text(160).min(1, "Give the item a name."),
  details: optText(300),
  unit: text(20).min(1, "Enter a unit, for example pcs, ml or spool."),
  quantity: qty("Starting amount"),
  low_at: qty("Low-stock level"),
  location: optText(120),
  supplier: optText(120),
  product_url: z.string().trim().max(2000).optional().transform((v) => (v ? v : null)).refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "Links must start with http:// or https://"),
  notes: optText(2000),
});

export async function saveItem(itemId: string | null, input: unknown): Promise<ActionResult<{ id: string }>> {
  const p = itemInput.safeParse(input);
  if (!p.success) return fail(first(p.error));
  if (itemId !== null && !uuid.safeParse(itemId).success) return fail("Unknown item.");
  const supabase = await createClient();
  const { quantity, ...row } = p.data;
  if (itemId) {
    const r = await supabase.from("inventory_items").update(row).eq("id", itemId).select("id");
    if (r.error) return pgFail(r.error);
    if ((r.data ?? []).length !== 1) return fail("That item no longer exists.");
    refresh();
    return { ok: true, data: { id: itemId } };
  }
  const ins = await supabase.from("inventory_items").insert(row).select("id");
  if (ins.error) return pgFail(ins.error);
  const newId = ins.data?.[0]?.id as string | undefined;
  if (!newId) return fail("The item was not saved.");
  if (quantity && quantity > 0) {
    const a = await supabase.rpc("inventory_adjust", { p_item: newId, p_stock: null, p_delta: quantity, p_reason: "start", p_note: null });
    if (a.error) return pgFail(a.error);
  }
  refresh();
  return { ok: true, data: { id: newId } };
}

const adjustInput = z.object({ key: z.string(), amount: qty("Amount", { min: 0, required: true }), note: optText(500) });

// mode "use" takes away, "add" puts more on the shelf, "count" sets the number you counted.
export async function adjustStock(key: string, mode: "use" | "add" | "count", amount: string | number, note?: string): Promise<ActionResult<{ quantityAfter: number }>> {
  const p = adjustInput.safeParse({ key, amount, note });
  if (!p.success) return fail(first(p.error));
  const ref = splitKey(p.data.key);
  if (!ref) return fail("Unknown item.");
  const n = p.data.amount as number;
  if (mode !== "count" && n <= 0) return fail("Enter an amount greater than zero.");
  const supabase = await createClient();
  let delta = mode === "use" ? -n : n;
  if (mode === "count") {
    const cur = ref.item
      ? await supabase.from("inventory_items").select("quantity").eq("id", ref.item).maybeSingle()
      : await supabase.from("material_stock").select("quantity_available").eq("id", ref.stock as string).maybeSingle();
    if (cur.error) return pgFail(cur.error);
    if (!cur.data) return fail("That item no longer exists.");
    const have = Number((cur.data as { quantity?: number; quantity_available?: number }).quantity ?? (cur.data as { quantity_available?: number }).quantity_available ?? 0);
    delta = Math.round((n - have) * 1000) / 1000;
    if (delta === 0) return { ok: true, data: { quantityAfter: have } };
  }
  const r = await supabase.rpc("inventory_adjust", { p_item: ref.item, p_stock: ref.stock, p_delta: delta, p_reason: mode, p_note: p.data.note });
  if (r.error) return pgFail(r.error);
  refresh();
  const row = (r.data as { o_quantity_after: number }[] | null)?.[0];
  return { ok: true, data: { quantityAfter: Number(row?.o_quantity_after ?? 0) } };
}

export async function setItemArchived(itemId: string, archived: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(itemId).success) return fail("Unknown item.");
  const supabase = await createClient();
  const r = await supabase.from("inventory_items").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", itemId).select("id");
  if (r.error) return pgFail(r.error);
  if ((r.data ?? []).length !== 1) return fail("That item no longer exists.");
  refresh();
  return { ok: true };
}

// Only an archived item can be deleted. Its history and step links go with it.
export async function deleteItem(itemId: string): Promise<ActionResult> {
  if (!uuid.safeParse(itemId).success) return fail("Unknown item.");
  const supabase = await createClient();
  const r = await supabase.from("inventory_items").delete().eq("id", itemId).not("archived_at", "is", null).select("id");
  if (r.error) return pgFail(r.error);
  if ((r.data ?? []).length !== 1) return fail("Archive the item first. Only an archived item can be deleted.");
  refresh();
  return { ok: true };
}

export async function getHistory(key: string) {
  if (!splitKey(key)) return [];
  return loadMovements(await createClient(), key);
}

/* ------------------------------------------------------------------ a build step uses inventory */

export async function setStepItem(projectId: string, stepId: string, key: string, quantity: string | number): Promise<ActionResult> {
  const ref = splitKey(key);
  const q = qty("Quantity", { min: 0, required: true }).safeParse(quantity);
  if (!ref || !uuid.safeParse(projectId).success || !uuid.safeParse(stepId).success) return fail("Unknown item.");
  if (!q.success) return fail(first(q.error));
  const n = q.data as number;
  if (n <= 0) return fail("Enter a quantity greater than zero.");
  if (ref.stock && !Number.isInteger(n)) return fail("Wood is counted in whole pieces.");
  const supabase = await createClient();
  const find = supabase.from("step_inventory").select("id").eq("step_id", stepId);
  const have = await (ref.item ? find.eq("item_id", ref.item) : find.eq("stock_id", ref.stock as string)).maybeSingle();
  if (have.error) return pgFail(have.error);
  const w = have.data
    ? await supabase.from("step_inventory").update({ quantity: n }).eq("id", have.data.id).select("id")
    : await supabase.from("step_inventory").insert({ project_id: projectId, step_id: stepId, item_id: ref.item, stock_id: ref.stock, quantity: n }).select("id");
  if (w.error) return pgFail(w.error);
  if ((w.data ?? []).length !== 1) return fail("The change was not saved.");
  refresh(projectId);
  return { ok: true };
}

export async function removeStepItem(projectId: string, linkId: string): Promise<ActionResult> {
  if (!uuid.safeParse(linkId).success || !uuid.safeParse(projectId).success) return fail("Unknown item.");
  const supabase = await createClient();
  const r = await supabase.from("step_inventory").delete().eq("id", linkId).select("id");
  if (r.error) return pgFail(r.error);
  refresh(projectId);
  return { ok: true };
}
