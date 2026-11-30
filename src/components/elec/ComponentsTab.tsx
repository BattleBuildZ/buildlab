"use client";

import { useState } from "react";
import { removeProjectComponent, setProjectComponent } from "@/app/(app)/electronics/projects/actions";
import { toBuy } from "@/lib/elec-project";
import { ErrorLine, useRun } from "../project/ui";

export type NeedRow = { id: string; componentId: string; name: string; partNumber: string | null; required: number; onHand: number; connections?: number };
export type Option = { id: string; name: string; partNumber: string | null };

export default function ComponentsTab({ projectId, rows, options }: { projectId: string; rows: NeedRow[]; options: Option[] }) {
  const { pending, error, run } = useRun();
  const [pick, setPick] = useState("");
  const [count, setCount] = useState("1");
  const have = new Set(rows.map((r) => r.componentId));
  const buyTotal = rows.reduce((n, r) => n + toBuy(r.required, r.onHand), 0);
  return (
    <div className="stack">
      {rows.length === 0 ? <div className="empty"><h2>No components yet</h2><p>Pick parts from your electronics inventory. The page shows what you already have and what you still need to buy.</p></div> : (
        <div className="table-wrap">
          <table className="table inv-table">
            <thead><tr><th>Component</th><th>Needed</th><th>On hand</th><th>To buy</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const need = toBuy(r.required, r.onHand);
                return (
                  <tr key={r.id}>
                    <td data-label="Component"><b>{r.name}</b>{r.partNumber ? <div className="hint">{r.partNumber}</div> : null}</td>
                    <td data-label="Needed">
                      <input className="input" style={{ width: 80 }} type="number" min={1} max={10000} aria-label={`Quantity needed of ${r.name}`} defaultValue={r.required} disabled={pending}
                        onBlur={(e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n !== r.required) run(() => setProjectComponent(projectId, r.componentId, n)); }} />
                    </td>
                    <td data-label="On hand">{r.onHand}</td>
                    <td data-label="To buy">{need > 0 ? <span className="badge badge-warn">Buy {need}</span> : <span className="badge badge-ok">Have enough</span>}</td>
                    <td><button type="button" className="btn btn-sm btn-ghost" disabled={pending} aria-label={`Remove ${r.name}`} onClick={() => { const n = r.connections ?? 0; if (n > 0 && !window.confirm(`${r.name} has ${n} pin connection${n === 1 ? "" : "s"} on the GPIO tab. Removing it also removes ${n === 1 ? "that connection" : "those connections"}. Continue?`)) return; run(() => removeProjectComponent(projectId, r.id, n > 0)); }}>Remove</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length ? <p className="hint">{buyTotal === 0 ? "Everything listed is in stock. Stock is not reserved or deducted yet." : `${buyTotal} part${buyTotal === 1 ? "" : "s"} still to buy. Stock is not reserved or deducted yet.`}</p> : null}
      <form className="row" onSubmit={(e) => { e.preventDefault(); const n = Number(count); run(() => setProjectComponent(projectId, pick, n), () => { setPick(""); setCount("1"); }); }}>
        <select className="select" style={{ flex: 1, minWidth: 220 }} aria-label="Component from your inventory" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose from your inventory…</option>
          {options.filter((o) => !have.has(o.id)).map((o) => <option key={o.id} value={o.id}>{o.name}{o.partNumber ? ` (${o.partNumber})` : ""}</option>)}
        </select>
        <input className="input" style={{ width: 90 }} type="number" min={1} max={10000} aria-label="Quantity needed" value={count} onChange={(e) => setCount(e.target.value)} />
        <button type="submit" className="btn" disabled={pending || !pick}>Add component</button>
      </form>
      {options.length === 0 ? <p className="hint">Your electronics inventory is empty. Add components under Component Inventory first.</p> : null}
      <ErrorLine error={error} />
    </div>
  );
}
