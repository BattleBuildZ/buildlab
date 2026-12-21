"use client";

import { useState } from "react";
import NumField from "@/components/model/NumField";
import { dimsOf } from "@/lib/design/dims";
import { profileProblem } from "@/lib/design/sketch";
import { BODY_KIND_LABEL, COMBINE_LABEL, MAX_DIM, MAX_POS, MAX_SCALE, METHODS, METHOD_LABEL, MIN_SCALE, methodOf, round3, type Body, type CombineOp, type Method, type Vec } from "@/lib/design/types";
import { lenText } from "@/lib/design/units";
import { mmToInDisplay } from "@/lib/design/units";
import LenField from "./LenField";
import type { DesignEditor } from "./useDesignEditor";

const AXES = ["x", "y", "z"] as const;
const mm3 = (v: number) => String(parseFloat(v.toFixed(3)));

// Small, collapsible sections for the selected body. The section for the active tool opens by itself.
export default function PropertiesPanel({ ed }: { ed: DesignEditor }) {
  const b = ed.selected;
  if (ed.selectedIds.length >= 2) {
    return (
      <div className="dx-sec-head">
        <h2 className="ws-label">{ed.selectedIds.length} bodies selected</h2>
        <p className="ws-in" style={{ margin: 0 }}>Use Union, Subtract or Intersect above the canvas. Select one body to see its properties.</p>
      </div>
    );
  }
  if (!b) {
    return (
      <div className="dx-sec-head">
        <h2 className="ws-label">Nothing selected</h2>
        <p className="ws-in" style={{ margin: 0 }}>Click a body on the canvas or in Items to see its name, dimensions and how it is made.</p>
      </div>
    );
  }
  return <BodyProps key={b.id} ed={ed} b={b} />;
}

function Section({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  // The open state follows the tool: it is set when the key changes, and you can still open or close it by hand.
  return (
    <details className="dx-sec" open={open || undefined}>
      <summary>{title}</summary>
      <div className="dx-sec-body">{children}</div>
    </details>
  );
}

function BodyProps({ ed, b }: { ed: DesignEditor; b: Body }) {
  const ev = ed.evals.get(b.id);
  const u = ed.units;
  const [nameText, setNameText] = useState(b.name);
  const [seenName, setSeenName] = useState(b.name);
  if (seenName !== b.name) { setSeenName(b.name); setNameText(b.name); }
  const upd = (patch: Partial<Body>) => ed.update(b.id, patch);
  const solid = ed.solids.get(b.id);
  const method = methodOf(b);
  const dims = dimsOf(b);
  const [moveBy, setMoveBy] = useState<Vec>({ x: 0, y: 0, z: 0 });

  const setVec = (key: "pos" | "rot", axis: "x" | "y" | "z", v: number) => upd({ [key]: { ...b[key], [axis]: v } } as Partial<Body>);
  const setScale = (axis: "x" | "y" | "z", f: number) => {
    const c = (v: number) => round3(Math.min(MAX_SCALE, Math.max(MIN_SCALE, v)));
    if (ed.keepProportions) {
      const k = f / b.scale[axis];
      upd({ scale: { x: c(b.scale.x * k), y: c(b.scale.y * k), z: c(b.scale.z * k) } });
    } else upd({ scale: { ...b.scale, [axis]: c(f) } });
  };
  const lSize = ev && ev.ok ? ev.localSize : null;

  return (
    <div className="dx-props">
      <div className="dx-sec-head">
        <p className="ws-label">{BODY_KIND_LABEL[b.kind]}{b.kind === "combine" ? ` · ${COMBINE_LABEL[b.op]}` : ""}{b.parent ? " · inside a combine" : ""}</p>
        <label className="ws-sr" htmlFor="body-name">Name</label>
        <input
          id="body-name"
          className="input"
          value={nameText}
          maxLength={160}
          onChange={(e) => setNameText(e.target.value)}
          onBlur={() => { const n = nameText.trim(); if (!n) setNameText(b.name); else if (n !== b.name) upd({ name: n }); }}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        />
        {ev && !ev.ok ? <div className="ws-callout ws-callout-blocker" role="alert"><div><b>This body cannot be built</b><p>{ev.problem}</p></div></div> : null}
      </div>

      <Section title="Dimensions" open>
        {dims.length ? (
          <div className="ws-xyz" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(92px, 1fr))" }}>
            {dims.map((d) => <LenField key={d.key} label={d.label} mm={d.value} units={u} min={d.min} max={d.max} onCommit={(v) => ed.dim(b.id, d.key, v)} />)}
            {b.kind === "cylinder" ? <LenField label="Top diameter" mm={b.d2} units={u} min={0} max={MAX_DIM} hint="0 makes a point" onCommit={(d2) => upd({ d2 })} /> : null}
          </div>
        ) : <p className="dx-dims-note">A combine has no sizes of its own. Its overall size is under Details.</p>}
        {b.kind === "box" ? <p className="dx-dims-note">These are the part&apos;s own length, width and thickness. Turning it never changes them. Changing one leaves the other two alone.</p> : null}
        {b.kind === "extrude" ? (
          <>
            <p className="dx-dims-note">{b.profiles.length} shape{b.profiles.length === 1 ? "" : "s"} in the sketch{b.profiles.some((p) => p.hole) ? `, ${b.profiles.filter((p) => p.hole).length} as holes` : ""}.{b.profiles.some((p) => profileProblem(p)) ? " Some shapes have a problem." : ""}</p>
            <button type="button" className="ws-btn ws-btn-primary ws-btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => ed.openSketch(b.id)}>Edit sketch</button>
          </>
        ) : null}
        {b.kind === "cylinder" ? <button type="button" className="ws-btn ws-btn-sm" style={{ alignSelf: "flex-start" }} disabled={b.d === b.d2} onClick={() => upd({ d2: b.d })}>Make top the same as bottom</button> : null}
        {b.kind === "combine" ? (
          <>
            <label className="ws-field-row">
              <span className="ws-label">Operation</span>
              <select className="select" value={b.op} onChange={(e) => upd({ op: e.target.value as CombineOp })} aria-label="Combine operation">
                <option value="union">Union (join into one)</option>
                <option value="subtract">Subtract (cut out of #1)</option>
                <option value="intersect">Intersect (keep overlap)</option>
              </select>
            </label>
            <ol className="sk-points" aria-label="Bodies in this combine">
              {b.children.map((c, i) => {
                const cb = ed.doc.bodies.find((x) => x.id === c);
                return (
                  <li key={c} className="sk-point" style={{ gridTemplateColumns: "1fr auto" }}>
                    <span>{i + 1}. {cb?.name ?? "Missing body"}{b.op === "subtract" ? (i === 0 ? " (kept)" : " (cut out)") : ""}</span>
                    <button type="button" className="ws-btn ws-btn-sm" onClick={() => ed.select(c)}>Edit</button>
                  </li>
                );
              })}
            </ol>
            <button type="button" className="ws-btn ws-btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => ed.release(b.id)}>Release the pieces</button>
          </>
        ) : null}
      </Section>

      {!b.parent ? (
        <Section title="Fabrication" open>
          <div className="dx-method" role="group" aria-label="How this part is made">
            {METHODS.map((m) => <button key={m} type="button" aria-pressed={method === m} onClick={() => ed.setMethod(b.id, m as Method)}>{METHOD_LABEL[m]}</button>)}
          </div>
          {method !== "reference" ? (
            <div className="grid2">
              <NumField label="Quantity" value={b.qty} unit="" min={1} max={999} onCommit={(q) => upd({ qty: Math.round(q) })} hint="whole number" />
              <div className="ws-num-field">
                <label htmlFor="body-material">Material</label>
                <input id="body-material" className="input" value={b.material} maxLength={160} placeholder={method === "wood" ? "Pine, plywood…" : "PETG, PLA…"} onChange={(e) => upd({ material: e.target.value })} />
              </div>
            </div>
          ) : null}
          <p className="dx-dims-note">
            {method === "wood" ? "Goes to the project's cut list with its length, width and thickness. Turning the part never changes those." : method === "print" ? "Goes to the Print Checklist as an STL." : "Only there to look at. It is never exported as a part."}
          </p>
          {method === "print" && solid && !solid.closed ? <p className="error" role="alert" style={{ margin: 0 }}>Not a closed solid, so it cannot be exported or printed. This usually means two shapes only touch along an edge or a point. Move one of them a little (0.01 mm or more).</p> : null}
        </Section>
      ) : null}

      <Section title="Move / Rotate" open={ed.tool === "move"}>
        <p className="dx-dims-note">Position is where the body&apos;s pivot sits. The bed is Z = 0 and Z points up.{ed.tool !== "move" ? " Choose Move / Rotate above the canvas for handles." : ""}</p>
        <div className="ws-xyz">
          {AXES.map((a) => <LenField key={`p${a}`} label={a.toUpperCase()} mm={b.pos[a]} units={u} min={-MAX_POS} max={MAX_POS} onCommit={(v) => setVec("pos", a, v)} />)}
        </div>
        <form className="dx-moveby" onSubmit={(e) => { e.preventDefault(); ed.move(b.id, { x: round3(b.pos.x + moveBy.x), y: round3(b.pos.y + moveBy.y), z: round3(b.pos.z + moveBy.z) }); setMoveBy({ x: 0, y: 0, z: 0 }); }} aria-label="Move by an exact distance">
          <p className="ws-label">Move by ({u})</p>
          <div className="ws-xyz">
            {AXES.map((a) => <LenField key={`d${a}`} label={`Δ${a.toUpperCase()}`} mm={moveBy[a]} units={u} min={-MAX_POS} max={MAX_POS} onCommit={(v) => setMoveBy({ ...moveBy, [a]: v })} />)}
          </div>
          <button type="submit" className="ws-btn ws-btn-sm" disabled={!moveBy.x && !moveBy.y && !moveBy.z}>Apply move</button>
        </form>
        <button type="button" className="ws-btn ws-btn-sm" style={{ alignSelf: "flex-start" }} disabled={!ev || !ev.ok || Boolean(b.parent)} onClick={() => ed.dropToBed(b.id)}>Drop to the bed (Z = 0)</button>
        <p className="ws-label">Rotate (degrees)</p>
        <div className="ws-xyz">
          {AXES.map((a) => <NumField key={`r${a}`} label={a.toUpperCase()} value={b.rot[a]} unit="°" min={-3600} max={3600} onCommit={(v) => setVec("rot", a, v)} />)}
        </div>
        {AXES.map((a) => (
          <div key={a} className="ws-actions" style={{ margin: 0, alignItems: "center" }} role="group" aria-label={`Turn about ${a.toUpperCase()}`}>
            <span className="ws-label" style={{ width: 52 }}>About {a.toUpperCase()}</span>
            {[-90, -15, 15, 90].map((d) => (
              <button key={d} type="button" className="ws-btn ws-btn-sm" onClick={() => ed.rotate(b.id, a, d)} aria-label={`Turn ${d > 0 ? "+" : "−"}${Math.abs(d)} degrees about ${a.toUpperCase()}`}>{d > 0 ? "+" : "−"}{Math.abs(d)}°</button>
            ))}
          </div>
        ))}
        <button type="button" className="ws-btn ws-btn-sm" style={{ alignSelf: "flex-start" }} disabled={!b.rot.x && !b.rot.y && !b.rot.z} onClick={() => upd({ rot: { x: 0, y: 0, z: 0 } as Vec })}>Reset rotation</button>
      </Section>

      <Section title="Resize" open={ed.tool === "resize"}>
        <label className="check ws-check-row" style={{ minHeight: 32 }}>
          <input type="checkbox" checked={ed.keepProportions} onChange={(e) => ed.setKeepProportions(e.target.checked)} /> Keep proportions
        </label>
        <p className="dx-dims-note">Off: changing a thickness, length or width changes only that size. On: every size changes by the same factor. Drag a green handle on the canvas, click a label to type a size, or use the boxes under Dimensions.</p>
        <p className="ws-label">Scale factors</p>
        <div className="ws-xyz">
          {AXES.map((a) => <NumField key={`f${a}`} label={`Factor ${a.toUpperCase()}`} value={b.scale[a]} unit="×" min={MIN_SCALE} max={MAX_SCALE} onCommit={(v) => setScale(a, v)} />)}
        </div>
        <div className="ws-actions" style={{ margin: 0 }}>
          <button type="button" className="ws-btn ws-btn-sm" onClick={() => upd({ scale: { x: round3(b.scale.x * 2), y: round3(b.scale.y * 2), z: round3(b.scale.z * 2) } })} disabled={Math.max(b.scale.x, b.scale.y, b.scale.z) * 2 > MAX_SCALE}>× 2</button>
          <button type="button" className="ws-btn ws-btn-sm" onClick={() => upd({ scale: { x: round3(b.scale.x / 2), y: round3(b.scale.y / 2), z: round3(b.scale.z / 2) } })} disabled={Math.min(b.scale.x, b.scale.y, b.scale.z) / 2 < MIN_SCALE}>× 0.5</button>
          <button type="button" className="ws-btn ws-btn-sm" onClick={() => upd({ scale: { x: 1, y: 1, z: 1 } })} disabled={b.scale.x === 1 && b.scale.y === 1 && b.scale.z === 1}>Reset scale</button>
        </div>
      </Section>

      <Section title="Details">
        {ev && ev.ok ? (
          <>
            <p className="ws-label">Part dimensions (along its own axes)</p>
            <dl className="dx-kv" aria-label="Part dimensions">
              {(["X", "Y", "Z"] as const).map((a, i) => (<div key={a} style={{ display: "contents" }}><dt>Own {a}</dt><dd>{lenText((lSize as number[])[i] * b.scale[AXES[i]], u)} {u}</dd></div>))}
            </dl>
            <p className="ws-label">Overall in the world (changes when turned)</p>
            <dl className="dx-kv" aria-label="Overall size in the world">
              {(["X", "Y", "Z"] as const).map((a, i) => (
                <div key={a} style={{ display: "contents" }}>
                  <dt>World {a}</dt><dd>{lenText(ev.max[i] - ev.min[i], u)} {u}</dd>
                  <span className="dx-kv-note">{lenText(ev.min[i], u)} to {lenText(ev.max[i], u)} {u} · {mm3(ev.max[i] - ev.min[i])} mm = {mmToInDisplay(ev.max[i] - ev.min[i])} in</span>
                </div>
              ))}
            </dl>
            <dl className="dx-kv" aria-label="Measurements">
              <dt>Volume</dt><dd>{mm3(ev.volume / 1000)} cm³ · {mm3(ev.volume / 16387.064)} in³</dd>
              <dt>Mesh</dt><dd>{ev.triangles} triangles</dd>
              <dt>Pieces</dt><dd>{ev.components}</dd>
              <dt>Closed solid</dt><dd>{solid ? (solid.closed ? "yes" : "no") : "—"}</dd>
            </dl>
          </>
        ) : <p className="dx-dims-note">Measurements appear when the body can be built.</p>}
        <p className="ws-label">Transform</p>
        <dl className="dx-kv" aria-label="Transform">
          <dt>Position</dt><dd>{lenText(b.pos.x, "mm")}, {lenText(b.pos.y, "mm")}, {lenText(b.pos.z, "mm")} mm</dd>
          <dt>Rotation</dt><dd>{b.rot.x}°, {b.rot.y}°, {b.rot.z}°</dd>
          <dt>Scale</dt><dd>{b.scale.x}, {b.scale.y}, {b.scale.z}</dd>
          <dt>Pivot</dt><dd>{lenText(b.pivot.x, "mm")}, {lenText(b.pivot.y, "mm")}, {lenText(b.pivot.z, "mm")} mm</dd>
        </dl>
        <div className="ws-actions" style={{ margin: 0 }}>
          <button type="button" className="ws-btn ws-btn-sm" aria-pressed={b.hidden} onClick={() => ed.toggleHidden(b.id)}>{b.hidden ? "Show" : "Hide"}</button>
          <button type="button" className="ws-btn ws-btn-sm ws-btn-danger" onClick={() => ed.remove(b.id)}>Delete{b.kind === "combine" ? " (with its pieces)" : ""}</button>
        </div>
      </Section>
    </div>
  );
}
