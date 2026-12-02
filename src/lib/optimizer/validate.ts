import { priceLine } from "./pricing";
import { compatible } from "./linear";
import type { Plan, Problem } from "./types";

// Checks a plan against the inputs it was made from. Used in the browser before a plan is shown and on the server before it is saved.
export function validatePlan(problem: Problem, plan: Plan): string[] {
  const err: string[] = [];
  const st = problem.settings;
  const tol = 1e-6;
  const stock = new Map(problem.stock.map((s) => [s.id, s]));
  const parts = new Map(problem.parts.map((p) => [p.id, p]));
  const assigned = new Map<string, number>();
  const perStock = new Map<string, number>();

  for (const b of plan.bins) {
    const s = stock.get(b.stockId);
    if (!s) { err.push(`${b.id}: stock no longer exists.`); continue; }
    if (!s.active) err.push(`${b.id}: stock is switched off.`);
    if (s.lengthMm === null || Math.abs(s.lengthMm - b.lengthMm) > tol) err.push(`${b.id}: board length does not match the stock.`);
    perStock.set(b.stockId, (perStock.get(b.stockId) ?? 0) + 1);
    const lo = st.endTrimMm;
    const hi = b.lengthMm - st.endTrimMm;
    let prevEnd = -Infinity;
    const items = [...b.items].sort((x, y) => x.startMm - y.startMm);
    for (const it of items) {
      const p = parts.get(it.partId);
      if (!p) { err.push(`${b.id}: ${it.name} is not in the cut list.`); continue; }
      assigned.set(it.partId, (assigned.get(it.partId) ?? 0) + 1);
      if (p.lengthMm === null || Math.abs(p.lengthMm - it.lengthMm) > tol) err.push(`${b.id}: ${it.name} has the wrong length.`);
      if (!compatible(p, s)) err.push(`${b.id}: ${it.name} does not match this stock's material or size.`);
      if (it.startMm < lo - tol) err.push(`${b.id}: ${it.name} starts inside the end trim.`);
      if (it.startMm + it.lengthMm > hi + tol) err.push(`${b.id}: ${it.name} runs past the end of the board.`);
      if (it.startMm < prevEnd + st.kerfMm - tol) err.push(`${b.id}: ${it.name} overlaps the piece before it or leaves no room for the saw cut.`);
      prevEnd = it.startMm + it.lengthMm;
    }
    let at = 0;
    for (const sg of b.segs) { if (Math.abs(sg.startMm - at) > tol) err.push(`${b.id}: the layout has a gap or overlap.`); at = sg.endMm; }
    if (Math.abs(at - b.lengthMm) > tol) err.push(`${b.id}: the layout does not add up to the board length.`);
  }

  for (const u of plan.unassigned) assigned.set(u.partId, (assigned.get(u.partId) ?? 0) + u.qty);
  for (const p of problem.parts) {
    if (p.qty > 0 && (assigned.get(p.id) ?? 0) !== p.qty) err.push(`${p.name}: ${assigned.get(p.id) ?? 0} of ${p.qty} pieces are accounted for.`);
  }

  for (const [id, n] of perStock) {
    const s = stock.get(id);
    if (s && s.available !== null && n > s.available) err.push(`${s.material}: uses ${n} but only ${s.available} are available.`);
  }

  let cash = 0;
  for (const l of plan.lines) {
    const s = stock.get(l.stockId);
    if (!s) continue;
    if (l.used !== (perStock.get(l.stockId) ?? 0)) err.push(`${l.material}: the line says ${l.used} boards but the layout uses ${perStock.get(l.stockId) ?? 0}.`);
    const pr = priceLine(s, l.used, s.owned);
    const eq = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 0.005);
    if (l.purchase !== pr.purchase || !eq(l.total$, pr.total) || !eq(l.tax$, pr.tax) || !eq(l.shipping$, pr.shipping) || !eq(l.material$, pr.material)) err.push(`${l.material}: the cost does not match the stock's pricing.`);
    cash += l.total$ ?? 0;
  }
  if (Math.abs(cash - plan.metrics.cash) > 0.011) err.push("The plan's total cost does not equal the sum of its lines.");
  return err;
}
