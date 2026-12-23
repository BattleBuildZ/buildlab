"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Modal from "@/components/Modal";
import { ConfirmDelete, ErrorLine, useRun } from "@/components/project/ui";
import { adjustStock, deleteItem, getHistory, saveItem, setItemArchived } from "@/lib/actions/inventory";
import { CATEGORIES, ITEM_CATEGORIES, REASON_LABEL, UNIT_SUGGESTIONS, categoryOf, fmtQty, isLow, withUnit, type InvMove, type InvRow } from "@/lib/inventory";
import { Icon } from "./icons";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function ItemForm({ row, defaultCategory, onDone }: { row: InvRow | null; defaultCategory: string; onDone: () => void }) {
  const { pending, error, run } = useRun();
  const [cat, setCat] = useState(row?.category ?? defaultCategory);
  const units = categoryOf(cat).units;
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget).entries());
    run(() => saveItem(row ? row.id : null, { ...f, category: cat }), onDone);
  }
  return (
    <form onSubmit={submit} className="stack">
      <div className="field"><label htmlFor="iv-cat">Category</label>
        <select id="iv-cat" className="select" value={cat} onChange={(e) => setCat(e.target.value as typeof cat)}>{ITEM_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select>
      </div>
      <div className="field"><label htmlFor="iv-name">Name</label><input id="iv-name" name="name" className="input" required maxLength={160} defaultValue={row?.name ?? ""} placeholder="M6 x 25 mm (1 in) bolt, black PLA, 2-part epoxy…" /></div>
      <div className="field"><label htmlFor="iv-details">Details (size, colour, brand)</label><input id="iv-details" name="details" className="input" maxLength={300} defaultValue={row?.details ?? ""} /></div>
      <div className="row" style={{ gap: 12, alignItems: "flex-end" }}>
        {!row && <div className="field" style={{ flex: 1 }}><label htmlFor="iv-qty">How many do you have now?</label><input id="iv-qty" name="quantity" className="input" inputMode="decimal" defaultValue="0" /></div>}
        <div className="field" style={{ flex: 1 }}><label htmlFor="iv-unit">Unit</label>
          <input id="iv-unit" name="unit" className="input" list="iv-units" required maxLength={20} defaultValue={row?.unit ?? units[0]} />
          <datalist id="iv-units">{Array.from(new Set([...units, ...UNIT_SUGGESTIONS])).map((u) => <option key={u} value={u} />)}</datalist>
        </div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="iv-low">Warn me at or below</label><input id="iv-low" name="low_at" className="input" inputMode="decimal" defaultValue={row?.lowAt ?? ""} placeholder="optional" /></div>
      </div>
      <div className="field"><label htmlFor="iv-loc">Where it is kept</label><input id="iv-loc" name="location" className="input" maxLength={120} defaultValue={row?.location ?? ""} placeholder="Drawer 3, shelf B…" /></div>
      <div className="row" style={{ gap: 12 }}>
        <div className="field" style={{ flex: 1 }}><label htmlFor="iv-sup">Supplier</label><input id="iv-sup" name="supplier" className="input" maxLength={120} defaultValue={row?.supplier ?? ""} /></div>
        <div className="field" style={{ flex: 1 }}><label htmlFor="iv-url">Link to reorder</label><input id="iv-url" name="product_url" className="input" maxLength={2000} defaultValue={row?.url ?? ""} placeholder="https://" /></div>
      </div>
      <div className="field"><label htmlFor="iv-notes">Notes</label><textarea id="iv-notes" name="notes" className="textarea" rows={2} maxLength={2000} defaultValue={row?.notes ?? ""} /></div>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={onDone} disabled={pending}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : row ? "Save changes" : "Add item"}</button>
      </div>
    </form>
  );
}

const MODE_TEXT = { use: { title: "Use", label: "How much did you use?", go: "Subtract" }, add: { title: "Add stock", label: "How many did you add?", go: "Add" }, count: { title: "Correct the count", label: "How many are there now?", go: "Set count" } } as const;

function AdjustForm({ row, mode, onDone }: { row: InvRow; mode: "use" | "add" | "count"; onDone: () => void }) {
  const { pending, error, run } = useRun();
  const t = MODE_TEXT[mode];
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(() => adjustStock(row.key, mode, String(f.get("amount") ?? ""), String(f.get("note") ?? "")), onDone);
  }
  return (
    <form onSubmit={submit} className="stack">
      <p className="hint">{row.name}: {withUnit(row.quantity, row.unit)} on hand now.</p>
      <div className="field"><label htmlFor="ad-amount">{t.label} ({row.unit})</label><input id="ad-amount" name="amount" className="input" inputMode="decimal" required autoFocus style={{ fontSize: 20 }} /></div>
      <div className="field"><label htmlFor="ad-note">Note (optional)</label><input id="ad-note" name="note" className="input" maxLength={500} placeholder={mode === "use" ? "What was it for?" : ""} /></div>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={onDone} disabled={pending}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : t.go}</button>
      </div>
    </form>
  );
}

function History({ row }: { row: InvRow }) {
  const [moves, setMoves] = useState<InvMove[] | null>(null);
  useEffect(() => { let live = true; void getHistory(row.key).then((m) => { if (live) setMoves(m); }).catch(() => { if (live) setMoves([]); }); return () => { live = false; }; }, [row.key, row.quantity]);
  if (moves === null) return <p className="hint" role="status">Loading…</p>;
  if (moves.length === 0) return <p className="hint">No changes recorded yet.</p>;
  return (
    <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label={`History of ${row.name}`}>
      {moves.map((m) => (
        <li key={m.id} className="row" style={{ justifyContent: "space-between", gap: 12, fontSize: 14 }}>
          <span><b>{m.delta > 0 ? "+" : "−"}{fmtQty(Math.abs(m.delta))} {row.unit}</b> · {REASON_LABEL[m.reason] ?? m.reason}{m.project ? ` · ${m.project}` : ""}{m.step ? ` · ${m.step}` : ""}{m.note ? ` · ${m.note}` : ""}</span>
          <span className="hint">{when(m.at)} · now {fmtQty(m.after)}</span>
        </li>
      ))}
    </ul>
  );
}

export default function InventoryView({ rows, optimizerProject }: { rows: InvRow[]; optimizerProject: string | null }) {
  const [cat, setCat] = useState<string>("all");
  const [q, setQ] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [form, setForm] = useState<{ row: InvRow | null } | null>(null);
  const [adj, setAdj] = useState<{ row: InvRow; mode: "use" | "add" | "count" } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const act = useRun();

  const live = useMemo(() => rows.filter((r) => !r.archived), [rows]);
  const counts = useMemo(() => {
    const m = new Map<string, { n: number; low: number }>();
    for (const r of live) { const e = m.get(r.category) ?? { n: 0, low: 0 }; e.n++; if (isLow(r)) e.low++; m.set(r.category, e); }
    return m;
  }, [live]);
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => (showArchived ? r.archived : !r.archived) && (cat === "all" || r.category === cat) && (!lowOnly || isLow(r)) && (!needle || `${r.name} ${r.details ?? ""} ${r.location ?? ""} ${r.supplier ?? ""}`.toLowerCase().includes(needle)));
  const lowTotal = live.filter(isLow).length;

  return (
    <div className="stack">
      <div className="bl-head">
        <div><h1>Inventory</h1><p className="hint">Everything in the shop, by category. Use it here, or list it on a build step and it comes off when you finish the step. Lengths are shown in mm and in.</p></div>
        <button type="button" className="btn btn-primary" onClick={() => setForm({ row: null })}><Icon name="plus" size={18} />Add item</button>
      </div>

      <section className="bl-groups inv-tiles" aria-label="Categories">
        <button type="button" className={`bl-tile${cat === "all" ? " on" : ""}`} aria-pressed={cat === "all"} onClick={() => setCat("all")}>
          <span className="bl-badge" style={{ background: "#dff3e9" }}><Icon name="tiles" /></span>
          <span className="bl-tile-name">All</span><small>{live.length} item{live.length === 1 ? "" : "s"}{lowTotal ? ` · ${lowTotal} low` : ""}</small>
        </button>
        {CATEGORIES.map((c) => {
          const e = counts.get(c.key);
          return (
            <button key={c.key} type="button" className={`bl-tile${cat === c.key ? " on" : ""}`} aria-pressed={cat === c.key} onClick={() => setCat(c.key)}>
              <span className="bl-badge" style={{ background: c.tint }}><Icon name={c.icon} /></span>
              <span className="bl-tile-name">{c.label}</span><small>{e?.n ?? 0} item{(e?.n ?? 0) === 1 ? "" : "s"}{e?.low ? ` · ${e.low} low` : ""}</small>
            </button>
          );
        })}
      </section>

      <div className="row" style={{ gap: 14, flexWrap: "wrap" }}>
        <div className="field" style={{ flex: 1, minWidth: 220 }}><label htmlFor="inv-q" className="sr-only">Search inventory</label><input id="inv-q" className="input" type="search" placeholder="Search name, size, location, supplier" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />Low or out only</label>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />Show archived</label>
      </div>

      {(cat === "all" || cat === "wood") && !showArchived && (
        <p className="hint">Wood & sheet goods is read from the stock in your cut optimizer (only wood marked as owned). {optimizerProject ? <Link href={`/projects/${optimizerProject}/design/optimizer`}>Add or edit wood there</Link> : "Add or edit wood in a project's cut optimizer."}. Using wood here lowers the same count.</p>
      )}
      <ErrorLine error={act.error} />

      {shown.length === 0 ? (
        <p className="empty-inline">{rows.length === 0 ? "Nothing here yet. Choose Add item to start your inventory." : "No items match."}</p>
      ) : (
        <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label="Inventory items">
          {shown.map((r) => {
            const low = isLow(r);
            const c = categoryOf(r.category);
            return (
              <li key={r.key} className="card stack" style={{ gap: 8 }} data-testid="inv-row">
                <div className="row" style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                  <div style={{ display: "flex", gap: 12, alignItems: "center", minWidth: 0, flex: 1 }}>
                    <span className="bl-badge" style={{ background: c.tint }} aria-hidden="true"><Icon name={c.icon} /></span>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ overflowWrap: "anywhere" }}>{r.name}</strong>
                      <div className="hint">{c.label}{r.details ? ` · ${r.details}` : ""}{r.location ? ` · ${r.location}` : ""}{r.supplier ? ` · ${r.supplier}` : ""}</div>
                    </div>
                  </div>
                  <div className="row" style={{ gap: 8, alignItems: "center" }}>
                    <span style={{ fontSize: 22, fontWeight: 800 }} aria-label={`${fmtQty(r.quantity)} ${r.unit} on hand`}>{fmtQty(r.quantity)} <span style={{ fontSize: 14, fontWeight: 650 }}>{r.unit}</span></span>
                    {low && <span className="bl-flag">{(r.quantity ?? 0) <= 0 ? "Out" : "Low"}</span>}
                  </div>
                </div>
                {!r.archived && (
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => setAdj({ row: r, mode: "use" })}>Use</button>
                    {r.source === "item" && <button type="button" className="btn btn-sm" onClick={() => setAdj({ row: r, mode: "add" })}>Add stock</button>}
                    <button type="button" className="btn btn-sm" onClick={() => setAdj({ row: r, mode: "count" })}>Correct count</button>
                    <button type="button" className="btn btn-sm btn-ghost" aria-expanded={open === r.key} onClick={() => setOpen(open === r.key ? null : r.key)}>{open === r.key ? "Hide history" : "History"}</button>
                    {r.source === "item" && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setForm({ row: r })}>Edit</button>}
                    {r.source === "item" && <button type="button" className="btn btn-sm btn-ghost" disabled={act.pending} onClick={() => act.run(() => setItemArchived(r.id, true))}>Archive</button>}
                    {r.url && <a className="btn btn-sm btn-ghost" href={r.url} target="_blank" rel="noreferrer noopener">Reorder link</a>}
                  </div>
                )}
                {r.archived && (
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="btn btn-sm" disabled={act.pending} onClick={() => act.run(() => setItemArchived(r.id, false))}>Restore</button>
                    <ConfirmDelete label="Delete" what={r.name} pending={act.pending} onConfirm={() => act.run(() => deleteItem(r.id))} />
                  </div>
                )}
                {r.notes && <p className="hint prewrap" style={{ margin: 0 }}>{r.notes}</p>}
                {open === r.key && <History row={r} />}
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={form !== null} onClose={() => setForm(null)} title={form?.row ? "Edit item" : "Add item"} wide>
        {form && <ItemForm key={form.row?.key ?? "new"} row={form.row} defaultCategory={cat !== "all" && cat !== "wood" ? cat : "hardware"} onDone={() => setForm(null)} />}
      </Modal>
      <Modal open={adj !== null} onClose={() => setAdj(null)} title={adj ? `${MODE_TEXT[adj.mode].title}: ${adj.row.name}` : ""}>
        {adj && <AdjustForm key={adj.row.key + adj.mode} row={adj.row} mode={adj.mode} onDone={() => setAdj(null)} />}
      </Modal>
    </div>
  );
}
