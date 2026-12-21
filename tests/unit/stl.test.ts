import { describe, expect, it } from "vitest";
import { checkMesh, parseStl, stlBinary, type Tris } from "@/lib/design/stl";

// A 30 x 20 x 10 mm box from the origin, 12 outward-facing triangles.
function box(x: number, y: number, z: number): Tris {
  const v = [[0, 0, 0], [x, 0, 0], [x, y, 0], [0, y, 0], [0, 0, z], [x, 0, z], [x, y, z], [0, y, z]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return new Float32Array(f.flatMap((t) => t.flatMap((i) => v[i])));
}

describe("STL", () => {
  it("reports a closed solid with its true size and volume", () => {
    const rep = checkMesh(box(30, 20, 10));
    expect(rep.closed).toBe(true);
    expect(rep.min).toEqual([0, 0, 0]);
    expect(rep.max).toEqual([30, 20, 10]);
    expect(rep.volume).toBeCloseTo(6000, 3);
    expect(rep.triangles).toBe(12);
  });
  it("flags an open mesh", () => {
    expect(checkMesh(box(30, 20, 10).slice(0, 9 * 11)).closed).toBe(false);
  });
  it("writes a binary STL that reads back to the same triangles", () => {
    const tris = box(30, 20, 10);
    const bytes = stlBinary(tris);
    expect(bytes.byteLength).toBe(84 + 12 * 50);
    expect(Array.from(parseStl(bytes))).toEqual(Array.from(tris));
  });
  it("rejects a file that is not a binary STL", () => {
    expect(() => parseStl(new Uint8Array(90))).toThrow();
  });
});
