"use client";

import { useState } from "react";
import { addCriterion, deleteCriterion, setCriterion } from "@/app/(app)/electronics/projects/actions";
import { ErrorLine, useRun } from "../project/ui";

export type Criterion = { id: string; text: string; met: boolean };

export default function CriteriaList({ projectId, items }: { projectId: string; items: Criterion[] }) {
  const { pending, error, run } = useRun();
  const [text, setText] = useState("");
  return (
    <div className="stack">
      <div className="card" style={{ padding: "4px 16px" }}>
        {items.length === 0 ? <p className="hint" style={{ margin: "12px 0" }}>No completion criteria yet. Add what must be true before this project counts as finished.</p> : null}
        {items.map((c) => (
          <div key={c.id} className="check-row" data-done={c.met} aria-busy={pending || undefined}>
            <label className="check-main">
              <input type="checkbox" checked={c.met} disabled={pending} onChange={(e) => run(() => setCriterion(projectId, c.id, e.target.checked))} />
              <span><b>{c.text}</b></span>
            </label>
            <button type="button" className="btn btn-sm btn-ghost" disabled={pending} aria-label={`Remove criterion: ${c.text}`} onClick={() => run(() => deleteCriterion(projectId, c.id))}>Remove</button>
          </div>
        ))}
      </div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); run(() => addCriterion(projectId, text), () => setText("")); }}>
        <input className="input" style={{ flex: 1, minWidth: 220 }} aria-label="New completion criterion" placeholder="Add a criterion" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn" disabled={pending || !text.trim()}>Add criterion</button>
      </form>
      <ErrorLine error={error} />
    </div>
  );
}
