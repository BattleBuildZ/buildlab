"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import NumField from "@/components/model/NumField";
import { newProfile, snap } from "@/lib/design/ops";
import { bulgeThrough, profilePolygon, profileProblem, toPolyPoints, type P2 } from "@/lib/design/sketch";
import { MAX_POINTS, MAX_PROFILES, round3, type Profile, type Pt } from "@/lib/design/types";
import { mmToInDisplay } from "@/lib/design/units";

type Tool = "select" | "pan" | "line" | "rect" | "circle" | "ngon";
type View = { cx: number; cy: number; ppm: number }; // world centre of the canvas and pixels per millimetre
type Draft = { pts: Pt[]; arcEnd: P2 | null } | { a: P2 } | null;

const TOOLS: { id: Tool; label: string }[] = [
  { id: "select", label: "Select" },
  { id: "pan", label: "Pan" },
  { id: "line", label: "Lines" },
  { id: "rect", label: "Rectangle" },
  { id: "circle", label: "Circle" },
  { id: "ngon", label: "Polygon" },
];

const near = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const f = (n: number) => String(parseFloat(n.toFixed(3)));

// Path through points with true arcs. Used for the in-progress outline.
function pathOf(pts: Pt[], close: boolean): string {
  if (!pts.length) return "";
  let d = `M${pts[0].x} ${pts[0].y}`;
  const n = close ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length];
    if (a.b && Math.abs(a.b) > 1e-9) {
      const chord = Math.hypot(c.x - a.x, c.y - a.y);
      const theta = 4 * Math.atan(a.b);
      const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
      d += `A${r} ${r} 0 ${Math.abs(theta) > Math.PI ? 1 : 0} ${theta > 0 ? 1 : 0} ${c.x} ${c.y}`;
    } else d += `L${c.x} ${c.y}`;
  }
  return d + (close ? "Z" : "");
}

function niceStep(ppm: number) {
  const want = 14 / ppm; // a grid line at least ~14 px apart
  for (const s of [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) if (s >= want) return s;
  return 1000;
}

export default function SketchCanvas({
  profiles, onChange, snapOn, snapStep, height, onHeight, onDone, problem, planeLabel,
}: {
  profiles: Profile[];
  onChange: (p: Profile[]) => void;
  snapOn: boolean;
  snapStep: number;
  height: number;
  onHeight: (h: number) => void;
  onDone: () => void;
  problem: string | null;
  planeLabel?: string;
}) {
  const box = useRef<SVGSVGElement>(null);
  const [tool, setTool] = useState<Tool>(profiles.length ? "select" : "rect");
  const [arcMode, setArcMode] = useState(false);
  const [sides, setSides] = useState(6);
  const [draft, setDraft] = useState<Draft>(null);
  const [cursor, setCursor] = useState<P2>([0, 0]);
  const [selId, setSelId] = useState<string | null>(null);
  const [view, setView] = useState<View>(() => {
    const polys = profiles.map((p) => profilePolygon(p));
    const pts = polys.flat();
    if (!pts.length) return { cx: 40, cy: 25, ppm: 6 };
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    return { cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, ppm: Math.max(0.5, Math.min(40, 360 / Math.max(w, h, 10))) };
  });
  const [size, setSize] = useState({ w: 600, h: 400 });
  const [live, setLive] = useState<Profile | null>(null); // a profile being dragged, shown before it is committed
  const drag = useRef<null | { kind: "move" | "vertex" | "corner" | "radius" | "pan"; id: string; index: number; start: P2; orig: Profile | null; px: number; py: number; view: View }>(null);
  const [exact, setExact] = useState({ a: "", b: "" });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 600, h: el.clientHeight || 400 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toWorld = (clientX: number, clientY: number, v = view): P2 => {
    const r = box.current!.getBoundingClientRect();
    return [v.cx + (clientX - r.left - r.width / 2) / v.ppm, v.cy - (clientY - r.top - r.height / 2) / v.ppm];
  };
  const snapPt = (p: P2): P2 => (snapOn ? [snap(p[0], snapStep), snap(p[1], snapStep)] : [round3(p[0]), round3(p[1])]);

  const shown = useMemo(() => profiles.map((p) => (live && live.id === p.id ? live : p)), [profiles, live]);
  const sel = shown.find((p) => p.id === selId) ?? null;
  const add = (p: Profile) => { if (profiles.length >= MAX_PROFILES) return; onChange([...profiles, p]); setSelId(p.id); };
  const setProfile = (p: Profile) => onChange(profiles.map((x) => (x.id === p.id ? p : x)));

  function closeLine(d: { pts: Pt[] }) {
    if (d.pts.length < 3) return;
    const p = newProfile({ kind: "poly", pts: d.pts.map((q) => ({ x: round3(q.x), y: round3(q.y), ...(q.b ? { b: round3(q.b * 1e6) / 1e6 } : {}) })) });
    add(p);
    setDraft(null);
    setTool("select");
  }
  function cancel() { setDraft(null); setExact({ a: "", b: "" }); }

  /* ---- pointer handling ------------------------------------------------------------------------------------ */
  function onDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button === 1 || tool === "pan") {
      drag.current = { kind: "pan", id: "", index: 0, start: [0, 0], orig: null, px: e.clientX, py: e.clientY, view };
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const w = snapPt(toWorld(e.clientX, e.clientY));
    const t = e.target as Element;
    if (tool === "select") {
      const handle = t.closest("[data-handle]")?.getAttribute("data-handle");
      const hitId = t.closest("[data-pid]")?.getAttribute("data-pid") ?? null;
      if (handle && sel) {
        const [kind, idx] = handle.split(":");
        drag.current = { kind: kind as "vertex" | "corner" | "radius", id: sel.id, index: Number(idx), start: w, orig: sel, px: e.clientX, py: e.clientY, view };
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        return;
      }
      setSelId(hitId);
      const hit = shown.find((p) => p.id === hitId);
      if (hit) {
        drag.current = { kind: "move", id: hit.id, index: 0, start: w, orig: hit, px: e.clientX, py: e.clientY, view };
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
      }
      return;
    }
    // drawing tools
    if (tool === "line") {
      if (!draft || !("pts" in draft)) { setDraft({ pts: [{ x: w[0], y: w[1] }], arcEnd: null }); return; }
      const first = draft.pts[0];
      if (draft.pts.length >= 3 && near([first.x, first.y], w) * view.ppm < 12) { closeLine(draft); return; }
      if (draft.pts.length >= MAX_POINTS) return;
      if (arcMode && !draft.arcEnd) { setDraft({ ...draft, arcEnd: w }); return; }
      if (arcMode && draft.arcEnd) {
        const last = draft.pts[draft.pts.length - 1];
        const b = bulgeThrough(last, { x: w[0], y: w[1] }, { x: draft.arcEnd[0], y: draft.arcEnd[1] });
        const pts = draft.pts.slice(0, -1).concat({ ...last, ...(b ? { b } : {}) }, { x: draft.arcEnd[0], y: draft.arcEnd[1] });
        setDraft({ pts, arcEnd: null });
        return;
      }
      setDraft({ pts: [...draft.pts, { x: w[0], y: w[1] }], arcEnd: null });
      return;
    }
    if (!draft || !("a" in draft)) { setDraft({ a: w }); setExact({ a: "", b: "" }); return; }
    const a = draft.a;
    if (tool === "rect") {
      if (Math.abs(w[0] - a[0]) < 0.001 || Math.abs(w[1] - a[1]) < 0.001) return;
      add(newProfile({ kind: "rect", x: Math.min(a[0], w[0]), y: Math.min(a[1], w[1]), w: round3(Math.abs(w[0] - a[0])), h: round3(Math.abs(w[1] - a[1])) }));
    } else if (tool === "circle") {
      const r = near(a, w);
      if (r < 0.001) return;
      add(newProfile({ kind: "circle", cx: a[0], cy: a[1], d: round3(r * 2) }));
    } else if (tool === "ngon") {
      const r = near(a, w);
      if (r < 0.001) return;
      add(newProfile({ kind: "ngon", cx: a[0], cy: a[1], d: round3(r * 2), n: sides, rot: round3((Math.atan2(w[1] - a[1], w[0] - a[0]) * 180) / Math.PI) }));
    }
    setDraft(null);
    setTool("select");
  }

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (d?.kind === "pan") {
      setView({ ...d.view, cx: d.view.cx - (e.clientX - d.px) / d.view.ppm, cy: d.view.cy + (e.clientY - d.py) / d.view.ppm });
      return;
    }
    const raw = toWorld(e.clientX, e.clientY);
    const w = snapPt(raw);
    setCursor(w);
    if (!d || !d.orig) return;
    const dx = w[0] - d.start[0], dy = w[1] - d.start[1];
    const o = d.orig;
    if (d.kind === "move") {
      setLive(movedBy(o, dx, dy));
    } else if (d.kind === "vertex" && o.kind === "poly") {
      setLive({ ...o, pts: o.pts.map((q, i) => (i === d.index ? { ...q, x: w[0], y: w[1] } : q)) });
    } else if (d.kind === "corner" && o.kind === "rect") {
      // drag one corner, the opposite corner stays put
      const corners: P2[] = [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
      const opp = corners[(d.index + 2) % 4];
      if (Math.abs(w[0] - opp[0]) > 0.001 && Math.abs(w[1] - opp[1]) > 0.001) setLive({ ...o, x: Math.min(opp[0], w[0]), y: Math.min(opp[1], w[1]), w: round3(Math.abs(w[0] - opp[0])), h: round3(Math.abs(w[1] - opp[1])) });
    } else if (d.kind === "radius" && (o.kind === "circle" || o.kind === "ngon")) {
      const r = near([o.cx, o.cy], w);
      if (r > 0.001) setLive({ ...o, d: round3(r * 2), ...(o.kind === "ngon" ? { rot: round3((Math.atan2(w[1] - o.cy, w[0] - o.cx) * 180) / Math.PI) } : {}) });
    }
  }
  function onUp() {
    const d = drag.current;
    drag.current = null;
    if (d && d.kind !== "pan" && live) setProfile(live);
    setLive(null);
  }
  function onWheel(e: React.WheelEvent<SVGSVGElement>) {
    const before = toWorld(e.clientX, e.clientY);
    const ppm = Math.max(0.2, Math.min(200, view.ppm * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const r = box.current!.getBoundingClientRect();
    setView({ ppm, cx: before[0] - (e.clientX - r.left - r.width / 2) / ppm, cy: before[1] + (e.clientY - r.top - r.height / 2) / ppm });
  }
  const zoom = (k: number) => setView((v) => ({ ...v, ppm: Math.max(0.2, Math.min(200, v.ppm * k)) }));
  function fitAll() {
    const pts = shown.flatMap((p) => profilePolygon(p));
    if (!pts.length) { setView({ cx: 40, cy: 25, ppm: 6 }); return; }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    setView({ cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, ppm: Math.max(0.5, Math.min(60, Math.min((size.w - 80) / Math.max(w, 1), (size.h - 80) / Math.max(h, 1)))) });
  }

  // Keyboard: Enter closes a line, Escape cancels, Backspace removes the last point, Delete removes the selected shape.
  function onKey(e: React.KeyboardEvent) {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.key === "Escape") cancel();
    else if (e.key === "Enter" && draft && "pts" in draft) { e.preventDefault(); closeLine(draft); }
    else if (e.key === "Backspace" && draft && "pts" in draft) {
      e.preventDefault();
      if (draft.arcEnd) setDraft({ ...draft, arcEnd: null });
      else if (draft.pts.length <= 1) setDraft(null);
      else setDraft({ pts: draft.pts.slice(0, -1).map((q, i, a) => (i === a.length - 1 ? { x: q.x, y: q.y } : q)), arcEnd: null });
    } else if ((e.key === "Delete" || e.key === "Backspace") && tool === "select" && sel) { e.preventDefault(); onChange(profiles.filter((p) => p.id !== sel.id)); setSelId(null); }
  }

  /* ---- exact values typed while drawing ---------------------------------------------------------------------- */
  function applyExact() {
    const a = Number(exact.a), b = Number(exact.b);
    if (!draft) return;
    if ("pts" in draft) {
      const last = draft.pts[draft.pts.length - 1];
      if (!(a > 0) || !Number.isFinite(b)) return;
      const ang = (b * Math.PI) / 180;
      setDraft({ pts: [...draft.pts, { x: round3(last.x + a * Math.cos(ang)), y: round3(last.y + a * Math.sin(ang)) }], arcEnd: null });
      setExact({ a: "", b: "" });
      return;
    }
    const p0 = draft.a;
    if (tool === "rect" && Number.isFinite(a) && Number.isFinite(b) && a !== 0 && b !== 0) add(newProfile({ kind: "rect", x: Math.min(p0[0], p0[0] + a), y: Math.min(p0[1], p0[1] + b), w: Math.abs(a), h: Math.abs(b) }));
    else if (tool === "circle" && a > 0) add(newProfile({ kind: "circle", cx: p0[0], cy: p0[1], d: a }));
    else if (tool === "ngon" && a > 0) add(newProfile({ kind: "ngon", cx: p0[0], cy: p0[1], d: a, n: sides, rot: Number.isFinite(b) ? b : 0 }));
    else return;
    setDraft(null);
    setExact({ a: "", b: "" });
    setTool("select");
  }

  /* ---- drawing the sketch ------------------------------------------------------------------------------------ */
  const step = niceStep(view.ppm);
  const x0 = view.cx - size.w / 2 / view.ppm, x1 = view.cx + size.w / 2 / view.ppm, y0 = view.cy - size.h / 2 / view.ppm, y1 = view.cy + size.h / 2 / view.ppm;
  const lines: { v: boolean; at: number; major: boolean }[] = [];
  for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) lines.push({ v: true, at: round3(x), major: Math.abs(Math.round(x / (step * 5)) * step * 5 - x) < step / 100 });
  for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) lines.push({ v: false, at: round3(y), major: Math.abs(Math.round(y / (step * 5)) * step * 5 - y) < step / 100 });
  const px = (n: number) => n / view.ppm; // a size in screen pixels as a size in mm

  const dr = draft && "pts" in draft ? draft : null;
  const rubber = (() => {
    if (!dr) return "";
    const last = dr.pts[dr.pts.length - 1];
    if (arcMode && dr.arcEnd) {
      const b = bulgeThrough(last, { x: cursor[0], y: cursor[1] }, { x: dr.arcEnd[0], y: dr.arcEnd[1] });
      return pathOf([{ ...last, ...(b ? { b } : {}) }, { x: dr.arcEnd[0], y: dr.arcEnd[1] }], false);
    }
    return `M${last.x} ${last.y}L${cursor[0]} ${cursor[1]}`;
  })();
  const readout = (() => {
    if (!draft) return `X ${f(cursor[0])}  Y ${f(cursor[1])} mm`;
    if ("pts" in draft) {
      const last = draft.pts[draft.pts.length - 1];
      const len = near([last.x, last.y], cursor);
      return `Length ${f(len)} mm (${mmToInDisplay(len)} in)  Angle ${f((Math.atan2(cursor[1] - last.y, cursor[0] - last.x) * 180) / Math.PI)}°`;
    }
    if (tool === "rect") return `${f(Math.abs(cursor[0] - draft.a[0]))} × ${f(Math.abs(cursor[1] - draft.a[1]))} mm`;
    return `Diameter ${f(near(draft.a, cursor) * 2)} mm (${mmToInDisplay(near(draft.a, cursor) * 2)} in)`;
  })();

  const profileEl = (p: Profile) => {
    const isSel = p.id === selId;
    const common = { "data-pid": p.id, className: "sk-shape", "data-hole": p.hole ? "true" : "false", "data-selected": isSel ? "true" : "false", vectorEffect: "non-scaling-stroke" as const };
    if (p.kind === "rect") return <rect key={p.id} {...common} x={p.x} y={p.y} width={p.w} height={p.h} />;
    if (p.kind === "circle") return <circle key={p.id} {...common} cx={p.cx} cy={p.cy} r={p.d / 2} />;
    return <polygon key={p.id} {...common} points={profilePolygon(p).map(([x, y]) => `${x},${y}`).join(" ")} />;
  };
  const handles = (p: Profile) => {
    const r = px(7);
    const h = (key: string, at: P2, id: string) => <circle key={key} data-handle={id} className="sk-handle" cx={at[0]} cy={at[1]} r={r} vectorEffect="non-scaling-stroke" />;
    if (p.kind === "poly") return p.pts.map((q, i) => h(`v${i}`, [q.x, q.y], `vertex:${i}`));
    if (p.kind === "rect") return ([[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]] as P2[]).map((q, i) => h(`c${i}`, q, `corner:${i}`));
    if (p.kind === "circle") return [h("r", [p.cx + p.d / 2, p.cy], "radius:0")];
    return [h("r", [p.cx + (p.d / 2) * Math.cos((p.rot * Math.PI) / 180), p.cy + (p.d / 2) * Math.sin((p.rot * Math.PI) / 180)], "radius:0")];
  };

  const hint = tool === "line" ? (arcMode ? "Arc: click the end point, then click a point on the arc. Click the first point or press Enter to close." : "Click points. Click the first point or press Enter to close the shape.") : tool === "select" ? "Click a shape to select it. Drag it to move it, or drag a round handle." : tool === "pan" ? "Drag to move the view. The mouse wheel zooms." : tool === "rect" ? "Click one corner, then the opposite corner, or type the width and height." : tool === "circle" ? "Click the centre, then a point on the edge, or type the diameter." : "Click the centre, then a corner, or type the diameter.";

  return (
    <div className="sk" onKeyDown={onKey}>
      <div className="ws-panel-head ws-model-tools" style={{ borderBottom: "1px solid var(--ws-line)" }}>
        <div className="ws-tools" role="toolbar" aria-label="Sketch tools">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className="ws-tool ws-tool-wide" aria-pressed={tool === t.id} onClick={() => { setTool(t.id); cancel(); }}>{t.label}</button>
          ))}
          {tool === "line" ? <button type="button" className="ws-tool ws-tool-wide" aria-pressed={arcMode} onClick={() => { setArcMode(!arcMode); setDraft((d) => (d && "pts" in d ? { ...d, arcEnd: null } : d)); }}>Arc segment</button> : null}
          {tool === "ngon" ? (
            <label className="ws-snap">
              <span className="ws-sr">Number of sides</span>
              <select className="select" value={sides} onChange={(e) => setSides(Number(e.target.value))} aria-label="Number of sides">
                {[3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n} sides</option>)}
              </select>
            </label>
          ) : null}
        </div>
        <div className="ws-tools" role="group" aria-label="Sketch view">
          <button type="button" className="ws-tool" onClick={() => zoom(1.25)} aria-label="Zoom in">+</button>
          <button type="button" className="ws-tool" onClick={() => zoom(0.8)} aria-label="Zoom out">−</button>
          <button type="button" className="ws-tool" onClick={fitAll}>Fit</button>
        </div>
        <div className="ws-tools">
          <button type="button" className="ws-btn ws-btn-primary ws-btn-sm" onClick={onDone}>Extrude: finish sketch</button>
        </div>
      </div>

      <div className="sk-wrap">
        <svg
          ref={box}
          className="sk-svg"
          data-testid="sketch-canvas"
          data-tool={tool}
          tabIndex={0}
          role="application"
          aria-label="2D sketch. Choose a tool, then click to draw. Everything is in millimetres."
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onWheel={onWheel}
        >
          <g transform={`translate(${size.w / 2} ${size.h / 2}) scale(${view.ppm} ${-view.ppm}) translate(${-view.cx} ${-view.cy})`}>
            {lines.map((l, i) => (
              <line key={i} className="sk-grid" data-major={l.major ? "true" : "false"} x1={l.v ? l.at : x0} x2={l.v ? l.at : x1} y1={l.v ? y0 : l.at} y2={l.v ? y1 : l.at} vectorEffect="non-scaling-stroke" />
            ))}
            <line className="sk-axis" x1={x0} x2={x1} y1={0} y2={0} vectorEffect="non-scaling-stroke" />
            <line className="sk-axis" x1={0} x2={0} y1={y0} y2={y1} vectorEffect="non-scaling-stroke" />
            {shown.map(profileEl)}
            {tool === "select" && sel ? handles(sel) : null}
            {dr ? (
              <>
                <path className="sk-draft" d={pathOf(dr.pts, false)} vectorEffect="non-scaling-stroke" />
                <path className="sk-rubber" d={rubber} vectorEffect="non-scaling-stroke" />
                {dr.pts.map((q, i) => <circle key={i} className="sk-dot" cx={q.x} cy={q.y} r={px(i === 0 ? 6 : 3.5)} data-first={i === 0 ? "true" : "false"} />)}
                {dr.arcEnd ? <circle className="sk-dot" cx={dr.arcEnd[0]} cy={dr.arcEnd[1]} r={px(4)} /> : null}
              </>
            ) : null}
            {draft && "a" in draft ? (
              tool === "rect" ? <rect className="sk-rubber" x={Math.min(draft.a[0], cursor[0])} y={Math.min(draft.a[1], cursor[1])} width={Math.abs(cursor[0] - draft.a[0])} height={Math.abs(cursor[1] - draft.a[1])} vectorEffect="non-scaling-stroke" />
              : tool === "circle" ? <circle className="sk-rubber" cx={draft.a[0]} cy={draft.a[1]} r={near(draft.a, cursor)} vectorEffect="non-scaling-stroke" />
              : <polygon className="sk-rubber" points={profilePolygon({ id: "x", hole: false, kind: "ngon", cx: draft.a[0], cy: draft.a[1], d: Math.max(near(draft.a, cursor) * 2, 0.01), n: sides, rot: (Math.atan2(cursor[1] - draft.a[1], cursor[0] - draft.a[0]) * 180) / Math.PI }).map(([x, y]) => `${x},${y}`).join(" ")} vectorEffect="non-scaling-stroke" />
            ) : null}
            {tool !== "select" && tool !== "pan" ? <circle className="sk-cursor" cx={cursor[0]} cy={cursor[1]} r={px(4)} /> : null}
          </g>
        </svg>
        <div className="sk-readout ws-num" role="status">{readout}</div>
        {draft ? (
          <form className="sk-exact" onSubmit={(e) => { e.preventDefault(); applyExact(); }} aria-label="Type exact values">
            <label>{"pts" in draft ? "Length" : tool === "rect" ? "Width" : "Diameter"} <span className="ws-unit">mm</span>
              <input className="input ws-num-input" inputMode="decimal" value={exact.a} onChange={(e) => setExact({ ...exact, a: e.target.value })} aria-label={"pts" in draft ? "Exact length in millimetres" : tool === "rect" ? "Exact width in millimetres" : "Exact diameter in millimetres"} />
            </label>
            {"pts" in draft || tool === "rect" || tool === "ngon" ? (
              <label>{"pts" in draft || tool === "ngon" ? "Angle" : "Height"} <span className="ws-unit">{"pts" in draft || tool === "ngon" ? "°" : "mm"}</span>
                <input className="input ws-num-input" inputMode="decimal" value={exact.b} onChange={(e) => setExact({ ...exact, b: e.target.value })} aria-label={"pts" in draft || tool === "ngon" ? "Exact angle in degrees" : "Exact height in millimetres"} />
              </label>
            ) : null}
            <button type="submit" className="ws-btn ws-btn-sm">Place</button>
            {"pts" in draft && draft.pts.length >= 3 ? <button type="button" className="ws-btn ws-btn-sm ws-btn-primary" onClick={() => closeLine(draft)}>Close shape</button> : null}
            <button type="button" className="ws-btn ws-btn-sm" onClick={cancel}>Cancel</button>
          </form>
        ) : null}
      </div>
      <p className="ws-in" style={{ padding: "6px 14px 0", margin: 0 }}>{planeLabel ? `Plane: ${planeLabel}. ` : ""}{hint} Grid: {step} mm.</p>

      <div className="sk-body">
        <fieldset className="ws-fieldset">
          <legend>Extrude</legend>
          <NumField label="Height" value={height} unit="mm" min={0.01} max={20000} showInches onCommit={onHeight} />
          {problem ? <p className="error" role="alert" style={{ margin: 0 }}>{problem}</p> : <p className="ws-in" style={{ margin: 0 }}>The sketch is pushed out from its plane by this height. Shapes marked as holes are cut out of the others.</p>}
        </fieldset>

        <section aria-label="Shapes in this sketch">
          <p className="ws-label" style={{ marginBottom: 6 }}>Shapes ({profiles.length})</p>
          {profiles.length === 0 ? <p className="ws-count-empty" style={{ margin: 0 }}>Nothing drawn yet. Pick a tool above and click on the grid.</p> : (
            <ul className="ws-object-list" style={{ maxHeight: 220, border: "1px solid var(--ws-line)" }}>
              {profiles.map((p, i) => {
                const why = profileProblem(p);
                return (
                  <li key={p.id} className="ws-object">
                    <button type="button" className="ws-object-main" aria-pressed={selId === p.id} onClick={() => { setSelId(p.id); setTool("select"); }}>
                      <span className="ws-object-text">
                        <b>{i + 1}. {p.kind === "rect" ? "Rectangle" : p.kind === "circle" ? "Circle" : p.kind === "ngon" ? `${p.n}-sided polygon` : "Outline"}{p.hole ? " (hole)" : ""}</b>
                        <span className="ws-tile-sub ws-num">{describe(p)}</span>
                        {why ? <span className="ws-tile-sub" style={{ color: "var(--ws-bad)" }}>{why}</span> : null}
                      </span>
                    </button>
                    <label className="ws-check-row">
                      <input type="checkbox" checked={p.hole} onChange={(e) => setProfile({ ...p, hole: e.target.checked })} aria-label={`Shape ${i + 1} is a hole`} /> Hole
                    </label>
                    <button type="button" className="ws-btn ws-btn-sm ws-btn-danger" aria-label={`Delete shape ${i + 1}`} onClick={() => { onChange(profiles.filter((x) => x.id !== p.id)); if (selId === p.id) setSelId(null); }}>Delete</button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {sel ? <ProfileFields key={sel.id + sel.kind} p={sel} onChange={setProfile} /> : null}
      </div>
    </div>
  );
}

function describe(p: Profile) {
  switch (p.kind) {
    case "rect": return `${f(p.w)} × ${f(p.h)} mm at ${f(p.x)}, ${f(p.y)}`;
    case "circle": return `Ø ${f(p.d)} mm at ${f(p.cx)}, ${f(p.cy)}`;
    case "ngon": return `Ø ${f(p.d)} mm at ${f(p.cx)}, ${f(p.cy)}`;
    case "poly": return `${p.pts.length} points${p.pts.some((q) => q.b) ? ", with arcs" : ""}`;
  }
}

function movedBy(p: Profile, dx: number, dy: number): Profile {
  switch (p.kind) {
    case "rect": return { ...p, x: round3(p.x + dx), y: round3(p.y + dy) };
    case "circle":
    case "ngon": return { ...p, cx: round3(p.cx + dx), cy: round3(p.cy + dy) };
    case "poly": return { ...p, pts: p.pts.map((q) => ({ ...q, x: round3(q.x + dx), y: round3(q.y + dy) })) };
  }
}

// Exact values for the selected shape. Every number is millimetres; inches are shown next to it, read only.
function ProfileFields({ p, onChange }: { p: Profile; onChange: (p: Profile) => void }) {
  const L = 100000;
  return (
    <fieldset className="ws-fieldset" aria-label="Selected shape">
      <legend>Selected shape</legend>
      {p.kind === "rect" ? (
        <div className="ws-xyz">
          <NumField label="Left" value={p.x} unit="mm" min={-L} max={L} showInches onCommit={(x) => onChange({ ...p, x })} />
          <NumField label="Bottom" value={p.y} unit="mm" min={-L} max={L} showInches onCommit={(y) => onChange({ ...p, y })} />
          <span />
          <NumField label="Width" value={p.w} unit="mm" min={0.01} max={20000} showInches onCommit={(w) => onChange({ ...p, w })} />
          <NumField label="Height" value={p.h} unit="mm" min={0.01} max={20000} showInches onCommit={(h) => onChange({ ...p, h })} />
        </div>
      ) : null}
      {p.kind === "circle" || p.kind === "ngon" ? (
        <div className="ws-xyz">
          <NumField label="Centre X" value={p.cx} unit="mm" min={-L} max={L} showInches onCommit={(cx) => onChange({ ...p, cx })} />
          <NumField label="Centre Y" value={p.cy} unit="mm" min={-L} max={L} showInches onCommit={(cy) => onChange({ ...p, cy })} />
          <NumField label="Diameter" value={p.d} unit="mm" min={0.01} max={20000} showInches onCommit={(d) => onChange({ ...p, d })} />
          {p.kind === "ngon" ? (
            <>
              <NumField label="Sides" value={p.n} unit="" min={3} max={64} onCommit={(n) => onChange({ ...p, n: Math.round(n) })} hint="whole number" />
              <NumField label="Turn" value={p.rot} unit="°" min={-3600} max={3600} onCommit={(rot) => onChange({ ...p, rot })} />
            </>
          ) : null}
        </div>
      ) : null}
      {p.kind === "poly" ? <PointsTable p={p} onChange={onChange} /> : null}
      {p.kind !== "poly" ? (
        <button type="button" className="ws-btn ws-btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => onChange({ id: p.id, hole: p.hole, kind: "poly", pts: toPolyPoints(p) })}>Edit point by point</button>
      ) : null}
    </fieldset>
  );
}

function PointsTable({ p, onChange }: { p: Extract<Profile, { kind: "poly" }>; onChange: (p: Profile) => void }) {
  const L = 100000;
  const set = (i: number, patch: Partial<Pt>) => onChange({ ...p, pts: p.pts.map((q, k) => (k === i ? { ...q, ...patch } : q)) });
  return (
    <div>
      <p className="ws-in" style={{ margin: "0 0 6px" }}>A bulge of 0 is a straight line to the next point. A bulge of 1 is a half circle; positive curves counter-clockwise, negative clockwise.</p>
      <ol className="sk-points">
        {p.pts.map((q, i) => (
          <li key={i} className="sk-point">
            <span className="ws-label">Point {i + 1}</span>
            <NumField label="X" value={q.x} unit="mm" min={-L} max={L} showInches onCommit={(x) => set(i, { x })} />
            <NumField label="Y" value={q.y} unit="mm" min={-L} max={L} showInches onCommit={(y) => set(i, { y })} />
            <NumField label="Bulge" value={q.b ?? 0} unit="" min={-100} max={100} onCommit={(b) => set(i, b === 0 ? { b: undefined } : { b })} />
            <button type="button" className="ws-btn ws-btn-sm ws-btn-danger" disabled={p.pts.length <= 3} aria-label={`Remove point ${i + 1}`} onClick={() => onChange({ ...p, pts: p.pts.filter((_, k) => k !== i) })}>Remove</button>
          </li>
        ))}
      </ol>
      <button type="button" className="ws-btn ws-btn-sm" disabled={p.pts.length >= MAX_POINTS} onClick={() => { const a = p.pts[p.pts.length - 1], b = p.pts[0]; onChange({ ...p, pts: [...p.pts, { x: round3((a.x + b.x) / 2), y: round3((a.y + b.y) / 2) }] }); }}>Add a point</button>
    </div>
  );
}
