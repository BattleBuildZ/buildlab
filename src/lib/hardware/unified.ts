import { partLine, requiredQty, type PartCalc } from "@/lib/modules/budget";

// One hardware list per project, read from two tables that already exist: the project's Hardware & Fasteners lines (hardware_items)
// and the Smart Workbench master parts (bom_parts, with their per-module allocations). Nothing is copied or moved. This file only
// decides which lines are probably the same thing and how the money is added up, so a duplicate is never paid for twice.

export type HwLine = { id: string; name: string; required: number | null; acquired: number | null; unitPrice: number | null; productUrl: string | null; componentId?: string | null };
export type PartLineIn = PartCalc & { name: string; productUrl: string | null; inventoryComponentId?: string | null };

export type DupWhy = "same product link" | "same inventory part" | "same name" | "similar name";
export type Dup = { partId: string; why: DupWhy; strong: boolean };

export const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const normUrl = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\/+$/, "");

// For each project hardware line, the Smart Workbench part it may duplicate. "Strong" matches (same link, same inventory part, same name)
// are treated as the same item for the money; "similar name" is only flagged for review. Nothing is merged or deleted.
export function findDuplicates(lines: HwLine[], parts: PartLineIn[]): Map<string, Dup> {
  const out = new Map<string, Dup>();
  const live = parts.filter((p) => !p.archived);
  for (const h of lines) {
    let best: Dup | null = null;
    for (const p of live) {
      let d: Dup | null = null;
      if (normUrl(h.productUrl) && normUrl(h.productUrl) === normUrl(p.productUrl)) d = { partId: p.id, why: "same product link", strong: true };
      else if (h.componentId && h.componentId === p.inventoryComponentId) d = { partId: p.id, why: "same inventory part", strong: true };
      else if (normName(h.name) && normName(h.name) === normName(p.name)) d = { partId: p.id, why: "same name", strong: true };
      else {
        const a = normName(h.name), b = normName(p.name);
        if ((a.length >= 5 && b.includes(a)) || (b.length >= 5 && a.includes(b))) d = { partId: p.id, why: "similar name", strong: false };
      }
      if (d && (!best || (d.strong && !best.strong))) best = d;
    }
    if (best) out.set(h.id, best);
  }
  return out;
}

const cents = (n: number) => Math.round(n * 100) / 100;

export type HardwareTotals = { cashNeeded: number; totalCost: number; unpriced: string[]; notCounted: string[]; toReview: number };
// Money for the whole list. A project hardware line that strongly matches a Smart Workbench part is left out (the part is counted),
// and is named in notCounted. Parts on hold cost nothing to buy yet; archived parts are left out, as in the master list.
export function hardwareTotals(lines: HwLine[], parts: PartLineIn[]): HardwareTotals {
  const dups = findDuplicates(lines, parts);
  let cash = 0, total = 0;
  const unpriced: string[] = [], notCounted: string[] = [];
  let toReview = 0;
  for (const h of lines) {
    const d = dups.get(h.id);
    if (d?.strong) { notCounted.push(h.name); continue; }
    if (d) toReview++;
    const req = h.required ?? 0, have = h.acquired ?? 0, need = Math.max(0, req - have);
    if (h.unitPrice === null) { if (need > 0) unpriced.push(h.name); continue; }
    total += req * h.unitPrice;
    cash += need * h.unitPrice;
  }
  for (const p of parts) {
    if (p.archived) continue;
    const l = partLine(p);
    if (p.unitPrice === null) { if (l.toBuy > 0) unpriced.push(p.name); continue; }
    total += l.lineCost ?? 0;
    cash += l.cashNeeded ?? 0;
  }
  return { cashNeeded: cents(cash), totalCost: cents(total), unpriced, notCounted, toReview };
}

// The same list as lines for the Purchasing cash summary: one line per item still counted, a duplicate line left out, a part on hold
// treated as already covered (nothing to buy yet), an archived part left out.
export type PurchaseHw = { id: string; name: string; required: number; acquired: number; unitPrice: number | null };
export function purchaseLines(lines: HwLine[], parts: PartLineIn[]): PurchaseHw[] {
  const dups = findDuplicates(lines, parts);
  return [
    ...lines.filter((h) => !dups.get(h.id)?.strong).map((h) => ({ id: h.id, name: h.name, required: h.required ?? 0, acquired: h.acquired ?? 0, unitPrice: h.unitPrice })),
    ...parts.filter((p) => !p.archived).map((p) => { const req = requiredQty(p); return { id: p.id, name: p.name, required: req, acquired: p.hold ? req : Math.max(0, p.owned), unitPrice: p.unitPrice }; }),
  ];
}
