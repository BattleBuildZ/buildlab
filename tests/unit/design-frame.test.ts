import Module from "manifold-3d";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { evaluateDoc, type Api } from "@/lib/design/engine";
import { setDim, dimsOf } from "@/lib/design/dims";
import { axisWorld, bodyMatrix, poseAfter, rotateVec, turnAbout } from "@/lib/design/frame";
import { addBody, bodyById, makeBoard, makeSketch, makeBody, newProfile, setMethod, setProfiles, updateBody } from "@/lib/design/ops";
import { designSchema, emptyDesign, methodOf, type Body, type DesignDoc } from "@/lib/design/types";

let api: Api;
beforeAll(async () => { api = (await Module()) as Api; api.setup(); });

const ok = (doc: DesignDoc, id: string) => {
  const r = evaluateDoc(api, doc).get(id);
  if (!r || !r.ok) throw new Error(r && !r.ok ? r.problem : "missing");
  return r;
};
const docWith = (b: Body): DesignDoc => addBody(emptyDesign(), b);
const near = (a: number[], b: number[], tol = 1e-3) => a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(tol));

// The corners of the body's local box, moved by its matrix, must land exactly on the engine's world box.
function worldBoxFromMatrix(b: Body, localMin: number[], localSize: number[]) {
  const m = bodyMatrix(b);
  const box = new THREE.Box3();
  for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) {
    box.expandByPoint(new THREE.Vector3(localMin[0] + x * localSize[0], localMin[1] + y * localSize[1], localMin[2] + z * localSize[2]).applyMatrix4(m));
  }
  return { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
}

describe("placement matrix", () => {
  it("agrees with the geometry engine for turned, scaled and pivoted bodies", () => {
    const bodies: Body[] = [
      { ...makeBody(emptyDesign(), "box"), rot: { x: 30, y: 45, z: 60 }, scale: { x: 1, y: 2, z: 0.5 }, pos: { x: 10, y: -20, z: 5 } },
      { ...makeSketch(emptyDesign(), "front"), profiles: [newProfile({ kind: "rect", x: 5, y: 5, w: 40, h: 20 })], pivot: { x: 25, y: 15, z: 5 }, pos: { x: 25, y: 0, z: 15 } } as Body,
    ];
    for (const b of bodies) {
      const e = ok(docWith(b), b.id);
      const w = worldBoxFromMatrix(b, e.localMin, e.localSize);
      near(w.min, e.min, 1e-2); near(w.max, e.max, 1e-2);
    }
  });
  it("turns X first, then Y, then Z, about the fixed axes", () => {
    near(Object.values(rotateVec({ x: 0, y: 1, z: 0 }, { x: 90, y: 0, z: 0 })), [0, 0, 1], 1e-6);
    near(Object.values(rotateVec({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 90 })), [0, 1, 0], 1e-6);
    near(Object.values(rotateVec({ x: 0, y: 0, z: 1 }, { x: 90, y: 0, z: 90 })), [1, 0, 0], 1e-6); // the right plane's extrude direction
  });
});

describe("move and turn from the canvas", () => {
  it("a shift changes only pos", () => {
    const b = { ...makeBoard(emptyDesign(), 560, 530, 18), pos: { x: 0, y: 0, z: 9 } };
    const p = poseAfter(b, new THREE.Matrix4().makeTranslation(100, 0, 0));
    expect(p.pos).toEqual({ x: 100, y: 0, z: 9 });
    expect(p.rot).toEqual({ x: 0, y: 0, z: 0 });
  });
  it("a quarter turn about the pivot keeps pos and composes with the old rotation", () => {
    const b = { ...makeBoard(emptyDesign(), 560, 530, 18), pos: { x: 50, y: 20, z: 9 }, rot: { x: 0, y: 0, z: 90 } };
    const p = poseAfter(b, turnAbout(b.pos, "x", 90));
    expect(p.pos).toEqual({ x: 50, y: 20, z: 9 });
    // Rx(90) after Rz(90): the board's own X axis ends up where Rx(90) puts world Y
    const was = axisWorld(b, 0);
    const now = axisWorld({ rot: p.rot }, 0);
    const expected = was.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    near([now.x, now.y, now.z], [expected.x, expected.y, expected.z], 1e-4);
  });
  it("turning a board never changes its length, width or thickness", () => {
    const doc = docWith(makeBoard(emptyDesign(), 560, 530, 18));
    const id = doc.bodies[0].id;
    const p = poseAfter(doc.bodies[0], turnAbout(doc.bodies[0].pos, "y", 90));
    const turned = updateBody(doc, id, p);
    expect(dimsOf(turned.bodies[0]).map((d) => d.value)).toEqual([560, 530, 18]);
    const e = ok(turned, id);
    near(e.localSize, [560, 530, 18], 1e-3);
  });
});

describe("resizing a board", () => {
  it("thickness 10 to 18 leaves length and width alone and keeps the bottom on the bed", () => {
    const doc0 = docWith({ ...makeBoard(emptyDesign(), 560, 530, 10) });
    const id = doc0.bodies[0].id;
    const doc = setDim(doc0, id, "sz", 18);
    const b = bodyById(doc, id)!;
    expect(dimsOf(b).map((d) => d.value)).toEqual([560, 530, 18]);
    const e = ok(doc, id);
    near(e.min, [e.min[0], e.min[1], 0]); near(e.max.slice(2), [18]);
    expect(e.max[0] - e.min[0]).toBeCloseTo(560, 3);
    expect(e.max[1] - e.min[1]).toBeCloseTo(530, 3);
  });
  it("keeps the minus face still when a turned board grows", () => {
    const doc0 = docWith({ ...makeBoard(emptyDesign(), 100, 50, 10), rot: { x: 0, y: 0, z: 90 }, pos: { x: 0, y: 0, z: 5 } });
    const id = doc0.bodies[0].id;
    const before = ok(doc0, id);
    const after = ok(setDim(doc0, id, "sx", 140), id);
    // the board's X now runs along world Y; its minus-X face is at the old minimum Y
    expect(after.min[1]).toBeCloseTo(before.min[1], 3);
    expect(after.max[1] - after.min[1]).toBeCloseTo(140, 3);
  });
  it("proportional resize scales every size by the same factor", () => {
    const doc0 = docWith({ ...makeBoard(emptyDesign(), 100, 50, 10) });
    const id = doc0.bodies[0].id;
    const b = bodyById(setDim(doc0, id, "sx", 200, true), id)!;
    expect(dimsOf(b).map((d) => d.value)).toEqual([200, 100, 20]);
  });
  it("refuses sizes outside the allowed range and leaves the design untouched", () => {
    const doc0 = docWith(makeBoard(emptyDesign(), 100, 50, 10));
    expect(setDim(doc0, doc0.bodies[0].id, "sz", 0)).toBe(doc0);
    expect(setDim(doc0, doc0.bodies[0].id, "sz", 99999)).toBe(doc0);
  });
  it("sizes are what is built: parameter times scale", () => {
    const doc0 = docWith({ ...makeBoard(emptyDesign(), 100, 50, 10), scale: { x: 2, y: 1, z: 1 } });
    const id = doc0.bodies[0].id;
    expect(dimsOf(doc0.bodies[0])[0].value).toBe(200);
    const b = bodyById(setDim(doc0, id, "sx", 300), id)!;
    expect(b.kind === "box" && b.sx).toBe(150);
  });
  it("extrude height keeps the base where it was", () => {
    const s = setProfiles(docWith(makeSketch(emptyDesign(), "top")), docWith(makeSketch(emptyDesign(), "top")).bodies[0].id, []);
    expect(s.bodies.length).toBe(1);
    const sk = makeSketch(emptyDesign(), "top");
    const doc = setProfiles(docWith(sk), sk.id, [newProfile({ kind: "rect", x: 0, y: 0, w: 50, h: 30 })]);
    const before = ok(doc, sk.id);
    const after = ok(setDim(doc, sk.id, "height", 25), sk.id);
    expect(before.min[2]).toBeCloseTo(0, 3);
    expect(after.min[2]).toBeCloseTo(0, 3);
    expect(after.max[2]).toBeCloseTo(25, 3);
  });
});

describe("sketch planes and methods", () => {
  it("a front-plane sketch stands up: its X is world X and its Y is world Z", () => {
    const sk = makeSketch(emptyDesign(), "front");
    const doc = setProfiles(docWith(sk), sk.id, [newProfile({ kind: "rect", x: 10, y: 20, w: 40, h: 30 })]);
    const e = ok(doc, sk.id);
    near(e.min, [10, e.min[1], 20]); near([e.max[0], e.max[2]], [50, 50]);
  });
  it("a right-plane sketch: its X is world Y and its Y is world Z", () => {
    const sk = makeSketch(emptyDesign(), "right");
    const doc = setProfiles(docWith(sk), sk.id, [newProfile({ kind: "rect", x: 10, y: 20, w: 40, h: 30 })]);
    const e = ok(doc, sk.id);
    near([e.min[1], e.min[2]], [10, 20]); near([e.max[1], e.max[2]], [50, 50]);
  });
  it("method follows the printed flag, and old designs without a method still read", () => {
    const b = makeBoard(emptyDesign(), 100, 50, 10);
    expect(methodOf(b)).toBe("wood");
    const doc = setMethod(docWith(b), b.id, "print");
    expect(bodyById(doc, b.id)!.print).toBe(true);
    expect(methodOf(bodyById(doc, b.id)!)).toBe("print");
    const old = { ...makeBody(emptyDesign(), "box") } as Partial<Body>;
    delete old.method;
    expect(methodOf(old as Body)).toBe("reference");
    expect(methodOf({ ...(old as Body), print: true })).toBe("print");
    expect(designSchema.safeParse(docWith(b)).success).toBe(true);
    expect(designSchema.safeParse(docWith(old as Body)).success).toBe(true);
  });
});

import { lenLabel, lenText, parseLen } from "@/lib/design/units";
describe("display units", () => {
  it("shows the same millimetre value in inches without changing it", () => {
    expect(lenLabel(560, "mm")).toBe("560 mm");
    expect(lenText(25.4, "in")).toBe("1");
    expect(lenText(18, "in")).toBe("0.7087");
  });
  it("reads typed values in the active unit, with fractions in inches", () => {
    expect(parseLen("18", "mm")).toBe(18);
    expect(parseLen("0.75", "in")).toBe(19.05);
    expect(parseLen("23 5/8", "in")).toBe(600.075);
    expect(parseLen("3/4", "in")).toBe(19.05);
    expect(parseLen("23 5/8", "mm")).toBeNull();
    expect(parseLen("abc", "mm")).toBeNull();
    expect(parseLen("18 mm", "mm")).toBe(18);
  });
});

import { cutCsv, cutRows } from "@/lib/design/cutlist";
describe("wood cut list from a design", () => {
  it("lists wood bodies with their own length, width and thickness, whatever way they are turned", () => {
    let doc = docWith({ ...makeBoard(emptyDesign(), 560, 530, 18), name: "Top panel", qty: 2, material: "Birch ply" });
    const tpl = makeBoard(doc, 100, 40, 10);
    doc = addBody(doc, { ...tpl, rot: { x: 0, y: 90, z: 30 } });
    doc = addBody(doc, makeBody(doc, "box")); // a reference body: not in the list
    const r = cutRows(doc, evaluateDoc(api, doc));
    expect(r.rows.map((x) => [x.name, x.qty, x.dims.map((d) => d.mm)])).toEqual([["Top panel", 2, [560, 530, 18]], ["Board 1", 1, [100, 40, 10]]]);
    const csv = cutCsv(r.rows);
    expect(csv.split("\r\n")[0]).toBe("Name,Material,Qty,Length (mm),Length (in),Width (mm),Width (in),Thickness (mm),Thickness (in)");
    expect(csv).toContain("Top panel,Birch ply,2,560,22.0472,530,20.8661,18,0.7087");
  });
  it("never lets a name run as a spreadsheet formula", () => {
    const b = { ...makeBoard(emptyDesign(), 10, 10, 10), name: "=HYPERLINK(1)" };
    expect(cutCsv([{ id: b.id, name: b.name, qty: 1, material: "", dims: [{ label: "length", mm: 10 }] }])).toContain("'=HYPERLINK(1)");
  });
});
