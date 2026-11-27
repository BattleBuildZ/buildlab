"use client";

import { BODY_KIND_LABEL, COMBINE_LABEL, METHOD_LABEL, methodOf, type Body } from "@/lib/design/types";
import { cutDims } from "@/lib/design/cutlist";
import { lenText } from "@/lib/design/units";
import { IconEye, IconEyeOff, IconSketch } from "./icons";
import type { DesignEditor } from "./useDesignEditor";

// Every body and sketch in the design. Click a row to select it (the same body is selected on the canvas); use the boxes to
// select several for Union, Subtract or Intersect.
export default function ItemsDrawer({ ed }: { ed: DesignEditor }) {
  const top = ed.doc.bodies.filter((b) => b.parent === null);
  const many = ed.selectedIds.length >= 2;
  return (
    <>
      <div className="dx-drawer-head">
        <span className="ws-label">Items ({ed.doc.bodies.length})</span>
        <button type="button" className="ws-btn ws-btn-sm" aria-pressed={ed.multi} onClick={() => ed.setMulti(!ed.multi)} title="With this on, every tap adds to the selection (for touch screens)">
          Multi-select {ed.multi ? "on" : "off"}
        </button>
      </div>
      <p className="dx-sel-hint" role="status">
        {many ? `${ed.selectedIds.length} selected. Subtract keeps the first and cuts out the rest.` : "Tick two or more to union, subtract or intersect. On the canvas, Shift-click adds to the selection."}
      </p>
      {many ? (
        <div className="dx-combine-row" style={{ padding: "0 10px 8px" }} role="group" aria-label="Combine the selected bodies">
          <button type="button" className="dx-ctx-btn" disabled={ed.checked.length < 2} onClick={() => void ed.combine("union")}>Union</button>
          <button type="button" className="dx-ctx-btn" disabled={ed.checked.length < 2} onClick={() => void ed.combine("subtract")}>Subtract</button>
          <button type="button" className="dx-ctx-btn" disabled={ed.checked.length < 2} onClick={() => void ed.combine("intersect")}>Intersect</button>
        </div>
      ) : null}
      <div className="dx-drawer-body">
        {top.length === 0 ? <p className="ws-count-empty" style={{ padding: "12px" }}>Nothing in this design yet.</p> : (
          <ul className="dx-items" aria-label="Bodies in the design">
            {top.map((b) => <Row key={b.id} b={b} ed={ed} depth={0} />)}
          </ul>
        )}
      </div>
    </>
  );
}

function sizeText(b: Body, ed: DesignEditor) {
  const ev = ed.evals.get(b.id);
  if (!ev) return "…";
  if (!ev.ok) return "needs attention";
  const u = ed.units;
  // The part's own size (its length, width and thickness), which turning the part never changes. World bounds are under Details.
  const d = cutDims(b, ev);
  if (!d.length) return "…";
  return `${d.map((x) => lenText(x.mm, u)).join(" × ")} ${u}`;
}

function Row({ b, ed, depth }: { b: Body; ed: DesignEditor; depth: number }) {
  const kids = b.kind === "combine" ? b.children.map((c) => ed.doc.bodies.find((x) => x.id === c)).filter((x): x is Body => Boolean(x)) : [];
  const selected = ed.selectedIds.includes(b.id);
  const order = ed.selectedIds.indexOf(b.id);
  const role = ed.selectedIds.length >= 2 && selected ? (order === 0 ? "keep" : "cut") : undefined;
  const solid = ed.solids.get(b.id);
  const ev = ed.evals.get(b.id);
  const m = methodOf(b);
  return (
    <>
      <li className="dx-item" data-selected={selected && !role ? "true" : "false"} data-role={role} data-hidden={b.hidden ? "true" : "false"} style={{ paddingLeft: depth * 18 }}>
        {depth === 0 ? (
          <label className="dx-item-tick" title="Tick to select more than one">
            <input type="checkbox" checked={selected} onChange={() => ed.toggleChecked(b.id)} aria-label={`Select ${b.name} for union, subtract or intersect`} />
          </label>
        ) : <span className="dx-item-tick" aria-hidden="true" />}
        <button type="button" className="dx-item-main" aria-pressed={ed.selectedId === b.id} onClick={() => ed.select(b.id)}>
          <span className="dx-swatch" data-m={m} aria-hidden="true" />
          <span className="dx-item-text">
            <b>{b.name}{role ? <span className="dx-tag" data-role={role}>{role === "keep" ? "KEEP" : "CUT"}</span> : null}</b>
            <small>{BODY_KIND_LABEL[b.kind]}{b.kind === "combine" ? ` · ${COMBINE_LABEL[b.op]}` : ""} · {METHOD_LABEL[m]}{m !== "reference" && b.qty > 1 ? ` × ${b.qty}` : ""}</small>
            <small>{sizeText(b, ed)}{ev && !ev.ok ? ` · ${ev.problem}` : ""}{depth === 0 && solid && !solid.closed ? " · not a closed solid" : ""}</small>
          </span>
        </button>
        <span className="dx-item-btns">
          {b.kind === "extrude" ? <button type="button" className="dx-icon-btn" aria-label={`Edit the sketch of ${b.name}`} title="Edit sketch" onClick={() => ed.openSketch(b.id)}><IconSketch /></button> : null}
          <button type="button" className="dx-icon-btn" aria-pressed={b.hidden} aria-label={`${b.hidden ? "Show" : "Hide"} ${b.name}`} title={b.hidden ? "Show" : "Hide"} onClick={() => ed.toggleHidden(b.id)}>{b.hidden ? <IconEyeOff /> : <IconEye />}</button>
        </span>
      </li>
      {kids.map((k) => <Row key={k.id} b={k} ed={ed} depth={depth + 1} />)}
    </>
  );
}
