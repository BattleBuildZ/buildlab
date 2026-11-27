// The sizes of a body that a person can type or drag. A box is a board: length (X), width (Y) and thickness (Z) are the
// real cut dimensions, measured along the board's own axes, so turning it never changes them. Changing one size leaves
// the other two alone and keeps the face on the minus side where it was.
import { anchorShift, type Axis } from "./frame";
import { bodyById, updateBody } from "./ops";
import { MAX_DIM, MAX_SCALE, MIN_DIM, MIN_SCALE, round3, type Body, type DesignDoc, type Vec } from "./types";

export type DimDef = {
  key: string;
  label: string;
  value: number; // mm, as built: the body's number times its scale
  axis: Axis | null; // the body's own axis the size runs along; null for a diameter
  min: number;
  max: number;
};

const AX = ["x", "y", "z"] as const;
const scaleOf = (b: Body, a: Axis) => b.scale[AX[a]];
const lim = { min: MIN_DIM, max: MAX_DIM };

export function dimsOf(b: Body): DimDef[] {
  switch (b.kind) {
    case "box":
      return [
        { key: "sx", label: "Length", value: round3(b.sx * b.scale.x), axis: 0, ...lim },
        { key: "sy", label: "Width", value: round3(b.sy * b.scale.y), axis: 1, ...lim },
        { key: "sz", label: "Thickness", value: round3(b.sz * b.scale.z), axis: 2, ...lim },
      ];
    case "cylinder":
      return [
        { key: "d", label: b.d === b.d2 ? "Diameter" : "Bottom diameter", value: round3(b.d * Math.max(b.scale.x, b.scale.y)), axis: null, ...lim },
        { key: "h", label: "Height", value: round3(b.h * b.scale.z), axis: 2, ...lim },
      ];
    case "sphere":
      return [{ key: "d", label: "Diameter", value: round3(b.d * Math.max(b.scale.x, b.scale.y, b.scale.z)), axis: null, ...lim }];
    case "extrude":
      return [{ key: "height", label: "Height", value: round3(b.height * b.scale.z), axis: 2, ...lim }];
    case "combine":
      return [];
  }
}

// Sets one size. With `proportional` every size of the body is multiplied by the same factor about its centre; without it
// only this size changes, and the face on the minus side stays put.
export function setDim(doc: DesignDoc, id: string, key: string, mm: number, proportional = false): DesignDoc {
  const b = bodyById(doc, id);
  if (!b || !Number.isFinite(mm)) return doc;
  const def = dimsOf(b).find((d) => d.key === key);
  if (!def || mm < def.min || mm > def.max) return doc;
  if (proportional) {
    const k = mm / def.value;
    if (!(k > 0) || Math.abs(k - 1) < 1e-9) return doc;
    switch (b.kind) {
      case "box": return updateBody(doc, id, { sx: round3(b.sx * k), sy: round3(b.sy * k), sz: round3(b.sz * k) });
      case "cylinder": return updateBody(doc, id, { d: round3(b.d * k), d2: round3(b.d2 * k), h: round3(b.h * k) });
      case "sphere": return updateBody(doc, id, { d: round3(b.d * k) });
      case "extrude": {
        const s = (v: number) => round3(Math.min(MAX_SCALE, Math.max(MIN_SCALE, v * k)));
        return updateBody(doc, id, { scale: { x: s(b.scale.x), y: s(b.scale.y), z: s(b.scale.z) } });
      }
      default: return doc;
    }
  }
  const param = (a: Axis | null) => round3(mm / (a === null ? Math.max(b.scale.x, b.scale.y) : scaleOf(b, a)));
  const grow = mm - def.value;
  const shifted = (a: Axis): Vec => {
    const s = anchorShift(b, a, grow);
    return { x: round3(b.pos.x + s.x), y: round3(b.pos.y + s.y), z: round3(b.pos.z + s.z) };
  };
  switch (b.kind) {
    case "box": {
      const a = def.axis as Axis;
      return updateBody(doc, id, { [key]: param(a), pos: shifted(a) } as Partial<Body>);
    }
    case "cylinder": {
      if (key === "h") return updateBody(doc, id, { h: param(2), pos: shifted(2) });
      // a plain cylinder keeps top and bottom the same; a cone changes only its bottom
      return updateBody(doc, id, b.d === b.d2 ? { d: param(null), d2: param(null) } : { d: param(null) });
    }
    case "sphere": return updateBody(doc, id, { d: param(null) });
    case "extrude": return updateBody(doc, id, { height: param(2) }); // the base stays: pos and pivot are not touched
    default: return doc;
  }
}
