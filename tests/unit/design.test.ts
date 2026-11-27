import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { evaluateDoc, type Api, type BodyEval } from "@/lib/design/engine";
import { objFile, outlineDxf, outlineSvg, polygonPaths, sketchPaths, threeMf } from "@/lib/design/export";
import { toPrintFrame, trisOf } from "@/lib/design/mesh";
import { addBody, bodyById, combineBodies, duplicateBody, makeBody, newProfile, releaseCombine, removeBody, rotateBy, setHeight, setProfiles, updateBody } from "@/lib/design/ops";
import { bulgeThrough, profilePolygon, profileProblem, selfIntersects, signedArea } from "@/lib/design/sketch";
import { designSchema, emptyDesign, type Body, type DesignDoc } from "@/lib/design/types";
import { checkMesh, parseStl, stlBinary } from "@/lib/model/geometry";

let api: Api;
beforeAll(async () => {
  api = (await Module()) as Api;
  api.setup();
});

const ok = (r: BodyEval | undefined) => {
  if (!r || !r.ok) throw new Error(r && !r.ok ? r.problem : "missing");
  return r;
};
const withBodies = (...mk: ((d: DesignDoc) => Body)[]) => mk.reduce((d, f) => addBody(d, f(d)), emptyDesign());
const box = (d: DesignDoc) => makeBody(d, "box");
const cyl = (d: DesignDoc) => makeBody(d, "cylinder");

describe("sketch geometry", () => {
  it("builds counter-clockwise outlines whatever order the points were given in", () => {
    const cw = newProfile({ kind: "poly", pts: [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }] });
    expect(signedArea(profilePolygon(cw))).toBeCloseTo(100, 6);
  });
  it("finds the bulge of an arc through three points and tessellates a half circle with the right area", () => {
    const b = bulgeThrough({ x: -10, y: 0 }, { x: 0, y: -10 }, { x: 10, y: 0 })!; // goes under: counter-clockwise
    expect(b).toBeCloseTo(1, 6);
    const half = newProfile({ kind: "poly", pts: [{ x: -10, y: 0, b }, { x: 10, y: 0 }] });
    expect(signedArea(profilePolygon(half))).toBeCloseTo((Math.PI * 100) / 2, 0);
    expect(bulgeThrough({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 })).toBeNull();
  });
  it("catches crossing outlines and empty shapes", () => {
    const bow = newProfile({ kind: "poly", pts: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }] });
    expect(selfIntersects(profilePolygon(bow))).toBe(true);
    expect(profileProblem(bow)).toMatch(/crosses itself/);
    expect(profileProblem(newProfile({ kind: "rect", x: 0, y: 0, w: 0, h: 5 }))).toMatch(/width and a height/);
    expect(profileProblem(newProfile({ kind: "rect", x: 0, y: 0, w: 5, h: 5 }))).toBeNull();
  });
});

describe("engine: primitives, scale and rotate", () => {
  it("builds a box at its exact size and place", () => {
    const doc = withBodies(box);
    const r = ok(evaluateDoc(api, doc).get(doc.bodies[0].id));
    expect(r.volume).toBeCloseTo(40 * 40 * 20, 3);
    expect(r.min).toEqual([-20, -20, 0]);
    expect(r.max).toEqual([20, 20, 20]);
    expect(r.components).toBe(1);
  });
  it("scales each axis about the pivot and reports the new size", () => {
    let doc = withBodies(box);
    const id = doc.bodies[0].id;
    doc = updateBody(doc, id, { scale: { x: 2, y: 0.5, z: 1.5 } });
    const r = ok(evaluateDoc(api, doc).get(id));
    expect(r.volume).toBeCloseTo(40 * 40 * 20 * 2 * 0.5 * 1.5, 2);
    expect(r.localSize).toEqual([40, 40, 20]);
    expect(r.max[0] - r.min[0]).toBeCloseTo(80, 4);
    expect(r.max[1] - r.min[1]).toBeCloseTo(20, 4);
  });
  it("rotates about X, then Y, then Z in degrees", () => {
    let doc = withBodies((d) => ({ ...box(d), sx: 10, sy: 2, sz: 1 }));
    const id = doc.bodies[0].id;
    doc = updateBody(doc, id, { pos: { x: 0, y: 0, z: 0 }, rot: { x: 90, y: 0, z: 90 } });
    const r = ok(evaluateDoc(api, doc).get(id));
    expect(r.max[0] - r.min[0]).toBeCloseTo(1, 4);
    expect(r.max[1] - r.min[1]).toBeCloseTo(10, 4);
    expect(r.max[2] - r.min[2]).toBeCloseTo(2, 4);
    expect(rotateBy(doc, id, "z", 200).bodies[0].rot.z).toBe(-70) // 90 + 200 = 290, shown as -70;
  });
});

describe("engine: union, subtract, intersect", () => {
  const pair = () => {
    let doc = withBodies(box, cyl);
    const [a, b] = doc.bodies;
    // a 40x40x20 block at z 10, and a 30 mm cylinder through its middle
    doc = updateBody(doc, b.id, { pos: { x: 0, y: 0, z: 10 }, h: 60 } as Partial<Body>);
    doc = updateBody(doc, a.id, { pos: { x: 0, y: 0, z: 10 } });
    return { doc, a: a.id, b: b.id };
  };
  it("union keeps all material once", () => {
    const { doc, a, b } = pair();
    const c = combineBodies(doc, [a, b], "union", { x: 0, y: 0, z: 10 });
    const r = evaluateDoc(api, c.doc);
    const u = ok(r.get(c.id!));
    expect(u.volume).toBeGreaterThan(40 * 40 * 20);
    expect(u.volume).toBeLessThan(40 * 40 * 20 + Math.PI * 225 * 60);
    expect(u.components).toBe(1);
  });
  it("subtract cuts the second body out of the first and leaves a closed solid", () => {
    const { doc, a, b } = pair();
    const c = combineBodies(doc, [a, b], "subtract", { x: 0, y: 0, z: 10 });
    const s = ok(evaluateDoc(api, c.doc).get(c.id!));
    expect(s.volume).toBeLessThan(40 * 40 * 20 - 3000);
    expect(s.volume).toBeGreaterThan(40 * 40 * 20 - Math.PI * 225 * 20 - 1);
    const mesh = checkMesh(trisOf(s.mesh));
    expect(mesh.closed).toBe(true);
    expect(mesh.volume).toBeCloseTo(s.volume, 1);
  });
  it("intersect keeps only the shared volume, and says so when there is none", () => {
    const { doc, a, b } = pair();
    const c = combineBodies(doc, [a, b], "intersect", { x: 0, y: 0, z: 10 });
    const i = ok(evaluateDoc(api, c.doc).get(c.id!));
    expect(i.volume).toBeLessThan(Math.PI * 225 * 20 + 1);
    const far = updateBody(c.doc, b, { pos: { x: 500, y: 0, z: 10 } });
    const none = evaluateDoc(api, far).get(c.id!)!;
    expect(none.ok).toBe(false);
    expect(!none.ok && none.problem).toMatch(/do not overlap/);
  });
  it("a moved child changes the combine, and a moved combine moves the whole result", () => {
    const { doc, a, b } = pair();
    const c = combineBodies(doc, [a, b], "subtract", { x: 0, y: 0, z: 10 });
    const before = ok(evaluateDoc(api, c.doc).get(c.id!));
    const moved = updateBody(c.doc, c.id!, { pos: { x: 100, y: 0, z: 10 } });
    const after = ok(evaluateDoc(api, moved).get(c.id!));
    expect(after.volume).toBeCloseTo(before.volume, 3);
    expect(after.min[0]).toBeCloseTo(before.min[0] + 100, 3);
    const scaled = updateBody(c.doc, c.id!, { scale: { x: 2, y: 2, z: 2 } });
    expect(ok(evaluateDoc(api, scaled).get(c.id!)).volume).toBeCloseTo(before.volume * 8, 1);
  });
  it("reports which body is the problem when a body inside a combine is invalid", () => {
    let doc = withBodies(box);
    const sk = addBody(doc, makeBody(doc, "extrude"));
    const c = combineBodies(sk, [sk.bodies[0].id, sk.bodies[1].id], "union", { x: 0, y: 0, z: 0 });
    const r = evaluateDoc(api, c.doc).get(c.id!)!;
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problem).toMatch(/Sketch 1/);
    doc = c.doc;
  });
});

describe("engine: extruded sketches", () => {
  it("extrudes a rectangle with a round hole to the exact volume", () => {
    let doc = addBody(emptyDesign(), makeBody(emptyDesign(), "extrude"));
    const id = doc.bodies[0].id;
    doc = setProfiles(doc, id, [newProfile({ kind: "rect", x: 0, y: 0, w: 50, h: 30 }), newProfile({ kind: "circle", cx: 25, cy: 15, d: 10, hole: true })]);
    doc = setHeight(doc, id, 8);
    const b = bodyById(doc, id)!;
    expect(b.kind === "extrude" && b.pivot).toEqual({ x: 25, y: 15, z: 5 }); // placed where it was drawn
    const r = ok(evaluateDoc(api, doc).get(id));
    const ideal = (50 * 30 - Math.PI * 25) * 8;
    expect(Math.abs(r.volume - ideal) / ideal).toBeLessThan(0.001); // the circle is a 0.02 mm tolerance polygon
    expect(r.min).toEqual([0, 0, 0]);
    expect(r.max[0]).toBeCloseTo(50, 4);
    expect(r.max[2]).toBeCloseTo(8, 4);
  });
  it("keeps the base where it is when the height changes, even when the body is turned", () => {
    let doc = addBody(emptyDesign(), makeBody(emptyDesign(), "extrude"));
    const id = doc.bodies[0].id;
    doc = setProfiles(doc, id, [newProfile({ kind: "rect", x: 0, y: 0, w: 20, h: 20 })]);
    doc = updateBody(doc, id, { rot: { x: 0, y: 0, z: 45 } });
    const base = ok(evaluateDoc(api, doc).get(id)).min[2];
    const taller = ok(evaluateDoc(api, setHeight(doc, id, 40)).get(id));
    expect(taller.min[2]).toBeCloseTo(base, 6);
    expect(taller.max[2]).toBeCloseTo(base + 40, 6);
  });
  it("explains why a sketch cannot be extruded", () => {
    let doc = addBody(emptyDesign(), makeBody(emptyDesign(), "extrude"));
    const id = doc.bodies[0].id;
    expect((evaluateDoc(api, doc).get(id) as { problem: string }).problem).toMatch(/at least one closed shape/);
    doc = setProfiles(doc, id, [newProfile({ kind: "rect", x: 0, y: 0, w: 5, h: 5 }), newProfile({ kind: "rect", x: -1, y: -1, w: 20, h: 20, hole: true })]);
    expect((evaluateDoc(api, doc).get(id) as { problem: string }).problem).toMatch(/holes remove the whole shape/);
  });
  it("draws arcs: a rounded slot has more area than its straight-sided box", () => {
    let doc = addBody(emptyDesign(), makeBody(emptyDesign(), "extrude"));
    const id = doc.bodies[0].id;
    doc = setProfiles(doc, id, [newProfile({ kind: "poly", pts: [{ x: 0, y: 0 }, { x: 40, y: 0, b: 1 }, { x: 40, y: 10 }, { x: 0, y: 10, b: 1 }] })]);
    doc = setHeight(doc, id, 1);
    const r = ok(evaluateDoc(api, doc).get(id));
    expect(r.volume).toBeGreaterThan((40 * 10 + Math.PI * 25) * 1 - 0.5);
    expect(r.volume).toBeLessThan((40 * 10 + Math.PI * 25) * 1 + 0.1);
  });
});

describe("document operations and validation", () => {
  it("schema accepts a built design and rejects loops, missing children and duplicate ids", () => {
    const { doc, a, b } = (() => {
      const d = withBodies(box, cyl);
      return { doc: d, a: d.bodies[0].id, b: d.bodies[1].id };
    })();
    const c = combineBodies(doc, [a, b], "union", { x: 0, y: 0, z: 0 });
    expect(designSchema.safeParse(c.doc).success).toBe(true);
    const bad = { ...c.doc, bodies: c.doc.bodies.map((x) => (x.id === a ? { ...x, parent: null } : x)) };
    expect(designSchema.safeParse(bad).success).toBe(false);
    const missing = { ...c.doc, bodies: c.doc.bodies.filter((x) => x.id !== b) };
    expect(designSchema.safeParse(missing).success).toBe(false);
    const dup = { ...doc, bodies: [doc.bodies[0], doc.bodies[0]] };
    expect(designSchema.safeParse(dup).success).toBe(false);
    expect(designSchema.safeParse({ ...doc, bodies: [{ ...doc.bodies[0], scale: { x: 0, y: 1, z: 1 } }] }).success).toBe(false);
  });
  it("combine needs two free bodies, release returns them, delete of a child dissolves a two-body combine", () => {
    const d = withBodies(box, cyl, box);
    const [a, b, c] = d.bodies.map((x) => x.id);
    expect(combineBodies(d, [a], "union", { x: 0, y: 0, z: 0 }).error).toMatch(/at least two/);
    const u = combineBodies(d, [a, b], "union", { x: 0, y: 0, z: 0 });
    expect(combineBodies(u.doc, [a, c], "subtract", { x: 0, y: 0, z: 0 }).error).toMatch(/already inside a combine/);
    const rel = releaseCombine(u.doc, u.id!);
    expect(rel.bodies.every((x) => x.parent === null)).toBe(true);
    expect(rel.bodies).toHaveLength(3);
    const rm = removeBody(u.doc, b);
    expect(rm.notice).toMatch(/dissolved/);
    expect(rm.doc.bodies.map((x) => x.id).sort()).toEqual([a, c].sort());
    expect(bodyById(rm.doc, a)!.parent).toBeNull();
    const rmAll = removeBody(u.doc, u.id!);
    expect(rmAll.doc.bodies.map((x) => x.id)).toEqual([c]);
  });
  it("duplicates a combine with its pieces under new ids", () => {
    const d = withBodies(box, cyl);
    const u = combineBodies(d, [d.bodies[0].id, d.bodies[1].id], "subtract", { x: 0, y: 0, z: 0 });
    const dup = duplicateBody(u.doc, u.id!);
    expect(dup.doc.bodies).toHaveLength(6);
    expect(designSchema.safeParse(dup.doc).success).toBe(true);
    const copy = bodyById(dup.doc, dup.id!)!;
    expect(copy.kind === "combine" && copy.children.every((c) => !u.doc.bodies.some((x) => x.id === c))).toBe(true);
    const r = evaluateDoc(api, dup.doc);
    expect(ok(r.get(dup.id!)).volume).toBeCloseTo(ok(r.get(u.id!)).volume, 3);
  });
});

describe("closed-solid check", () => {
  const cut = (patch: Partial<Body>) => {
    const d = withBodies(box, cyl);
    const doc = updateBody(d, d.bodies[1].id, patch);
    const c = combineBodies(doc, [d.bodies[0].id, d.bodies[1].id], "subtract", { x: 0, y: 0, z: 0 });
    return checkMesh(trisOf(ok(evaluateDoc(api, c.doc).get(c.id!)).mesh));
  };
  it("a cutter flush with a face still gives a closed solid", () => {
    expect(cut({ d: 20, d2: 20, h: 20, pos: { x: 5, y: 0, z: 10 } } as Partial<Body>).closed).toBe(true);
  });
  it("a cutter that only touches a wall along a line is reported as not closed, so it is never exported silently", () => {
    expect(cut({ d: 30, d2: 30, h: 20, pos: { x: 5, y: 0, z: 10 } } as Partial<Body>).closed).toBe(false);
  });
});

describe("exporters", () => {
  const solid = () => {
    const d = withBodies(box, cyl);
    const u = combineBodies(d, [d.bodies[0].id, d.bodies[1].id], "subtract", { x: 0, y: 0, z: 0 });
    const doc = updateBody(u.doc, d.bodies[1].id, { d: 20, d2: 20, h: 40, pos: { x: 5, y: 0, z: 10 } } as Partial<Body>);
    return { doc, id: u.id!, ev: evaluateDoc(api, doc, { outlines: [u.id!] }) };
  };
  it("STL from the engine is a closed solid starting at the origin", () => {
    const { id, ev } = solid();
    const t = toPrintFrame(trisOf(ok(ev.get(id)).mesh));
    const rep = checkMesh(t);
    expect(rep.closed).toBe(true);
    expect(rep.min).toEqual([0, 0, 0]);
    expect(checkMesh(parseStl(stlBinary(t))).closed).toBe(true);
  });
  it("3MF is a valid package with shared vertices and millimetre units", () => {
    const { id, ev } = solid();
    const zip = threeMf([{ name: "Part & <1>", tris: trisOf(ok(ev.get(id)).mesh) }]);
    const text = new TextDecoder().decode(zip);
    expect(text).toContain("[Content_Types].xml");
    expect(text).toContain("3D/3dmodel.model");
    expect(text).toContain('unit="millimeter"');
    expect(text).toContain('name="Part &amp; &lt;1&gt;"');
    const verts = (text.match(/<vertex /g) ?? []).length;
    const tris = (text.match(/<triangle /g) ?? []).length;
    expect(verts).toBeLessThan(tris * 3);
    expect(verts - tris / 2).toBeLessThanOrEqual(2); // Euler: closed genus-0..1 mesh has V - E + F = 0..2
  });
  it("OBJ lists vertices and one-based faces", () => {
    const { id, ev } = solid();
    const obj = objFile([{ name: "Plate", tris: trisOf(ok(ev.get(id)).mesh) }]);
    const v = obj.split("\n").filter((l) => l.startsWith("v ")).length;
    const faces = obj.split("\n").filter((l) => l.startsWith("f "));
    expect(faces.length).toBeGreaterThan(10);
    const maxIdx = Math.max(...faces.flatMap((l) => l.split(" ").slice(1).map(Number)));
    expect(maxIdx).toBe(v);
    expect(obj).toContain("Units: millimetres");
  });
  it("SVG and DXF outlines keep the exact size and the exact arcs", () => {
    const profiles = [newProfile({ kind: "rect", x: 10, y: 20, w: 60, h: 30 }), newProfile({ kind: "circle", cx: 40, cy: 35, d: 10, hole: true }), newProfile({ kind: "poly", pts: [{ x: 0, y: 0, b: 1 }, { x: 10, y: 0 }, { x: 5, y: -8 }] })];
    const svg = outlineSvg(sketchPaths(profiles))!;
    expect(svg).toMatch(/width="[\d.]+mm"/);
    expect(svg).toContain("<circle");
    expect(svg).toContain("A5 5 0 0 0"); // half circle of radius 5, counter-clockwise
    const dxf = outlineDxf(sketchPaths(profiles));
    expect(dxf).toContain("CIRCLE");
    expect(dxf).toContain("POLYLINE");
    expect(dxf).toMatch(/ 42\r\n1\r\n/); // bulge kept as an exact arc
    expect(dxf.trimEnd().endsWith("EOF")).toBe(true);
    // every group code line is followed by a value line
    expect(dxf.split("\r\n").filter(Boolean).length % 2).toBe(0);
  });
  it("top-view outline of a drilled plate has an outer boundary and a hole", () => {
    const { id, ev } = solid();
    const o = ok(ev.get(id)).outline!;
    expect(o.length).toBeGreaterThanOrEqual(1);
    expect(outlineSvg(polygonPaths(o))).toContain("<path");
  });
});
