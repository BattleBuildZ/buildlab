// Turns a design document into solid meshes. All geometry work (extrude, scale, rotate, union, subtract, intersect) is
// done by Manifold, a boolean engine whose results are always closed solids. The WASM module is passed in so this file
// runs the same in the browser and in the unit tests. Every WASM object made here is deleted before returning.
import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import type { BodyMesh, Tuple3 } from "./mesh";
import { circleSegments, profilePolygon, profileProblem } from "./sketch";
import { MAX_DEPTH, type Body, type DesignDoc } from "./types";

export type Api = ManifoldToplevel;
export type BodyEval =
  | { ok: true; mesh: BodyMesh; min: Tuple3; max: Tuple3; localSize: Tuple3; localMin: Tuple3; volume: number; triangles: number; components: number; outline?: number[][][] }
  | { ok: false; problem: string };

export type EvalOptions = { outlines?: string[] };

const isStr = (v: unknown): v is string => typeof v === "string";

export function evaluateDoc(api: Api, doc: DesignDoc, opts: EvalOptions = {}): Map<string, BodyEval> {
  const { Manifold: M, CrossSection: CS } = api;
  const garbage: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(o: T): T => { garbage.push(o); return o; };
  const byId = new Map(doc.bodies.map((b) => [b.id, b]));
  const localOf = new Map<string, Manifold | string>();
  const worldOf = new Map<string, Manifold | string>();

  function sketchSection(b: Extract<Body, { kind: "extrude" }>): CrossSection | string {
    const solid = b.profiles.filter((p) => !p.hole);
    const holes = b.profiles.filter((p) => p.hole);
    if (!solid.length) return "The sketch needs at least one closed shape that is not a hole.";
    for (const [i, p] of b.profiles.entries()) {
      const why = profileProblem(p);
      if (why) return `Shape ${i + 1}: ${why}`;
    }
    const section = (ps: typeof solid) => ps.map((p) => keep(new CS([profilePolygon(p)], "NonZero"))).reduce((acc, s) => keep(acc.add(s)));
    let cs = section(solid);
    if (holes.length) cs = keep(cs.subtract(section(holes)));
    if (cs.isEmpty() || cs.area() < 1e-6) return "The holes remove the whole shape, so nothing is left to extrude.";
    return cs;
  }

  function local(b: Body, depth: number): Manifold | string {
    const have = localOf.get(b.id);
    if (have !== undefined) return have;
    let out: Manifold | string;
    switch (b.kind) {
      case "box":
        out = keep(M.cube([b.sx, b.sy, b.sz], true));
        break;
      case "cylinder":
        out = keep(M.cylinder(b.h, b.d / 2, b.d2 / 2, circleSegments(Math.max(b.d, b.d2)), true));
        break;
      case "sphere":
        out = keep(M.sphere(b.d / 2, Math.min(64, circleSegments(b.d))));
        break;
      case "extrude": {
        const cs = sketchSection(b);
        out = isStr(cs) ? cs : keep(M.extrude(cs, b.height));
        break;
      }
      case "combine": {
        if (depth > MAX_DEPTH) { out = "Combines are nested too deeply."; break; }
        const parts: Manifold[] = [];
        let bad: string | null = null;
        for (const cid of b.children) {
          const child = byId.get(cid);
          if (!child) { bad = "A body in this combine is missing."; break; }
          const w = world(child, depth + 1);
          if (isStr(w)) { bad = `"${child.name}": ${w}`; break; }
          parts.push(w);
        }
        if (bad) { out = bad; break; }
        const r = keep(b.op === "union" ? M.union(parts) : b.op === "subtract" ? M.difference(parts) : M.intersection(parts));
        out = r.isEmpty() ? (b.op === "intersect" ? "The pieces do not overlap, so nothing is left." : "Nothing is left after the cut.") : r;
        break;
      }
    }
    localOf.set(b.id, out);
    return out;
  }

  function world(b: Body, depth: number): Manifold | string {
    const have = worldOf.get(b.id);
    if (have !== undefined) return have;
    const g = local(b, depth);
    let out: Manifold | string;
    if (isStr(g)) out = g;
    else {
      const moved = keep(g.translate([-b.pivot.x, -b.pivot.y, -b.pivot.z]));
      const scaled = keep(moved.scale([b.scale.x, b.scale.y, b.scale.z]));
      const turned = keep(scaled.rotate([b.rot.x, b.rot.y, b.rot.z]));
      out = keep(turned.translate([b.pos.x, b.pos.y, b.pos.z]));
      if (out.status() !== "NoError") out = "That shape could not be built as a closed solid.";
    }
    worldOf.set(b.id, out);
    return out;
  }

  const results = new Map<string, BodyEval>();
  try {
    for (const b of doc.bodies) {
      const w = world(b, 0);
      if (isStr(w)) { results.set(b.id, { ok: false, problem: w }); continue; }
      const g = localOf.get(b.id) as Manifold;
      const lb = g.boundingBox(), wb = w.boundingBox();
      const display = keep(w.calculateNormals(0, 30));
      const m = display.getMesh();
      const stride = m.numProp;
      const nv = m.vertProperties.length / stride;
      const positions = new Float32Array(nv * 3), normals = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) {
        for (let k = 0; k < 3; k++) { positions[i * 3 + k] = m.vertProperties[i * stride + k]; normals[i * 3 + k] = m.vertProperties[i * stride + 3 + k]; }
      }
      const parts = w.decompose();
      const components = parts.length;
      for (const part of parts) part.delete();
      let outline: number[][][] | undefined;
      if (opts.outlines?.includes(b.id)) {
        const proj = keep(w.project());
        outline = proj.toPolygons().map((poly) => poly.map(([x, y]) => [x, y]));
      }
      results.set(b.id, {
        ok: true,
        mesh: { positions, normals, indices: Uint32Array.from(m.triVerts) },
        min: [wb.min[0], wb.min[1], wb.min[2]],
        max: [wb.max[0], wb.max[1], wb.max[2]],
        localSize: [lb.max[0] - lb.min[0], lb.max[1] - lb.min[1], lb.max[2] - lb.min[2]],
        localMin: [lb.min[0], lb.min[1], lb.min[2]],
        volume: w.volume(),
        triangles: w.numTri(),
        components,
        outline,
      });
    }
  } finally {
    for (const o of garbage) { try { o.delete(); } catch { /* already freed */ } }
  }
  return results;
}
