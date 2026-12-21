"use client";

import Link from "next/link";
import { useState } from "react";
import { setStepDone } from "@/app/(app)/projects/[id]/actions";
import { phaseStates, type PhaseState } from "@/lib/modules/phases";
import Modal from "../Modal";
import { ErrorLine, Meter, useRun } from "../project/ui";
import type { ModuleRef } from "./Hardware";
import PhaseSettings from "./PhaseSettings";

export type SeqStep = { id: string; title: string; instructions: string | null; done: boolean; moduleId: string | null };
export type SeqPhase = { id: string; name: string; criteria: string | null; steps: SeqStep[]; dependsOn: string[] };

const STATE_LABEL: Record<PhaseState, string> = { done: "Done", in_progress: "In progress", ready: "Ready to start", blocked: "Waiting", empty: "No steps yet" };
const STATE_BADGE: Record<PhaseState, string> = { done: "badge-ok", in_progress: "badge-warn", ready: "badge-type", blocked: "badge-bad", empty: "badge-type" };

function Step({ projectId, step, modules }: { projectId: string; step: SeqStep; modules: ModuleRef[] }) {
  const t = useRun();
  const m = modules.find((x) => x.id === step.moduleId);
  return (
    <li className="check-row" data-done={step.done} aria-busy={t.pending}>
      <label className="check-main">
        <input type="checkbox" checked={step.done} disabled={t.pending} onChange={(e) => t.run(() => setStepDone(projectId, step.id, e.target.checked))} />
        <span><b>{step.title}</b>{m ? <> <Link className="chip" href={`/projects/${projectId}/modules/${m.key}?tab=assembly`}>{m.name}</Link></> : null}{step.instructions ? <span className="hint block prewrap">{step.instructions}</span> : null}</span>
      </label>
      <ErrorLine error={t.error} />
    </li>
  );
}

export default function Sequence({ projectId, phases, modules }: { projectId: string; phases: SeqPhase[]; modules: ModuleRef[] }) {
  const states = phaseStates(phases.map((p) => ({ id: p.id, total: p.steps.length, done: p.steps.filter((s) => s.done).length })), phases.flatMap((p) => p.dependsOn.map((d) => ({ phaseId: p.id, dependsOn: d }))));
  const total = phases.reduce((n, p) => n + p.steps.length, 0), done = phases.reduce((n, p) => n + p.steps.filter((s) => s.done).length, 0);
  const label = (id: string) => phases.find((p) => p.id === id)?.name ?? "a removed phase";
  return (
    <div className="stack">
      <div><Meter done={done} total={total} label="Build steps done" /><p className="hint">{done} of {total} steps done · {phases.filter((p) => states.get(p.id)?.state === "done").length} of {phases.length} phases finished</p></div>
      {phases.length === 0 ? <p className="empty-inline">No phases yet. Add them from Build Steps on the project page.</p> : phases.map((p, i) => <PhaseCard key={p.id} projectId={projectId} phase={p} n={i + 1} state={states.get(p.id)?.state ?? "empty"} waitingOn={states.get(p.id)?.waitingOn ?? []} phases={phases} modules={modules} label={label} />)}
    </div>
  );
}

function PhaseCard({ projectId, phase, n, state, waitingOn, phases, modules, label }: { projectId: string; phase: SeqPhase; n: number; state: PhaseState; waitingOn: string[]; phases: SeqPhase[]; modules: ModuleRef[]; label: (id: string) => string }) {
  const [editing, setEditing] = useState(false);
  const done = phase.steps.filter((s) => s.done).length;
  return (
    <section className="card section" aria-labelledby={`ph-${phase.id}`} data-state={state}>
      <div className="section-head">
        <div>
          <h3 id={`ph-${phase.id}`}>{phase.name} <span className={`badge ${STATE_BADGE[state]}`}>{STATE_LABEL[state]}</span></h3>
          <p className="hint">{done} of {phase.steps.length} steps done</p>
        </div>
        <button type="button" className="btn btn-sm no-print" onClick={() => setEditing(true)} aria-label={`Edit dependencies and completion criteria of ${phase.name}`}>Dependencies &amp; criteria</button>
      </div>
      <Meter done={done} total={phase.steps.length} label={`${phase.name} progress`} />
      {phase.dependsOn.length ? <p className="hint">Waits on: {phase.dependsOn.map((d) => <span key={d} className="chip" data-waiting={waitingOn.includes(d)}>{label(d)}{waitingOn.includes(d) ? " (not finished)" : " (finished)"}</span>)}</p> : <p className="hint">Waits on nothing.</p>}
      <p><span className="hint">Counts as finished when: </span><span className="prewrap">{phase.criteria || "not written yet"}</span></p>
      {phase.steps.length ? <ul className="checklist">{phase.steps.map((s) => <Step key={s.id} projectId={projectId} step={s} modules={modules} />)}</ul> : <p className="empty-inline">No steps in this phase.</p>}
      <Modal open={editing} onClose={() => setEditing(false)} title={`${n}. ${phase.name}`} wide>
        <PhaseSettings projectId={projectId} phaseId={phase.id} criteria={phase.criteria} dependsOn={phase.dependsOn} phases={phases.map((o) => ({ id: o.id, name: o.name }))} onSaved={() => setEditing(false)} />
      </Modal>
    </section>
  );
}
