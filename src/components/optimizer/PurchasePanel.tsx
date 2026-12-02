"use client";

import { useState } from "react";
import { updatePurchase } from "@/app/(app)/projects/[id]/optimizer/actions";
import { hardwareCash } from "@/lib/optimizer/cost";
import { ErrorLine, useRun } from "../project/ui";
import { money } from "./fmt";
import type { HardwareView, PurchaseView, RunView } from "./types";

function Row({ projectId, p }: { projectId: string; p: PurchaseView }) {
  const { pending, error, run } = useRun();
  const [status, setStatus] = useState(p.status);
  const [actual, setActual] = useState(p.actualTotal === null ? "" : String(p.actualTotal));
  const [note, setNote] = useState(p.actualNote ?? "");
  const have = status === "received" || status === "owned";
  const save = (s: PurchaseView["status"], a = actual, n = note) => run(() => updatePurchase(projectId, p.id, { status: s, actual_total: a, actual_note: n }));
  return (
    <li className="check-row" data-done={have} aria-busy={pending}>
      <label className="check-main">
        <input type="checkbox" checked={have} disabled={pending || p.owned} onChange={(e) => { const s = e.target.checked ? "received" : "needed"; setStatus(s); save(s); }} />
        <span>
          <b>{p.owned ? "Already own" : `Buy ${p.qtyPurchase}`} · {p.material}</b>
          <span className="hint block">
            {p.stockLabel}{p.supplier ? ` · ${p.supplier}` : ""} · {p.qtyNeeded} used{p.qtyPurchase > p.qtyNeeded ? `, ${p.qtyPurchase - p.qtyNeeded} spare` : ""}
            {!p.owned && <> · estimate {money(p.estTotal)}</>}
          </span>
        </span>
      </label>
      {!p.owned && (
        <div className="row no-print">
          <select className="select" aria-label={`Status of ${p.material}`} value={status} disabled={pending} onChange={(e) => { const s = e.target.value as PurchaseView["status"]; setStatus(s); save(s); }}>
            <option value="needed">Still to buy</option><option value="ordered">Ordered</option><option value="received">Have it</option><option value="cancelled">Not buying</option>
          </select>
          <input className="input" style={{ width: 120 }} inputMode="decimal" placeholder="Actual cost" aria-label={`Actual cost of ${p.material}`} value={actual} onChange={(e) => setActual(e.target.value)} onBlur={() => { if (actual !== (p.actualTotal === null ? "" : String(p.actualTotal))) save(status); }} />
          <input className="input" style={{ width: 160 }} maxLength={500} placeholder="Note" aria-label={`Note for ${p.material}`} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note !== (p.actualNote ?? "")) save(status); }} />
          {p.productUrl && <a className="btn btn-ghost btn-sm" href={p.productUrl} target="_blank" rel="noreferrer noopener">Link</a>}
        </div>
      )}
      <ErrorLine error={error} />
    </li>
  );
}

export default function PurchasePanel({ projectId, run, purchases, hardware }: { projectId: string; run: RunView | null; purchases: PurchaseView[]; hardware: HardwareView[] }) {
  if (!run) return (
    <section className="stack"><h2>Purchasing</h2><p className="empty-inline">Approve a saved plan to get the purchasing list and cost summary.</p></section>
  );
  const est = purchases.filter((p) => !p.owned && p.status !== "cancelled").reduce((t, p) => t + (p.estTotal ?? 0), 0);
  const unpricedLines = purchases.filter((p) => !p.owned && p.status !== "cancelled" && p.estTotal === null).length;
  const act = purchases.filter((p) => p.actualTotal !== null).reduce((t, p) => t + (p.actualTotal ?? 0), 0);
  const actCount = purchases.filter((p) => p.actualTotal !== null).length;
  const hw = hardwareCash(hardware.map((h) => ({ id: h.id, name: h.name, required: h.required, acquired: h.acquired, unitPrice: h.unitPrice })));
  const left = purchases.filter((p) => !p.owned && (p.status === "needed" || p.status === "ordered")).length;
  return (
    <section className="stack" aria-labelledby="ob-buy">
      <div className="row between">
        <div>
          <h2 id="ob-buy">Purchasing</h2>
          <p className="hint">From the approved plan “{run.name}”. Tick a line once the boards are in your hands.</p>
        </div>
        <a className="btn" href={`/projects/${projectId}/optimizer/purchasing`}>Download CSV</a>
      </div>

      <div className="ob-grid">
        <div className="ob-tile"><b>{money(est)}{unpricedLines ? "+" : ""}</b><span>Material to buy (estimate){unpricedLines ? `, ${unpricedLines} line${unpricedLines === 1 ? "" : "s"} unpriced` : ""}</span></div>
        <div className="ob-tile"><b>{actCount ? money(act) : "—"}</b><span>Actually spent ({actCount} line{actCount === 1 ? "" : "s"} entered)</span></div>
        <div className="ob-tile"><b>{money(run.plan.metrics.ownedValue)}</b><span>Owned stock used (value, not cash)</span></div>
        <div className="ob-tile"><b>{money(hw.cash)}</b><span>Hardware still to buy{hw.unpriced.length ? `, ${hw.unpriced.length} unpriced` : ""}</span></div>
        <div className="ob-tile"><b>{money(est + hw.cash)}{unpricedLines || hw.unpriced.length ? "+" : ""}</b><span>Estimated cash for the project</span></div>
      </div>
      {hw.unpriced.length > 0 && <p className="hint">Hardware with no price entered, so not counted: {hw.unpriced.join(", ")}. Add prices in the project&apos;s Hardware section.</p>}

      {purchases.length === 0 ? <p className="empty-inline">This plan has nothing to list.</p> : (
        <>
          <p className="hint" aria-live="polite">{left === 0 ? "Everything is bought or owned." : `${left} line${left === 1 ? "" : "s"} still to get.`}</p>
          <ul className="checklist">{purchases.map((p) => <Row key={p.id} projectId={projectId} p={p} />)}</ul>
        </>
      )}
    </section>
  );
}
