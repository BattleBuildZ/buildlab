"use client";

import { useState } from "react";
import { recordPinTest } from "@/app/(app)/electronics/projects/gpio-actions";
import type { TestRow } from "@/lib/gpio/rows";
import { ErrorLine, useRun } from "../project/ui";

const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

// Record what happened when this pin was tested. Earlier results are kept and listed below.
export default function TestForm({ projectId, assignmentId, history, onDone }: { projectId: string; assignmentId: string; history: TestRow[]; onDone: () => void }) {
  const { pending, error, run } = useRun();
  const [outcome, setOutcome] = useState<"passed" | "failed">("passed");
  const [when, setWhen] = useState(nowLocal());
  const [fw, setFw] = useState("");
  const [expected, setExpected] = useState("");
  const [actual, setActual] = useState("");
  const [volts, setVolts] = useState("");
  const [state, setState] = useState("");
  const [notes, setNotes] = useState("");
  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(() => recordPinTest(projectId, assignmentId, { outcome, testedAt: new Date(when).toISOString(), firmwareVersion: fw, expected, actual, measuredVoltage: volts === "" ? null : Number(volts), measuredState: state, notes }), onDone);
  }
  return (
    <div className="stack">
      <form onSubmit={submit} className="stack">
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label">Result</legend>
          <div className="row">
            <label className="row" style={{ gap: 6 }}><input type="radio" name="outcome" checked={outcome === "passed"} onChange={() => setOutcome("passed")} />Passed</label>
            <label className="row" style={{ gap: 6 }}><input type="radio" name="outcome" checked={outcome === "failed"} onChange={() => setOutcome("failed")} />Failed</label>
          </div>
        </fieldset>
        <div className="two">
          <div className="field"><label htmlFor="gt-when">Test date and time</label><input id="gt-when" className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required /></div>
          <div className="field"><label htmlFor="gt-fw">Firmware version</label><input id="gt-fw" className="input" maxLength={80} value={fw} onChange={(e) => setFw(e.target.value)} /></div>
        </div>
        <div className="two">
          <div className="field"><label htmlFor="gt-exp">Expected result</label><textarea id="gt-exp" className="textarea" maxLength={2000} value={expected} onChange={(e) => setExpected(e.target.value)} /></div>
          <div className="field"><label htmlFor="gt-act">Actual result</label><textarea id="gt-act" className="textarea" maxLength={2000} value={actual} onChange={(e) => setActual(e.target.value)} /></div>
        </div>
        <div className="two">
          <div className="field"><label htmlFor="gt-v">Measured voltage (V)</label><input id="gt-v" className="input" inputMode="decimal" value={volts} onChange={(e) => setVolts(e.target.value)} /></div>
          <div className="field"><label htmlFor="gt-s">Measured signal state</label><input id="gt-s" className="input" maxLength={80} value={state} onChange={(e) => setState(e.target.value)} placeholder="For example: low when pressed" /></div>
        </div>
        <div className="field"><label htmlFor="gt-n">Troubleshooting notes</label><textarea id="gt-n" className="textarea" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <p className="hint">Photos cannot be attached to a pin test yet.</p>
        <ErrorLine error={error} />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onDone}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Record result"}</button>
        </div>
      </form>
      <div>
        <h3 style={{ margin: "0 0 4px", fontSize: 16 }}>Earlier results</h3>
        {history.length === 0 ? <p className="hint">No results recorded for this pin yet.</p> : (
          <ul className="gp-hist">
            {history.map((h) => (
              <li key={h.id}>
                <span className={`badge ${h.outcome === "passed" ? "badge-ok" : "badge-bad"}`}>{h.outcome === "passed" ? "Passed" : "Failed"}</span> {new Date(h.tested_at).toLocaleString()}{h.firmware_version ? ` · firmware ${h.firmware_version}` : ""}
                {h.actual_result ? <div>Actual: {h.actual_result}</div> : null}
                {h.measured_voltage !== null ? <div>Measured: {h.measured_voltage} V{h.measured_state ? `, ${h.measured_state}` : ""}</div> : h.measured_state ? <div>Measured: {h.measured_state}</div> : null}
                {h.notes ? <div className="hint">{h.notes}</div> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
