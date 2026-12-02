"use client";

import { useState } from "react";
import { approveRun, deleteRun } from "@/app/(app)/projects/[id]/optimizer/actions";
import { OBJECTIVE_LABEL, type Objective } from "@/lib/optimizer/types";
import { ConfirmDelete, ErrorLine, useRun } from "../project/ui";
import { money } from "./fmt";
import type { RunView } from "./types";

function Item({ projectId, run, approved, onView }: { projectId: string; run: RunView; approved: RunView | null; onView: (r: RunView) => void }) {
  const ap = useRun();
  const del = useRun();
  const [asking, setAsking] = useState(false);
  const m = run.plan.metrics;
  const blocked = run.outdated ? "Outdated: run the optimizer again." : run.plan.unassigned.length ? "Some parts are not placed." : null;
  return (
    <li className="ob-card" aria-busy={ap.pending || del.pending}>
      <div className="row between">
        <b>{run.name}</b>
        <span className="row">
          {run.status === "approved" && <span className="ob-chip" data-tone="ok">✓ Approved</span>}
          {run.status === "superseded" && <span className="ob-chip" data-tone="warn">Replaced</span>}
          {run.status === "draft" && <span className="ob-chip" data-tone="info">Draft</span>}
          {run.outdated && <span className="ob-chip" data-tone="bad">Outdated</span>}
        </span>
      </div>
      <p className="hint" style={{ margin: 0 }}>
        {OBJECTIVE_LABEL[run.objective as Objective] ?? run.objective} · {m.boards} boards · {money(m.cash)}{m.provisional ? "+" : ""} · {new Date(run.createdAt).toLocaleDateString()}
      </p>
      {run.outdated && <p className="hint" style={{ margin: 0 }}>The cut list, stock, prices or settings have changed since this plan was made. You can still look at it, but it cannot be approved.</p>}
      <div className="row no-print">
        <button type="button" className="btn btn-sm" onClick={() => onView(run)}>View</button>
        {run.status !== "approved" && !asking && (
          <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(blocked) || ap.pending} title={blocked ?? undefined}
            onClick={() => (approved ? setAsking(true) : ap.run(() => approveRun(projectId, run.id)))}>Approve</button>
        )}
        {asking && (
          <span className="row" role="group" aria-label="Confirm replacing the approved plan">
            <span className="hint">This replaces “{approved?.name}” and its purchasing list. Continue?</span>
            <button type="button" className="btn btn-primary btn-sm" disabled={ap.pending} onClick={() => { setAsking(false); ap.run(() => approveRun(projectId, run.id)); }}>Yes, approve</button>
            <button type="button" className="btn btn-sm" onClick={() => setAsking(false)}>Cancel</button>
          </span>
        )}
        <ConfirmDelete label="Delete" what={run.name} pending={del.pending} onConfirm={() => del.run(() => deleteRun(projectId, run.id))} />
      </div>
      {blocked && run.status !== "approved" && <p className="hint" style={{ margin: 0 }}>{blocked}</p>}
      <ErrorLine error={ap.error ?? del.error} />
    </li>
  );
}

export default function RunsPanel({ projectId, runs, onView }: { projectId: string; runs: RunView[]; onView: (r: RunView) => void }) {
  const approved = runs.find((r) => r.status === "approved") ?? null;
  return (
    <section className="stack" aria-labelledby="ob-runs">
      <div>
        <h2 id="ob-runs">Saved plans</h2>
        <p className="hint">Approve one plan to build from. That creates the purchasing list and the cutting checklist. Older plans are kept.</p>
      </div>
      {runs.length === 0 ? <p className="empty-inline">No saved plans yet. Run the optimizer on the Plan tab and save one.</p> : (
        <ul className="ob-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>{runs.map((r) => <Item key={r.id} projectId={projectId} run={r} approved={approved} onView={onView} />)}</ul>
      )}
    </section>
  );
}
