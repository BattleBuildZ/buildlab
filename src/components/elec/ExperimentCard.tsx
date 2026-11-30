"use client";

import { useState } from "react";
import { deleteExperiment, saveExperiment } from "@/app/(app)/electronics/projects/actions";
import { EXPERIMENT_STATUSES, EXPERIMENT_STATUS_BADGE, EXPERIMENT_STATUS_LABEL, type ExperimentStatus, type Step } from "@/lib/elec-project";
import { ErrorLine, useRun } from "../project/ui";

export type Experiment = { id: string; number: number; name: string; objective: string | null; steps: Step[]; expected_result: string | null; actual_result: string | null; notes: string | null; status: ExperimentStatus };

// One experiment: a step checklist, its status, and what you expected and got. Saved with one button, confirmed by the server.
export default function ExperimentCard({ projectId, exp }: { projectId: string; exp: Experiment }) {
  const { pending, error, run } = useRun();
  const [saved, setSaved] = useState(false);
  const [name, setName] = useState(exp.name);
  const [objective, setObjective] = useState(exp.objective ?? "");
  const [status, setStatus] = useState<ExperimentStatus>(exp.status);
  const [steps, setSteps] = useState<Step[]>(exp.steps);
  const [expected, setExpected] = useState(exp.expected_result ?? "");
  const [actual, setActual] = useState(exp.actual_result ?? "");
  const [notes, setNotes] = useState(exp.notes ?? "");
  const [newStep, setNewStep] = useState("");
  const done = steps.filter((s) => s.done).length;
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setSaved(false); };

  function save() {
    run(() => saveExperiment(projectId, exp.id, { name, objective, status, steps, expected_result: expected, actual_result: actual, notes }), () => setSaved(true));
  }
  return (
    <details className="card" style={{ padding: 0 }} open={status === "in_progress" || status === "ready" || undefined}>
      <summary style={{ cursor: "pointer", padding: "12px 16px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <b>Experiment {String(exp.number).padStart(3, "0")} · {exp.name}</b>
        <span className={`badge ${EXPERIMENT_STATUS_BADGE[exp.status]}`}>{EXPERIMENT_STATUS_LABEL[exp.status]}</span>
        <span className="hint">{done} of {steps.length} steps ticked</span>
      </summary>
      <div className="stack" style={{ padding: "0 16px 16px" }}>
        <div className="two">
          <div className="field"><label htmlFor={`en-${exp.id}`}>Name</label><input id={`en-${exp.id}`} className="input" maxLength={160} value={name} onChange={(e) => edit(setName)(e.target.value)} /></div>
          <div className="field">
            <label htmlFor={`es-${exp.id}`}>Status</label>
            <select id={`es-${exp.id}`} className="select" value={status} onChange={(e) => edit(setStatus)(e.target.value as ExperimentStatus)}>
              {EXPERIMENT_STATUSES.map((s) => <option key={s} value={s}>{EXPERIMENT_STATUS_LABEL[s]}</option>)}
            </select>
          </div>
        </div>
        <div className="field"><label htmlFor={`eo-${exp.id}`}>Objective</label><textarea id={`eo-${exp.id}`} className="textarea" maxLength={2000} value={objective} onChange={(e) => edit(setObjective)(e.target.value)} /></div>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label">Steps</legend>
          <div>
            {steps.map((s, i) => (
              <div key={i} className="check-row" data-done={s.done}>
                <label className="check-main">
                  <input type="checkbox" checked={s.done} onChange={(e) => edit(setSteps)(steps.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))} />
                  <span><b>{s.text}</b></span>
                </label>
                <button type="button" className="btn btn-sm btn-ghost" aria-label={`Remove step: ${s.text}`} onClick={() => edit(setSteps)(steps.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <input className="input" style={{ flex: 1, minWidth: 180 }} aria-label="New step" placeholder="Add a step" maxLength={300} value={newStep} onChange={(e) => setNewStep(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (newStep.trim()) { edit(setSteps)([...steps, { text: newStep.trim(), done: false }]); setNewStep(""); } } }} />
            <button type="button" className="btn btn-sm" disabled={!newStep.trim()} onClick={() => { edit(setSteps)([...steps, { text: newStep.trim(), done: false }]); setNewStep(""); }}>Add step</button>
          </div>
        </fieldset>
        <div className="two">
          <div className="field"><label htmlFor={`ee-${exp.id}`}>Expected result</label><textarea id={`ee-${exp.id}`} className="textarea" maxLength={4000} value={expected} onChange={(e) => edit(setExpected)(e.target.value)} /></div>
          <div className="field"><label htmlFor={`ea-${exp.id}`}>Actual result</label><textarea id={`ea-${exp.id}`} className="textarea" maxLength={4000} value={actual} onChange={(e) => edit(setActual)(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor={`ex-${exp.id}`}>Troubleshooting notes</label><textarea id={`ex-${exp.id}`} className="textarea" maxLength={4000} value={notes} onChange={(e) => edit(setNotes)(e.target.value)} /></div>
        <ErrorLine error={error} />
        <div className="row between">
          <button type="button" className="btn btn-sm btn-danger" onClick={() => { if (window.confirm(`Delete experiment "${exp.name}"? Its steps and results are removed.`)) run(() => deleteExperiment(projectId, exp.id)); }}>Delete experiment</button>
          <div className="row">
            {saved && !pending ? <span className="hint" role="status">Saved on the server</span> : null}
            <button type="button" className="btn btn-primary" disabled={pending || !name.trim()} onClick={save}>{pending ? "Saving…" : "Save experiment"}</button>
          </div>
        </div>
      </div>
    </details>
  );
}
