"use client";

import { useState } from "react";
import NumField from "./NumField";
import OutputsPanel from "./OutputsPanel";
import type { ModelEditor } from "./useModelEditor";
import { Status } from "@/components/workspace";
import { bedWarning } from "@/lib/model/geometry";
import { METHODS, METHOD_LABEL, MAX_DIM, MIN_DIM, SHAPES, SHAPE_LABEL, type Piece } from "@/lib/model/types";

function TextField({ label, value, onCommit, required, hint, list }: { label: string; value: string; onCommit: (v: string) => void; required?: boolean; hint?: string; list?: string[] }) {
  const [t, setT] = useState(value);
  const [err, setErr] = useState<string | null>(null);
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setT(value); setErr(null); }
  const commit = () => {
    const v = t.trim();
    if (required && !v) { setErr("Give it a name."); return; }
    setErr(null);
    if (v !== value) onCommit(v);
  };
  const id = `tf-${label.replace(/\W/g, "")}`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" value={t} maxLength={160} list={list ? `${id}-l` : undefined} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setT(value); }} />
      {list ? <datalist id={`${id}-l`}>{list.map((x) => <option key={x} value={x} />)}</datalist> : null}
      {hint ? <span className="hint">{hint}</span> : null}
      {err ? <span className="error-inline" role="alert">{err}</span> : null}
    </div>
  );
}

function PieceFields({ ed, p }: { ed: ModelEditor; p: Piece }) {
  const dim = (key: "length" | "width" | "thickness" | "diameter", label: string) => (
    <NumField label={label} value={p[key]} unit="mm" min={MIN_DIM} max={MAX_DIM} showInches onCommit={(n) => ed.update(p.id, { [key]: n })} />
  );
  const groups = [...new Set(ed.doc.pieces.map((x) => x.group).filter(Boolean))];
  const bed = p.method === "print" ? bedWarning(p) : null;
  return (
    <div className="stack">
      <TextField label="Name" value={p.name} required onCommit={(v) => ed.update(p.id, { name: v })} />
      <div className="grid2">
        <div className="field">
          <label htmlFor="pf-method">Fabrication method</label>
          <select id="pf-method" className="select" value={p.method} onChange={(e) => ed.update(p.id, { method: e.target.value as Piece["method"] })}>
            {METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pf-shape">Shape</label>
          <select id="pf-shape" className="select" value={p.shape} onChange={(e) => ed.update(p.id, { shape: e.target.value as Piece["shape"] })}>
            {SHAPES.map((s) => <option key={s} value={s}>{SHAPE_LABEL[s]}</option>)}
          </select>
        </div>
      </div>
      {p.method !== "reference" ? <TextField label="Material" value={p.material} onCommit={(v) => ed.update(p.id, { material: v })} hint={p.method === "wood" ? "For example 18 mm birch plywood." : "For example PLA or PETG."} /> : null}
      {p.method === "wood" ? <TextField label="Group or assembly" value={p.group} list={groups} onCommit={(v) => ed.update(p.id, { group: v })} hint="Becomes the cut list group." /> : null}

      <fieldset className="ws-fieldset">
        <legend>{p.shape === "cylinder" ? "Size, in the piece's own axes" : "Cut size, in the board's own axes"}</legend>
        {p.shape === "cylinder" ? (
          <>
            {dim("diameter", "Diameter")}
            {dim("length", "Length")}
          </>
        ) : (
          <>
            {dim("length", "Length")}
            {dim("width", "Width")}
            {dim("thickness", "Thickness")}
          </>
        )}
        <p className="hint">Turning the piece in the scene never changes these.</p>
        {bed ? <p className="hint"><Status kind="warn" label={bed} /></p> : null}
      </fieldset>

      <fieldset className="ws-fieldset">
        <legend>Position of its centre (mm)</legend>
        <div className="ws-xyz">
          {(["x", "y", "z"] as const).map((a) => (
            <NumField key={a} label={a.toUpperCase()} value={p.pos[a]} unit="mm" min={-100000} max={100000} showInches onCommit={(n) => ed.update(p.id, { pos: { ...p.pos, [a]: n } })} />
          ))}
        </div>
      </fieldset>

      <fieldset className="ws-fieldset">
        <legend>Rotation (degrees)</legend>
        <div className="ws-xyz">
          {(["x", "y", "z"] as const).map((a) => (
            <NumField key={a} label={a.toUpperCase()} value={p.rot[a]} unit="°" min={-3600} max={3600} onCommit={(n) => ed.update(p.id, { rot: { ...p.rot, [a]: n } })} />
          ))}
        </div>
        <div className="row">
          {(["x", "y", "z"] as const).map((a) => (
            <button key={a} type="button" className="ws-btn ws-btn-sm" onClick={() => ed.rotate(p.id, a, 90)}>Turn 90° about {a.toUpperCase()}</button>
          ))}
        </div>
      </fieldset>

      <div className="row">
        <button type="button" className="ws-btn" onClick={() => ed.duplicate(p.id)}>Duplicate</button>
        <button type="button" className="ws-btn" onClick={() => ed.toggleHidden(p.id)}>{p.hidden ? "Show" : "Hide"}</button>
        <button type="button" className="ws-btn ws-btn-danger" onClick={() => ed.remove(p.id)}>Delete piece</button>
      </div>
      <p className="hint">Delete can be undone with Undo.</p>
    </div>
  );
}

export default function ModelInspector({ ed, projectId, hasPrinting }: { ed: ModelEditor; projectId: string; hasPrinting: boolean }) {
  const [tab, setTab] = useState<"piece" | "outputs">("outputs");
  // Choosing a piece switches to its fields. Adjusted during render, not in an effect.
  const [seenPick, setSeenPick] = useState(ed.pickNonce);
  if (seenPick !== ed.pickNonce) { setSeenPick(ed.pickNonce); setTab("piece"); }
  const shown = ed.selected ? tab : "outputs";
  return (
    <div className="stack">
      <div className="ws-tabs" role="tablist" aria-label="Inspector sections">
        <button type="button" role="tab" id="insp-tab-piece" aria-selected={shown === "piece"} aria-controls="insp-panel" disabled={!ed.selected} onClick={() => setTab("piece")}>Piece</button>
        <button type="button" role="tab" id="insp-tab-outputs" aria-selected={shown === "outputs"} aria-controls="insp-panel" onClick={() => setTab("outputs")}>Outputs</button>
      </div>
      <div id="insp-panel" role="tabpanel" aria-labelledby={shown === "piece" ? "insp-tab-piece" : "insp-tab-outputs"}>
        {shown === "piece" && ed.selected ? <PieceFields ed={ed} p={ed.selected} /> : <OutputsPanel ed={ed} projectId={projectId} hasPrinting={hasPrinting} />}
      </div>
    </div>
  );
}
