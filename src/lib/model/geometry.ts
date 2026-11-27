// STL export geometry, independent of three.js and of where a piece sits in the assembly.
//
// Each part is built in its own local frame, in millimetres, with its bounding box starting at the origin (0, 0, 0)
// and printed the way slicers expect (Z up, flat side on the bed):
//   box:      X = length, Y = width, Z = thickness
//   cylinder: X and Y = diameter, Z = length (stands upright)
// Position and rotation in the model are never applied, so every export is the part's true size.
import type { Piece } from "./types";
import { MAX_DIM, MIN_DIM } from "./types";

export const CYLINDER_SEGMENTS = 96;
export type Tris = Float32Array; // 9 numbers per triangle, counter-clockwise seen from outside

function box(lx: number, ly: number, lz: number): Tris {
  const v = (x: number, y: number, z: number) => [x * lx, y * ly, z * lz];
  const quads: number[][][] = [
    [v(0, 0, 0), v(0, 1, 0), v(1, 1, 0), v(1, 0, 0)], // bottom, normal -Z
    [v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)], // top, +Z
    [v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)], // front, -Y
    [v(0, 1, 0), v(0, 1, 1), v(1, 1, 1), v(1, 1, 0)], // back, +Y
    [v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0)], // left, -X
    [v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)], // right, +X
  ];
  const out: number[] = [];
  for (const [a, b, c, d] of quads) out.push(...a, ...b, ...c, ...a, ...c, ...d);
  return Float32Array.from(out);
}

function cylinder(d: number, h: number, seg = CYLINDER_SEGMENTS): Tris {
  const r = d / 2;
  const ring = (i: number): [number, number] => [r + r * Math.cos((2 * Math.PI * i) / seg), r + r * Math.sin((2 * Math.PI * i) / seg)];
  const out: number[] = [];
  const cb = [r, r, 0], ct = [r, r, h];
  for (let i = 0; i < seg; i++) {
    const [x0, y0] = ring(i), [x1, y1] = ring((i + 1) % seg);
    out.push(...cb, x1, y1, 0, x0, y0, 0); // bottom fan, normal -Z
    out.push(...ct, x0, y0, h, x1, y1, h); // top fan, +Z
    out.push(x0, y0, 0, x1, y1, 0, x1, y1, h, x0, y0, 0, x1, y1, h, x0, y0, h); // side, outward
  }
  return Float32Array.from(out);
}

export function exportDims(p: Pick<Piece, "shape" | "length" | "width" | "thickness" | "diameter">) {
  return p.shape === "cylinder" ? { x: p.diameter, y: p.diameter, z: p.length } : { x: p.length, y: p.width, z: p.thickness };
}

export function pieceTriangles(p: Pick<Piece, "shape" | "length" | "width" | "thickness" | "diameter">): Tris {
  return p.shape === "cylinder" ? cylinder(p.diameter, p.length) : box(p.length, p.width, p.thickness);
}

/* ------------------------------------------------------------------ binary STL */

export function stlBinary(tris: Tris, header = "BuildLab"): Uint8Array {
  const n = tris.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const enc = new TextEncoder().encode(header.slice(0, 79));
  new Uint8Array(buf).set(enc, 0);
  dv.setUint32(80, n, true);
  let o = 84;
  for (let i = 0; i < n; i++) {
    const t = tris.subarray(i * 9, i * 9 + 9);
    const ux = t[3] - t[0], uy = t[4] - t[1], uz = t[5] - t[2];
    const vx = t[6] - t[0], vy = t[7] - t[1], vz = t[8] - t[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (const f of [nx, ny, nz, ...t]) { dv.setFloat32(o, f, true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}

export function parseStl(bytes: Uint8Array): Tris {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = dv.getUint32(80, true);
  if (84 + n * 50 !== bytes.byteLength) throw new Error("Not a binary STL of the expected length.");
  const out = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) out[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true);
  return out;
}

/* ------------------------------------------------------------------ closed-mesh check */

export type MeshReport = { closed: boolean; volume: number; min: [number, number, number]; max: [number, number, number]; triangles: number };

// A mesh is closed when every edge is used by exactly two triangles, once in each direction, and it encloses a
// positive volume (so the faces point outward). Vertices are matched on a 1e-4 mm grid.
export function checkMesh(tris: Tris): MeshReport {
  const key = (x: number, y: number, z: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
  const edges = new Map<string, number>();
  let vol = 0;
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const n = tris.length / 9;
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => [tris[i * 9 + k * 3], tris[i * 9 + k * 3 + 1], tris[i * 9 + k * 3 + 2]]);
    for (const q of p) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], q[a]); max[a] = Math.max(max[a], q[a]); }
    const ks = p.map((q) => key(q[0], q[1], q[2]));
    for (let k = 0; k < 3; k++) {
      const e = `${ks[k]}>${ks[(k + 1) % 3]}`;
      edges.set(e, (edges.get(e) ?? 0) + 1);
    }
    const [a, b, c] = p;
    vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  let closed = n > 0;
  for (const [e, c] of edges) {
    const [a, b] = e.split(">");
    if (c !== 1 || edges.get(`${b}>${a}`) !== 1) { closed = false; break; }
  }
  return { closed: closed && vol > 0, volume: vol, min, max, triangles: n };
}

/* ------------------------------------------------------------------ what can and cannot be exported */

export type ExportProblem = { id: string; name: string; reason: string };

export function exportProblem(p: Piece): string | null {
  if (p.method !== "print") return "It is not marked as a 3D printed part.";
  const d = exportDims(p);
  for (const v of [d.x, d.y, d.z]) {
    if (!Number.isFinite(v) || v < MIN_DIM) return "A dimension is missing or smaller than 0.1 mm.";
    if (v > MAX_DIM) return "A dimension is larger than 20 m.";
  }
  const rep = checkMesh(pieceTriangles(p));
  if (!rep.closed) return "Its mesh is not a closed solid.";
  return null;
}

// Print parts in the model that cannot be exported, with the reason, so the user sees the part names.
export function printableProblems(pieces: Piece[]): ExportProblem[] {
  return pieces.filter((p) => p.method === "print").flatMap((p) => {
    const reason = exportProblem(p);
    return reason ? [{ id: p.id, name: p.name, reason }] : [];
  });
}

export const stlFilename = (name: string, p: Pick<Piece, "shape" | "length" | "width" | "thickness" | "diameter">) => {
  const d = exportDims(p);
  const dims = [d.x, d.y, d.z].map((v) => parseFloat(v.toFixed(2))).join("x");
  const base = name.normalize("NFKD").replace(/[^\w.\- ]+/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-").slice(0, 80) || "part";
  return `${base}_${dims}mm.stl`;
};

export const bedWarning = (p: Pick<Piece, "shape" | "length" | "width" | "thickness" | "diameter">, bed = 256) => {
  const d = exportDims(p);
  return d.x > bed || d.y > bed || d.z > bed ? `Larger than a ${bed} mm print bed in at least one direction.` : null;
};
