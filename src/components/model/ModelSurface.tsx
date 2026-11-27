"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { ExportProblemsNote } from "./OutputsPanel";
import type { ModelEditor, ViewMode } from "./useModelEditor";
import { SNAP_STEPS } from "./useModelEditor";
import { METHOD_LABEL, SHAPE_LABEL, mmToInDisplay, pieceDims } from "@/lib/model/types";
import { Status } from "@/components/workspace";

const ModelScene = dynamic(() => import("./ModelScene"), { ssr: false, loading: () => <div className="ws-scene ws-stage-empty"><p>Loading 3D view…</p></div> });

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: "perspective", label: "3D" },
  { id: "top", label: "Top" },
  { id: "front", label: "Front" },
];

// The 3D work surface: toolbar, the scene, and the object list. Everything the scene can do is also reachable from the
// list and the inspector, so the model is fully usable without dragging in the viewport.
export default function ModelSurface({ ed }: { ed: ModelEditor }) {
  const [touchMove, setTouchMove] = useState(false);
  const [coarse, setCoarse] = useState(false);
  const addMenu = useRef<HTMLDetailsElement>(null);
  const addPiece = (shape: "box" | "cylinder", method: "wood" | "print" | "reference") => { ed.add(shape, method); if (addMenu.current) addMenu.current.open = false; };
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const set = () => { setCoarse(mq.matches); setTouchMove(!mq.matches); };
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);

  return (
    <>
      <div className="ws-panel-head ws-model-tools" style={{ borderBottom: "1px solid var(--ws-line)" }}>
        <div className="ws-tools" role="toolbar" aria-label="Model tools">
          <details className="ws-more" ref={addMenu}>
            <summary className="ws-tool ws-tool-wide" aria-label="Add a piece">+ Add</summary>
            <div className="ws-more-panel">
              <button type="button" onClick={() => addPiece("box", "wood")}>Board (wood)</button>
              <button type="button" onClick={() => addPiece("box", "print")}>Box (3D printed)</button>
              <button type="button" onClick={() => addPiece("cylinder", "print")}>Cylinder (3D printed)</button>
              <button type="button" onClick={() => addPiece("cylinder", "wood")}>Dowel (wood)</button>
              <button type="button" onClick={() => addPiece("box", "reference")}>Reference box</button>
            </div>
          </details>
          <button type="button" className="ws-tool" onClick={ed.undo} disabled={!ed.canUndo} aria-label="Undo">Undo</button>
          <button type="button" className="ws-tool" onClick={ed.redo} disabled={!ed.canRedo} aria-label="Redo">Redo</button>
        </div>
        <div className="ws-tools" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" className="ws-tool" aria-pressed={ed.view === v.id} onClick={() => ed.setView(v.id)}>{v.label}</button>
          ))}
          <button type="button" className="ws-tool" onClick={ed.fit} aria-label="Fit all pieces in view">Fit</button>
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
        <ModelScene
          pieces={ed.doc.pieces}
          selectedId={ed.selectedId}
          view={ed.view}
          fitNonce={ed.fitNonce}
          snapOn={ed.snapOn}
          snapStep={ed.snapStep}
          touchMove={touchMove}
          onSelect={ed.select}
          onMove={ed.move}
          onNudge={(id, d) => { const p = ed.doc.pieces.find((x) => x.id === id); if (p) ed.move(id, { x: round(p.pos.x + d.x), y: round(p.pos.y + d.y), z: round(p.pos.z + d.z) }); }}
        />
        {ed.doc.pieces.length === 0 ? <div className="ws-scene-hint" role="note"><b>No pieces yet.</b> Use + Add to start with a board, box or cylinder. Everything is in millimetres.</div> : null}
      </div>

      <section aria-label="Pieces in the model" className="ws-objects">
        <div className="ws-objects-head">
          <span className="ws-label">Pieces ({ed.doc.pieces.length})</span>
          {ed.selected ? <a className="ws-btn ws-btn-sm ws-only-narrow" href="#ws-inspector">Edit {ed.selected.name} ↓</a> : null}
          <span className="ws-label"><span className="ws-swatch" data-m="wood" /> Wood <span className="ws-swatch" data-m="print" /> Printed <span className="ws-swatch" data-m="reference" /> Reference</span>
        </div>
        {ed.doc.pieces.length === 0 ? (
          <p className="ws-count-empty" style={{ padding: "8px 14px", margin: 0 }}>Nothing in this model yet.</p>
        ) : (
          <ul className="ws-object-list">
            {ed.doc.pieces.map((p) => (
              <li key={p.id} className="ws-object" data-hidden={p.hidden ? "true" : "false"}>
                <button type="button" className="ws-object-main" aria-pressed={ed.selectedId === p.id} onClick={() => ed.select(p.id)}>
                  <span className="ws-swatch" data-m={p.method} aria-hidden="true" />
                  <span className="ws-object-text">
                    <b>{p.name}</b>
                    <span className="ws-tile-sub ws-num">{SHAPE_LABEL[p.shape]} · {METHOD_LABEL[p.method]}{p.group ? ` · ${p.group}` : ""}</span>
                    <span className="ws-tile-sub ws-num">{pieceDims(p).map((d) => `${parseFloat(d.mm.toFixed(2))}`).join(" × ")} mm</span>
                  </span>
                </button>
                <button type="button" className="ws-btn ws-btn-sm" aria-pressed={p.hidden} aria-label={`${p.hidden ? "Show" : "Hide"} ${p.name}`} onClick={() => ed.toggleHidden(p.id)}>{p.hidden ? "Show" : "Hide"}</button>
              </li>
            ))}
          </ul>
        )}
        {ed.notice ? <p className="error" role="alert" style={{ margin: "8px 14px" }}>{ed.notice}</p> : null}
        <ExportProblemsNote pieces={ed.doc.pieces} />
        {ed.save === "error" ? (
          <div className="error" role="alert" style={{ margin: "8px 14px" }}>
            <Status kind="blocked" label="The model is not saved" /> {ed.saveError}
            <button type="button" className="ws-btn ws-btn-sm" style={{ marginLeft: 10 }} onClick={ed.retrySave}>Retry save</button>
          </div>
        ) : null}
      </section>
    </>
  );
}

const round = (n: number) => Math.round(n * 1000) / 1000;
