"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Status } from "@/components/workspace";
import { BODY_KIND_LABEL, COMBINE_LABEL, round3, type Body } from "@/lib/design/types";
import { mmToInDisplay } from "@/lib/model/types";
import type { DesignEditor, ViewMode } from "./useDesignEditor";
import { SNAP_STEPS } from "./useDesignEditor";

const DesignScene = dynamic(() => import("./DesignScene"), { ssr: false, loading: () => <div className="ws-scene ws-stage-empty"><p>Loading 3D view…</p></div> });
const SketchCanvas = dynamic(() => import("./SketchCanvas"), { ssr: false, loading: () => <div className="ws-scene ws-stage-empty"><p>Loading sketch…</p></div> });

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: "perspective", label: "3D" },
  { id: "top", label: "Top" },
  { id: "front", label: "Front" },
  { id: "right", label: "Right" },
];

const dimsOf = (b: Body, ed: DesignEditor) => {
  const ev = ed.evals.get(b.id);
  if (!ev) return "…";
  if (!ev.ok) return "needs attention";
  return `${[0, 1, 2].map((i) => parseFloat((ev.max[i] - ev.min[i]).toFixed(2))).join(" × ")} mm`;
};

export default function DesignSurface({ ed }: { ed: DesignEditor }) {
  const [touchMove, setTouchMove] = useState(false);
  const [coarse, setCoarse] = useState(false);
  const addMenu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const set = () => { setCoarse(mq.matches); setTouchMove(!mq.matches); };
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);
  const addBody = (k: "box" | "cylinder" | "sphere" | "extrude") => { ed.add(k); if (addMenu.current) addMenu.current.open = false; };

  const sketching = ed.sketchId ? ed.doc.bodies.find((b) => b.id === ed.sketchId && b.kind === "extrude") : undefined;
  const top = ed.doc.bodies.filter((b) => b.parent === null);
  const canCombine = ed.checked.length >= 2;
  const orderOf = (id: string) => ed.checked.indexOf(id) + 1;

  if (sketching && sketching.kind === "extrude") {
    const ev = ed.evals.get(sketching.id);
    return (
      <SketchCanvas
        key={sketching.id}
        profiles={sketching.profiles}
        onChange={(p) => ed.setProfiles(sketching.id, p)}
        snapOn={ed.snapOn}
        snapStep={ed.snapStep}
        height={sketching.height}
        onHeight={(h) => ed.setHeight(sketching.id, h)}
        onDone={() => ed.openSketch(null)}
        problem={ev && !ev.ok ? ev.problem : null}
      />
    );
  }

  return (
    <>
      <div className="ws-panel-head ws-model-tools" style={{ borderBottom: "1px solid var(--ws-line)" }}>
        <div className="ws-tools" role="toolbar" aria-label="Design tools">
          <details className="ws-more" ref={addMenu}>
            <summary className="ws-tool ws-tool-wide" aria-label="Add a body">+ Add</summary>
            <div className="ws-more-panel">
              <button type="button" onClick={() => addBody("extrude")}>Sketch and extrude</button>
              <button type="button" onClick={() => addBody("box")}>Box</button>
              <button type="button" onClick={() => addBody("cylinder")}>Cylinder or cone</button>
              <button type="button" onClick={() => addBody("sphere")}>Sphere</button>
            </div>
          </details>
          <button type="button" className="ws-tool" onClick={ed.undo} disabled={!ed.canUndo} aria-label="Undo">Undo</button>
          <button type="button" className="ws-tool" onClick={ed.redo} disabled={!ed.canRedo} aria-label="Redo">Redo</button>
        </div>
        <div className="ws-tools" role="group" aria-label="Combine ticked bodies">
          <button type="button" className="ws-tool ws-tool-wide" disabled={!canCombine} onClick={() => ed.combine("union")}>Union</button>
          <button type="button" className="ws-tool ws-tool-wide" disabled={!canCombine} onClick={() => ed.combine("subtract")}>Subtract</button>
          <button type="button" className="ws-tool ws-tool-wide" disabled={!canCombine} onClick={() => ed.combine("intersect")}>Intersect</button>
        </div>
        <div className="ws-tools" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" className="ws-tool" aria-pressed={ed.view === v.id} onClick={() => ed.setView(v.id)}>{v.label}</button>
          ))}
          <button type="button" className="ws-tool" onClick={ed.fit} aria-label="Fit all bodies in view">Fit</button>
        </div>
        <div className="ws-tools" role="group" aria-label="Snapping">
          <button type="button" className="ws-tool" aria-pressed={ed.snapOn} onClick={() => ed.setSnapOn(!ed.snapOn)}>Snap {ed.snapOn ? "on" : "off"}</button>
          <label className="ws-snap">
            <span className="ws-sr">Snap step in millimetres</span>
            <select className="select" value={ed.snapStep} onChange={(e) => ed.setSnapStep(Number(e.target.value))} disabled={!ed.snapOn} aria-label="Snap step in millimetres">
              {SNAP_STEPS.map((s) => <option key={s} value={s}>{s} mm ({mmToInDisplay(s)} in)</option>)}
            </select>
          </label>
          {coarse ? <button type="button" className="ws-tool" aria-pressed={touchMove} onClick={() => setTouchMove(!touchMove)}>{touchMove ? "Touch: moves view" : "Touch: scrolls page"}</button> : null}
        </div>
      </div>

      <div className="ws-scene-wrap">
        <DesignScene
          bodies={ed.doc.bodies}
          evals={ed.evals}
          selectedId={ed.selectedId}
          view={ed.view}
          fitNonce={ed.fitNonce}
          snapOn={ed.snapOn}
          snapStep={ed.snapStep}
          touchMove={touchMove}
          onSelect={ed.select}
          onMove={ed.move}
          onNudge={(id, d) => { const b = ed.doc.bodies.find((x) => x.id === id); if (b) ed.move(id, { x: round3(b.pos.x + d.x), y: round3(b.pos.y + d.y), z: round3(b.pos.z + d.z) }); }}
        />
        {ed.engine === "loading" ? <div className="ws-scene-hint" role="status">Starting the geometry engine…</div> : null}
        {ed.engine === "failed" ? <div className="ws-scene-hint" role="alert"><b>The geometry engine could not start.</b> Check your connection and reload. Your design is safe and still saved.</div> : null}
        {ed.engine === "ready" && ed.doc.bodies.length === 0 ? <div className="ws-scene-hint" role="note"><b>Empty design.</b> Use + Add. Start with Sketch and extrude to draw an outline, or add a box, cylinder or sphere. Everything is in millimetres.</div> : null}
      </div>

      <section aria-label="Bodies in the design" className="ws-objects">
        <div className="ws-objects-head">
          <span className="ws-label">Bodies ({ed.doc.bodies.length})</span>
          {ed.selected ? <a className="ws-btn ws-btn-sm ws-only-narrow" href="#ws-inspector">Edit {ed.selected.name} ↓</a> : null}
          <span className="ws-label">
            {ed.checked.length >= 2 ? `${ed.checked.length} ticked. Subtract keeps #1 and cuts out the rest.` : "Tick two or more to union, subtract or intersect"}
            {ed.checked.length ? <button type="button" className="ws-btn ws-btn-sm" style={{ marginLeft: 8 }} onClick={ed.clearChecked}>Clear ticks</button> : null}
          </span>
        </div>
        {top.length === 0 ? (
          <p className="ws-count-empty" style={{ padding: "8px 14px", margin: 0 }}>Nothing in this design yet.</p>
        ) : (
          <ul className="ws-object-list">
            {top.map((b) => (
              <BodyRow key={b.id} b={b} ed={ed} depth={0} order={orderOf(b.id)} dims={dimsOf(b, ed)} />
            ))}
          </ul>
        )}
        {ed.notice ? <p className="error" role="alert" style={{ margin: "8px 14px" }}>{ed.notice}</p> : null}
        {ed.save === "error" ? (
          <div className="error" role="alert" style={{ margin: "8px 14px" }}>
            <Status kind="blocked" label="The design is not saved" /> {ed.saveError}
            <button type="button" className="ws-btn ws-btn-sm" style={{ marginLeft: 10 }} onClick={ed.retrySave}>Retry save</button>
          </div>
        ) : null}
      </section>
    </>
  );
}

function BodyRow({ b, ed, depth, order, dims }: { b: Body; ed: DesignEditor; depth: number; order: number; dims: string }) {
  const kids = b.kind === "combine" ? b.children.map((c) => ed.doc.bodies.find((x) => x.id === c)).filter((x): x is Body => Boolean(x)) : [];
  const solid = ed.solids.get(b.id);
  const ev = ed.evals.get(b.id);
  return (
    <>
      <li className="ws-object" data-hidden={b.hidden ? "true" : "false"} style={{ paddingLeft: depth * 22 }}>
        {depth === 0 ? (
          <label className="ws-tick" title="Tick to union, subtract or intersect">
            <input type="checkbox" checked={order > 0} onChange={() => ed.toggleChecked(b.id)} aria-label={`Tick ${b.name} for union, subtract or intersect`} />
            {order > 0 ? <span className="ws-tick-n" aria-hidden="true">{order}</span> : null}
          </label>
        ) : <span className="ws-tick" aria-hidden="true" />}
        <button type="button" className="ws-object-main" aria-pressed={ed.selectedId === b.id} onClick={() => ed.select(b.id)}>
          <span className="ws-swatch" data-m={b.print ? "print" : b.kind === "combine" ? "wood" : "reference"} aria-hidden="true" />
          <span className="ws-object-text">
            <b>{b.name}</b>
            <span className="ws-tile-sub ws-num">{BODY_KIND_LABEL[b.kind]}{b.kind === "combine" ? ` · ${COMBINE_LABEL[b.op]}` : ""}{b.print ? ` · printed × ${b.qty}` : ""}</span>
            <span className="ws-tile-sub ws-num">{dims}{ev && !ev.ok ? ` · ${ev.problem}` : ""}{depth === 0 && solid && !solid.closed ? " · not a closed solid" : ""}</span>
          </span>
        </button>
        <button type="button" className="ws-btn ws-btn-sm" aria-pressed={b.hidden} aria-label={`${b.hidden ? "Show" : "Hide"} ${b.name}`} onClick={() => ed.toggleHidden(b.id)}>{b.hidden ? "Show" : "Hide"}</button>
      </li>
      {kids.map((k) => <BodyRow key={k.id} b={k} ed={ed} depth={depth + 1} order={0} dims={dimsOf(k, ed)} />)}
    </>
  );
}
