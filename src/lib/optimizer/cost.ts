import type { Plan } from "./types";

// Cost of each part: every board's cash cost is shared among the parts cut from it by length. Spare boards you must buy
// are part of the board's cost. Owned stock costs no cash, so it carries no cash cost here.
export function partCosts(plan: Plan): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const l of plan.lines) {
    const lenOnLine = plan.bins.filter((b) => b.stockId === l.stockId).reduce((t, b) => t + b.items.reduce((u, i) => u + i.lengthMm, 0), 0);
    for (const b of plan.bins.filter((x) => x.stockId === l.stockId)) {
      for (const i of b.items) {
        const prev = out.get(i.partId);
        if (l.total$ === null) { out.set(i.partId, null); continue; }
        if (prev === null) continue;
        out.set(i.partId, (prev ?? 0) + (lenOnLine > 0 ? (l.total$ * i.lengthMm) / lenOnLine : 0));
      }
    }
  }
  return out;
}

export type HardwareIn = { id: string; name: string; required: number; acquired: number; unitPrice: number | null };
// Hardware still to buy: (required − acquired) × unit price. Items with no price are listed, not counted.
export function hardwareCash(items: HardwareIn[]) {
  let cash = 0;
  const unpriced: string[] = [];
  for (const h of items) {
    const need = Math.max(0, h.required - h.acquired);
    if (need === 0) continue;
    if (h.unitPrice === null) unpriced.push(h.name); else cash += need * h.unitPrice;
  }
  return { cash: Math.round(cash * 100) / 100, unpriced };
}
