// Pure edit operations and undo/redo history for a design. No React and no browser APIs, so they are unit tested.
import { rotateVec } from "./frame";
import { bounds, profilePolygon } from "./sketch";
import { BODY_KIND_LABEL, COMBINE_LABEL, MAX_BODIES, MAX_PROFILES, round3, type Body, type BodyKind, type CombineOp, type DesignDoc, type Method, type Profile, type Vec } from "./types";

export const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

const ZERO: Vec = { x: 0, y: 0, z: 0 };
const ONE: Vec = { x: 1, y: 1, z: 1 };

export const isTopLevel = (b: Body) => b.parent === null;
export const bodyById = (doc: DesignDoc, id: string) => doc.bodies.find((b) => b.id === id);

function nameFor(doc: DesignDoc, base: string) {
  const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} (\\d+)$`);
  let max = 0;
  for (const b of doc.bodies) { const m = re.exec(b.name); if (m) max = Math.max(max, Number(m[1])); }
  return `${base} ${max + 1}`;
}

// Rough size of a body from its own numbers, only used to leave a gap when placing the next new body.
function reach(b: Body): number {
  const s = Math.max(b.scale.x, b.scale.y, b.scale.z);
  switch (b.kind) {
    case "box": return Math.max(b.sx, b.sy, b.sz) * s;
    case "cylinder": return Math.max(b.d, b.d2, b.h) * s;
    case "sphere": return b.d * s;
    case "extrude": {
      const bb = bounds(b.profiles.map((p) => profilePolygon(p)));
      return (bb ? Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], b.height) : 40) * s;
    }
    case "combine": return 60 * s;
  }
}

function nextX(doc: DesignDoc, width: number) {
  const top = doc.bodies.filter(isTopLevel);
  if (!top.length) return 0;
  let m = -Infinity;
  for (const b of top) m = Math.max(m, b.pos.x + reach(b) / 2);
  return round3(m + width / 2 + 10);
}

export function makeBody(doc: DesignDoc, kind: Exclude<BodyKind, "combine">): Body {
  const base = {
    id: newId(),
    name: nameFor(doc, BODY_KIND_LABEL[kind] === "Extruded sketch" ? "Sketch" : BODY_KIND_LABEL[kind]),
    hidden: false,
    parent: null,
    rot: { ...ZERO },
    scale: { ...ONE },
    pivot: { ...ZERO },
    print: false,
    method: "reference" as Method,
    qty: 1,
    material: "",
  };
  switch (kind) {
    case "box": return { ...base, kind, sx: 40, sy: 40, sz: 20, pos: { x: nextX(doc, 40), y: 0, z: 10 } };
    case "cylinder": return { ...base, kind, d: 30, d2: 30, h: 20, pos: { x: nextX(doc, 30), y: 0, z: 10 } };
    case "sphere": return { ...base, kind, d: 30, pos: { x: nextX(doc, 30), y: 0, z: 15 } };
    case "extrude": return { ...base, kind, profiles: [], height: 10, pos: { x: 0, y: 0, z: 5 }, pivot: { x: 0, y: 0, z: 5 } };
  }
}

// A board: a box with a length, width and thickness in mm, lying flat on the bed, made of wood.
export function makeBoard(doc: DesignDoc, sx: number, sy: number, sz: number): Body {
  const b = makeBody(doc, "box") as Extract<Body, { kind: "box" }>;
  return { ...b, name: nameFor(doc, "Board"), method: "wood", sx, sy, sz, pos: { x: nextX(doc, sx), y: 0, z: round3(sz / 2) } };
}

export type SketchPlane = "top" | "front" | "right";
export const PLANE_LABEL: Record<SketchPlane, string> = { top: "Top (X across, Y up)", front: "Front (X across, Z up)", right: "Right (Y across, Z up)" };
// Where a sketch plane sits: the body's own X and Y become these world directions. The shape grows along the body's own Z.
export const PLANE_ROT: Record<SketchPlane, Vec> = { top: { x: 0, y: 0, z: 0 }, front: { x: 90, y: 0, z: 0 }, right: { x: 90, y: 0, z: 90 } };

export function planeOf(rot: Vec): SketchPlane | null {
  for (const p of Object.keys(PLANE_ROT) as SketchPlane[]) { const r = PLANE_ROT[p]; if (r.x === rot.x && r.y === rot.y && r.z === rot.z) return p; }
  return null;
}

export function makeSketch(doc: DesignDoc, plane: SketchPlane): Body {
  const b = makeBody(doc, "extrude");
  const rot = PLANE_ROT[plane];
  return { ...b, rot: { ...rot } };
}

export const setMethod = (doc: DesignDoc, id: string, method: Method): DesignDoc => updateBody(doc, id, { method, print: method === "print" });

export const setPose = (doc: DesignDoc, id: string, pose: { pos?: Vec; rot?: Vec }): DesignDoc => updateBody(doc, id, pose);

export const addBody = (doc: DesignDoc, b: Body): DesignDoc => (doc.bodies.length >= MAX_BODIES ? doc : { ...doc, bodies: [...doc.bodies, b] });

export function updateBody(doc: DesignDoc, id: string, patch: Partial<Body>): DesignDoc {
  return { ...doc, bodies: doc.bodies.map((b) => (b.id === id ? ({ ...b, ...patch } as Body) : b)) };
}

/* ------------------------------------------------------------------ combine / release / remove / duplicate */

export type CombineResult = { doc: DesignDoc; id: string | null; error?: string };

// Makes a new combine from two or more top level bodies. Order matters for subtract: the first body is kept and every
// other body is cut out of it. The new body starts with no move, turn or scale of its own, so nothing jumps.
export function combineBodies(doc: DesignDoc, ids: string[], op: CombineOp, pivot: Vec): CombineResult {
  const uniq = [...new Set(ids)];
  if (uniq.length < 2) return { doc, id: null, error: "Tick at least two bodies first." };
  const picked = uniq.map((id) => bodyById(doc, id));
  if (picked.some((b) => !b)) return { doc, id: null, error: "One of those bodies no longer exists." };
  if (picked.some((b) => b!.parent !== null)) return { doc, id: null, error: "A body that is already inside a combine cannot be used again. Release that combine first." };
  if (doc.bodies.length >= MAX_BODIES) return { doc, id: null, error: `A design can hold up to ${MAX_BODIES} bodies.` };
  const id = newId();
  const first = picked[0]!;
  const body: Body = {
    id,
    name: nameFor(doc, COMBINE_LABEL[op]),
    kind: "combine",
    op,
    children: uniq,
    hidden: false,
    parent: null,
    pos: { ...pivot },
    rot: { ...ZERO },
    scale: { ...ONE },
    pivot: { ...pivot },
    print: first.print,
    method: first.method,
    qty: first.qty,
    material: first.material,
  };
  const bodies = doc.bodies.map((b) => (uniq.includes(b.id) ? { ...b, parent: id, print: false, method: b.method === "print" ? ("reference" as Method) : b.method } : b)) as Body[];
  return { doc: { ...doc, bodies: [...bodies, body] }, id };
}

// Splits a combine back into its pieces, which return to where they were when they were combined. The combine's own
// move, turn and scale are dropped.
export function releaseCombine(doc: DesignDoc, id: string): DesignDoc {
  const c = bodyById(doc, id);
  if (!c || c.kind !== "combine") return doc;
  const kids = new Set(c.children);
  return { ...doc, bodies: doc.bodies.filter((b) => b.id !== id).map((b) => (kids.has(b.id) ? { ...b, parent: null } : b)) as Body[] };
}

function subtreeIds(doc: DesignDoc, id: string): string[] {
  const b = bodyById(doc, id);
  if (!b) return [];
  return [id, ...(b.kind === "combine" ? b.children.flatMap((c) => subtreeIds(doc, c)) : [])];
}

export type RemoveResult = { doc: DesignDoc; notice?: string };

// Deleting a combine deletes its pieces too. Deleting a piece inside a combine takes it out of that combine; if only one
// piece is left the combine has nothing to combine, so it is dissolved and the last piece goes back to the top level.
export function removeBody(doc: DesignDoc, id: string): RemoveResult {
  const b = bodyById(doc, id);
  if (!b) return { doc };
  const gone = new Set(subtreeIds(doc, id));
  let bodies = doc.bodies.filter((x) => !gone.has(x.id));
  let notice: string | undefined;
  if (b.parent) {
    const parent = bodies.find((x) => x.id === b.parent);
    if (parent && parent.kind === "combine") {
      const left = parent.children.filter((c) => c !== id);
      if (left.length >= 2) bodies = bodies.map((x) => (x.id === parent.id ? { ...x, children: left } : x)) as Body[];
      else {
        bodies = bodies.filter((x) => x.id !== parent.id).map((x) => (left.includes(x.id) ? { ...x, parent: parent.parent } : x)) as Body[];
        if (parent.parent) bodies = bodies.map((x) => (x.id === parent.parent && x.kind === "combine" ? { ...x, children: x.children.map((c) => (c === parent.id ? left[0] : c)) } : x)) as Body[];
        notice = `"${parent.name}" had only one body left, so it was dissolved.`;
      }
    }
  }
  return { doc: { ...doc, bodies }, notice };
}

// Copies a body and everything inside it. The copy of the top body is shifted sideways so it does not sit on the original.
export function duplicateBody(doc: DesignDoc, id: string): { doc: DesignDoc; id: string | null } {
  const src = bodyById(doc, id);
  if (!src) return { doc, id: null };
  const ids = subtreeIds(doc, id);
  if (doc.bodies.length + ids.length > MAX_BODIES) return { doc, id: null };
  const remap = new Map(ids.map((old) => [old, newId()]));
  const copies = ids.map((old) => {
    const b = bodyById(doc, old)!;
    const copy = JSON.parse(JSON.stringify(b)) as Body;
    copy.id = remap.get(old)!;
    copy.parent = old === id ? b.parent : (remap.get(b.parent ?? "") ?? null);
    if (copy.kind === "combine") copy.children = copy.children.map((c) => remap.get(c)!);
    if (old === id) {
      copy.name = nameFor(doc, b.name.replace(/ \d+$/, ""));
      copy.pos = { x: round3(b.pos.x + reach(b) + 10), y: b.pos.y, z: b.pos.z };
      copy.parent = null;
    }
    return copy;
  });
  return { doc: { ...doc, bodies: [...doc.bodies, ...copies] }, id: remap.get(id)! };
}

// Turns a body about one axis by a number of degrees, keeping the angle between -180 and 180.
export function rotateBy(doc: DesignDoc, id: string, axis: "x" | "y" | "z", deg: number): DesignDoc {
  const b = bodyById(doc, id);
  if (!b) return doc;
  const next = (((b.rot[axis] + deg) % 360) + 360) % 360;
  return updateBody(doc, id, { rot: { ...b.rot, [axis]: round3(next > 180 ? next - 360 : next) } });
}

/* ------------------------------------------------------------------ sketch profiles */

type Distribute<P> = P extends Profile ? Omit<P, "id" | "hole"> & { hole?: boolean } : never;
export type ProfileInput = Distribute<Profile>;
export const newProfile = (p: ProfileInput): Profile => ({ id: newId(), hole: false, ...p }) as Profile;

// Replaces the sketch of an extruded body. The first time a shape appears the body is placed where it was drawn, so the
// solid appears over the sketch. After that, editing the sketch never moves the body.
export function setProfiles(doc: DesignDoc, id: string, profiles: Profile[]): DesignDoc {
  const b = bodyById(doc, id);
  if (!b || b.kind !== "extrude") return doc;
  const next = profiles.slice(0, MAX_PROFILES);
  if (b.profiles.length === 0 && next.length > 0) {
    const bb = bounds(next.filter((p) => !p.hole).map((p) => profilePolygon(p)));
    if (bb) {
      const c = { x: round3((bb.min[0] + bb.max[0]) / 2), y: round3((bb.min[1] + bb.max[1]) / 2), z: round3(b.height / 2) };
      // The sketch plane runs through the origin, so the centre lands at the body's turn of c (the same as c for a top sketch).
      return updateBody(doc, id, { profiles: next, pivot: c, pos: rotateVec(c, b.rot) } as Partial<Body>);
    }
  }
  return updateBody(doc, id, { profiles: next } as Partial<Body>);
}

// Changing the height leaves the pivot and position alone, so the base of the solid stays where it is however the body
// is turned or scaled, and only the top moves.
export function setHeight(doc: DesignDoc, id: string, height: number): DesignDoc {
  const b = bodyById(doc, id);
  return !b || b.kind !== "extrude" ? doc : updateBody(doc, id, { height } as Partial<Body>);
}

/* ------------------------------------------------------------------ history */

export type History = { past: DesignDoc[]; present: DesignDoc; future: DesignDoc[] };
const LIMIT = 100;
export const startHistory = (doc: DesignDoc): History => ({ past: [], present: doc, future: [] });
export function commit(h: History, next: DesignDoc): History {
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
