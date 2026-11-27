"use client";

import { useState } from "react";
import NumField from "@/components/model/NumField";
import { BODY_KIND_LABEL, COMBINE_LABEL, MAX_DIM, MAX_POS, MAX_SCALE, MIN_DIM, MIN_SCALE, round3, type Body, type CombineOp, type Vec } from "@/lib/design/types";
import { profileProblem } from "@/lib/design/sketch";
import { mmToInDisplay } from "@/lib/model/types";
import type { DesignEditor } from "./useDesignEditor";

const AXES = ["x", "y", "z"] as const;
const mm3 = (v: number) => String(parseFloat(v.toFixed(3)));

export default function DesignInspector({ ed }: { ed: DesignEditor }) {
  const b = ed.selected;
  if (!b) {
    return (
      <div className="ws-body">
        <h2>Nothing selected</h2>
        <p className="ws-empty">Choose a body in the list or click it in the view. To union or subtract, tick two or more bodies in the list, then use the Union, Subtract or Intersect buttons above the view.</p>
      </div>
    );
  }
  return <BodyFields key={b.id} ed={ed} b={b} />;
}

function BodyFields({ ed, b }: { ed: DesignEditor; b: Body }) {
  const ev = ed.evals.get(b.id);
  const [lock, setLock] = useState(b.scale.x === b.scale.y && b.scale.y === b.scale.z);
  const [nameText, setNameText] = useState(b.name);
  const [seenName, setSeenName] = useState(b.name);
  if (seenName !== b.name) { setSeenName(b.name); setNameText(b.name); }
  const upd = (patch: Partial<Body>) => ed.update(b.id, patch);
  const solid = ed.solids.get(b.id);

  // Scale: one factor per axis, in the body's own directions. With "keep proportions" on, changing one axis changes all.
  const setScale = (axis: "x" | "y" | "z", factor: number) => {
    const f = Math.max(MIN_SCALE, Math.min(MAX_SCALE, factor));
    if (lock) {
      const k = f / b.scale[axis];
      upd({ scale: { x: round3(Math.min(MAX_SCALE, Math.max(MIN_SCALE, b.scale.x * k))), y: round3(Math.min(MAX_SCALE, Math.max(MIN_SCALE, b.scale.y * k))), z: round3(Math.min(MAX_SCALE, Math.max(MIN_SCALE, b.scale.z * k))) } });
    } else upd({ scale: { ...b.scale, [axis]: round3(f) } });
  };
  const local = ev && ev.ok ? ev.localSize : null;
  const sizeAxis = (axis: 0 | 1 | 2) => (local ? local[axis] * b.scale[AXES[axis]] : 0);
  const setSize = (axis: 0 | 1 | 2, target: number) => { if (local && local[axis] > 0) setScale(AXES[axis], target / local[axis]); };
  const setVec = (key: "pos" | "rot", axis: "x" | "y" | "z", v: number) => upd({ [key]: { ...b[key], [axis]: v } } as Partial<Body>);
  const rowOf = (key: "pos" | "rot") => AXES.map((a) => (
    <NumField key={`${key}${a}`} label={a.toUpperCase()} value={b[key][a]} unit={key === "pos" ? "mm" : "°"} min={key === "pos" ? -MAX_POS : -3600} max={key === "pos" ? MAX_POS : 3600} showInches={key === "pos"} onCommit={(v) => setVec(key, a, v)} />
  ));

  return (
    <div className="ws-body">
      <div>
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
      </div>

      {ev && !ev.ok ? <div className="ws-callout ws-callout-blocker" role="alert"><div><b>This body cannot be built</b><p>{ev.problem}</p></div></div> : null}

      <div className="ws-actions">
        <button type="button" className="ws-btn ws-btn-sm" onClick={() => ed.duplicate(b.id)}>Duplicate</button>
        <button type="button" className="ws-btn ws-btn-sm" aria-pressed={b.hidden} onClick={() => ed.toggleHidden(b.id)}>{b.hidden ? "Show" : "Hide"}</button>
        <button type="button" className="ws-btn ws-btn-sm ws-btn-danger" onClick={() => ed.remove(b.id)}>Delete{b.kind === "combine" ? " (with its pieces)" : ""}</button>
      </div>

      {/* ---- the base shape ---- */}
      {b.kind === "box" ? (
        <fieldset className="ws-fieldset">
          <legend>Box size</legend>
          <div className="ws-xyz">
            <NumField label="Length X" value={b.sx} unit="mm" min={MIN_DIM} max={MAX_DIM} showInches onCommit={(sx) => upd({ sx })} />
            <NumField label="Width Y" value={b.sy} unit="mm" min={MIN_DIM} max={MAX_DIM} showInches onCommit={(sy) => upd({ sy })} />
            <NumField label="Height Z" value={b.sz} unit="mm" min={MIN_DIM} max={MAX_DIM} showInches onCommit={(sz) => upd({ sz })} />
          </div>
        </fieldset>
      ) : null}
      {b.kind === "cylinder" ? (
        <fieldset className="ws-fieldset">
          <legend>Cylinder or cone</legend>
          <div className="ws-xyz">
            <NumField label="Bottom diameter" value={b.d} unit="mm" min={MIN_DIM} max={MAX_DIM} showInches onCommit={(d) => upd({ d })} />
            <NumField label="Top diameter" value={b.d2} unit="mm" min={0} max={MAX_DIM} showInches onCommit={(d2) => upd({ d2 })} hint="0 makes a point" />
            <NumField label="Height" value={b.h} unit="mm" min={MIN_DIM} max={MAX_DIM} showInches onCommit={(h) => upd({ h })} />
          </div>
          <button type="button" className="ws-btn ws-btn-sm" style={{ alignSelf: "flex-start" }} disabled={b.d === b.d2} onClick={() => upd({ d2: b.d })}>Make top the same as bottom</button>
        </fieldset>
      ) : null}
      {b.kind === "sphere" ? (
        <fieldset className="ws-fieldset">
          <legend>Sphere</legend>
          <NumField label="Diameter" value={b.d} unit="mm" min={MIN_DIM} max={MAX_DIM} showInches onCommit={(d) => upd({ d })} />
        </fieldset>
      ) : null}
      {b.kind === "extrude" ? (
        <fieldset className="ws-fieldset">
          <legend>Sketch and extrude</legend>
          <NumField label="Height" value={b.height} unit="mm" min={MIN_DIM} max={MAX_DIM} showInches onCommit={(h) => ed.setHeight(b.id, h)} />
          <p className="ws-in" style={{ margin: 0 }}>{b.profiles.length} shape{b.profiles.length === 1 ? "" : "s"} in the sketch{b.profiles.some((p) => p.hole) ? `, ${b.profiles.filter((p) => p.hole).length} as holes` : ""}.{b.profiles.some((p) => profileProblem(p)) ? " Some shapes have a problem." : ""}</p>
          <button type="button" className="ws-btn ws-btn-primary ws-btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => ed.openSketch(b.id)}>Edit sketch</button>
        </fieldset>
      ) : null}
      {b.kind === "combine" ? (
        <fieldset className="ws-fieldset">
          <legend>{COMBINE_LABEL[b.op]}</legend>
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
          <p className="ws-in" style={{ margin: 0 }}>Releasing puts the pieces back where they were before you combined them. You can move a piece first to change the result.</p>
        </fieldset>
      ) : null}

      {/* ---- move, turn, scale ---- */}
      <fieldset className="ws-fieldset">
        <legend>Move {b.parent ? "(inside its combine)" : ""}</legend>
        <div className="ws-xyz">{rowOf("pos")}</div>
        <div className="ws-actions" style={{ margin: 0 }}>
          <button type="button" className="ws-btn ws-btn-sm" disabled={!ev || !ev.ok || Boolean(b.parent)} onClick={() => ed.dropToBed(b.id)}>Drop to the bed (Z = 0)</button>
        </div>
        <p className="ws-in" style={{ margin: 0 }}>X, Y, Z is where the body&apos;s pivot sits. The bed is Z = 0, and Z points up.</p>
      </fieldset>

      <fieldset className="ws-fieldset">
        <legend>Rotate</legend>
        <div className="ws-xyz">{rowOf("rot")}</div>
        {AXES.map((a) => (
          <div key={a} className="ws-actions" style={{ margin: 0, alignItems: "center" }} role="group" aria-label={`Turn about ${a.toUpperCase()}`}>
            <span className="ws-label" style={{ width: 52 }}>About {a.toUpperCase()}</span>
            {[-90, -15, 15, 90].map((d) => (
              <button key={d} type="button" className="ws-btn ws-btn-sm" onClick={() => ed.rotate(b.id, a, d)} aria-label={`Turn ${d > 0 ? "+" : "−"}${Math.abs(d)} degrees about ${a.toUpperCase()}`}>{d > 0 ? "+" : "−"}{Math.abs(d)}°</button>
            ))}
          </div>
        ))}
        <button type="button" className="ws-btn ws-btn-sm" style={{ alignSelf: "flex-start" }} disabled={!b.rot.x && !b.rot.y && !b.rot.z} onClick={() => upd({ rot: { x: 0, y: 0, z: 0 } as Vec })}>Reset rotation</button>
      </fieldset>

      <fieldset className="ws-fieldset">
        <legend>Scale</legend>
        <label className="check ws-check-row" style={{ minHeight: 32 }}>
          <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> Keep proportions
        </label>
        <div className="ws-xyz">
          {AXES.map((a, i) => (
            <NumField key={`s${a}`} label={`Size ${a.toUpperCase()}`} value={round3(sizeAxis(i as 0 | 1 | 2))} unit="mm" min={MIN_DIM} max={MAX_DIM * 10} showInches onCommit={(v) => setSize(i as 0 | 1 | 2, v)} />
          ))}
        </div>
        <div className="ws-xyz">
          {AXES.map((a) => (
            <NumField key={`f${a}`} label={`Factor ${a.toUpperCase()}`} value={b.scale[a]} unit="×" min={MIN_SCALE} max={MAX_SCALE} onCommit={(v) => setScale(a, v)} />
          ))}
        </div>
        <div className="ws-actions" style={{ margin: 0 }}>
          <button type="button" className="ws-btn ws-btn-sm" onClick={() => upd({ scale: { x: round3(b.scale.x * 2), y: round3(b.scale.y * 2), z: round3(b.scale.z * 2) } })} disabled={Math.max(b.scale.x, b.scale.y, b.scale.z) * 2 > MAX_SCALE}>× 2</button>
          <button type="button" className="ws-btn ws-btn-sm" onClick={() => upd({ scale: { x: round3(b.scale.x / 2), y: round3(b.scale.y / 2), z: round3(b.scale.z / 2) } })} disabled={Math.min(b.scale.x, b.scale.y, b.scale.z) / 2 < MIN_SCALE}>× 0.5</button>
          <button type="button" className="ws-btn ws-btn-sm" onClick={() => upd({ scale: { x: 1, y: 1, z: 1 } })} disabled={b.scale.x === 1 && b.scale.y === 1 && b.scale.z === 1}>Reset scale</button>
        </div>
        <p className="ws-in" style={{ margin: 0 }}>Scale stretches the body along its own axes, about its pivot. Size is the finished length in mm after scaling.</p>
      </fieldset>

      {/* ---- printing ---- */}
      {!b.parent ? (
        <fieldset className="ws-fieldset">
          <legend>3D printing</legend>
          <label className="check ws-check-row" style={{ minHeight: 36 }}>
            <input type="checkbox" checked={b.print} onChange={(e) => upd({ print: e.target.checked })} /> Printed part (send to the Print Checklist)
          </label>
          {b.print ? (
            <div className="grid2">
              <NumField label="Quantity" value={b.qty} unit="" min={1} max={999} onCommit={(q) => upd({ qty: Math.round(q) })} hint="whole number" />
              <div className="ws-num-field">
                <label htmlFor="body-material">Material</label>
                <input id="body-material" className="input" value={b.material} maxLength={160} placeholder="PETG, PLA…" onChange={(e) => upd({ material: e.target.value })} />
              </div>
            </div>
          ) : null}
          {solid && !solid.closed ? <p className="error" role="alert" style={{ margin: 0 }}>Not a closed solid, so it cannot be exported or printed. This usually means two shapes only touch along an edge or a point. Move one of them a little (0.01 mm or more).</p> : null}
        </fieldset>
      ) : null}

      {/* ---- measurements ---- */}
      {ev && ev.ok ? (
        <dl className="ws-meas-list" aria-label="Measurements">
          {(["X", "Y", "Z"] as const).map((a, i) => (
            <div key={a} className="ws-meas">
              <dt>Overall {a}</dt>
              <dd>{mm3(ev.max[i] - ev.min[i])} mm</dd>
              <span className="ws-meas-note">{mmToInDisplay(ev.max[i] - ev.min[i])} in · from {mm3(ev.min[i])} to {mm3(ev.max[i])} mm</span>
            </div>
          ))}
          <div className="ws-meas">
            <dt>Volume</dt>
            <dd>{mm3(ev.volume / 1000)} cm³</dd>
            <span className="ws-meas-note">{mm3(ev.volume / 16387.064)} in³ · {ev.triangles} triangles{ev.components > 1 ? ` · ${ev.components} separate pieces` : ""}</span>
          </div>
        </dl>
      ) : null}
    </div>
  );
}
