"use client";

import { useState } from "react";
import { deleteMeasurement, saveMeasurement } from "@/app/(app)/projects/[id]/modules/actions";
import { inToMm, mmToIn } from "@/lib/convert";
import { liftTravel } from "@/lib/modules/lift";
import { MEASURE_KINDS, MEASURE_KIND_LABEL, MEASURE_STATUSES, MEASURE_STATUS_BADGE, MEASURE_STATUS_LABEL, type MeasureKind, type MeasureStatus } from "@/lib/modules/types";
import { lengthPair } from "@/lib/modules/units";
import Modal from "../Modal";
import { ConfirmDelete, ErrorLine, useRun } from "../project/ui";

export type MeasureView = { id: string; kind: MeasureKind; label: string; mm: number | null; inch: number | null; text: string | null; unit: string | null; status: MeasureStatus; note: string | null };

const trim = (n: number, d: number) => String(Number(n.toFixed(d)));

function MeasureForm({ projectId, moduleId, m, onDone }: { projectId: string; moduleId: string; m?: MeasureView; onDone: () => void }) {
  const { pending, error, run } = useRun();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => saveMeasurement(projectId, moduleId, m?.id ?? null, { kind: f.get("kind"), label: f.get("label"), mm: f.get("mm"), inch: f.get("inch"), text: f.get("text"), unit: f.get("unit"), status: f.get("status"), note: f.get("note") }), onDone); }}>
      <div className="field"><label htmlFor="ms-label">What is measured</label><input id="ms-label" name="label" className="input" required maxLength={200} defaultValue={m?.label} autoFocus /></div>
      <div className="two">
        <div className="field"><label htmlFor="ms-kind">Type</label><select id="ms-kind" name="kind" className="select" defaultValue={m?.kind ?? "measure"}>{MEASURE_KINDS.map((k) => <option key={k} value={k}>{MEASURE_KIND_LABEL[k]}</option>)}</select></div>
        <div className="field"><label htmlFor="ms-status">Status</label><select id="ms-status" name="status" className="select" defaultValue={m?.status ?? "to_measure"}>{MEASURE_STATUSES.map((k) => <option key={k} value={k}>{MEASURE_STATUS_LABEL[k]}</option>)}</select></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="ms-mm">Length in mm</label><input id="ms-mm" name="mm" className="input" inputMode="decimal" defaultValue={m?.mm ?? ""} /></div>
        <div className="field"><label htmlFor="ms-in">Length in inches</label><input id="ms-in" name="inch" className="input" inputMode="decimal" defaultValue={m?.inch ?? ""} placeholder="e.g. 8.98 or 23 5/8" /></div>
      </div>
      <span className="hint">Type the length in either unit, or both. Each is kept exactly as typed; the other unit is only worked out for display.</span>
      <div className="two">
        <div className="field"><label htmlFor="ms-text">Other value (not a length)</label><input id="ms-text" name="text" className="input" maxLength={80} defaultValue={m?.text ?? ""} placeholder="e.g. 250" /></div>
        <div className="field"><label htmlFor="ms-unit">Unit</label><input id="ms-unit" name="unit" className="input" maxLength={20} defaultValue={m?.unit ?? ""} placeholder="ms, A, V, %, lb, N" /></div>
      </div>
      <div className="field"><label htmlFor="ms-note">Note</label><textarea id="ms-note" name="note" className="textarea" maxLength={1000} defaultValue={m?.note ?? ""} /></div>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={onDone}>Cancel</button><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : m ? "Save changes" : "Add"}</button></div>
    </form>
  );
}

function Value({ m }: { m: MeasureView }) {
  const len = lengthPair(m.mm, m.inch);
  const other = m.text ? `${m.text}${m.unit ? ` ${m.unit}` : ""}` : null;
  if (!len && !other) return <span className="hint">{m.unit ? `not recorded (${m.unit})` : "not recorded"}</span>;
  return (
    <span>
      {len ? <><b>{len.typed}</b>{len.other ? <span className="hint"> ≈ {len.other}</span> : null}</> : null}
      {len && other ? " · " : null}
      {other ? <b>{other}</b> : null}
    </span>
  );
}

function Row({ projectId, moduleId, m }: { projectId: string; moduleId: string; m: MeasureView }) {
  const [editing, setEditing] = useState(false);
  const del = useRun();
  return (
    <tr>
      <td>{m.label}{m.note ? <div className="hint prewrap">{m.note}</div> : null}</td>
      <td><Value m={m} /></td>
      <td><span className={`badge ${MEASURE_STATUS_BADGE[m.status]}`}>{MEASURE_STATUS_LABEL[m.status]}</span></td>
      <td className="nowrap no-print">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} aria-label={`Edit ${m.label}`}>Edit</button>
        <ConfirmDelete label="Delete" what={m.label.slice(0, 40)} pending={del.pending} onConfirm={() => del.run(() => deleteMeasurement(projectId, m.id))} />
        <ErrorLine error={del.error} />
        <Modal open={editing} onClose={() => setEditing(false)} title="Edit measurement"><MeasureForm projectId={projectId} moduleId={moduleId} m={m} onDone={() => setEditing(false)} /></Modal>
      </td>
    </tr>
  );
}

// Works out the lift travel from the guide's formulas. It reads the numbers already recorded for the module where it can find them, and
// everything stays editable here without being saved: the answer is a calculation, not a record.
function LiftCalc({ measures }: { measures: MeasureView[] }) {
  const find = (re: RegExp) => measures.find((m) => re.test(m.label));
  const start = (re: RegExp): string => { const m = find(re); return m?.inch !== null && m?.inch !== undefined ? String(m.inch) : m?.mm !== null && m?.mm !== undefined ? String(mmToIn(m.mm)) : ""; };
  const [unit, setUnit] = useState<"in" | "mm">("in");
  const [v, setV] = useState({ bench: start(/^Bench height|work surface/i), cover: start(/^Cover thickness/i), base: start(/base to working surface/i), stored: start(/^Transport height|^Stored height/i), clear: start(/^Clearance/i), stroke: start(/stroke/i) });
  const n = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));
  const bench = n(v.bench), cover = n(v.cover);
  const r = liftTravel({ workSurface: bench, baseToSurface: n(v.base), obstruction: bench !== null && cover !== null ? bench - cover : null, storedHeight: n(v.stored), clearance: n(v.clear), stroke: n(v.stroke) });
  const show = (x: number | null) => (x === null ? "—" : unit === "in" ? `${trim(x, 3)} in · ${trim(inToMm(x), 1)} mm` : `${trim(x, 1)} mm · ${trim(mmToIn(x), 3)} in`);
  const f = (key: keyof typeof v, label: string, hint?: string) => (
    <div className="field"><label htmlFor={`lc-${key}`}>{label}</label><input id={`lc-${key}`} className="input" inputMode="decimal" value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} />{hint ? <span className="hint">{hint}</span> : null}</div>
  );
  return (
    <section className="card section" aria-labelledby="h-lift">
      <div className="section-head"><div><h3 id="h-lift">Lift travel calculator</h3><p className="hint">From the guide, page 3. Type everything in one unit; the answer is shown in both.</p></div>
        <div className="seg-toggle" role="group" aria-label="Units for the calculator"><button type="button" aria-pressed={unit === "in"} onClick={() => setUnit("in")}>Inches</button><button type="button" aria-pressed={unit === "mm"} onClick={() => setUnit("mm")}>mm</button></div>
      </div>
      <div className="three">
        {f("bench", `Work surface wanted (${unit})`, "Bench height")}
        {f("cover", `Cover thickness (${unit})`)}
        {f("base", `Tool base to working surface (${unit})`)}
        {f("stored", `Stored tool height (${unit})`, "With attachments")}
        {f("clear", `Clearance (${unit})`)}
        {f("stroke", `Actuator stroke (${unit})`, "Optional")}
      </div>
      <dl className="def-list" aria-live="polite">
        <div><dt>Raised platform</dt><dd>{show(r.raised)}</dd></div>
        <div><dt>Highest stored platform</dt><dd>{show(r.highestStored)}</dd></div>
        <div><dt>Minimum travel</dt><dd><b>{show(r.minTravel)}</b></dd></div>
        {r.storedAtStroke !== null ? <div><dt>Stored platform at this stroke</dt><dd>{show(r.storedAtStroke)}</dd></div> : null}
        {r.clearanceAboveStored !== null ? <div><dt>Room left above the stored tool</dt><dd>{show(r.clearanceAboveStored)}</dd></div> : null}
        {r.strokeEnough !== null ? <div><dt>Stroke is enough</dt><dd><b>{r.strokeEnough ? "Yes" : "No: it is shorter than the minimum travel"}</b></dd></div> : null}
      </dl>
      <p className="hint">The starting values come from the measurements above, including any assumed ones. Assumed and nominal values are not measurements of your tool.</p>
    </section>
  );
}

export default function MeasurePanel({ projectId, moduleId, measures, lift }: { projectId: string; moduleId: string; measures: MeasureView[]; lift: boolean }) {
  const [adding, setAdding] = useState(false);
  const toDo = measures.filter((m) => m.status === "to_measure").length;
  return (
    <div className="stack">
      <p className="hint">Lengths are shown as typed, with the other unit worked out beside them. {toDo ? `${toDo} still to measure.` : measures.length ? "Nothing left to measure." : ""}</p>
      {measures.length === 0 ? <p className="empty-inline">No measurements yet.</p> : (
        <div className="table-wrap table-scroll"><table className="table"><thead><tr><th>Item</th><th>Value</th><th>Status</th><th className="no-print">Actions</th></tr></thead>
          <tbody>{MEASURE_KINDS.flatMap((k) => { const rows = measures.filter((m) => m.kind === k); return rows.length ? [<tr key={`h-${k}`}><th colSpan={4} scope="colgroup">{MEASURE_KIND_LABEL[k]}s</th></tr>, ...rows.map((m) => <Row key={m.id} projectId={projectId} moduleId={moduleId} m={m} />)] : []; })}</tbody></table></div>
      )}
      <div><button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add measurement</button></div>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add measurement"><MeasureForm projectId={projectId} moduleId={moduleId} onDone={() => setAdding(false)} /></Modal>
      {lift ? <LiftCalc measures={measures} /> : null}
    </div>
  );
}
