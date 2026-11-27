// Planning for "Update Cut List from Model" and "Send to Print Checklist". Pure functions: given the model and the rows
// already in the project, say exactly what would be added, changed, left alone or flagged. The server recomputes the
// same plan before applying it, and a second run on an unchanged model is always "nothing to do".
import { pieceDims, round3, type DimEntry, type Method, type Piece } from "./types";

export type Group = {
  sig: string;
  name: string;
  material: string;
  group: string;
  dims: DimEntry[];
  pieceIds: string[];
};

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const dimSig = (p: Piece) => pieceDims(p).map((d) => `${d.key}=${round3(d.mm)}`).join(",");

// Identical pieces share one row. Name, material, group and every dimension must match; for printed parts the
// group does not matter because the print checklist has no groups.
export function groupPieces(pieces: Piece[], method: Extract<Method, "wood" | "print">): Group[] {
  const map = new Map<string, Group>();
  for (const p of pieces) {
    if (p.method !== method) continue;
    const g = method === "wood" ? norm(p.group) : "";
    const sig = [norm(p.name), norm(p.material), g, p.shape, dimSig(p)].join("|");
    const have = map.get(sig);
    if (have) have.pieceIds.push(p.id);
    else map.set(sig, { sig, name: p.name.trim(), material: p.material.trim(), group: method === "wood" ? p.group.trim() : "", dims: pieceDims(p).map((d) => ({ ...d, mm: round3(d.mm) })), pieceIds: [p.id] });
  }
  return [...map.values()];
}

/* ------------------------------------------------------------------ shared matching */

export type LinkedRow = { id: string; model_key: string | null; model_piece_ids: string[] };

// Each model group claims at most one existing row, the one that already counts most of its pieces. A row is claimed
// by at most one group. Rows that were made from the model but are claimed by nobody are "orphans".
export function matchGroups<R extends LinkedRow>(groups: Group[], rows: R[]) {
  const claimed = new Set<string>();
  const taken = new Set(rows.map((r) => r.model_key).filter((k): k is string => Boolean(k)));
  const result: { group: Group; row: R | null; modelKey: string }[] = [];
  for (const g of groups) {
    const ids = new Set(g.pieceIds);
    let best: R | null = null;
    let bestN = 0;
    for (const r of rows) {
      if (!r.model_key || claimed.has(r.id)) continue;
      const n = r.model_piece_ids.filter((x) => ids.has(x)).length;
      if (n > bestN) { best = r; bestN = n; }
    }
    if (best) {
      claimed.add(best.id);
      result.push({ group: g, row: best, modelKey: best.model_key as string });
    } else {
      let key = g.pieceIds[0], n = 1;
      while (taken.has(key)) key = `${g.pieceIds[0]}~${++n}`;
      taken.add(key);
      result.push({ group: g, row: null, modelKey: key });
    }
  }
  const orphans = rows.filter((r) => r.model_key && r.model_piece_ids.length > 0 && !claimed.has(r.id));
  return { matches: result, orphans };
}

/* ------------------------------------------------------------------ cut list */

export type CutRow = LinkedRow & {
  name: string;
  material: string | null;
  quantity: number;
  assembly_id: string;
  needs_review: boolean;
  review_note: string | null;
  dims: { id: string; label: string; mm: number | null; inch: number | null }[];
  doneUnits: number; // checked-off tiles
  model_synced: CutSynced | null;
};
export type CutSynced = { name: string; material: string; group: string; quantity: number; dims: Record<string, number> };

export type CutPlanItem = {
  kind: "add" | "change" | "same";
  rowId: string | null;
  modelKey: string;
  pieceIds: string[];
  name: string; // what will be written (an add, or an unedited name that follows the model)
  modelName: string; // what the model itself says; recorded as the last synced value so your own edits are never mistaken for the model's
  modelMaterial: string;
  material: string;
  group: string; // model group label, "" when none
  quantity: number;
  dims: DimEntry[];
  changes: string[]; // human-readable, shown in the preview
  review: string | null; // text for the review flag, when one is needed
  relink: boolean; // the row counts a different set of pieces now; store the new set quietly
  moveCompleted: number; // completed tiles to keep when the quantity shrinks
};
export type CutOrphan = { rowId: string; name: string; review: string };
export type CutPlan = { items: CutPlanItem[]; orphans: CutOrphan[]; counts: { add: number; change: number; same: number; orphan: number; flagged: number } };

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
const eq = (a: number, b: number) => Math.abs(a - b) < 0.0005;
const mmText = (n: number) => `${parseFloat(n.toFixed(3))} mm`;

export function planCutSync(pieces: Piece[], rows: CutRow[]): CutPlan {
  const groups = groupPieces(pieces, "wood");
  const { matches, orphans } = matchGroups(groups, rows);
  const items: CutPlanItem[] = matches.map(({ group: g, row, modelKey }) => {
    const base = { modelKey, pieceIds: g.pieceIds, material: g.material, modelName: g.name, modelMaterial: g.material, group: g.group, quantity: g.pieceIds.length, dims: g.dims };
    if (!row) return { ...base, kind: "add", rowId: null, name: g.name, changes: [], review: null, relink: false, moveCompleted: 0 };
    const synced = row.model_synced;
    const changes: string[] = [];
    const reviewBits: string[] = [];
    // Name and material follow the model only while you have not edited them in the cut list.
    const name = !synced || row.name === synced.name ? g.name : row.name;
    if (name !== row.name) changes.push(`Name "${row.name}" → "${name}"`);
    const mat = !synced || (row.material ?? "") === synced.material ? g.material : (row.material ?? "");
    if (mat !== (row.material ?? "")) changes.push(`Material "${row.material ?? ""}" → "${mat}"`);
    if (row.quantity !== base.quantity) changes.push(`Quantity ${row.quantity} → ${base.quantity}`);
    const shrunk = base.quantity < row.quantity;
    let dimChanged = false;
    let inchKept = false;
    for (const d of g.dims) {
      const have = row.dims.find((x) => x.label.trim().toLowerCase() === d.label);
      if (!have) { changes.push(`Add ${d.label} ${mmText(d.mm)}`); dimChanged = true; continue; }
      if (have.mm === null || !eq(Number(have.mm), d.mm)) {
        changes.push(`${d.label[0].toUpperCase()}${d.label.slice(1)} ${have.mm === null ? "(no mm)" : mmText(Number(have.mm))} → ${mmText(d.mm)}`);
        dimChanged = true;
        if (have.inch !== null) inchKept = true;
      }
    }
    if (row.doneUnits > 0 && (dimChanged || shrunk)) {
      reviewBits.push(`${row.doneUnits} of ${row.quantity} pieces were already checked off, and the model ${dimChanged ? "changed their size" : `now needs only ${base.quantity}`}. Check them before cutting more.`);
    }
    if (inchKept) reviewBits.push("A millimetre value changed but the inch value you entered was left as it is.");
    const review = reviewBits.length ? reviewBits.join(" ") : null;
    const moveCompleted = shrunk ? Math.min(row.doneUnits, base.quantity) : 0;
    return { ...base, material: mat, kind: changes.length ? "change" : "same", rowId: row.id, name, changes, review, relink: !sameSet(row.model_piece_ids, g.pieceIds), moveCompleted };
  });
  const orph: CutOrphan[] = orphans.map((r) => ({
    rowId: r.id,
    name: r.name,
    review: "The 3D model piece behind this row was deleted or is no longer a wood piece. Keep the row if you still need it, or delete it.",
  }));
  return {
    items,
    orphans: orph,
    counts: {
      add: items.filter((i) => i.kind === "add").length,
      change: items.filter((i) => i.kind === "change").length,
      same: items.filter((i) => i.kind === "same").length,
      orphan: orph.length,
      flagged: items.filter((i) => i.review).length + orph.length,
    },
  };
}

/* ------------------------------------------------------------------ print checklist */

export type PrintRow = LinkedRow & {
  name: string;
  quantity: number | null;
  material: string | null;
  completed: boolean;
  model_synced: { name: string; quantity: number; dims: Record<string, number> } | null;
  generatedHash: string | null; // hash of the STL currently attached from the model, if any
};
export type PrintPlanItem = {
  kind: "add" | "change" | "same";
  rowId: string | null;
  modelKey: string;
  pieceIds: string[];
  name: string;
  modelName: string;
  material: string;
  quantity: number;
  dims: DimEntry[];
  changes: string[];
  note: string | null; // shown on the part when its size changed after it was marked printed
  relink: boolean;
  sampleId: string; // a piece whose geometry is exported
  hash: string; // fingerprint of the STL this part should have
  file: "attach" | "replace" | "current"; // no file from the model yet / out of date / already up to date
};
export type PrintPlan = { items: PrintPlanItem[]; orphans: { rowId: string; name: string }[]; counts: { add: number; change: number; same: number; orphan: number } };

export function planPrintSync(pieces: Piece[], rows: PrintRow[], hashFor: (p: Piece) => string): PrintPlan {
  const groups = groupPieces(pieces, "print");
  const { matches, orphans } = matchGroups(groups, rows);
  const items: PrintPlanItem[] = matches.map(({ group: g, row, modelKey }) => {
    const quantity = g.pieceIds.length;
    const sample = pieces.find((p) => p.id === g.pieceIds[0]) as Piece;
    const hash = hashFor(sample);
    const base = { modelKey, pieceIds: g.pieceIds, material: g.material, modelName: g.name, quantity, dims: g.dims, sampleId: g.pieceIds[0], hash };
    if (!row) return { ...base, kind: "add", rowId: null, name: g.name, changes: [], note: null, relink: false, file: "attach" as const };
    const synced = row.model_synced;
    const name = !synced || row.name === synced.name ? g.name : row.name;
    const changes: string[] = [];
    if (name !== row.name) changes.push(`Name "${row.name}" → "${name}"`);
    if ((row.quantity ?? 1) !== quantity) changes.push(`Quantity ${row.quantity ?? 1} → ${quantity}`);
    let sizeChanged = false;
    for (const d of g.dims) {
      const was = synced?.dims?.[d.key];
      if (was === undefined || !eq(was, d.mm)) { sizeChanged = true; changes.push(`${d.label[0].toUpperCase()}${d.label.slice(1)} ${was === undefined ? "(new)" : mmText(was)} → ${mmText(d.mm)}`); }
    }
    const note = sizeChanged && synced ? (row.completed ? "The model's size changed after this part was marked printed. Check the printed part." : "The model's size changed. The attached STL was regenerated.") : null;
    const file = row.generatedHash === hash ? ("current" as const) : row.generatedHash ? ("replace" as const) : ("attach" as const);
    if (file !== "current") changes.push(file === "replace" ? "Replace the STL from the model" : "Attach the STL from the model");
    return { ...base, kind: changes.length ? "change" : "same", rowId: row.id, name, changes, note, relink: !sameSet(row.model_piece_ids, g.pieceIds), file };
  });
  return {
    items,
    orphans: orphans.map((r) => ({ rowId: r.id, name: r.name })),
    counts: { add: items.filter((i) => i.kind === "add").length, change: items.filter((i) => i.kind === "change").length, same: items.filter((i) => i.kind === "same").length, orphan: orphans.length },
  };
}

export const dimsRecord = (dims: DimEntry[]): Record<string, number> => Object.fromEntries(dims.map((d) => [d.key, round3(d.mm)]));
