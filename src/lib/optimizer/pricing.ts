import { MM_PER_IN, type StockIn } from "./types";

export const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const FT = 12 * MM_PER_IN;   // 304.8 mm

// What one stock piece costs, when the price and the sizes it needs are all known. Returns null otherwise: no guessing.
export function pieceCost(s: StockIn): number | null {
  const p = s.pricing;
  if (p.unitPrice === null) return null;
  const L = s.lengthMm, W = s.widthMm, T = p.billingThicknessMm ?? s.thicknessMm;
  switch (p.method) {
    case "piece": case "sheet": case "lot": return p.unitPrice;
    case "package": return p.packageQty ? p.unitPrice / p.packageQty : null;
    case "board_foot": return L && W && T ? p.unitPrice * ((T / MM_PER_IN) * (W / MM_PER_IN) * (L / MM_PER_IN)) / 144 : null;
    case "linear_foot": return L ? p.unitPrice * (L / FT) : null;
    case "linear_inch": return L ? p.unitPrice * (L / MM_PER_IN) : null;
    case "square_foot": return L && W ? p.unitPrice * (L / FT) * (W / FT) : null;
    case "cubic_meter": return L && W && T ? p.unitPrice * (L * W * T) / 1e9 : null;
  }
}

// Equivalent prices, shown only when the sizes needed are known.
export function equivalents(s: StockIn) {
  const pc = pieceCost(s);
  const L = s.lengthMm, W = s.widthMm, T = s.pricing.billingThicknessMm ?? s.thicknessMm;
  return {
    perPiece: pc,
    perLinearFoot: pc !== null && L ? pc / (L / FT) : null,
    perLinearInch: pc !== null && L ? pc / (L / MM_PER_IN) : null,
    perSquareFoot: pc !== null && L && W ? pc / ((L / FT) * (W / FT)) : null,
    perBoardFoot: pc !== null && L && W && T ? pc / (((T / MM_PER_IN) * (W / MM_PER_IN) * (L / MM_PER_IN)) / 144) : null,
  };
}

// How many pieces to buy for `needed` pieces: the minimum purchase, then whole packages.
export function purchaseQty(s: StockIn, needed: number): number {
  if (needed <= 0) return 0;
  let q = Math.max(needed, s.pricing.minPurchase ?? 0);
  if (s.pricing.method === "package" && s.pricing.packageQty) q = Math.ceil(q / s.pricing.packageQty) * s.pricing.packageQty;
  return q;
}

export type Priced = {
  purchase: number; spare: number; material: number | null; discount: number | null; shipping: number | null; tax: number | null; total: number | null;
  value: number | null; provisional: boolean;
};

// Cash for a line of stock. Owned stock costs no cash; its value is shown separately. Tax applies to material after discount, not to shipping.
export function priceLine(s: StockIn, used: number, owned: boolean): Priced {
  const pc = pieceCost(s);
  if (owned) {
    const value = pc === null ? null : cents(pc * used);
    return { purchase: 0, spare: 0, material: 0, discount: 0, shipping: 0, tax: 0, total: 0, value, provisional: value === null };
  }
  const purchase = purchaseQty(s, used);
  const spare = purchase - used;
  const p = s.pricing;
  let base: number | null = null;
  if (p.unitPrice !== null) {
    if (p.method === "package") base = p.packageQty ? (purchase / p.packageQty) * p.unitPrice : null;
    else base = pc === null ? null : pc * purchase;
  }
  if (base === null) return { purchase, spare, material: null, discount: null, shipping: null, tax: null, total: null, value: null, provisional: true };
  const material = cents(base);
  const discount = cents(material * ((p.discountPct ?? 0) / 100));
  const shipping = purchase > 0 ? cents(p.shipping ?? 0) : 0;
  const tax = cents((material - discount) * ((p.taxPct ?? 0) / 100));
  return { purchase, spare, material, discount, shipping, tax, total: cents(material - discount + shipping + tax), value: null, provisional: false };
}
