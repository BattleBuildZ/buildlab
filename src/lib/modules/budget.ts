import type { Sharing } from "./types";

// The master hardware list counts a shared part once and a per-module part once for every module that needs it.
// archived: replaced by a newer plan, left out of every total. hold: "do not order yet", counted in the cost but not in the cash still needed.
export type PartCalc = { id: string; sharing: Sharing; unitPrice: number | null; owned: number; allocations: { moduleId: string; qty: number }[]; archived?: boolean; hold?: boolean; packSize?: number | null };

export const requiredQty = (p: Pick<PartCalc, "sharing" | "allocations">): number => {
  const q = p.allocations.map((a) => (Number.isFinite(a.qty) && a.qty > 0 ? a.qty : 0));
  if (q.length === 0) return 0;
  return p.sharing === "shared" ? Math.max(...q) : q.reduce((s, n) => s + n, 0);
};
export const toBuy = (p: PartCalc): number => Math.max(0, requiredQty(p) - Math.max(0, p.owned));
// Whole packs still to buy for a part sold in packs. Null when the pack size is not known. The price stays "each": nothing is guessed about pack prices.
export const packsToBuy = (p: Pick<PartCalc, "packSize"> & { toBuy: number }): number | null => (p.packSize && p.packSize > 0 ? Math.ceil(p.toBuy / p.packSize) : null);
const cents = (n: number) => Math.round(n * 100) / 100;
export const money = (n: number | null) => (n === null ? "no price yet" : `$${n.toFixed(2)}`);

export type PartLine = { id: string; required: number; toBuy: number; lineCost: number | null; cashNeeded: number | null };
export function partLine(p: PartCalc): PartLine {
  const required = requiredQty(p), buy = toBuy(p);
  return { id: p.id, required, toBuy: buy, lineCost: p.unitPrice === null ? null : cents(p.unitPrice * required), cashNeeded: p.unitPrice === null ? null : p.hold ? 0 : cents(p.unitPrice * buy) };
}

export type Budget = { parts: number; held: number; archived: number; unpriced: number; totalCost: number; cashNeeded: number; naiveCost: number; savedBySharing: number };
// totalCost: what every part needed costs (owned or not). cashNeeded: only what still has to be bought.
// naiveCost: what the total would be if a shared part were paid for once per module. savedBySharing is the difference.
export function budget(parts: PartCalc[]): Budget {
  let total = 0, cash = 0, naive = 0, unpriced = 0, held = 0;
  const archived = parts.filter((p) => p.archived).length;
  parts = parts.filter((p) => !p.archived);
  for (const p of parts) {
    if (p.hold) held++;
    const l = partLine(p);
    if (p.unitPrice === null) { unpriced++; continue; }
    total += l.lineCost ?? 0;
    cash += l.cashNeeded ?? 0;
    naive += p.unitPrice * p.allocations.reduce((s, a) => s + (a.qty > 0 ? a.qty : 0), 0);
  }
  return { parts: parts.length, held, archived, unpriced, totalCost: cents(total), cashNeeded: cents(cash), naiveCost: cents(naive), savedBySharing: cents(naive - total) };
}

// What one module lists. For a shared part the module's quantity is shown, but it is not added to any total here.
export function moduleLines(parts: PartCalc[], moduleId: string) {
  return parts.flatMap((p) => {
    const a = p.allocations.filter((x) => x.moduleId === moduleId).reduce((s, x) => s + x.qty, 0);
    return a > 0 ? [{ id: p.id, qty: a, shared: p.sharing === "shared", cost: p.unitPrice === null ? null : cents(p.unitPrice * a) }] : [];
  });
}
