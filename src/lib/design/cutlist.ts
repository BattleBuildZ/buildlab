// A woodworking cut list from a design. Every top level body marked Wood is one row with its real cut sizes, measured along
// the part's own axes, so the numbers do not change when the part is turned on the canvas. mm is exact; inches are only
// shown beside it and are never typed back.
import type { BodyEval } from "./engine";
import { dimsOf } from "./dims";
import { methodOf, round3, type Body, type DesignDoc } from "./types";
import { MM_PER_IN } from "./units";

export type CutDim = { label: string; mm: number };
export type CutRow = { id: string; name: string; qty: number; material: string; dims: CutDim[] };

export function cutDims(b: Body, ev: BodyEval | undefined): CutDim[] {
  if (b.kind === "box") return dimsOf(b).map((d) => ({ label: d.label.toLowerCase(), mm: d.value }));
  if (b.kind === "cylinder") return [{ label: "diameter", mm: round3(Math.max(b.d, b.d2) * Math.max(b.scale.x, b.scale.y)) }, { label: "length", mm: round3(b.h * b.scale.z) }];
  if (!ev || !ev.ok) return [];
  const s = [b.scale.x, b.scale.y, b.scale.z];
  const v = ev.localSize.map((n, i) => round3(n * s[i]));
  return b.kind === "extrude" ? [{ label: "length", mm: v[0] }, { label: "width", mm: v[1] }, { label: "thickness", mm: v[2] }] : [{ label: "length", mm: v[0] }, { label: "width", mm: v[1] }, { label: "height", mm: v[2] }];
}

export function cutRows(doc: DesignDoc, evals: Map<string, BodyEval>): { rows: CutRow[]; problems: { name: string; why: string }[] } {
  const rows: CutRow[] = [];
  const problems: { name: string; why: string }[] = [];
  for (const b of doc.bodies) {
    if (b.parent !== null || methodOf(b) !== "wood") continue;
    const ev = evals.get(b.id);
    if (ev && !ev.ok) { problems.push({ name: b.name, why: ev.problem }); continue; }
    const dims = cutDims(b, ev);
    if (!dims.length) { problems.push({ name: b.name, why: "it has not been built yet" }); continue; }
    rows.push({ id: b.id, name: b.name, qty: b.qty, material: b.material, dims });
  }
  return { rows, problems };
}

const cell = (s: string) => {
  const t = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // a spreadsheet must never run a name as a formula
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

// Columns: Name, Material, Qty, then Length, Width, Thickness each in mm and in (an independent column, shown beside mm).
export function cutCsv(rows: CutRow[]): string {
  const labels = ["length", "width", "thickness", "diameter", "height"];
  const used = labels.filter((l) => rows.some((r) => r.dims.some((d) => d.label === l)));
  const head = ["Name", "Material", "Qty", ...used.flatMap((l) => [`${l[0].toUpperCase()}${l.slice(1)} (mm)`, `${l[0].toUpperCase()}${l.slice(1)} (in)`])];
  const lines = [head.map(cell).join(",")];
  for (const r of rows) {
    const cols = used.flatMap((l) => {
      const d = r.dims.find((x) => x.label === l);
      return d ? [String(d.mm), String(parseFloat((d.mm / MM_PER_IN).toFixed(4)))] : ["", ""];
    });
    lines.push([r.name, r.material, String(r.qty), ...cols].map(cell).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}
