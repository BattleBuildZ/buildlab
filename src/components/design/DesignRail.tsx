"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_DIM, MIN_DIM } from "@/lib/design/types";
import { PLANE_LABEL, type SketchPlane } from "@/lib/design/ops";
import { lenText, parseLen } from "@/lib/design/units";
import { IconAdd, IconItems, IconSketch } from "./icons";
import type { DesignEditor } from "./useDesignEditor";

type Pop = null | "sketch" | "add";

// The compact tool rail: Sketch, Add Part and the Items drawer. Each opens a small popover next to the rail.
export default function DesignRail({ ed, itemsOpen, onToggleItems }: { ed: DesignEditor; itemsOpen: boolean; onToggleItems: () => void }) {
  const [pop, setPop] = useState<Pop>(null);
  const root = useRef<HTMLDivElement>(null);
  const close = () => { setPop(null); ed.setPreview(null); };

  useEffect(() => {
    if (!pop) return;
    const down = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as Node)) { setPop(null); ed.setPreview(null); } };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setPop(null); ed.setPreview(null); } };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pop]);

  // Opening Add Part shows the starting board on the grid straight away; closing any popover takes the preview away.
  const toggle = (p: Exclude<Pop, null>) => { if (pop === p) close(); else { setPop(p); ed.setPreview(p === "add" ? { sx: 600, sy: 300, sz: 18 } : null); } };

  return (
    <nav className="dx-rail" aria-label="Modeling tools" ref={root}>
      <div style={{ position: "relative" }}>
        <button type="button" className="dx-rail-btn" style={{ width: "100%" }} aria-expanded={pop === "sketch"} aria-haspopup="dialog" onClick={() => toggle("sketch")}><IconSketch />Sketch</button>
        {pop === "sketch" ? (
          <div className="dx-pop" role="dialog" aria-label="Start a sketch">
            <h2>Sketch on a plane</h2>
            <p className="ws-in" style={{ margin: 0 }}>Choose the plane to draw on. You look straight at it, draw with exact mm values, then extrude.</p>
            <div className="dx-pop-list">
              {(["top", "front", "right"] as SketchPlane[]).map((pl) => (
                <button key={pl} type="button" onClick={() => { close(); ed.addSketch(pl); }}>
                  {pl === "top" ? "Top plane" : pl === "front" ? "Front plane" : "Right plane"}
                  <small>{PLANE_LABEL[pl]}</small>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div style={{ position: "relative" }}>
        <button type="button" className="dx-rail-btn" style={{ width: "100%" }} aria-expanded={pop === "add"} aria-haspopup="dialog" aria-label="Add a part" onClick={() => toggle("add")}><IconAdd />Add Part</button>
        {pop === "add" ? <AddPartPopover key={ed.units} ed={ed} onClose={close} /> : null}
      </div>

      <div className="dx-rail-sep" />
      <button type="button" className="dx-rail-btn" aria-pressed={itemsOpen} onClick={onToggleItems}><IconItems />Items</button>
    </nav>
  );
}

function AddPartPopover({ ed, onClose }: { ed: DesignEditor; onClose: () => void }) {
  const units = ed.units;
  const [mm, setMm] = useState({ sx: 600, sy: 300, sz: 18 });
  const [text, setText] = useState({ sx: lenText(600, units), sy: lenText(300, units), sz: lenText(18, units) });
  const [err, setErr] = useState<string | null>(null);
  const names: Record<"sx" | "sy" | "sz", string> = { sx: "Length", sy: "Width", sz: "Thickness" };

  function set(key: "sx" | "sy" | "sz", v: string) {
    setText((t) => ({ ...t, [key]: v }));
    const n = parseLen(v, units);
    if (n === null) { setErr(`${names[key]}: enter a number.`); ed.setPreview(null); return; }
    if (n < MIN_DIM || n > MAX_DIM) { setErr(`${names[key]}: use ${lenText(MIN_DIM, units)} to ${lenText(MAX_DIM, units)} ${units}.`); ed.setPreview(null); return; }
    setErr(null);
    const next = { ...mm, [key]: n };
    setMm(next);
    ed.setPreview(next);
  }
  function place(e: React.FormEvent) {
    e.preventDefault();
    if (err) return;
    ed.addBoard(mm.sx, mm.sy, mm.sz);
    onClose();
  }
  return (
    <div className="dx-pop" role="dialog" aria-label="Add a part">
      <h2>Add a part</h2>
      <form onSubmit={place} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <p className="ws-label">Board · length × width × thickness ({units})</p>
        <div className="dx-board-form">
          {(["sx", "sy", "sz"] as const).map((k) => (
            <div key={k} className="ws-num-field">
              <label htmlFor={`board-${k}`}>{names[k]}</label>
              <input id={`board-${k}`} className="input ws-num-input" inputMode="decimal" value={text[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={err?.startsWith(names[k]) ? true : undefined} />
            </div>
          ))}
        </div>
        {err ? <p className="error-inline" role="alert" style={{ margin: 0 }}>{err}</p> : <p className="ws-in" style={{ margin: 0 }}>The board is shown on the grid. It lies flat on the bed and is made of wood.</p>}
        <button type="submit" className="ws-btn ws-btn-primary" disabled={Boolean(err)}>Place board</button>
      </form>
      <div className="dx-rail-sep" style={{ margin: "2px 0" }} />
      <p className="ws-label">Other parts</p>
      <div className="dx-pop-list">
        <button type="button" onClick={() => { ed.add("box"); onClose(); }}>Box<small>40 × 40 × 20 mm to start</small></button>
        <button type="button" onClick={() => { ed.add("cylinder"); onClose(); }}>Cylinder or cone<small>30 mm across, 20 mm tall</small></button>
        <button type="button" onClick={() => { ed.add("sphere"); onClose(); }}>Sphere<small>30 mm across</small></button>
      </div>
    </div>
  );
}
