// Binary STL read/write and a closed-mesh check. Independent of three.js; all numbers are millimetres.

export type Tris = Float32Array; // 9 numbers per triangle, counter-clockwise seen from outside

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
