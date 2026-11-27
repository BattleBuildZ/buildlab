// The saved design document for the 3D design tool. Everything is in millimetres. Inches only ever appear as a
// read-only display next to a millimetre value (see mmToInDisplay in lib/model/types). Z is up, the XY plane is the
// print bed, and a sketch is drawn on the XY plane and extruded along +Z.
import { z } from "zod";

export const DESIGN_SCHEMA = 1;
export const MAX_BODIES = 200;
export const MAX_PROFILES = 100;
export const MAX_POINTS = 400;
export const MIN_DIM = 0.01;
export const MAX_DIM = 20000;
export const MAX_POS = 100000;
export const MIN_SCALE = 0.001;
export const MAX_SCALE = 1000;
export const MAX_DEPTH = 24;

export type Vec = { x: number; y: number; z: number };
// A point of a sketch outline. `b` is the bulge of the segment that leaves this point: tan(angle / 4) of the arc that
// replaces the straight line to the next point, positive counter-clockwise, 0 or missing for a straight line.
export type Pt = { x: number; y: number; b?: number };

export type Profile = { id: string; hole: boolean } & (
  | { kind: "rect"; x: number; y: number; w: number; h: number } // x, y is the lower-left corner
  | { kind: "circle"; cx: number; cy: number; d: number }
  | { kind: "ngon"; cx: number; cy: number; d: number; n: number; rot: number } // d is the diameter through the corners
  | { kind: "poly"; pts: Pt[] } // always closed
);
export type ProfileKind = Profile["kind"];

export type CombineOp = "union" | "subtract" | "intersect";
export const COMBINE_LABEL: Record<CombineOp, string> = { union: "Union", subtract: "Subtract", intersect: "Intersect" };

export type BodyShape =
  | { kind: "box"; sx: number; sy: number; sz: number }
  | { kind: "cylinder"; d: number; d2: number; h: number } // d2 is the top diameter; the same as d for a plain cylinder
  | { kind: "sphere"; d: number }
  | { kind: "extrude"; profiles: Profile[]; height: number }
  | { kind: "combine"; op: CombineOp; children: string[] };
export type BodyKind = BodyShape["kind"];

// How a body is made. Wood goes to the project's cut list, 3D print goes to the Print Checklist, reference is only
// there to see (a wall, a door, a hand). Older designs have no `method`; it is worked out from the printed flag.
export type Method = "wood" | "print" | "reference";
export const METHODS: Method[] = ["wood", "print", "reference"];
export const METHOD_LABEL: Record<Method, string> = { wood: "Wood", print: "3D print", reference: "Reference" };
export const methodOf = (b: { method?: Method; print: boolean }): Method => b.method ?? (b.print ? "print" : "reference");

export type Body = {
  id: string;
  name: string;
  hidden: boolean;
  parent: string | null; // the combine that consumed this body, or null for a top level body
  // World placement. The final shape is: shift by -pivot, scale about the origin, rotate, then shift by pos. So `pos` is
  // where the pivot point lands, and scale and rotation turn the body about that point.
  pos: Vec;
  rot: Vec; // degrees, turned about X, then Y, then Z
  scale: Vec; // factors along the body's own axes
  pivot: Vec; // a point in the body's own coordinates; 0,0,0 for the centred primitives
  print: boolean; // include in "send to the print checklist"; always the same as method === "print"
  method?: Method;
  qty: number;
  material: string;
} & BodyShape;

export type DesignDoc = { schema: typeof DESIGN_SCHEMA; bodies: Body[] };
export const emptyDesign = (): DesignDoc => ({ schema: DESIGN_SCHEMA, bodies: [] });

const num = (min: number, max: number) => z.number().finite().min(min).max(max);
const vec = (lim: number) => z.object({ x: num(-lim, lim), y: num(-lim, lim), z: num(-lim, lim) });
const ident = z.string().min(1).max(64).regex(/^[\w-]+$/);
const coord = num(-MAX_POS, MAX_POS);
const size = num(MIN_DIM, MAX_DIM);

const pt = z.object({ x: coord, y: coord, b: num(-100, 100).optional() });
const profileBase = { id: ident, hole: z.boolean() };
export const profileSchema = z.discriminatedUnion("kind", [
  z.object({ ...profileBase, kind: z.literal("rect"), x: coord, y: coord, w: size, h: size }),
  z.object({ ...profileBase, kind: z.literal("circle"), cx: coord, cy: coord, d: size }),
  z.object({ ...profileBase, kind: z.literal("ngon"), cx: coord, cy: coord, d: size, n: z.number().int().min(3).max(64), rot: num(-3600, 3600) }),
  z.object({ ...profileBase, kind: z.literal("poly"), pts: z.array(pt).min(3).max(MAX_POINTS) }),
]);

const bodyBase = {
  id: ident,
  name: z.string().trim().min(1).max(160),
  hidden: z.boolean(),
  parent: ident.nullable(),
  pos: vec(MAX_POS),
  rot: vec(3600),
  scale: z.object({ x: num(MIN_SCALE, MAX_SCALE), y: num(MIN_SCALE, MAX_SCALE), z: num(MIN_SCALE, MAX_SCALE) }),
  pivot: vec(MAX_POS),
  print: z.boolean(),
  method: z.enum(["wood", "print", "reference"]).optional(),
  qty: z.number().int().min(1).max(999),
  material: z.string().trim().max(160),
};

export const bodySchema = z.discriminatedUnion("kind", [
  z.object({ ...bodyBase, kind: z.literal("box"), sx: size, sy: size, sz: size }),
  z.object({ ...bodyBase, kind: z.literal("cylinder"), d: size, d2: num(0, MAX_DIM), h: size }),
  z.object({ ...bodyBase, kind: z.literal("sphere"), d: size }),
  z.object({ ...bodyBase, kind: z.literal("extrude"), profiles: z.array(profileSchema).max(MAX_PROFILES), height: size }),
  z.object({ ...bodyBase, kind: z.literal("combine"), op: z.enum(["union", "subtract", "intersect"]), children: z.array(ident).min(2).max(MAX_BODIES) }),
]);

export const designSchema = z
  .object({ schema: z.literal(DESIGN_SCHEMA), bodies: z.array(bodySchema).max(MAX_BODIES, `A design can hold up to ${MAX_BODIES} bodies.`) })
  .superRefine((doc, ctx) => {
    const byId = new Map<string, (typeof doc.bodies)[number]>();
    doc.bodies.forEach((b, i) => {
      if (byId.has(b.id)) ctx.addIssue({ code: "custom", message: "Two bodies share an id.", path: ["bodies", i, "id"] });
      byId.set(b.id, b);
    });
    const parentOf = new Map<string, string>();
    doc.bodies.forEach((b, i) => {
      if (b.kind === "combine") {
        if (new Set(b.children).size !== b.children.length) ctx.addIssue({ code: "custom", message: "A combine lists the same body twice.", path: ["bodies", i, "children"] });
        for (const c of b.children) {
          const child = byId.get(c);
          if (!child) ctx.addIssue({ code: "custom", message: "A combine refers to a body that does not exist.", path: ["bodies", i, "children"] });
          else if (child.parent !== b.id) ctx.addIssue({ code: "custom", message: "A combine and its child disagree about who owns whom.", path: ["bodies", i, "children"] });
          if (parentOf.has(c)) ctx.addIssue({ code: "custom", message: "A body belongs to two combines.", path: ["bodies", i, "children"] });
          parentOf.set(c, b.id);
        }
      }
    });
    doc.bodies.forEach((b, i) => {
      if (b.parent && (byId.get(b.parent)?.kind !== "combine" || !(byId.get(b.parent) as { children: string[] }).children.includes(b.id))) {
        ctx.addIssue({ code: "custom", message: "A body names a parent that does not list it.", path: ["bodies", i, "parent"] });
      }
    });
    // No loops and no runaway nesting.
    for (const b of doc.bodies) {
      let depth = 0;
      let cur: string | undefined = b.id;
      while (cur && parentOf.has(cur)) {
        cur = parentOf.get(cur);
        if (++depth > MAX_DEPTH || cur === b.id) {
          ctx.addIssue({ code: "custom", message: "Combines are nested too deeply or loop back on themselves.", path: ["bodies"] });
          return;
        }
      }
    }
  });

export const BODY_KIND_LABEL: Record<BodyKind, string> = { box: "Box", cylinder: "Cylinder", sphere: "Sphere", extrude: "Extruded sketch", combine: "Combine" };
export const round3 = (n: number) => Math.round(n * 1000) / 1000;
