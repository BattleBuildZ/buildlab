// The 3D model document. Geometry is in millimetres everywhere in here. Nothing in this folder converts to inches
// for storage: inches only ever appear as a read-only display next to a millimetre value.
import { z } from "zod";

export const MODEL_SCHEMA = 1;
export const MAX_PIECES = 500;
export const MIN_DIM = 0.1;
export const MAX_DIM = 20000;
export const MAX_POS = 100000;

export const SHAPES = ["box", "cylinder"] as const;
export type Shape = (typeof SHAPES)[number];
export const METHODS = ["wood", "print", "reference"] as const;
export type Method = (typeof METHODS)[number];

export const SHAPE_LABEL: Record<Shape, string> = { box: "Board / box", cylinder: "Cylinder" };
export const METHOD_LABEL: Record<Method, string> = { wood: "Wood (cut list)", print: "3D printed", reference: "Reference only" };

export type Vec = { x: number; y: number; z: number };

// A box uses length (along its own X), width (own Z) and thickness (own Y). A cylinder uses diameter and length, with
// its axis along its own X. These are the piece's own axes: rotating the piece in the scene never changes them.
export type Piece = {
  id: string;
  name: string;
  shape: Shape;
  method: Method;
  material: string;
  group: string;
  length: number;
  width: number;
  thickness: number;
  diameter: number;
  pos: Vec; // centre of the piece, mm. Y is up.
  rot: Vec; // degrees about X, Y, Z (applied in that order)
  hidden: boolean;
};

export type ModelDoc = { schema: typeof MODEL_SCHEMA; pieces: Piece[] };

export const emptyModel = (): ModelDoc => ({ schema: MODEL_SCHEMA, pieces: [] });

const num = (min: number, max: number) => z.number().finite().min(min).max(max);
const vec = (lim: number) => z.object({ x: num(-lim, lim), y: num(-lim, lim), z: num(-lim, lim) });

export const pieceSchema = z.object({
  id: z.string().min(1).max(64).regex(/^[\w-]+$/),
  name: z.string().trim().min(1).max(160),
  shape: z.enum(SHAPES),
  method: z.enum(METHODS),
  material: z.string().trim().max(160),
  group: z.string().trim().max(160),
  length: num(MIN_DIM, MAX_DIM),
  width: num(MIN_DIM, MAX_DIM),
  thickness: num(MIN_DIM, MAX_DIM),
  diameter: num(MIN_DIM, MAX_DIM),
  pos: vec(MAX_POS),
  rot: vec(3600),
  hidden: z.boolean(),
});

export const modelSchema = z
  .object({ schema: z.literal(MODEL_SCHEMA), pieces: z.array(pieceSchema).max(MAX_PIECES, `A model can hold up to ${MAX_PIECES} pieces.`) })
  .superRefine((doc, ctx) => {
    const seen = new Set<string>();
    doc.pieces.forEach((p, i) => {
      if (seen.has(p.id)) ctx.addIssue({ code: "custom", message: "Two pieces share an id.", path: ["pieces", i, "id"] });
      seen.add(p.id);
    });
  });

export type DimKey = "length" | "width" | "thickness" | "diameter";
export type DimEntry = { key: DimKey; label: string; mm: number };

// The labelled dimensions a piece contributes to the cut list and to the inspector, in reading order.
export function pieceDims(p: Pick<Piece, "shape" | "length" | "width" | "thickness" | "diameter">): DimEntry[] {
  return p.shape === "cylinder"
    ? [
        { key: "diameter", label: "diameter", mm: p.diameter },
        { key: "length", label: "length", mm: p.length },
      ]
    : [
        { key: "length", label: "length", mm: p.length },
        { key: "width", label: "width", mm: p.width },
        { key: "thickness", label: "thickness", mm: p.thickness },
      ];
}

export const round3 = (n: number) => Math.round(n * 1000) / 1000;
export const MM_PER_IN = 25.4;
// Display only. Never written into a cut list inch field.
export const mmToInDisplay = (mm: number) => String(parseFloat((mm / MM_PER_IN).toFixed(4)));
