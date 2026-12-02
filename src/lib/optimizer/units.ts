import { MM_PER_IN, type PartIn, type Pricing, type StockIn } from "./types";

// mm and in are separate typed values. The optimizer reads the mm value if there is one, otherwise the inch value
// (converted with the exact 25.4), and says when both are typed and disagree.
export const toMm = (mm: number | string | null | undefined, inch: number | string | null | undefined): number | null => {
  if (mm !== null && mm !== undefined && mm !== "" && !Number.isNaN(Number(mm))) return Number(mm);
  if (inch !== null && inch !== undefined && inch !== "" && !Number.isNaN(Number(inch))) return Math.round(Number(inch) * MM_PER_IN * 1000) / 1000;
  return null;
};
export const disagree = (mm: number | string | null | undefined, inch: number | string | null | undefined, tolMm = 0.5) =>
  mm !== null && mm !== undefined && mm !== "" && inch !== null && inch !== undefined && inch !== "" && Math.abs(Number(mm) - Number(inch) * MM_PER_IN) > tolMm;

export const inOf = (mm: number) => mm / MM_PER_IN;
const trim = (n: number, d: number) => String(parseFloat(n.toFixed(d)));
export const fmtMmV = (mm: number) => `${trim(mm, 1)} mm`;
export const fmtInV = (mm: number) => `${trim(inOf(mm), 3)} in`;
export const both = (mm: number) => `${fmtMmV(mm)} (${fmtInV(mm)})`;

type DimRow = { label: string; mm: number | string | null; inch: number | string | null };
export type CutRowIn = { id: string; name: string; material: string | null; quantity: number; cut_item_dimensions: DimRow[] | null };

export function partsFromRows(rows: CutRowIn[]): PartIn[] {
  return rows.map((r) => {
    const dims = r.cut_item_dimensions ?? [];
    const get = (...labels: string[]) => dims.find((d) => labels.includes(d.label.trim().toLowerCase()) && (d.mm !== null || d.inch !== null));
    const len = get("length", "len", "l");
    const wid = get("width", "w", "diameter");
    const thk = get("thickness", "thk", "t", "height");
    const notes: string[] = [];
    for (const [d, nm] of [[len, "length"], [wid, "width"], [thk, "thickness"]] as const) if (d && disagree(d.mm, d.inch)) notes.push(`The mm and inch values for ${nm} do not match. The mm value is used.`);
    const lengthMm = len ? toMm(len.mm, len.inch) : null;
    if (lengthMm === null) notes.push("No length entered.");
    return { id: r.id, name: r.name, material: (r.material ?? "").trim(), qty: r.quantity, lengthMm, widthMm: wid ? toMm(wid.mm, wid.inch) : null, thicknessMm: thk ? toMm(thk.mm, thk.inch) : null, notes };
  });
}

export type StockRow = {
  id: string; material: string; kind: string; supplier: string | null; product_url: string | null;
  thickness_mm: number | string | null; thickness_in: number | string | null; width_mm: number | string | null; width_in: number | string | null; length_mm: number | string | null; length_in: number | string | null;
  quantity_available: number | null; pricing_method: string; unit_price: number | string | null; package_qty: number | null; min_purchase: number | null;
  shipping_cost: number | string | null; tax_percent: number | string | null; discount_percent: number | string | null;
  billing_thickness_mm: number | string | null; billing_thickness_in: number | string | null; owned: boolean; is_active: boolean;
};
const n = (v: number | string | null) => (v === null || v === "" ? null : Number(v));
export function stockFromRow(r: StockRow): StockIn {
  const pricing: Pricing = {
    method: r.pricing_method as Pricing["method"], unitPrice: n(r.unit_price), packageQty: r.package_qty, minPurchase: r.min_purchase,
    shipping: n(r.shipping_cost), taxPct: n(r.tax_percent), discountPct: n(r.discount_percent), billingThicknessMm: toMm(r.billing_thickness_mm, r.billing_thickness_in),
  };
  return {
    id: r.id, material: r.material, supplier: r.supplier, url: r.product_url, kind: r.kind as StockIn["kind"],
    thicknessMm: toMm(r.thickness_mm, r.thickness_in), widthMm: toMm(r.width_mm, r.width_in), lengthMm: toMm(r.length_mm, r.length_in),
    typedIn: { thickness: n(r.thickness_in), width: n(r.width_in), length: n(r.length_in) },
    available: r.quantity_available, owned: r.owned, active: r.is_active, pricing,
  };
}

export const matKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
// Written as typed: the mm value and the inch value you entered. Where only one was entered, the other is its exact conversion.
export const stockLabel = (s: Pick<StockIn, "thicknessMm" | "widthMm" | "lengthMm"> & { typedIn?: StockIn["typedIn"] }) => {
  const rows: [number | null, number | null | undefined][] = [[s.thicknessMm, s.typedIn?.thickness], [s.widthMm, s.typedIn?.width], [s.lengthMm, s.typedIn?.length]];
  const shown = rows.filter((r): r is [number, number | null | undefined] => r[0] !== null);
  if (!shown.length) return "size not entered";
  const mm = shown.map(([m]) => trim(m, 1)).join(" × ");
  const inch = shown.map(([m, t]) => trim(t ?? inOf(m), 3)).join(" × ");
  return `${mm} mm (${inch} in)`;
};
