import { describe, expect, it } from "vitest";
import { checkMesh, exportProblem, parseStl, pieceTriangles, printableProblems, stlBinary, stlFilename } from "@/lib/model/geometry";
import { makePiece } from "@/lib/model/ops";
import type { Piece } from "@/lib/model/types";

const box = (over: Partial<Piece> = {}): Piece => ({ ...makePiece([], { shape: "box", method: "print", name: "Test box" }), length: 30, width: 20, thickness: 10, ...over });

describe("STL geometry", () => {
  it("exports a 30 x 20 x 10 mm box at its true size, from the origin, as a closed solid", () => {
    const rep = checkMesh(pieceTriangles(box()));
    expect(rep.closed).toBe(true);
    expect(rep.min).toEqual([0, 0, 0]);
    expect(rep.max).toEqual([30, 20, 10]);
    expect(rep.volume).toBeCloseTo(6000, 3);
    expect(rep.triangles).toBe(12);
  });
  it("is unaffected by where or how the piece sits in the assembly", () => {
    const moved = box({ pos: { x: 900, y: -40, z: 12 }, rot: { x: 30, y: 45, z: 90 } });
    expect(Array.from(pieceTriangles(moved))).toEqual(Array.from(pieceTriangles(box())));
  });
  it("builds a closed upright cylinder with the right size and nearly the right volume", () => {
    const c = box({ shape: "cylinder", diameter: 20, length: 50 });
    const rep = checkMesh(pieceTriangles(c));
    expect(rep.closed).toBe(true);
    expect(rep.max[0]).toBeCloseTo(20, 3);
    expect(rep.max[1]).toBeCloseTo(20, 3);
    expect(rep.max[2]).toBeCloseTo(50, 3);
    const exact = Math.PI * 10 * 10 * 50;
    expect(rep.volume).toBeLessThan(exact);
    expect(rep.volume).toBeGreaterThan(exact * 0.99);
  });
  it("writes a binary STL that reads back to the same triangles", () => {
    const tris = pieceTriangles(box());
    const bytes = stlBinary(tris);
    expect(bytes.byteLength).toBe(84 + 12 * 50);
    expect(Array.from(parseStl(bytes))).toEqual(Array.from(tris));
  });
  it("names the files with their size and refuses pieces that cannot be exported", () => {
    expect(stlFilename("Bracket (left)", box())).toBe("Bracket-left_30x20x10mm.stl");
    const bad = box({ name: "Broken", length: Number.NaN });
    expect(exportProblem(bad)).toMatch(/dimension/);
    const wood = box({ name: "Plank", method: "wood" });
    expect(printableProblems([bad, wood, box()]).map((p) => p.name)).toEqual(["Broken"]);
  });
});
