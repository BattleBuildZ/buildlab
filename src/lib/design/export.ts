// File exporters for the design tool. Pure functions: bytes or text in, bytes or text out. All numbers are millimetres.
import { zipStore } from "@/lib/design/zip";
import { arcOf, profilePolygon, bounds, type P2 } from "./sketch";
import { weld, type Tris } from "./mesh";
import type { Profile } from "./types";

const enc = new TextEncoder();
const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
const f = (n: number) => String(parseFloat(n.toFixed(4)));

export type NamedTris = { name: string; tris: Tris };

/* ------------------------------------------------------------------ 3MF */

// A 3MF package: one object per body, shared vertices, millimetre units, bodies keep their place in the design.
export function threeMf(parts: NamedTris[], title = "BuildLab design"): Uint8Array {
  const objects = parts
    .map((p, i) => {
      const { verts, tris } = weld(p.tris);
      const v: string[] = [];
      for (let k = 0; k < verts.length; k += 3) v.push(`<vertex x="${f(verts[k])}" y="${f(verts[k + 1])}" z="${f(verts[k + 2])}"/>`);
      const t: string[] = [];
      for (let k = 0; k < tris.length; k += 3) t.push(`<triangle v1="${tris[k]}" v2="${tris[k + 1]}" v3="${tris[k + 2]}"/>`);
      return `<object id="${i + 1}" type="model" name="${esc(p.name)}"><mesh><vertices>${v.join("")}</vertices><triangles>${t.join("")}</triangles></mesh></object>`;
    })
    .join("");
  const items = parts.map((_, i) => `<item objectid="${i + 1}"/>`).join("");
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(title)}</metadata><metadata name="Application">BuildLab</metadata><resources>${objects}</resources><build>${items}</build></model>`;
  const types = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
  return zipStore([
    { name: "[Content_Types].xml", data: enc.encode(types) },
    { name: "_rels/.rels", data: enc.encode(rels) },
    { name: "3D/3dmodel.model", data: enc.encode(model) },
  ]);
}

/* ------------------------------------------------------------------ OBJ */

export function objFile(parts: NamedTris[], title = "BuildLab design"): string {
  const lines = [`# ${title}`, "# Units: millimetres. Z is up.", ""];
  let offset = 0;
  for (const p of parts) {
    const { verts, tris } = weld(p.tris);
    lines.push(`o ${p.name.replace(/\s+/g, "_")}`);
    for (let k = 0; k < verts.length; k += 3) lines.push(`v ${f(verts[k])} ${f(verts[k + 1])} ${f(verts[k + 2])}`);
    for (let k = 0; k < tris.length; k += 3) lines.push(`f ${tris[k] + 1 + offset} ${tris[k + 1] + 1 + offset} ${tris[k + 2] + 1 + offset}`);
    offset += verts.length / 3;
    lines.push("");
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ outlines (2D) */

// A closed outline made of straight lines and arcs. `kind: "circle"` is a full circle.
export type OutlinePath = { type: "circle"; cx: number; cy: number; r: number } | { type: "path"; pts: { x: number; y: number; b?: number }[] };

// The exact outlines of a sketch: circles stay circles, arcs stay arcs. Rectangles and polygons become closed paths.
export function sketchPaths(profiles: Profile[]): OutlinePath[] {
  return profiles.map((p): OutlinePath => {
    switch (p.kind) {
      case "circle": return { type: "circle", cx: p.cx, cy: p.cy, r: p.d / 2 };
      case "rect": return { type: "path", pts: [{ x: p.x, y: p.y }, { x: p.x + p.w, y: p.y }, { x: p.x + p.w, y: p.y + p.h }, { x: p.x, y: p.y + p.h }] };
      case "ngon": return { type: "path", pts: profilePolygon(p).map(([x, y]) => ({ x, y })) };
      case "poly": return { type: "path", pts: p.pts.map((q) => ({ ...q })) };
    }
  });
}

// Outlines taken from a solid's top view: straight-sided closed paths, with holes as separate paths.
export function polygonPaths(polys: number[][][]): OutlinePath[] {
  return polys.map((poly) => ({ type: "path", pts: poly.map(([x, y]) => ({ x, y })) }));
}

function pathBounds(paths: OutlinePath[]) {
  const polys: P2[][] = paths.map((p) => (p.type === "circle" ? [[p.cx - p.r, p.cy - p.r], [p.cx + p.r, p.cy + p.r]] as P2[] : p.pts.map((q) => [q.x, q.y] as P2)));
  // arcs can swing outside their end points; add the arc's own extreme points
  for (const p of paths) {
    if (p.type !== "path") continue;
    const extra: P2[] = [];
    for (let i = 0; i < p.pts.length; i++) {
      const a = p.pts[i], c = p.pts[(i + 1) % p.pts.length];
      if (!a.b) continue;
      const { cx, cy, r, theta, a0 } = arcOf(a, c, a.b);
      for (let k = 0; k < 4; k++) {
        const ang = (k * Math.PI) / 2;
        const rel = theta >= 0 ? (((ang - a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) : (((a0 - ang) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (rel <= Math.abs(theta)) extra.push([cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);
      }
    }
    polys.push(extra);
  }
  return bounds(polys);
}

// SVG with real millimetre sizes (width and height in mm, one user unit is one mm). The Y axis is flipped so the picture
// looks the same as the sketch on screen.
export function outlineSvg(paths: OutlinePath[], title = "BuildLab outline"): string | null {
  const b = pathBounds(paths);
  if (!b) return null;
  const pad = 1;
  const W = b.max[0] - b.min[0] + pad * 2, H = b.max[1] - b.min[1] + pad * 2;
  const X = (x: number) => f(x - b.min[0] + pad), Y = (y: number) => f(b.max[1] - y + pad);
  const els = paths.map((p) => {
    if (p.type === "circle") return `<circle cx="${X(p.cx)}" cy="${Y(p.cy)}" r="${f(p.r)}"/>`;
    let d = `M${X(p.pts[0].x)} ${Y(p.pts[0].y)}`;
    for (let i = 0; i < p.pts.length; i++) {
      const a = p.pts[i], c = p.pts[(i + 1) % p.pts.length];
      if (a.b && Math.abs(a.b) > 1e-9) {
        const { r, theta } = arcOf(a, c, a.b);
        d += `A${f(r)} ${f(r)} 0 ${Math.abs(theta) > Math.PI ? 1 : 0} ${theta > 0 ? 0 : 1} ${X(c.x)} ${Y(c.y)}`;
      } else if (i < p.pts.length - 1) d += `L${X(c.x)} ${Y(c.y)}`;
    }
    return `<path d="${d}Z"/>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" viewBox="0 0 ${f(W)} ${f(H)}"><title>${esc(title)}</title><g fill="none" stroke="#000" stroke-width="0.1" stroke-linejoin="round">${els.join("")}</g></svg>\n`;
}

// DXF (AutoCAD R12, which every CAD and laser program reads): millimetres, circles as CIRCLE, everything else as closed
// POLYLINEs, with arcs kept exact through the vertex bulge value.
export function outlineDxf(paths: OutlinePath[]): string {
  const g: (string | number)[] = [];
  const add = (code: number, value: string | number) => g.push(code, typeof value === "number" ? f(value) : value);
  add(0, "SECTION"); add(2, "HEADER"); add(9, "$ACADVER"); add(1, "AC1009"); add(9, "$INSUNITS"); add(70, 4); add(9, "$MEASUREMENT"); add(70, 1); add(0, "ENDSEC");
  add(0, "SECTION"); add(2, "ENTITIES");
  for (const p of paths) {
    if (p.type === "circle") {
      add(0, "CIRCLE"); add(8, "0"); add(10, p.cx); add(20, p.cy); add(30, 0); add(40, p.r);
      continue;
    }
    add(0, "POLYLINE"); add(8, "0"); add(66, 1); add(70, 1);
    for (const q of p.pts) {
      add(0, "VERTEX"); add(8, "0"); add(10, q.x); add(20, q.y); add(30, 0);
      if (q.b && Math.abs(q.b) > 1e-9) add(42, q.b);
    }
    add(0, "SEQEND"); add(8, "0");
  }
  add(0, "ENDSEC"); add(0, "EOF");
  const out: string[] = [];
  for (let i = 0; i < g.length; i += 2) out.push(String(g[i]).padStart(3, " "), String(g[i + 1]));
  return out.join("\r\n") + "\r\n";
}
