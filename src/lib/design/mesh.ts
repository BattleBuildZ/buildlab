// Mesh helpers with no WASM and no browser: a display mesh as it comes out of the engine, and the conversions the
// exporters need. Triangles are 9 numbers each, counter-clockwise seen from outside, in millimetres.
export type Tris = Float32Array;
export type Tuple3 = [number, number, number];
export type BodyMesh = { positions: Float32Array; normals: Float32Array; indices: Uint32Array };

export function trisOf(m: Pick<BodyMesh, "positions" | "indices">): Tris {
  const n = m.indices.length / 3;
  const out = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const v = m.indices[i * 3 + k] * 3;
      out[i * 9 + k * 3] = m.positions[v];
      out[i * 9 + k * 3 + 1] = m.positions[v + 1];
      out[i * 9 + k * 3 + 2] = m.positions[v + 2];
    }
  }
  return out;
}

export function triBounds(t: Tris): { min: Tuple3; max: Tuple3 } {
  const min: Tuple3 = [Infinity, Infinity, Infinity], max: Tuple3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i += 3) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], t[i + a]); max[a] = Math.max(max[a], t[i + a]); }
  return { min, max };
}

// The frame every STL is written in: the part's lowest corner sits at the origin, so the file opens on the bed.
export function toPrintFrame(t: Tris): Tris {
  const { min } = triBounds(t);
  const out = new Float32Array(t.length);
  for (let i = 0; i < t.length; i += 3) for (let a = 0; a < 3; a++) out[i + a] = t[i + a] - min[a];
  return out;
}

// Shared-vertex form for 3MF and OBJ. Vertices closer than 0.0001 mm are the same vertex, and triangles that collapse
// to a line are dropped, so the mesh stays a closed solid in other programs.
export function weld(t: Tris): { verts: number[]; tris: number[] } {
  const verts: number[] = [];
  const map = new Map<string, number>();
  const idx = (x: number, y: number, z: number) => {
    const k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let i = map.get(k);
    if (i === undefined) { i = verts.length / 3; map.set(k, i); verts.push(Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4, Math.round(z * 1e4) / 1e4); }
    return i;
  };
  const tris: number[] = [];
  for (let i = 0; i < t.length; i += 9) {
    const a = idx(t[i], t[i + 1], t[i + 2]), b = idx(t[i + 3], t[i + 4], t[i + 5]), c = idx(t[i + 6], t[i + 7], t[i + 8]);
    if (a !== b && b !== c && a !== c) tris.push(a, b, c);
  }
  return { verts, tris };
}
