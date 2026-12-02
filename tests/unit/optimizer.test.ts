import { describe, expect, it } from "vitest";
import { partCosts, hardwareCash } from "@/lib/optimizer/cost";
import { inputHash } from "@/lib/optimizer/hash";
import { optimize } from "@/lib/optimizer/linear";
import { equivalents, priceLine, purchaseQty } from "@/lib/optimizer/pricing";
import { DEFAULT_SETTINGS, type PartIn, type Pricing, type Problem, type Settings, type StockIn } from "@/lib/optimizer/types";
import { disagree, partsFromRows, stockLabel, toMm } from "@/lib/optimizer/units";
import { validatePlan } from "@/lib/optimizer/validate";

const pricing = (o: Partial<Pricing> = {}): Pricing => ({ method: "piece", unitPrice: 10, packageQty: null, minPurchase: null, shipping: null, taxPct: null, discountPct: null, billingThicknessMm: null, ...o });
const stock = (id: string, lengthMm: number, o: Partial<StockIn> = {}, p: Partial<Pricing> = {}): StockIn => ({
  id, material: "Pine 2x4", supplier: null, url: null, thicknessMm: 38, widthMm: 89, lengthMm, available: null, owned: false, active: true, kind: "linear", pricing: pricing(p), ...o,
});
const part = (id: string, lengthMm: number | null, qty: number, o: Partial<PartIn> = {}): PartIn => ({ id, name: id, material: "Pine 2x4", qty, lengthMm, widthMm: null, thicknessMm: null, notes: [], ...o });
const prob = (parts: PartIn[], st: StockIn[], s: Partial<Settings> = {}): Problem => ({ parts, stock: st, settings: { ...DEFAULT_SETTINGS, ...s } });

describe("units", () => {
  it("reads mm first, otherwise inches with the exact 25.4", () => {
    expect(toMm(300, 11.8)).toBe(300);
    expect(toMm(null, 12)).toBeCloseTo(304.8, 6);
    expect(toMm(null, null)).toBeNull();
  });
  it("flags when mm and inches disagree, but not for a normal conversion", () => {
    expect(disagree(304.8, 12)).toBe(false);
    expect(disagree(300, 12)).toBe(true);
    expect(disagree(300, null)).toBe(false);
  });
  it("builds parts from cut list rows and notes missing lengths", () => {
    const parts = partsFromRows([
      { id: "a", name: "Leg", material: " Pine 2x4 ", quantity: 4, cut_item_dimensions: [{ label: "Length", mm: null, inch: 24 }, { label: "Width", mm: 89, inch: null }] },
      { id: "b", name: "Shelf", material: "Pine 2x4", quantity: 1, cut_item_dimensions: [] },
    ]);
    expect(parts[0]).toMatchObject({ material: "Pine 2x4", lengthMm: 609.6, widthMm: 89 });
    expect(parts[1]?.lengthMm).toBeNull();
    expect(parts[1]?.notes[0]).toMatch(/No length/);
  });
});

describe("stock label", () => {
  it("shows the inch value as typed, not a back-conversion of the mm value", () => {
    expect(stockLabel({ thicknessMm: 38, widthMm: 89, lengthMm: 2438.4, typedIn: { thickness: 1.5, width: 3.5, length: 96 } })).toBe("38 × 89 × 2438.4 mm (1.5 × 3.5 × 96 in)");
  });
  it("converts exactly when only mm was typed, and says so when nothing was entered", () => {
    expect(stockLabel({ thicknessMm: null, widthMm: null, lengthMm: 2540 })).toBe("2540 mm (100 in)");
    expect(stockLabel({ thicknessMm: null, widthMm: null, lengthMm: null })).toBe("size not entered");
  });
});

describe("pricing", () => {
  it("per piece, with discount, shipping and tax on the discounted material only", () => {
    const s = stock("s", 2400, {}, { unitPrice: 10, discountPct: 10, taxPct: 8, shipping: 5 });
    const r = priceLine(s, 3, false);
    expect(r).toMatchObject({ purchase: 3, material: 30, discount: 3, shipping: 5, tax: 2.16, total: 34.16 });
  });
  it("rounds purchase up to whole packages and honours the minimum", () => {
    const s = stock("s", 2400, {}, { method: "package", unitPrice: 40, packageQty: 10, minPurchase: 12 });
    expect(purchaseQty(s, 3)).toBe(20);
    expect(priceLine(s, 3, false)).toMatchObject({ purchase: 20, spare: 17, material: 80, total: 80 });
  });
  it("board foot needs thickness, width and length, and can bill a different thickness", () => {
    const s = stock("s", 2438.4, { thicknessMm: 25.4, widthMm: 152.4 }, { method: "board_foot", unitPrice: 6 });   // 1 x 6 x 8 ft = 4 bf
    expect(priceLine(s, 1, false).total).toBe(24);
    const t = stock("t", 2438.4, { thicknessMm: 25.4, widthMm: 152.4 }, { method: "board_foot", unitPrice: 6, billingThicknessMm: 50.8 });
    expect(priceLine(t, 1, false).total).toBe(48);
    expect(priceLine(stock("u", 2400, { widthMm: null }, { method: "board_foot" }), 1, false)).toMatchObject({ total: null, provisional: true });
  });
  it("linear foot, linear inch, square foot", () => {
    expect(priceLine(stock("a", 2438.4, {}, { method: "linear_foot", unitPrice: 2 }), 1, false).total).toBe(16);
    expect(priceLine(stock("b", 304.8, {}, { method: "linear_inch", unitPrice: 0.5 }), 1, false).total).toBe(6);
    expect(priceLine(stock("c", 2438.4, { widthMm: 304.8 }, { method: "square_foot", unitPrice: 3 }), 1, false).total).toBe(24);
  });
  it("owned stock is value, not cash", () => {
    const r = priceLine(stock("o", 2400, { owned: true, available: 4 }, { unitPrice: 12 }), 2, true);
    expect(r).toMatchObject({ purchase: 0, total: 0, value: 24 });
  });
  it("equivalents appear only when the sizes are known", () => {
    const e = equivalents(stock("s", 2438.4, { thicknessMm: 25.4, widthMm: 152.4 }, { unitPrice: 24 }));
    expect(e.perBoardFoot).toBeCloseTo(6, 6);
    expect(e.perLinearFoot).toBeCloseTo(3, 6);
    expect(equivalents(stock("s", 2438.4, { widthMm: null }, { unitPrice: 24 })).perBoardFoot).toBeNull();
  });
});

describe("linear optimizer", () => {
  it("includes the saw kerf in every length", () => {
    // 2 x 1200 on a 2400 board does NOT fit with a 3 mm kerf (needs 2403)
    const r = optimize(prob([part("p", 1200, 2)], [stock("s", 2400)], { kerfMm: 3 }));
    expect(r.plans[0]?.metrics.boards).toBe(2);
    const k0 = optimize(prob([part("p", 1200, 2)], [stock("s", 2400)], { kerfMm: 0 }));
    expect(k0.plans[0]?.metrics.boards).toBe(1);
  });
  it("end trim shortens the usable board", () => {
    const r = optimize(prob([part("p", 1195, 2)], [stock("s", 2400)], { kerfMm: 0, endTrimMm: 10 }));
    expect(r.plans[0]?.metrics.boards).toBe(2);
    expect(optimize(prob([part("p", 1195, 2)], [stock("s", 2400)], { kerfMm: 0, endTrimMm: 0 })).plans[0]?.metrics.boards).toBe(1);
  });
  it("puts a unit on one board and never splits a part", () => {
    const r = optimize(prob([part("a", 700, 3), part("b", 500, 4)], [stock("s", 2400)], { kerfMm: 3 }));
    const plan = r.plans[0]!;
    expect(plan.unassigned).toEqual([]);
    expect(plan.bins.reduce((t, b) => t + b.items.length, 0)).toBe(7);
    expect(validatePlan(prob([part("a", 700, 3), part("b", 500, 4)], [stock("s", 2400)], { kerfMm: 3 }), plan)).toEqual([]);
  });
  it("reports unassigned parts with a reason instead of guessing", () => {
    const parts = [part("long", 3000, 1), part("nosize", null, 2), part("nomat", 300, 1, { material: "" }), part("other", 300, 1, { material: "Oak" }), part("ok", 300, 1)];
    const r = optimize(prob(parts, [stock("s", 2400)]));
    const reasons = Object.fromEntries(r.plans[0]!.unassigned.map((u) => [u.partId, u.reason]));
    expect(reasons.long).toMatch(/Longer than the longest/);
    expect(reasons.nosize).toMatch(/Needs a size/);
    expect(reasons.nomat).toMatch(/No material/);
    expect(reasons.other).toMatch(/No stock is on file/);
    expect(reasons.ok).toBeUndefined();
  });
  it("does not use stock whose cross-section differs", () => {
    const r = optimize(prob([part("p", 500, 1, { widthMm: 140 })], [stock("s", 2400)]));
    expect(r.plans[0]!.unassigned[0]?.reason).toMatch(/width or thickness/);
  });
  it("respects limited quantity", () => {
    const r = optimize(prob([part("p", 1500, 4)], [stock("s", 2400, { available: 2 })], { kerfMm: 0 }));
    expect(r.plans[0]!.metrics.boards).toBe(2);
    expect(r.plans[0]!.unassigned[0]?.qty).toBe(2);
  });
  it("cost objective picks the cheaper mix of stock lengths", () => {
    // 8 ft at $24 vs 6 ft at $10: three 1500 parts are cheaper on 6 ft boards than on one 8 ft + ...
    const s8 = stock("s8", 2438.4, {}, { unitPrice: 24 });
    const s6 = stock("s6", 1828.8, {}, { unitPrice: 10 });
    const r = optimize(prob([part("p", 1500, 3)], [s8, s6], { kerfMm: 0, objective: "cost" }));
    const plan = r.plans[0]!;
    expect(plan.metrics.cash).toBe(30);
    expect(plan.bins.every((b) => b.lengthMm === 1828.8)).toBe(true);
  });
  it("uses owned stock first and counts it as value, not cash", () => {
    const owned = stock("own", 2400, { owned: true, available: 1 }, { unitPrice: 12 });
    const buy = stock("buy", 2400, {}, { unitPrice: 10 });
    const r = optimize(prob([part("p", 1000, 4)], [buy, owned], { kerfMm: 0, objective: "inventory" }));
    const plan = r.plans[0]!;
    expect(plan.metrics.owned).toBe(1);
    expect(plan.metrics.cash).toBe(10);
    expect(plan.metrics.ownedValue).toBe(12);
  });
  it("gives alternative plans that win different objectives", () => {
    const r = optimize(prob([part("p", 1500, 3)], [stock("s8", 2438.4, {}, { unitPrice: 24 }), stock("s6", 1828.8, {}, { unitPrice: 10 })], { kerfMm: 0 }));
    const all = r.plans.flatMap((p) => p.wins);
    for (const o of ["cost", "waste", "boards", "inventory"]) expect(all).toContain(o);
  });
  it("marks a board count as proven only when it equals the lower bound", () => {
    const easy = optimize(prob([part("p", 1000, 4)], [stock("s", 2400)], { kerfMm: 0 }));
    expect(easy.plans[0]!.metrics.boards).toBe(2);
    expect(easy.plans[0]!.proof).toBe("board_count_minimum");
    const multi = optimize(prob([part("a", 100, 1), part("b", 100, 1, { material: "Oak" })], [stock("s", 2400), stock("o", 2400, { material: "Oak" })]));
    expect(multi.plans[0]!.proof).toBe("heuristic");
  });
  it("leaves unpriced stock provisional rather than inventing a price", () => {
    const r = optimize(prob([part("p", 500, 2)], [stock("s", 2400, {}, { unitPrice: null })]));
    expect(r.plans[0]!.metrics.provisional).toBe(true);
    expect(r.plans[0]!.lines[0]?.total$).toBeNull();
  });
  it("classifies offcuts and waste with the minimum offcut length", () => {
    const r = optimize(prob([part("p", 1000, 1)], [stock("s", 2400)], { kerfMm: 3, minOffcutMm: 300 }));
    const m = r.plans[0]!.metrics;
    expect(m.classified).toBe(true);
    expect(m.reusableMm).toBeCloseTo(2400 - 1000 - 3, 6);
    const none = optimize(prob([part("p", 1000, 1)], [stock("s", 2400)], { kerfMm: 3, minOffcutMm: 0 })).plans[0]!.metrics;
    expect(none.classified).toBe(false);
    expect(none.reusableMm).toBe(0);
  });
  it("refuses an oversized problem", () => {
    expect(optimize(prob([part("p", 10, 5001)], [stock("s", 2400)])).tooLarge).toBe(true);
  });
  it("is deterministic", () => {
    const p = prob([part("a", 700, 9), part("b", 433.4, 11), part("c", 1210, 3)], [stock("s", 2400, {}, { unitPrice: 9 }), stock("t", 1800, {}, { unitPrice: 6 })]);
    expect(JSON.stringify(optimize(p))).toBe(JSON.stringify(optimize(p)));
  });
});

describe("plan validator", () => {
  const p = prob([part("a", 700, 3), part("b", 500, 4)], [stock("s", 2400)], { kerfMm: 3 });
  const good = () => structuredClone(optimize(p).plans[0]!);
  it("accepts a real plan", () => expect(validatePlan(p, good())).toEqual([]));
  it("rejects overlap, a lost piece, a wrong total, and a moved piece", () => {
    const a = good();
    a.bins[0]!.items[1]!.startMm = a.bins[0]!.items[0]!.startMm + 10;
    expect(validatePlan(p, a).join(" ")).toMatch(/overlaps/);
    const b = good();
    b.bins[0]!.items.pop();
    expect(validatePlan(p, b).join(" ")).toMatch(/accounted for/);
    const c = good();
    c.metrics.cash += 5;
    expect(validatePlan(p, c).join(" ")).toMatch(/total cost/);
    const d = good();
    d.bins[0]!.items[0]!.startMm = d.bins[0]!.lengthMm;
    expect(validatePlan(p, d).join(" ")).toMatch(/runs past/);
  });
  it("rejects stock that is used beyond its quantity", () => {
    const limited = prob([part("a", 700, 9)], [stock("s", 2400, { available: 2 })], { kerfMm: 3 });
    const plan = structuredClone(optimize(prob([part("a", 700, 9)], [stock("s", 2400)], { kerfMm: 3 })).plans[0]!);
    expect(validatePlan(limited, plan).join(" ")).toMatch(/only 2 are available/);
  });
  it("holds for many random jobs (every piece once, nothing overlaps, costs add up)", () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    for (let n = 0; n < 40; n++) {
      const parts = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, i) => part(`p${i}`, Math.round(100 + rnd() * 1400) + (rnd() < 0.3 ? 0.4 : 0), 1 + Math.floor(rnd() * 6)));
      const st = [stock("a", 2438.4, {}, { unitPrice: 5 + Math.floor(rnd() * 20), taxPct: 7.5, shipping: 4 }), stock("b", 1828.8, { owned: rnd() < 0.5, available: rnd() < 0.5 ? 2 : null }, { unitPrice: 9 })]
        .map((s) => (s.owned && s.available === null ? { ...s, available: 3 } : s));
      const problem = prob(parts, st, { kerfMm: [0, 1.5, 3.175][n % 3]!, endTrimMm: [0, 5][n % 2]!, minOffcutMm: n % 4 === 0 ? 200 : 0 });
      const r = optimize(problem);
      for (const plan of r.plans) expect(validatePlan(problem, plan), `job ${n}`).toEqual([]);
    }
  });
});

describe("costs and hash", () => {
  it("shares each line's cash cost among parts by length, summing to the line total", () => {
    const problem = prob([part("a", 1000, 1), part("b", 500, 2)], [stock("s", 2400, {}, { unitPrice: 30 })], { kerfMm: 0 });
    const plan = optimize(problem).plans[0]!;
    const c = partCosts(plan);
    const total = [...c.values()].reduce<number>((t, v) => t + (v ?? 0), 0);
    expect(total).toBeCloseTo(plan.metrics.cash, 6);
    expect(c.get("a")).toBeCloseTo(15, 6);
  });
  it("counts hardware still to buy and lists the unpriced", () => {
    const r = hardwareCash([{ id: "1", name: "Screws", required: 100, acquired: 40, unitPrice: 0.05 }, { id: "2", name: "Hinge", required: 2, acquired: 2, unitPrice: 4 }, { id: "3", name: "Knob", required: 4, acquired: 0, unitPrice: null }]);
    expect(r).toEqual({ cash: 3, unpriced: ["Knob"] });
  });
  it("changes the hash when a size, price or setting changes, not when order changes", () => {
    const a = prob([part("a", 700, 1), part("b", 500, 1)], [stock("s", 2400)]);
    const same = prob([part("b", 500, 1), part("a", 700, 1)], [stock("s", 2400)]);
    expect(inputHash(a)).toBe(inputHash(same));
    expect(inputHash(a)).not.toBe(inputHash(prob([part("a", 701, 1), part("b", 500, 1)], [stock("s", 2400)])));
    expect(inputHash(a)).not.toBe(inputHash(prob([part("a", 700, 1), part("b", 500, 1)], [stock("s", 2400, {}, { unitPrice: 11 })])));
    expect(inputHash(a)).not.toBe(inputHash({ ...a, settings: { ...a.settings, kerfMm: 2 } }));
  });
});
