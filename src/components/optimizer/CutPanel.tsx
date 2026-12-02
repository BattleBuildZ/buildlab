"use client";

import { useState } from "react";
import { setCutStep } from "@/app/(app)/projects/[id]/optimizer/actions";
import { both } from "@/lib/optimizer/units";
import PrintButton from "../project/PrintButton";
import { ErrorLine, Meter } from "../project/ui";
import BoardBar from "./BoardBar";
import type { RunView } from "./types";

// Cutting checklist for the approved plan. Ticks are saved on the plan, so they are the same on every device.
export default function CutPanel({ projectId, run }: { projectId: string; run: RunView | null }) {
  const [done, setDone] = useState<Record<string, boolean>>(run?.progress ?? {});
  const [error, setError] = useState<string | null>(null);
  if (!run) return <section className="stack"><h2>Cutting</h2><p className="empty-inline">Approve a saved plan to get the cutting checklist.</p></section>;
  const keys = run.plan.bins.flatMap((b) => b.items.map((_, i) => `${b.id}:${i}`));
  const total = keys.length;
  const count = keys.filter((k) => done[k]).length;

  async function tick(key: string, value: boolean) {
    if (!run) return;
    setError(null);
    setDone((d) => ({ ...d, [key]: value }));
    const r = await setCutStep(projectId, run.id, key, value);
    if (!r.ok) { setDone((d) => ({ ...d, [key]: !value })); setError(r.error); }
  }

  return (
    <section className="stack" aria-labelledby="ob-cut">
      <div className="row between">
        <div>
          <h2 id="ob-cut">Cutting</h2>
          <p className="hint">Plan “{run.name}”. Measure each cut from the left end of the board, then tick it off.</p>
        </div>
        <PrintButton label="Print" />
      </div>
      <Meter done={count} total={total} label="Cuts done" />
      <p className="hint" aria-live="polite">{count} of {total} pieces cut</p>
      <ErrorLine error={error} />
      {run.plan.bins.map((b) => {
        const n = b.items.filter((_, i) => done[`${b.id}:${i}`]).length;
        return (
          <div key={b.id} className="ob-board">
            <div className="row between">
              <b>{b.id} · {b.material} · {both(b.lengthMm)}{b.owned ? " · owned" : ""}</b>
              <span className="hint">{n} of {b.items.length} cut</span>
            </div>
            <BoardBar bin={b} />
            <ul className="ob-steps">
              {b.items.map((it, i) => {
                const k = `${b.id}:${i}`;
                return (
                  <li key={k} data-done={Boolean(done[k])}>
                    <label>
                      <input type="checkbox" checked={Boolean(done[k])} onChange={(e) => tick(k, e.target.checked)} />
                      <span className="t"><b>{it.name}</b> · cut {both(it.lengthMm)} <span className="hint">(piece {it.unit}; from {both(it.startMm)} to {both(it.startMm + it.lengthMm)})</span></span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
