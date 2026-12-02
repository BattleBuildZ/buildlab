import { cents, pieceCost, priceLine } from "./pricing";
import { OBJECTIVE_LABEL, OFFERED_OBJECTIVES, type Bin, type Line, type Objective, type PartIn, type Plan, type Problem, type Seg, type Settings, type StockIn, type Unassigned } from "./types";
import { both, matKey, stockLabel } from "./units";

// One-dimensional cutting for linear stock. Heuristic: several packing strategies are tried and the best plan for each
// objective is kept. Kerf and end trim are inside every length; nothing is rounded to make a plan fit.

export const MAX_UNITS = 5000;
const EPS = 1e-9;
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const near = (a: number | null, b: number | null) => a === null || b === null || Math.abs(a - b) <= 0.3;   // cross-section tolerance, mm

export const compatible = (p: PartIn, s: StockIn) =>
  s.active && s.kind === "linear" && (s.lengthMm ?? 0) > 0 && p.material !== "" && matKey(p.material) === matKey(s.material) && near(p.thicknessMm, s.thicknessMm) && near(p.widthMm, s.widthMm);

type Unit = { partId: string; name: string; len: number; size: number; unit: number };
type Opt = { stock: StockIn; usable: number; cap: number; eff: number; owned: boolean; order: number };
type DBin = { opt: Opt; items: Unit[]; used: number; group: string };
type Left = { unit: Unit; reason: string };
type Group = { name: string; units: Unit[]; opts: Opt[] };
type Rule = "largest" | "cheapest" | "value" | "owned";
type Cfg = { rule: Rule; fit: "first" | "best"; seed: number };

function mulberry(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ordered = (units: Unit[], seed: number) => {
  if (!seed) return [...units].sort((a, b) => b.size - a.size || a.partId.localeCompare(b.partId) || a.unit - b.unit);
  const rnd = mulberry(seed);
  return units.map((u) => ({ u, k: u.size * (0.85 + rnd() * 0.3) })).sort((a, b) => b.k - a.k).map((x) => x.u);
};

function choose(c: Opt[], rule: Rule): Opt {
  const by = (list: Opt[], f: (o: Opt) => number) => [...list].sort((a, b) => f(a) - f(b) || b.cap - a.cap || a.order - b.order)[0] as Opt;
  if (rule === "largest") return [...c].sort((a, b) => b.cap - a.cap || a.eff - b.eff || a.order - b.order)[0] as Opt;
  if (rule === "cheapest") return by(c, (o) => o.eff);
  if (rule === "owned") { const own = c.filter((o) => o.owned); return by(own.length ? own : c, (o) => o.eff / o.cap); }
  return by(c, (o) => o.eff / o.cap);
}

function pack(units: Unit[], opts: Opt[], remaining: Map<string, number>, cfg: Cfg): { bins: DBin[]; left: Left[] } {
  const bins: DBin[] = [];
  const left: Left[] = [];
  const maxUsable = Math.max(...opts.map((o) => o.usable));
  for (const u of ordered(units, cfg.seed)) {
    let target: DBin | null = null;
    let bestSlack = Infinity;
    for (const b of bins) {
      const free = b.opt.cap - b.used;
      if (free + EPS >= u.size) {
        if (cfg.fit === "first") { target = b; break; }
        if (free - u.size < bestSlack) { bestSlack = free - u.size; target = b; }
      }
    }
    if (!target) {
      const cand = opts.filter((o) => o.cap + EPS >= u.size && (remaining.get(o.stock.id) ?? 0) > 0);
      if (!cand.length) {
        left.push({ unit: u, reason: u.len > maxUsable + EPS ? `Longer than the longest usable stock piece (${both(maxUsable)}).` : "The available stock for this material is used up." });
        continue;
      }
      const o = choose(cand, cfg.rule);
      remaining.set(o.stock.id, (remaining.get(o.stock.id) ?? 0) - 1);
      target = { opt: o, items: [], used: 0, group: "" };
      bins.push(target);
    }
    target.items.push(u);
    target.used += u.size;
  }
  return { bins, left };
}

// Try to empty the least-filled board into the room left on the others.
function consolidate(bins: DBin[], remaining: Map<string, number>) {
  for (let pass = 0; pass < 60 && bins.length > 1; pass++) {
    let changed = false;
    for (const b of [...bins].sort((x, y) => x.used - y.used)) {
      const others = bins.filter((x) => x !== b);
      const free = new Map(others.map((x) => [x, x.opt.cap - x.used] as const));
      const place: [Unit, DBin][] = [];
      let ok = true;
      for (const u of [...b.items].sort((p, q) => q.size - p.size)) {
        let best: DBin | null = null;
        let bs = Infinity;
        for (const x of others) { const f = free.get(x) as number; if (f + EPS >= u.size && f - u.size < bs) { bs = f - u.size; best = x; } }
        if (!best) { ok = false; break; }
        free.set(best, (free.get(best) as number) - u.size);
        place.push([u, best]);
      }
      if (ok) {
        for (const [u, x] of place) { x.items.push(u); x.used += u.size; }
        bins.splice(bins.indexOf(b), 1);
        remaining.set(b.opt.stock.id, (remaining.get(b.opt.stock.id) ?? 0) + 1);
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
}

// Move a board onto cheaper (or, at equal price, shorter) stock when everything on it still fits.
function rightSize(bins: DBin[], opts: Opt[], remaining: Map<string, number>) {
  for (const b of bins) {
    const cur = b.opt;
    let best = cur;
    for (const o of opts) {
      if (o === cur || o.cap + EPS < b.used || (remaining.get(o.stock.id) ?? 0) <= 0) continue;
      if (o.eff < best.eff - 1e-9 || (Math.abs(o.eff - best.eff) <= 1e-9 && o.cap < best.cap)) best = o;
    }
    if (best !== cur) {
      remaining.set(cur.stock.id, (remaining.get(cur.stock.id) ?? 0) + 1);
      remaining.set(best.stock.id, (remaining.get(best.stock.id) ?? 0) - 1);
      b.opt = best;
    }
  }
}

function solve(groups: Group[], cfg: Cfg, base: Map<string, number>) {
  const remaining = new Map(base);
  const bins: DBin[] = [];
  const left: Left[] = [];
  for (const g of groups) {
    const r = pack(g.units, g.opts, remaining, cfg);
    if (r.bins.length <= 300 && g.units.length <= 1500) consolidate(r.bins, remaining);
    rightSize(r.bins, g.opts, remaining);
    for (const b of r.bins) { b.group = g.name; bins.push(b); }
    left.push(...r.left);
  }
  return { bins, left };
}

function layout(items: Unit[], L: number, st: Settings) {
  const { endTrimMm: trim, kerfMm: kerf, minOffcutMm: minOff } = st;
  const sorted = [...items].sort((a, b) => b.len - a.len || a.partId.localeCompare(b.partId) || a.unit - b.unit);
  const placed: Bin["items"] = [];
  const segs: Seg[] = [];
  if (trim > 0) segs.push({ kind: "trim", startMm: 0, endMm: trim });
  let pos = trim;
  sorted.forEach((u, i) => {
    const start = r6(pos);
    const end = r6(pos + u.len);
    placed.push({ partId: u.partId, name: u.name, lengthMm: u.len, startMm: start, unit: u.unit });
    segs.push({ kind: "part", startMm: start, endMm: end, partId: u.partId, name: u.name });
    if (i < sorted.length - 1) { segs.push({ kind: "kerf", startMm: end, endMm: r6(end + st.kerfMm) }); pos = end + kerf; }
    else pos = end;
  });
  const partsEnd = r6(pos);
  const r = r6(L - trim - partsEnd);
  if (r > 0) {
    const k = Math.min(r, kerf);
    if (k > 0) segs.push({ kind: "kerf", startMm: partsEnd, endMm: r6(partsEnd + k) });
    const lo = r6(r - k);
    if (lo > 0) segs.push({ kind: minOff > 0 ? (lo >= minOff ? "offcut" : "waste") : "leftover", startMm: r6(partsEnd + k), endMm: r6(L - trim) });
  }
  if (trim > 0) segs.push({ kind: "trim", startMm: r6(L - trim), endMm: L });
  return { placed, segs };
}

function cutsOf(segs: Seg[]) {
  let n = 0;
  for (let i = 0; i < segs.length - 1; i++) {
    const a = segs[i] as Seg;
    const b = segs[i + 1] as Seg;
    if ((a.kind === "part" && b.kind !== "part") || (a.kind === "trim" && b.kind === "part" && a.startMm === 0)) n++;
  }
  return n;
}

type Cand = { plan: Plan; rank: number; sig: string };

function assemble(problem: Problem, byId: Map<string, Opt>, draft: { bins: DBin[]; left: Left[] }, pre: Unassigned[]): Cand {
  const st = problem.settings;
  const bins = [...draft.bins].sort((a, b) => a.opt.order - b.opt.order || a.group.localeCompare(b.group) || b.used - a.used);
  const out: Bin[] = bins.map((b, i) => {
    const L = b.opt.stock.lengthMm as number;
    const { placed, segs } = layout(b.items, L, st);
    return { id: `B${String(i + 1).padStart(3, "0")}`, stockId: b.opt.stock.id, material: b.opt.stock.material, label: stockLabel(b.opt.stock), lengthMm: L, owned: b.opt.owned, group: b.group, items: placed, segs };
  });

  const un = new Map<string, Unassigned>();
  for (const l of draft.left) { const e = un.get(l.unit.partId); if (e) e.qty++; else un.set(l.unit.partId, { partId: l.unit.partId, name: l.unit.name, qty: 1, reason: l.reason }); }
  const unassigned = [...pre, ...un.values()];

  const lines: Line[] = [];
  let rank = 0;
  const seen = new Set<string>();
  for (const b of out) {
    if (seen.has(b.stockId)) continue;
    seen.add(b.stockId);
    const o = byId.get(b.stockId) as Opt;
    const used = out.filter((x) => x.stockId === b.stockId).length;
    const pr = priceLine(o.stock, used, o.stock.owned);
    lines.push({
      stockId: o.stock.id, material: o.stock.material, supplier: o.stock.supplier, url: o.stock.url, label: stockLabel(o.stock), method: o.stock.pricing.method, owned: o.stock.owned,
      used, purchase: pr.purchase, spare: pr.spare, material$: pr.material, discount$: pr.discount, shipping$: pr.shipping, tax$: pr.tax, total$: pr.total, value$: pr.value, provisional: pr.provisional,
    });
    rank += pr.total ?? pr.purchase * o.eff;
  }

  const sum = (kind: Seg["kind"][]) => out.reduce((t, b) => t + b.segs.filter((s) => kind.includes(s.kind)).reduce((u, s) => u + (s.endMm - s.startMm), 0), 0);
  const partLen = out.reduce((t, b) => t + b.items.reduce((u, i) => u + i.lengthMm, 0), 0);
  const stockLen = out.reduce((t, b) => t + b.lengthMm, 0);
  const reusable = sum(["offcut"]);
  const classified = st.minOffcutMm > 0;
  const plan: Plan = {
    objective: st.objective, title: OBJECTIVE_LABEL[st.objective], bins: out, lines, unassigned,
    metrics: {
      boards: out.length, partCount: out.reduce((t, b) => t + b.items.length, 0), partLengthMm: r6(partLen), stockLengthMm: r6(stockLen), kerfMm: r6(sum(["kerf"])), trimMm: r6(sum(["trim"])),
      leftoverMm: r6(sum(["offcut", "waste", "leftover"])), reusableMm: r6(reusable), wasteMm: r6(stockLen - partLen - reusable), classified, utilization: stockLen > 0 ? partLen / stockLen : 0,
      cuts: out.reduce((t, b) => t + cutsOf(b.segs), 0), owned: out.filter((b) => b.owned).length,
      cash: cents(lines.reduce((t, l) => t + (l.total$ ?? 0), 0)), ownedValue: cents(lines.reduce((t, l) => t + (l.owned ? l.value$ ?? 0 : 0), 0)), provisional: lines.some((l) => l.provisional),
    },
    proof: "heuristic", wins: [],
  };
  const sig = out.map((b) => `${b.stockId}:${b.items.map((i) => `${i.partId}/${i.lengthMm}`).sort().join(",")}`).sort().join("|") + "#" + unassigned.map((u) => `${u.partId}${u.qty}`).sort().join(",");
  return { plan, rank, sig };
}

const KEYS: Record<"cost" | "waste" | "boards" | "inventory", (c: Cand) => number[]> = {
  cost: (c) => [c.rank, c.plan.metrics.boards, c.plan.metrics.stockLengthMm],
  waste: (c) => [c.plan.metrics.stockLengthMm, c.rank, c.plan.metrics.boards],
  boards: (c) => [c.plan.metrics.boards, c.rank, c.plan.metrics.stockLengthMm],
  inventory: (c) => [c.plan.metrics.boards - c.plan.metrics.owned, -c.plan.metrics.owned, c.rank],
};
const lex = (a: number[], b: number[]) => { for (let i = 0; i < a.length; i++) { const d = (a[i] as number) - (b[i] as number); if (Math.abs(d) > 1e-6) return d; } return 0; };

export type OptResult = { plans: Plan[]; tooLarge: boolean; unitCount: number };

export function optimize(problem: Problem): OptResult {
  const st = { ...problem.settings, objective: OFFERED_OBJECTIVES.includes(problem.settings.objective) ? problem.settings.objective : ("cost" as Objective) };
  const stocks = problem.stock.filter((s) => s.active && s.kind === "linear" && (s.lengthMm ?? 0) > 0);
  const unitCount = problem.parts.reduce((t, p) => t + (p.lengthMm && p.lengthMm > 0 ? p.qty : 0), 0);
  if (unitCount > MAX_UNITS) return { plans: [], tooLarge: true, unitCount };

  // price proxy for stock with no price, so a plan can still be compared: the median price per mm of stock that has one.
  const perMm = stocks.map((s) => (pieceCost(s) ?? NaN) / (s.lengthMm as number)).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const medianPerMm = perMm.length ? (perMm[Math.floor(perMm.length / 2)] as number) : 1;
  const optOf = (s: StockIn, order: number): Opt | null => {
    const usable = (s.lengthMm as number) - 2 * st.endTrimMm;
    if (usable <= 0) return null;
    const pc = pieceCost(s);
    return { stock: s, usable, cap: usable + st.kerfMm, eff: s.owned && st.preferOwned ? 0 : pc ?? medianPerMm * (s.lengthMm as number), owned: s.owned, order };
  };
  const byId = new Map<string, Opt>();
  stocks.forEach((s, i) => { const o = optOf(s, i); if (o) byId.set(s.id, o); });

  const pre: Unassigned[] = [];
  const bySig = new Map<string, { name: string; parts: PartIn[]; opts: Opt[] }>();
  for (const p of problem.parts) {
    if (p.qty <= 0) continue;
    if (p.lengthMm === null || p.lengthMm <= 0) { pre.push({ partId: p.id, name: p.name, qty: p.qty, reason: "Needs a size: no length is entered for this part." }); continue; }
    if (p.material === "") { pre.push({ partId: p.id, name: p.name, qty: p.qty, reason: "No material is entered for this part." }); continue; }
    const comp = stocks.filter((s) => compatible(p, s));
    const opts = comp.map((s) => byId.get(s.id)).filter((o): o is Opt => !!o);
    if (!comp.length) {
      const sameMat = stocks.some((s) => matKey(s.material) === matKey(p.material));
      pre.push({ partId: p.id, name: p.name, qty: p.qty, reason: sameMat ? "Stock with this material is on file, but its width or thickness does not match this part." : `No stock is on file for “${p.material}”. Add it under Stock.` });
      continue;
    }
    if (!opts.length) { pre.push({ partId: p.id, name: p.name, qty: p.qty, reason: "Every matching stock piece is too short once the end trim is taken off." }); continue; }
    const sig = opts.map((o) => o.stock.id).sort().join("|");
    const g = bySig.get(sig) ?? { name: p.material, parts: [], opts };
    g.parts.push(p);
    bySig.set(sig, g);
  }
  const groups: Group[] = [...bySig.values()].map((g) => ({
    name: g.name, opts: g.opts,
    units: g.parts.flatMap((p) => Array.from({ length: p.qty }, (_, k) => ({ partId: p.id, name: p.name, len: p.lengthMm as number, size: (p.lengthMm as number) + st.kerfMm, unit: k + 1 }))),
  }));

  const base = new Map<string, number>();
  for (const o of byId.values()) base.set(o.stock.id, o.stock.available === null ? Infinity : o.stock.available);

  const cfgs: Cfg[] = [];
  for (const rule of ["value", "cheapest", "largest", "owned"] as Rule[]) for (const fit of ["best", "first"] as const) cfgs.push({ rule, fit, seed: 0 });
  if (unitCount <= 800) for (const rule of ["value", "cheapest", "owned"] as Rule[]) for (let k = 1; k <= 12; k++) cfgs.push({ rule, fit: "best", seed: k * 7919 });

  const cands = new Map<string, Cand>();
  for (const cfg of cfgs) {
    const c = assemble({ ...problem, settings: st }, byId, solve(groups, cfg, base), pre);
    if (!cands.has(c.sig)) cands.set(c.sig, c);
  }
  const all = [...cands.values()];

  // proven board count: one group, nothing left over, and the count equals the length lower bound
  let proven = false;
  let lbCount = 0;
  if (groups.length === 1) {
    const g = groups[0] as Group;
    const lb = Math.ceil(g.units.reduce((t, u) => t + u.size, 0) / Math.max(...g.opts.map((o) => o.cap)) - 1e-9);
    proven = lb > 0;
    lbCount = lb;
  }
  const winners = new Map<string, Cand>();
  const wins = new Map<string, Objective[]>();
  for (const obj of OFFERED_OBJECTIVES as ("cost" | "waste" | "boards" | "inventory")[]) {
    const best = [...all].sort((a, b) => lex(KEYS[obj](a), KEYS[obj](b)))[0] as Cand | undefined;
    if (!best) continue;
    winners.set(best.sig, best);
    wins.set(best.sig, [...(wins.get(best.sig) ?? []), obj]);
  }
  const plans = [...winners.values()].map((c) => {
    const w = wins.get(c.sig) as Objective[];
    c.plan.wins = w;
    c.plan.objective = w.includes(st.objective) ? st.objective : (w[0] as Objective);
    c.plan.title = OBJECTIVE_LABEL[c.plan.objective];
    if (proven && c.plan.unassigned.length === 0 && c.plan.metrics.boards === lbCount) c.plan.proof = "board_count_minimum";
    return c.plan;
  });
  plans.sort((a, b) => Number(b.wins.includes(st.objective)) - Number(a.wins.includes(st.objective)));
  return { plans, tooLarge: false, unitCount };
}
