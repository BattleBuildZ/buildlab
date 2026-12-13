"use client";

import { setStepDone } from "@/app/(app)/projects/[id]/actions";
import { setPrintPartDone } from "@/app/(app)/projects/[id]/actions-files";
import { ErrorLine, Meter, useRun } from "../project/ui";

export type StepView = { id: string; title: string; instructions: string | null; done: boolean; phase: string | null };
export type PrintView = { id: string; name: string; quantity: number | null; material: string | null; notes: string | null; done: boolean };

function Check({ done, title, sub, onToggle, pending, error }: { done: boolean; title: string; sub?: string | null; onToggle: (v: boolean) => void; pending: boolean; error: string | null }) {
  return (
    <li className="check-row" data-done={done} aria-busy={pending}>
      <label className="check-main"><input type="checkbox" checked={done} disabled={pending} onChange={(e) => onToggle(e.target.checked)} /><span><b>{title}</b>{sub ? <span className="hint block prewrap">{sub}</span> : null}</span></label>
      <ErrorLine error={error} />
    </li>
  );
}
function StepRow({ projectId, s }: { projectId: string; s: StepView }) {
  const t = useRun();
  return <Check done={s.done} title={s.title} sub={s.instructions} pending={t.pending} error={t.error} onToggle={(v) => t.run(() => setStepDone(projectId, s.id, v))} />;
}
function PrintRow({ projectId, p }: { projectId: string; p: PrintView }) {
  const t = useRun();
  const sub = [p.quantity ? `Quantity ${p.quantity}` : null, p.material, p.notes].filter(Boolean).join(" · ");
  return <Check done={p.done} title={p.name} sub={sub} pending={t.pending} error={t.error} onToggle={(v) => t.run(() => setPrintPartDone(projectId, p.id, v))} />;
}

export function ModuleSteps({ projectId, steps }: { projectId: string; steps: StepView[] }) {
  const done = steps.filter((s) => s.done).length;
  const phases = [...new Set(steps.map((s) => s.phase ?? ""))];
  return (
    <div className="stack">
      {steps.length === 0 ? <p className="empty-inline">No steps for this module yet. Add them under Build Steps on the project page and tag them with this module on the Build sequence page.</p> : (
        <>
          <div><Meter done={done} total={steps.length} label="Assembly steps done" /><p className="hint">{done} of {steps.length} steps done</p></div>
          {phases.map((ph) => <div key={ph || "none"}>{ph ? <h4 style={{ margin: "8px 0" }}>{ph}</h4> : null}<ul className="checklist">{steps.filter((s) => (s.phase ?? "") === ph).map((s) => <StepRow key={s.id} projectId={projectId} s={s} />)}</ul></div>)}
        </>
      )}
    </div>
  );
}

export function ModulePrints({ projectId, parts }: { projectId: string; parts: PrintView[] }) {
  const done = parts.filter((p) => p.done).length;
  return (
    <div className="stack">
      {parts.length === 0 ? <p className="empty-inline">No printed parts for this module. Printed parts are added under Print Checklist on the project page.</p> : (
        <><div><Meter done={done} total={parts.length} label="Printed parts done" /><p className="hint">{done} of {parts.length} printed</p></div><ul className="checklist">{parts.map((p) => <PrintRow key={p.id} projectId={projectId} p={p} />)}</ul></>
      )}
    </div>
  );
}
