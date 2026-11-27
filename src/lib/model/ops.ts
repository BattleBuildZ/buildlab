// Pure edit operations and undo/redo history for the model. No React, no browser APIs, so it is unit tested.
import { MAX_PIECES, round3, type Method, type ModelDoc, type Piece, type Shape, type Vec } from "./types";

export const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

export type NewPieceOpts = { shape: Shape; method?: Method; name?: string };

// Default sizes are starting points; every value can be typed over in the inspector.
const DEFAULTS: Record<Shape, { length: number; width: number; thickness: number; diameter: number }> = {
  box: { length: 450, width: 200, thickness: 18, diameter: 20 },
  cylinder: { length: 100, width: 20, thickness: 20, diameter: 20 },
};

function extentMaxX(pieces: Piece[]) {
  let m = 0;
  for (const p of pieces) m = Math.max(m, p.pos.x + Math.max(p.length, p.width, p.thickness, p.diameter) / 2);
  return m;
}

export function makePiece(existing: Piece[], o: NewPieceOpts): Piece {
  const d = DEFAULTS[o.shape];
  const method = o.method ?? "wood";
  const base = o.name?.trim() || (o.shape === "cylinder" ? "Cylinder" : method === "print" ? "Printed part" : "Board");
  const sameName = existing.filter((e) => e.name === base || e.name.startsWith(`${base} `)).length;
  const reach = Math.max(d.length, d.width, d.thickness, d.diameter);
  const rest = o.shape === "cylinder" ? d.diameter / 2 : d.thickness / 2; // sits on the ground plane
  return {
    id: newId(),
    name: sameName ? `${base} ${sameName + 1}` : base,
    shape: o.shape,
    method,
    material: "",
    group: "",
    ...d,
    pos: { x: round3(existing.length ? extentMaxX(existing) + reach / 2 + 20 : 0), y: round3(rest), z: 0 },
    rot: { x: 0, y: 0, z: 0 },
    hidden: false,
  };
}

export const addPiece = (doc: ModelDoc, p: Piece): ModelDoc => (doc.pieces.length >= MAX_PIECES ? doc : { ...doc, pieces: [...doc.pieces, p] });
export const updatePiece = (doc: ModelDoc, id: string, patch: Partial<Omit<Piece, "id">>): ModelDoc => ({
  ...doc,
  pieces: doc.pieces.map((p) => (p.id === id ? { ...p, ...patch } : p)),
});
export const removePiece = (doc: ModelDoc, id: string): ModelDoc => ({ ...doc, pieces: doc.pieces.filter((p) => p.id !== id) });

// A duplicate keeps the same name, material and size, so identical pieces count together in the cut list.
export function duplicatePiece(doc: ModelDoc, id: string, offset?: Vec): { doc: ModelDoc; id: string | null } {
  const src = doc.pieces.find((p) => p.id === id);
  if (!src || doc.pieces.length >= MAX_PIECES) return { doc, id: null };
  const gap = Math.max(src.length, src.width, src.thickness, src.diameter, 20) + 20;
  const by = offset ?? { x: gap, y: 0, z: 0 };
  const copy: Piece = { ...src, id: newId(), pos: { x: round3(src.pos.x + by.x), y: round3(src.pos.y + by.y), z: round3(src.pos.z + by.z) }, rot: { ...src.rot } };
  const idx = doc.pieces.findIndex((p) => p.id === id);
  const pieces = [...doc.pieces];
  pieces.splice(idx + 1, 0, copy);
  return { doc: { ...doc, pieces }, id: copy.id };
}

export function rotateBy(doc: ModelDoc, id: string, axis: "x" | "y" | "z", deg: number): ModelDoc {
  const p = doc.pieces.find((x) => x.id === id);
  if (!p) return doc;
  const next = ((p.rot[axis] + deg) % 360 + 360) % 360;
  return updatePiece(doc, id, { rot: { ...p.rot, [axis]: round3(next > 180 ? next - 360 : next) } });
}

/* ------------------------------------------------------------------ history */

export type History = { past: ModelDoc[]; present: ModelDoc; future: ModelDoc[] };
const LIMIT = 100;

export const startHistory = (doc: ModelDoc): History => ({ past: [], present: doc, future: [] });
export function commit(h: History, next: ModelDoc): History {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [] };
}
export function undo(h: History): History {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}
export function redo(h: History): History {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}
export const canUndo = (h: History) => h.past.length > 0;
export const canRedo = (h: History) => h.future.length > 0;

export const snap = (v: number, step: number) => (step > 0 ? round3(Math.round(v / step) * step) : round3(v));
