"use client";

import { addPhaseDep, removePhaseDep, savePhaseCriteria } from "@/app/(app)/projects/[id]/modules/actions";
import { ErrorLine, useRun } from "../project/ui";

export type PhaseRef = { id: string; name: string };

// Completion criteria and "waits on" for one build phase. One implementation for Classic's Build sequence page and the 2.0 Build tab.
export default function PhaseSettings({ projectId, phaseId, criteria, dependsOn, phases, onSaved }: { projectId: string; phaseId: string; criteria: string | null; dependsOn: string[]; phases: PhaseRef[]; onSaved?: () => void }) {
  const crit = useRun();
  const dep = useRun();
  const label = (id: string) => phases.find((p) => p.id === id)?.name ?? "a removed phase";
  const candidates = phases.filter((o) => o.id !== phaseId && !dependsOn.includes(o.id));
  return (
    <>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); crit.run(() => savePhaseCriteria(projectId, phaseId, String(new FormData(e.currentTarget).get("criteria") ?? "")), () => onSaved?.()); }}>
        <div className="field"><label htmlFor={`pc-${phaseId}`}>This phase is finished when</label><textarea id={`pc-${phaseId}`} name="criteria" className="textarea" rows={5} maxLength={4000} defaultValue={criteria ?? ""} /></div>
        <ErrorLine error={crit.error} />
        <div className="row" style={{ justifyContent: "flex-end" }}><button type="submit" className="btn btn-primary" disabled={crit.pending}>{crit.pending ? "Saving…" : "Save criteria"}</button></div>
      </form>
      <hr />
      <h4>Waits on</h4>
      {dependsOn.length === 0 ? <p className="hint">Nothing yet.</p> : <ul className="stack" style={{ listStyle: "none", padding: 0 }}>{dependsOn.map((d) => <li key={d} className="row" style={{ justifyContent: "space-between" }}><span>{label(d)}</span><button type="button" className="btn btn-ghost btn-sm" disabled={dep.pending} onClick={() => dep.run(() => removePhaseDep(projectId, phaseId, d))}>Remove</button></li>)}</ul>}
      {candidates.length ? (
        <form className="row" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("dep") ?? ""); if (v) dep.run(() => addPhaseDep(projectId, phaseId, v)); }}>
          <select name="dep" className="select" aria-label="Phase to wait on" defaultValue=""><option value="" disabled>Choose a phase…</option>{candidates.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          <button type="submit" className="btn" disabled={dep.pending}>Add dependency</button>
        </form>
      ) : null}
      <ErrorLine error={dep.error} />
      <p className="hint">A waiting phase can still be worked on. It is only shown as waiting until what it depends on is finished. Loops are not allowed.</p>
    </>
  );
}
