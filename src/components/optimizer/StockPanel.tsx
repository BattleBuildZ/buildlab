"use client";

import { useState } from "react";
import { deleteStock, saveStock, setStockActive } from "@/app/(app)/projects/[id]/optimizer/actions";
import { fmtIn, fmtMm } from "@/lib/dimensions";
import { equivalents } from "@/lib/optimizer/pricing";
import { METHOD_LABEL, OFFERED_METHODS } from "@/lib/optimizer/types";
import { stockFromRow, type StockRow } from "@/lib/optimizer/units";
import type { StockFull } from "@/lib/server/optimizer-data";
import Modal from "../Modal";
import { ConfirmDelete, ErrorLine, useRun } from "../project/ui";
import { money } from "./fmt";

const v = (x: number | string | null | undefined) => (x === null || x === undefined ? "" : String(parseFloat(String(x))));

function Dim({ name, label, row }: { name: string; label: string; row?: StockFull }) {
  const r = row as unknown as Record<string, number | string | null> | undefined;
  return (
    <div className="field">
      <label htmlFor={`st-${name}-mm`}>{label}</label>
      <div className="ob-pair">
        <input id={`st-${name}-mm`} name={`${name}_mm`} className="input" inputMode="decimal" placeholder="mm" aria-label={`${label} in mm`} defaultValue={v(r?.[`${name}_mm`])} />
        <input id={`st-${name}-in`} name={`${name}_in`} className="input" inputMode="decimal" placeholder="in (23 5/8 ok)" aria-label={`${label} in inches`} defaultValue={v(r?.[`${name}_in`])} />
      </div>
    </div>
  );
}

function StockForm({ projectId, row, materials, onDone }: { projectId: string; row?: StockFull; materials: string[]; onDone: () => void }) {
  const { pending, error, run } = useRun();
  const [method, setMethod] = useState(row?.pricing_method ?? "piece");
  const [owned, setOwned] = useState(row?.owned ?? false);
  void projectId;
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const input: Record<string, unknown> = { owned, pricing_method: method };
    for (const [k, val] of f.entries()) if (typeof val === "string") input[k] = val;
    run(() => saveStock(row?.id ?? null, input), onDone);
  }
  const t = (k: keyof StockFull) => v(row?.[k] as number | string | null);
  return (
    <form onSubmit={submit} className="stack">
      <div className="field">
        <label htmlFor="st-material">Material</label>
        <input id="st-material" name="material" className="input" required maxLength={160} list="st-materials" defaultValue={row?.material} autoFocus placeholder="e.g. Pine 2x4" />
        <datalist id="st-materials">{materials.map((m) => <option key={m} value={m} />)}</datalist>
        <span className="hint">Type it exactly as it appears in the Material column of your cut list. That is how parts find their stock.</span>
      </div>
      <p className="hint">Enter sizes in mm, in inches, or both. The two boxes are kept exactly as you type them. If a size is left blank, the price per board foot or per square foot cannot be worked out.</p>
      <Dim name="thickness" label="Thickness" row={row} />
      <Dim name="width" label="Width" row={row} />
      <Dim name="length" label="Length (required)" row={row} />
      <label className="check-main">
        <input type="checkbox" checked={owned} onChange={(e) => setOwned(e.target.checked)} />
        <span><b>I already own this</b><span className="hint block">Owned stock costs no cash. It counts as value.</span></span>
      </label>
      <div className="field">
        <label htmlFor="st-qty">{owned ? "How many do you have" : "How many are available"}</label>
        <input id="st-qty" name="quantity_available" className="input" inputMode="numeric" defaultValue={t("quantity_available")} placeholder={owned ? "required" : "blank = as many as I can buy"} />
      </div>
      <div className="two">
        <div className="field">
          <label htmlFor="st-method">How it is priced</label>
          <select id="st-method" className="select" value={method} onChange={(e) => setMethod(e.target.value)}>
            {OFFERED_METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="st-price">Price (blank = not known yet)</label>
          <input id="st-price" name="unit_price" className="input" inputMode="decimal" defaultValue={t("unit_price")} placeholder="e.g. 4.98" />
        </div>
      </div>
      {method === "package" && (
        <div className="field">
          <label htmlFor="st-pkg">Pieces in one package</label>
          <input id="st-pkg" name="package_qty" className="input" inputMode="numeric" required defaultValue={t("package_qty")} />
          <span className="hint">You can only buy whole packages. The plan rounds up and shows the spare pieces.</span>
        </div>
      )}
      {method === "board_foot" && <Dim name="billing_thickness" label="Billing thickness (optional)" row={row} />}
      {!owned && (
        <>
          <div className="two">
            <div className="field"><label htmlFor="st-min">Minimum purchase (pieces)</label><input id="st-min" name="min_purchase" className="input" inputMode="numeric" defaultValue={t("min_purchase")} /></div>
            <div className="field"><label htmlFor="st-ship">Shipping for this order</label><input id="st-ship" name="shipping_cost" className="input" inputMode="decimal" defaultValue={t("shipping_cost")} /></div>
          </div>
          <div className="two">
            <div className="field"><label htmlFor="st-tax">Tax %</label><input id="st-tax" name="tax_percent" className="input" inputMode="decimal" defaultValue={t("tax_percent")} /></div>
            <div className="field"><label htmlFor="st-disc">Discount %</label><input id="st-disc" name="discount_percent" className="input" inputMode="decimal" defaultValue={t("discount_percent")} /></div>
          </div>
          <div className="two">
            <div className="field"><label htmlFor="st-sup">Supplier</label><input id="st-sup" name="supplier" className="input" maxLength={120} defaultValue={row?.supplier ?? ""} /></div>
            <div className="field"><label htmlFor="st-url">Product link</label><input id="st-url" name="product_url" className="input" type="url" maxLength={2000} defaultValue={row?.product_url ?? ""} /></div>
          </div>
        </>
      )}
      {owned && (
        <div className="two">
          <div className="field"><label htmlFor="st-cond">Condition</label><input id="st-cond" name="condition" className="input" maxLength={200} defaultValue={row?.condition ?? ""} /></div>
          <div className="field"><label htmlFor="st-loc">Where it is</label><input id="st-loc" name="location" className="input" maxLength={120} defaultValue={row?.location ?? ""} /></div>
        </div>
      )}
      <div className="field"><label htmlFor="st-notes">Notes</label><textarea id="st-notes" name="notes" className="textarea" maxLength={2000} defaultValue={row?.notes ?? ""} /></div>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : row ? "Save changes" : "Add stock"}</button>
      </div>
    </form>
  );
}

function Card({ projectId, row, materials }: { projectId: string; row: StockFull; materials: string[] }) {
  const [editing, setEditing] = useState(false);
  const act = useRun();
  const del = useRun();
  const s = stockFromRow(row as unknown as StockRow);
  const eq = equivalents(s);
  const n = (x: number | string | null) => (x === null ? null : Number(x));
  const size = (mm: number | string | null, inch: number | string | null) => (mm === null && inch === null ? null : `${fmtMm(n(mm))} / ${fmtIn(n(inch))}`);
  const dims = [["Thickness", size(row.thickness_mm, row.thickness_in)], ["Width", size(row.width_mm, row.width_in)], ["Length", size(row.length_mm, row.length_in)]] as const;
  return (
    <li className="ob-card" data-off={!row.is_active} aria-busy={act.pending || del.pending}>
      <div className="row between">
        <b>{row.material}</b>
        <span className="row">
          {row.owned ? <span className="ob-chip" data-tone="ok">Owned ×{row.quantity_available}</span> : <span className="ob-chip" data-tone="info">To buy</span>}
          {!row.is_active && <span className="ob-chip" data-tone="warn">Switched off</span>}
        </span>
      </div>
      <p className="hint" style={{ margin: 0 }}>{dims.filter(([, t]) => t).map(([n, t]) => `${n} ${t}`).join(" · ") || "No sizes entered"}</p>
      <p style={{ margin: 0 }}>
        {row.unit_price === null ? <span className="warn-text">Price not entered</span> : <><b>{money(Number(row.unit_price))}</b> {METHOD_LABEL[s.pricing.method].toLowerCase()}</>}
        {!row.owned && row.quantity_available !== null && <span className="hint"> · {row.quantity_available} available</span>}
        {row.package_qty && <span className="hint"> · {row.package_qty} per package</span>}
      </p>
      {eq.perPiece !== null && (
        <p className="hint" style={{ margin: 0 }}>
          Equivalent: {money(eq.perPiece)} each
          {eq.perLinearFoot !== null && <> · {money(eq.perLinearFoot)} per linear ft</>}
          {eq.perLinearInch !== null && <> · {money(eq.perLinearInch)} per linear in</>}
          {eq.perBoardFoot !== null && <> · {money(eq.perBoardFoot)} per board ft</>}
        </p>
      )}
      <div className="row no-print">
        <label className="check-main"><input type="checkbox" checked={row.is_active} disabled={act.pending} onChange={(e) => act.run(() => setStockActive(projectId, row.id, e.target.checked))} /><span>Use in plans</span></label>
        {row.product_url && <a className="btn btn-ghost btn-sm" href={row.product_url} target="_blank" rel="noreferrer noopener">Link</a>}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} aria-label={`Edit ${row.material}`}>Edit</button>
        <ConfirmDelete label="Delete" what={row.material} pending={del.pending} onConfirm={() => del.run(() => deleteStock(projectId, row.id))} />
      </div>
      <ErrorLine error={act.error ?? del.error} />
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit stock" wide>
        <StockForm projectId={projectId} row={row} materials={materials} onDone={() => setEditing(false)} />
      </Modal>
    </li>
  );
}

export default function StockPanel({ projectId, stock, materials }: { projectId: string; stock: StockFull[]; materials: string[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <section className="stack" aria-labelledby="ob-stock">
      <div className="row between">
        <div>
          <h2 id="ob-stock">Stock</h2>
          <p className="hint">The boards you can cut from: ones you own and ones you could buy. This list is yours and is shared by all your projects.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add stock</button>
      </div>
      {stock.length === 0 ? (
        <p className="empty-inline">No stock yet. Add the boards you own or the lengths a store sells, then the optimizer can match your cut list to them.</p>
      ) : (
        <ul className="ob-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>{stock.map((r) => <Card key={r.id} projectId={projectId} row={r} materials={materials} />)}</ul>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add stock" wide>
        <StockForm projectId={projectId} materials={materials} onDone={() => setAdding(false)} />
      </Modal>
    </section>
  );
}
