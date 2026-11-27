"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import { makeBoard, planeOf, PLANE_LABEL } from "@/lib/design/ops";
import { round3, type Body } from "@/lib/design/types";
import { IconCopy, IconIntersect, IconMove, IconResize, IconSketch, IconSubtract, IconTrash, IconUnion } from "./icons";
import type { DesignEditor, ViewMode } from "./useDesignEditor";

const DesignScene = dynamic(() => import("./DesignScene"), { ssr: false, loading: () => <div className="dx-scene"><p className="dx-stage-msg">Loading the 3D view…</p></div> });
const SketchCanvas = dynamic(() => import("./SketchCanvas"), { ssr: false, loading: () => <div className="dx-sketch"><p className="dx-stage-msg">Loading the sketch…</p></div> });

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: "perspective", label: "3D" },
  { id: "top", label: "Top" },
  { id: "front", label: "Front" },
  { id: "right", label: "Right" },
];

// The middle of the editor: the 3D canvas (or the flat sketch), the commands for what is selected, and the view control.
export default function DesignSurface({ ed }: { ed: DesignEditor }) {
  const sketching = ed.sketchId ? ed.doc.bodies.find((b) => b.id === ed.sketchId && b.kind === "extrude") : undefined;

  const preview = useMemo(() => {
    if (!ed.preview) return null;
    const b = makeBoard(ed.doc, ed.preview.sx, ed.preview.sy, ed.preview.sz);
    return { pos: b.pos, size: [ed.preview.sx, ed.preview.sy, ed.preview.sz] as [number, number, number] };
  }, [ed.preview, ed.doc]);

  if (sketching && sketching.kind === "extrude") {
    const ev = ed.evals.get(sketching.id);
    return (
      <div className="dx-sketch">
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
          planeLabel={planeOf(sketching.rot) ? PLANE_LABEL[planeOf(sketching.rot)!] : "Custom plane"}
        />
      </div>
    );
  }

  const sel = ed.selected;
  const many = ed.selectedIds.length >= 2;
  const byId = (id: string) => ed.doc.bodies.find((b) => b.id === id);
  const movable = sel && !sel.parent && ed.evals.get(sel.id)?.ok;

  return (
    <div className="dx-stage">
      <DesignScene
        bodies={ed.doc.bodies}
        evals={ed.evals}
        selectedIds={ed.selectedIds}
        tool={ed.tool}
        view={ed.view}
        fitNonce={ed.fitNonce}
        fitSelNonce={ed.fitSelNonce}
        snapOn={ed.snapOn}
        snapStep={ed.snapStep}
        units={ed.units}
        keepProportions={ed.keepProportions}
        multi={ed.multi}
        preview={preview}
        onSelect={ed.select}
        onPose={ed.setPose}
        onDim={ed.dim}
        onNudge={(id, d) => { const b = byId(id); if (b) ed.move(id, { x: round3(b.pos.x + d.x), y: round3(b.pos.y + d.y), z: round3(b.pos.z + d.z) }); }}
        onCancelTool={() => { if (ed.tool !== "select") ed.setTool("select"); else if (ed.selectedIds.length) ed.setSelection([]); }}
      />

      {ed.engine === "loading" ? <p className="dx-stage-msg" role="status">Starting the geometry engine…</p> : null}
      {ed.engine === "failed" ? <p className="dx-stage-msg" role="alert"><b>The geometry engine could not start.</b> Check your connection and reload. Your design is safe and still saved.</p> : null}
      {ed.engine === "ready" && ed.doc.bodies.length === 0 && !ed.preview ? <p className="dx-stage-msg" role="note"><b>Empty design.</b> Use Add Part to place a board, box, cylinder or sphere, or Sketch to draw an outline and extrude it. Everything is in millimetres.</p> : null}

      {/* commands for what is selected */}
      {sel ? (
        <div className="dx-ctx" role="toolbar" aria-label={`Commands for ${sel.name}`}>
          <span className="dx-ctx-info"><b>{sel.name}</b></span>
          <span className="dx-ctx-sep" />
          <button type="button" className="dx-ctx-btn" aria-pressed={ed.tool === "move"} disabled={!movable} onClick={() => ed.setTool(ed.tool === "move" ? "select" : "move")}><IconMove />Move / Rotate</button>
          <button type="button" className="dx-ctx-btn" aria-pressed={ed.tool === "resize"} onClick={() => ed.setTool(ed.tool === "resize" ? "select" : "resize")}><IconResize />Resize</button>
          <button type="button" className="dx-ctx-btn" onClick={() => ed.duplicate(sel.id)}><IconCopy />Duplicate</button>
          {sel.kind === "extrude" ? <button type="button" className="dx-ctx-btn" onClick={() => ed.openSketch(sel.id)}><IconSketch />Edit sketch</button> : null}
          {sel.kind === "combine" ? <button type="button" className="dx-ctx-btn" onClick={() => ed.release(sel.id)}>Release pieces</button> : null}
          <button type="button" className="dx-ctx-btn dx-ctx-danger" aria-label={`Delete ${sel.name}`} onClick={() => ed.remove(sel.id)}><IconTrash />Delete</button>
          {sel.parent ? <span className="dx-ctx-info">Inside a combine. Select the combine to move it.</span> : null}
        </div>
      ) : many ? <CombineBar ed={ed} /> : null}

      <div className="dx-view" role="group" aria-label="View and framing">
        {VIEWS.map((v) => <button key={v.id} type="button" aria-pressed={ed.view === v.id} onClick={() => ed.setView(v.id)}>{v.label}</button>)}
        <button type="button" onClick={ed.fit} aria-label="Fit all bodies in view">Fit all</button>
        <button type="button" disabled={ed.selectedIds.length === 0} onClick={ed.fitSelection} aria-label="Fit the selection in view"><span className="dx-wide-only">Fit </span>selection</button>
      </div>
    </div>
  );
}

// Shown when two or more bodies are selected: who is kept, who cuts, and the three ways to combine them.
function CombineBar({ ed }: { ed: DesignEditor }) {
  const items = ed.selectedIds.map((id) => ed.doc.bodies.find((b) => b.id === id)).filter((b): b is Body => Boolean(b));
  const usable = ed.checked.length >= 2;
  const inCombine = items.filter((b) => b.parent !== null);
  return (
    <div className="dx-ctx" role="toolbar" aria-label="Combine the selected bodies" style={{ flexDirection: "column", alignItems: "stretch" }}>
      <div className="dx-combine-row">
        {items.map((b, i) => (
          <button key={b.id} type="button" className="dx-chip" data-role={i === 0 ? "keep" : "cut"} onClick={() => ed.makeKeep(b.id)} title={i === 0 ? "Subtract keeps this body" : "Click to keep this body instead"}>
            <i>{i === 0 ? "KEEP" : "CUT"}</i>{b.name}
          </button>
        ))}
        <button type="button" className="dx-ctx-btn" onClick={ed.clearChecked}>Clear</button>
      </div>
      <div className="dx-combine-row">
        <button type="button" className="dx-ctx-btn" disabled={!usable} onClick={() => void ed.combine("union")}><IconUnion />Union</button>
        <button type="button" className="dx-ctx-btn" disabled={!usable} onClick={() => void ed.combine("subtract")}><IconSubtract />Subtract</button>
        <button type="button" className="dx-ctx-btn" disabled={!usable} onClick={() => void ed.combine("intersect")}><IconIntersect />Intersect</button>
      </div>
      <p className="dx-ctx-info" style={{ margin: 0, textAlign: "center" }}>
        {inCombine.length ? "A body that is already inside a combine cannot be used again." : "Subtract keeps the blue body and cuts the orange ones out of it. Click a name to change which is kept."}
      </p>
    </div>
  );
}
