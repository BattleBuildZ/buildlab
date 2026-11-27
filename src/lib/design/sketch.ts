// 2D sketch geometry: turning profiles (rectangles, circles, polygons, polylines with arcs) into closed outlines.
// Pure functions, no WASM and no browser, so the browser, the server and the unit tests all share them.
import type { Profile, Pt } from "./types";

export type P2 = [number, number];
export const CHORD_TOL = 0.02; // mm: how far a tessellated arc may sit inside the true arc

const TAU = Math.PI * 2;

// Arc described by a bulge between two points: centre, radius, start/end angle and direction.
export function arcOf(a: { x: number; y: number }, c: { x: number; y: number }, b: number) {
  const chord = Math.hypot(c.x - a.x, c.y - a.y);
  const theta = 4 * Math.atan(b); // signed sweep, positive counter-clockwise
  const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2;
  const h = r * Math.cos(Math.abs(theta) / 2) * Math.sign(b); // cos goes negative past a half circle, which moves the centre across the chord
  // centre sits on the left of the chord direction for a counter-clockwise short arc
  const nx = -(c.y - a.y) / chord, ny = (c.x - a.x) / chord;
  const cx = mx + nx * h, cy = my + ny * h;
  return { cx, cy, r, theta, a0: Math.atan2(a.y - cy, a.x - cx) };
}

// Bulge of the arc that goes from a to c through a third point m on the arc.
export function bulgeThrough(a: { x: number; y: number }, m: { x: number; y: number }, c: { x: number; y: number }): number | null {
  const cross = (m.x - a.x) * (c.y - a.y) - (m.y - a.y) * (c.x - a.x);
  if (Math.abs(cross) < 1e-9) return null; // the three points are in a line
  const d = 2 * (a.x * (m.y - c.y) + m.x * (c.y - a.y) + c.x * (a.y - m.y));
  const ux = ((a.x ** 2 + a.y ** 2) * (m.y - c.y) + (m.x ** 2 + m.y ** 2) * (c.y - a.y) + (c.x ** 2 + c.y ** 2) * (a.y - m.y)) / d;
  const uy = ((a.x ** 2 + a.y ** 2) * (c.x - m.x) + (m.x ** 2 + m.y ** 2) * (a.x - c.x) + (c.x ** 2 + c.y ** 2) * (m.x - a.x)) / d;
  const ang = (p: { x: number; y: number }) => Math.atan2(p.y - uy, p.x - ux);
  const norm = (v: number) => ((v % TAU) + TAU) % TAU;
  const a0 = ang(a), am = ang(m), a1 = ang(c);
  const ccw = norm(am - a0) < norm(a1 - a0); // m lies between a and c going counter-clockwise
  const sweep = ccw ? norm(a1 - a0) : -norm(a0 - a1);
  return Math.tan(sweep / 4);
}

function arcPoints(a: Pt, c: Pt, b: number, tol: number): P2[] {
  const { cx, cy, r, theta, a0 } = arcOf(a, c, b);
  const step = 2 * Math.acos(Math.max(0, Math.min(1, 1 - tol / r)));
  const n = Math.max(2, Math.min(720, Math.ceil(Math.abs(theta) / (step || 0.1))));
  const out: P2[] = [];
  for (let i = 1; i < n; i++) out.push([cx + r * Math.cos(a0 + (theta * i) / n), cy + r * Math.sin(a0 + (theta * i) / n)]);
  return out;
}

export function circleSegments(d: number, tol = CHORD_TOL) {
  const r = d / 2;
  const step = 2 * Math.acos(Math.max(0, Math.min(1, 1 - tol / r)));
  const n = Math.ceil(TAU / (step || 0.1));
  return Math.max(24, Math.min(256, Math.ceil(n / 4) * 4));
}

export const signedArea = (poly: P2[]) => {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
    s += x0 * y1 - x1 * y0;
  }
  return s / 2;
};

// Corner points of a regular polygon with `d` the diameter through the corners.
export const ngonPoints = (cx: number, cy: number, d: number, n: number, rotDeg: number): P2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (rotDeg * Math.PI) / 180 + (TAU * i) / n;
    return [cx + (d / 2) * Math.cos(a), cy + (d / 2) * Math.sin(a)] as P2;
  });

// A closed outline, counter-clockwise, as plain points. Arcs are turned into short straight pieces.
export function profilePolygon(p: Profile, tol = CHORD_TOL): P2[] {
  let out: P2[];
  switch (p.kind) {
    case "rect":
      out = [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]];
      break;
    case "circle": {
      const n = circleSegments(p.d, tol);
      out = Array.from({ length: n }, (_, i) => [p.cx + (p.d / 2) * Math.cos((TAU * i) / n), p.cy + (p.d / 2) * Math.sin((TAU * i) / n)] as P2);
      break;
    }
    case "ngon":
      out = ngonPoints(p.cx, p.cy, p.d, p.n, p.rot);
      break;
    case "poly": {
      out = [];
      for (let i = 0; i < p.pts.length; i++) {
        const a = p.pts[i], c = p.pts[(i + 1) % p.pts.length];
        out.push([a.x, a.y]);
        if (a.b && Math.abs(a.b) > 1e-9) out.push(...arcPoints(a, c, a.b, tol));
      }
      break;
    }
  }
  return signedArea(out) < 0 ? out.reverse() : out;
}

function segCross(a: P2, b: P2, c: P2, d: P2) {
  const o = (p: P2, q: P2, r: P2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}

export function selfIntersects(poly: P2[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segCross(a, b, poly[j], poly[(j + 1) % n])) return true;
    }
  }
  return false;
}

// Why a profile cannot be extruded, or null when it is fine.
export function profileProblem(p: Profile): string | null {
  switch (p.kind) {
    case "rect":
      if (!(p.w > 0 && p.h > 0)) return "A rectangle needs a width and a height above 0.";
      break;
    case "circle":
      if (!(p.d > 0)) return "A circle needs a diameter above 0.";
      break;
    case "ngon":
      if (!(p.d > 0) || p.n < 3) return "A polygon needs a diameter above 0 and at least 3 sides.";
      break;
    case "poly": {
      if (p.pts.length < 3) return "An outline needs at least 3 points.";
      for (let i = 0; i < p.pts.length; i++) {
        const a = p.pts[i], c = p.pts[(i + 1) % p.pts.length];
        if (Math.hypot(a.x - c.x, a.y - c.y) < 1e-6) return "Two neighbouring points are in the same place.";
      }
      break;
    }
  }
  const poly = profilePolygon(p);
  if (selfIntersects(poly)) return "That outline crosses itself. Move a point so the lines do not cross.";
  if (Math.abs(signedArea(poly)) < 1e-6) return "That outline has no area.";
  return null;
}

export function bounds(polys: P2[][]): { min: P2; max: P2 } | null {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const poly of polys) for (const [x, y] of poly) { minx = Math.min(minx, x); miny = Math.min(miny, y); maxx = Math.max(maxx, x); maxy = Math.max(maxy, y); }
  return minx === Infinity ? null : { min: [minx, miny], max: [maxx, maxy] };
}

/* ------------------------------------------------------------------ regular polygons and rectangles as free outlines */

// Convert any profile to a plain closed outline with arcs kept as bulges, so it can be edited point by point.
export function toPolyPoints(p: Profile): Pt[] {
  switch (p.kind) {
    case "poly":
      return p.pts.map((q) => ({ ...q }));
    case "rect":
      return [{ x: p.x, y: p.y }, { x: p.x + p.w, y: p.y }, { x: p.x + p.w, y: p.y + p.h }, { x: p.x, y: p.y + p.h }];
    case "ngon":
      return ngonPoints(p.cx, p.cy, p.d, p.n, p.rot).map(([x, y]) => ({ x, y }));
    case "circle":
      // two half arcs
      return [{ x: p.cx + p.d / 2, y: p.cy, b: 1 }, { x: p.cx - p.d / 2, y: p.cy, b: 1 }];
  }
}
