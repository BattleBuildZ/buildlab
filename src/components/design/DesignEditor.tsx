"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import Modal from "@/components/Modal";
import { Status, type SaveState } from "@/components/workspace";
import type { DesignDoc } from "@/lib/design/types";
import { lenText } from "@/lib/design/units";
import DesignOutputs from "./DesignOutputs";
import DesignRail from "./DesignRail";
import DesignSurface from "./DesignSurface";
import { IconBack, IconPanel, IconRedo, IconUndo } from "./icons";
import ItemsDrawer from "./ItemsDrawer";
import PropertiesPanel from "./PropertiesPanel";
import { SNAP_STEPS, useDesignEditor, type DesignEditor as Editor } from "./useDesignEditor";

// null means "automatic": a drawer is open beside the canvas on wide screens and closed on narrow ones.
type Drawer = boolean | null;
const WIDE = "(min-width: 900px)";
// Server and first paint assume a narrow screen, then the real width takes over, so the page never mismatches while hydrating.
function useWide() {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(WIDE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

export default function DesignEditor({ designId, initialName, initialDoc, initialRevision, projects, initialProjectId, setupHint, backHref = "/tools/designs", backLabel = "3D Designs", projectBase = "/projects" }: { backLabel?: string; designId: string; initialName: string; initialDoc: DesignDoc; initialRevision: number; projects: { id: string; name: string }[]; initialProjectId: string | null; setupHint?: string; backHref?: string; projectBase?: string }) {
  const ed = useDesignEditor({ designId, initialName, initialDoc, initialRevision });
  const wide = useWide();
  const [items, setItems] = useState<Drawer>(null);
  const [props, setProps] = useState<Drawer>(null);
  const [make, setMake] = useState(false);
  const [nameText, setNameText] = useState(ed.name);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const openOf = (d: Drawer) => (d === null ? wide : d);
  // On a narrow screen the two drawers float over the canvas, so opening one closes the other.
  const toggleItems = () => { const n = !openOf(items); setItems(n); if (n && !wide) setProps(false); };
  const toggleProps = () => { const n = !openOf(props); setProps(n); if (n && !wide) setItems(false); };
  const [seen, setSeen] = useState(ed.name);
  if (seen !== ed.name) { setSeen(ed.name); setNameText(ed.name); }
  const save: SaveState = ed.save === "error" ? "error" : ed.save === "saving" || ed.dirty ? "saving" : ed.save;
  const sketching = Boolean(ed.sketchId && ed.doc.bodies.some((b) => b.id === ed.sketchId && b.kind === "extrude"));

  async function commitName() {
    const n = nameText.trim();
    if (n === ed.name) { setNameErr(null); return; }
    const err = await ed.rename(n);
    if (err) { setNameErr(err); setNameText(ed.name); } else setNameErr(null);
  }

  // Standard shortcuts, except while typing in a box. Delete only acts when the canvas itself has focus.
  function onKeyDown(e: React.KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.closest("input, textarea, select, [contenteditable='true']")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) ed.redo(); else ed.undo(); return; }
    if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); ed.redo(); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && t.tagName === "CANVAS" && ed.selectedIds.length) { e.preventDefault(); ed.removeSelected(); }
  }

  return (
    <div className="ws dx" onKeyDown={onKeyDown}>
      <header className="dx-head">
        <Link className="dx-back" href={backHref}><IconBack />{backLabel}</Link>
        <div className="dx-name">
          <label className="ws-sr" htmlFor="design-name">Design name</label>
          <input
            id="design-name"
            value={nameText}
            maxLength={160}
            onChange={(e) => setNameText(e.target.value)}
            onBlur={() => void commitName()}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          />
          {nameErr ? <span className="error-inline" role="alert" style={{ marginLeft: 8 }}>{nameErr}</span> : null}
        </div>
        <span className="dx-save" role="status" aria-live="polite">
          {save === "saving" ? <Status kind="info" label="Saving…" /> : save === "saved" ? <Status kind="done" label="Saved on the server" /> : save === "error" ? <Status kind="blocked" label="Not saved" /> : <Status kind="todo" label="No changes yet" />}
        </span>
        <div className="dx-head-tools">
          <button type="button" className="ws-tool" onClick={ed.undo} disabled={!ed.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)"><IconUndo /></button>
          <button type="button" className="ws-tool" onClick={ed.redo} disabled={!ed.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><IconRedo /></button>
          {!sketching ? <button type="button" className="ws-tool ws-tool-wide" aria-pressed={openOf(props)} aria-label="Properties" title="Properties" onClick={toggleProps}><IconPanel /><span className="dx-btn-label">&nbsp;Properties</span></button> : null}
          <button type="button" className="ws-btn ws-btn-primary" onClick={() => setMake(true)}>Make</button>
        </div>
      </header>
      {setupHint ? <p className="dx-notice">{setupHint}</p> : null}
      {ed.notice ? <p className="dx-notice" role="alert">{ed.notice}<button type="button" className="ws-btn ws-btn-sm" onClick={() => ed.setNotice(null)}>Dismiss</button></p> : null}
      {ed.save === "error" ? (
        <p className="dx-notice" role="alert"><Status kind="blocked" label="The design is not saved" /> {ed.saveError}<button type="button" className="ws-btn ws-btn-sm" onClick={ed.retrySave}>Retry save</button></p>
      ) : null}

      <div className="dx-body">
        {!sketching ? <DesignRail ed={ed} itemsOpen={openOf(items)} onToggleItems={toggleItems} /> : null}
        {!sketching ? (
          <aside className="dx-drawer dx-drawer-left" data-open={items === null ? "auto" : String(items)} aria-label="Items">
            <div className="dx-drawer-head dx-only-narrow"><span className="ws-label">Items</span><button type="button" className="ws-btn ws-btn-sm" onClick={() => setItems(false)}>Close</button></div>
            <ItemsDrawer ed={ed} />
          </aside>
        ) : null}
        <section className="dx-main" aria-label="Design canvas" style={{ flex: 1, minWidth: 0, display: "flex" }}>
          <DesignSurface ed={ed} />
        </section>
        {!sketching ? (
          <aside className="dx-drawer dx-drawer-right" data-open={props === null ? "auto" : String(props)} id="ws-inspector" aria-label="Properties">
            <div className="dx-drawer-head">
              <span className="ws-label">Properties</span>
              <button type="button" className="ws-btn ws-btn-sm dx-only-narrow" onClick={() => setProps(false)}>Close</button>
            </div>
            <div className="dx-drawer-body"><PropertiesPanel ed={ed} /></div>
          </aside>
        ) : null}
      </div>

      <BottomBar ed={ed} sketching={sketching} />

      <Modal open={make} onClose={() => setMake(false)} title="Make" wide>
        {make ? <DesignOutputs ed={ed} designId={designId} designName={ed.name} projects={projects} initialProjectId={initialProjectId} projectBase={projectBase} instructionsPath={projectBase === "/projects" ? "instructions" : "build"} cutSheetPath={projectBase === "/projects" ? "cut-sheet" : "design/cut-sheet"} /> : null}
      </Modal>
    </div>
  );
}

function hintFor(ed: Editor, sketching: boolean) {
  const nav = "Orbit: drag. Pan: right-drag or two fingers. Zoom: wheel or pinch.";
  if (sketching) return "Sketching. Everything is in millimetres. Press Extrude: finish sketch when the shape is ready.";
  if (ed.selectedIds.length >= 2) return "Several bodies selected. Union, Subtract and Intersect are above the canvas. Escape clears the selection.";
  if (ed.tool === "move") return `Drag an arrow to move, or an arc to turn${ed.snapOn ? ` (snaps to ${lenText(ed.snapStep, ed.units)} ${ed.units} and 15°)` : ""}. Escape cancels a drag. ${nav}`;
  if (ed.tool === "resize") return `Drag a green handle to change one size, or click a size label to type it. Escape cancels. ${nav}`;
  if (ed.selected) return `Click a size label to type an exact value. Drag the body to slide it. Shift-click adds to the selection. ${nav}`;
  return `Click a body to select it. ${nav}`;
}

function BottomBar({ ed, sketching }: { ed: Editor; sketching: boolean }) {
  return (
    <div className="dx-bottom">
      <p className="dx-hint" role="note">{hintFor(ed, sketching)}</p>
      <div className="dx-seg" role="group" aria-label="Display units">
        <button type="button" aria-pressed={ed.units === "mm"} onClick={() => ed.setUnits("mm")}>mm</button>
        <button type="button" aria-pressed={ed.units === "in"} onClick={() => ed.setUnits("in")}>in</button>
      </div>
      <button type="button" className="ws-tool" aria-pressed={ed.snapOn} onClick={() => ed.setSnapOn(!ed.snapOn)}>Snap {ed.snapOn ? "on" : "off"}</button>
      <label>
        <span className="ws-sr">Snap step</span>
        <select className="select" value={ed.snapStep} onChange={(e) => ed.setSnapStep(Number(e.target.value))} disabled={!ed.snapOn} aria-label="Snap step">
          {SNAP_STEPS.map((s) => <option key={s} value={s}>{lenText(s, ed.units)} {ed.units}</option>)}
        </select>
      </label>
    </div>
  );
}
