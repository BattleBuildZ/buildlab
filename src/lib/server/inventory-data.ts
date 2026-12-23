import { type CategoryKey, type InvChoice, type InvLink, type InvMove, type InvRow, type InvStepData, itemKey, woodKey } from "@/lib/inventory";
import { stockFromRow, stockLabel, type StockRow } from "@/lib/optimizer/units";
import { isMissing, STOCK_COLUMNS } from "@/lib/server/optimizer-data";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;
const ITEM_COLS = "id,category,name,details,unit,quantity,low_at,location,supplier,product_url,notes,archived_at";
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export type InventoryData =
  | { missing: true }
  | { missing: false; rows: InvRow[]; optimizerProject: string | null };

// Wood comes from the cut optimizer's stock (only what you own). Shop items come from inventory_items.
async function loadWood(supabase: Db): Promise<{ rows: InvRow[]; error: boolean }> {
  const w = await supabase.from("material_stock").select(STOCK_COLUMNS).eq("owned", true).eq("is_active", true).order("material");
  if (w.error) return { rows: [], error: true };
  return {
    error: false,
    rows: (w.data as unknown as (StockRow & { supplier: string | null; location: string | null; notes: string | null; product_url: string | null })[]).map((r) => {
      const s = stockFromRow(r);
      return { key: woodKey(r.id), source: "wood" as const, id: r.id, category: "wood" as CategoryKey, name: r.material, details: `${r.kind === "sheet" ? "Sheet" : r.kind === "hardwood" ? "Hardwood" : "Board"} · ${stockLabel(s)}`, unit: "pcs", quantity: r.quantity_available, lowAt: null, location: r.location, supplier: r.supplier, url: r.product_url, notes: r.notes, archived: false };
    }),
  };
}

export async function loadInventory(supabase: Db): Promise<InventoryData> {
  const it = await supabase.from("inventory_items").select(ITEM_COLS).order("name");
  if (it.error) { if (isMissing(it.error)) return { missing: true }; throw new Error(it.error.message); }
  const [wood, pj] = await Promise.all([
    loadWood(supabase),
    supabase.from("projects").select("id").is("deleted_at", null).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const items: InvRow[] = (it.data ?? []).map((r) => ({
    key: itemKey(r.id), source: "item", id: r.id, category: r.category as CategoryKey, name: r.name, details: r.details, unit: r.unit, quantity: num(r.quantity), lowAt: num(r.low_at),
    location: r.location, supplier: r.supplier, url: r.product_url, notes: r.notes, archived: !!r.archived_at,
  }));
  return { missing: false, rows: [...wood.rows, ...items], optimizerProject: pj.data?.id ?? null };
}

export async function loadMovements(supabase: Db, key: string, limit = 25): Promise<InvMove[]> {
  const isItem = key.startsWith("i:"); const id = key.slice(2);
  const q = supabase.from("inventory_movements").select("id,delta,quantity_after,reason,note,created_at,project_id,step_id,projects(name),build_steps(title)").order("created_at", { ascending: false }).limit(limit);
  const r = await (isItem ? q.eq("item_id", id) : q.eq("stock_id", id));
  if (r.error) return [];
  return (r.data ?? []).map((m) => {
    const x = m as unknown as { id: string; delta: number; quantity_after: number; reason: string; note: string | null; created_at: string; projects: { name: string } | null; build_steps: { title: string } | null };
    return { id: x.id, delta: Number(x.delta), after: Number(x.quantity_after), reason: x.reason, note: x.note, at: x.created_at, project: x.projects?.name ?? null, step: x.build_steps?.title ?? null };
  });
}

// What the step editor and Workshop Mode need: what each step uses, and what can be picked. null when inventory is not set up yet.
export async function loadStepInventory(supabase: Db, projectId: string): Promise<InvStepData | null> {
  const [li, it, wood] = await Promise.all([
    supabase.from("step_inventory").select("id,step_id,item_id,stock_id,quantity").eq("project_id", projectId),
    supabase.from("inventory_items").select("id,category,name,unit,quantity").is("archived_at", null).order("name"),
    loadWood(supabase),
  ]);
  if (li.error || it.error) return null;
  const choices: InvChoice[] = [
    ...wood.rows.map((r) => ({ key: r.key, name: `${r.name} (${r.details ?? ""})`, unit: "pcs", category: "wood" as CategoryKey, onHand: r.quantity })),
    ...(it.data ?? []).map((r) => ({ key: itemKey(r.id), name: r.name, unit: r.unit, category: r.category as CategoryKey, onHand: num(r.quantity) })),
  ];
  const byKey = new Map(choices.map((c) => [c.key, c]));
  const links: Record<string, InvLink[]> = {};
  for (const l of li.data ?? []) {
    const key = l.item_id ? itemKey(l.item_id) : woodKey(l.stock_id as string);
    const c = byKey.get(key);
    (links[l.step_id] ??= []).push({ id: l.id, key, name: c?.name ?? "Item no longer available", unit: c?.unit ?? "", quantity: Number(l.quantity), onHand: c?.onHand ?? null, category: c?.category ?? "other" });
  }
  return { links, choices };
}
