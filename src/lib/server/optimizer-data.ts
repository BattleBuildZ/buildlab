// Reads for the cut list optimizer, shared by the page, the saving actions and the purchasing CSV. Not a "use server" module.
import { DEFAULT_SETTINGS, type Problem, type Settings } from "@/lib/optimizer/types";
import { partsFromRows, stockFromRow, type StockRow } from "@/lib/optimizer/units";
import type { Supa } from "./assets";
import { loadCutSheet } from "./print-data";

export const SETUP = "The cut list optimizer is not set up yet. Run migration 0009 in the Supabase SQL editor, then reload.";
export const isMissing = (e: { code?: string; message?: string } | null | undefined) =>
  Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703" || /Could not find the|does not exist/i.test(e.message ?? "")));

export const STOCK_COLUMNS =
  "id,material,kind,supplier,product_url,thickness_mm,thickness_in,width_mm,width_in,length_mm,length_in,quantity_available,pricing_method,unit_price,package_qty,min_purchase,shipping_cost,tax_percent,discount_percent,billing_thickness_mm,billing_thickness_in,owned,condition,location,notes,is_active,created_at";

export type StockFull = StockRow & { condition: string | null; location: string | null; notes: string | null; created_at: string };
export type RunRow = { id: string; name: string; objective: string; input_hash: string; proof: string; status: "draft" | "approved" | "superseded"; progress: Record<string, boolean>; approved_at: string | null; created_at: string };

export async function loadSettings(supabase: Supa, projectId: string): Promise<{ ok: true; settings: Settings } | { ok: false; error: string }> {
  const { data, error } = await supabase.from("cut_optimizer_settings").select("objective,kerf_mm,end_trim_mm,min_offcut_mm,prefer_owned").eq("project_id", projectId).maybeSingle();
  if (error) return { ok: false, error: isMissing(error) ? SETUP : error.message };
  if (!data) return { ok: true, settings: DEFAULT_SETTINGS };
  return { ok: true, settings: { objective: data.objective as Settings["objective"], kerfMm: Number(data.kerf_mm), endTrimMm: Number(data.end_trim_mm), minOffcutMm: Number(data.min_offcut_mm), preferOwned: Boolean(data.prefer_owned) } };
}

export async function loadStock(supabase: Supa): Promise<{ ok: true; rows: StockFull[] } | { ok: false; error: string }> {
  const { data, error } = await supabase.from("material_stock").select(STOCK_COLUMNS).order("material").order("created_at");
  if (error) return { ok: false, error: isMissing(error) ? SETUP : error.message };
  return { ok: true, rows: (data ?? []) as unknown as StockFull[] };
}

export async function loadProblem(supabase: Supa, projectId: string) {
  const [cut, set, stock] = await Promise.all([loadCutSheet(supabase, projectId), loadSettings(supabase, projectId), loadStock(supabase)]);
  if (!cut.ok) return { ok: false as const, error: cut.error };
  if (!set.ok) return { ok: false as const, error: set.error };
  if (!stock.ok) return { ok: false as const, error: stock.error };
  const parts = partsFromRows(cut.rows.map((r) => ({ id: r.id, name: r.name, material: r.material, quantity: r.quantity, cut_item_dimensions: r.dims.map((d) => ({ label: d.label, mm: d.mm, inch: d.inch })) })));
  const problem: Problem = { parts, stock: stock.rows.map(stockFromRow), settings: set.settings };
  return { ok: true as const, problem, stockRows: stock.rows };
}
