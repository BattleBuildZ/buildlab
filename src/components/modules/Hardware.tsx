"use client";

import Link from "next/link";
import { useState } from "react";
import { deletePart, savePart, setAllocation, setPartArchived, setPartOwned, setPartStatus } from "@/app/(app)/projects/[id]/modules/actions";
import { budget, money, moduleLines, packsToBuy, partLine, type PartCalc } from "@/lib/modules/budget";
import { COMPAT_BADGE, COMPAT_LABEL, COMPAT_STATUSES, PART_STATUSES, PART_STATUS_LABEL, SHARING, SHARING_LABEL, SPEC_STATUSES, type CompatStatus, type PartStatus, type Sharing, type SpecStatus } from "@/lib/modules/types";
import Modal from "../Modal";
import { ConfirmDelete, ErrorLine, useRun } from "../project/ui";

export type ModuleRef = { id: string; key: string; name: string };
export type PartView = {
  id: string; name: string; imageUrl: string | null; manufacturer: string | null; model: string | null; productUrl: string | null; datasheetUrl: string | null; sharing: Sharing;
  qtyOwned: number; unitPrice: number | null; supplyVolts: number | null; logicVolts: number | null; currentA: number | null; peakA: number | null; specStatus: SpecStatus;
  specSource: string | null; compat: CompatStatus; compatNote: string | null; status: PartStatus; hold: boolean; notes: string | null; allocations: { moduleId: string; qty: number }[];
  packSize: number | null; measuredFit: string | null; archived: boolean; archiveReason: string | null; inventoryComponentId?: string | null;
};
export const calc = (p: PartView): PartCalc => ({ id: p.id, sharing: p.sharing, unitPrice: p.unitPrice, owned: p.qtyOwned, allocations: p.allocations, archived: p.archived, hold: p.hold, packSize: p.packSize });
const q = (n: number) => String(Number(n.toFixed(2)));

export function PartForm({ projectId, part, modules, defaultModule, onDone }: { projectId: string; part?: PartView; modules: ModuleRef[]; defaultModule?: string; onDone: () => void }) {
  const { pending, error, run } = useRun();
  const have = new Map((part?.allocations ?? []).map((a) => [a.moduleId, a.qty]));
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const input = {
        name: f.get("name"), imageUrl: f.get("imageUrl") ?? "", manufacturer: f.get("manufacturer") ?? "", model: f.get("model") ?? "", productUrl: f.get("productUrl") ?? "", datasheetUrl: f.get("datasheetUrl") ?? "",
        sharing: f.get("sharing"), qtyOwned: f.get("qtyOwned") ?? "0", unitPrice: f.get("unitPrice") ?? "", supplyVolts: f.get("supplyVolts") ?? "", logicVolts: f.get("logicVolts") ?? "", currentA: f.get("currentA") ?? "", peakA: f.get("peakA") ?? "",
        specStatus: f.get("specStatus"), specSource: f.get("specSource") ?? "", compat: f.get("compat"), compatNote: f.get("compatNote") ?? "", status: f.get("status"), holdPurchase: f.get("hold") === "on", notes: f.get("notes") ?? "", packSize: f.get("packSize") ?? "", measuredFit: f.get("measuredFit") ?? "",
      };
      const wanted = modules.map((m) => ({ id: m.id, qty: Number(f.get(`qty-${m.id}`) || 0) }));
      run(async () => {
        if (wanted.some((w) => !Number.isFinite(w.qty) || w.qty < 0)) return { ok: false as const, error: "Quantities must be numbers, 0 or more." };
        const saved = await savePart(projectId, part?.id ?? null, input);
        if (!saved.ok) return saved;
        const id = saved.data!.id;
        for (const w of wanted) if ((have.get(w.id) ?? 0) !== w.qty) { const r = await setAllocation(projectId, id, w.id, w.qty); if (!r.ok) return r; }
        return { ok: true as const };
      }, onDone);
    }}>
      <div className="field"><label htmlFor="pt-name">Component name</label><input id="pt-name" name="name" className="input" required maxLength={200} defaultValue={part?.name} autoFocus /></div>
      <div className="two">
        <div className="field"><label htmlFor="pt-mf">Manufacturer</label><input id="pt-mf" name="manufacturer" className="input" maxLength={120} defaultValue={part?.manufacturer ?? ""} /></div>
        <div className="field"><label htmlFor="pt-model">Model</label><input id="pt-model" name="model" className="input" maxLength={160} defaultValue={part?.model ?? ""} /></div>
      </div>
      <div className="field"><label htmlFor="pt-url">Purchase link</label><input id="pt-url" name="productUrl" className="input" type="url" maxLength={500} defaultValue={part?.productUrl ?? ""} placeholder="https://" /></div>
      <div className="two">
        <div className="field"><label htmlFor="pt-ds">Datasheet link</label><input id="pt-ds" name="datasheetUrl" className="input" type="url" maxLength={500} defaultValue={part?.datasheetUrl ?? ""} placeholder="https://" /></div>
        <div className="field"><label htmlFor="pt-img">Image link</label><input id="pt-img" name="imageUrl" className="input" type="url" maxLength={500} defaultValue={part?.imageUrl ?? ""} placeholder="https://" /></div>
      </div>
      <div className="three">
        <div className="field"><label htmlFor="pt-price">Unit price ($)</label><input id="pt-price" name="unitPrice" className="input" inputMode="decimal" defaultValue={part?.unitPrice ?? ""} /></div>
        <div className="field"><label htmlFor="pt-owned">Quantity owned</label><input id="pt-owned" name="qtyOwned" className="input" inputMode="decimal" defaultValue={part?.qtyOwned ?? 0} /></div>
        <div className="field"><label htmlFor="pt-status">Status</label><select id="pt-status" name="status" className="select" defaultValue={part?.status ?? "planned"}>{PART_STATUSES.map((s) => <option key={s} value={s}>{PART_STATUS_LABEL[s]}</option>)}</select></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="pt-pack">Pack size (units per pack)</label><input id="pt-pack" name="packSize" className="input" inputMode="decimal" defaultValue={part?.packSize ?? ""} placeholder="blank if sold singly" /></div>
        <div className="field"><label htmlFor="pt-fit">Measured fit</label><input id="pt-fit" name="measuredFit" className="input" maxLength={1000} defaultValue={part?.measuredFit ?? ""} placeholder="what you measured or checked against the real part" /></div>
      </div>
      <div className="four">
        <div className="field"><label htmlFor="pt-sv">Supply (V)</label><input id="pt-sv" name="supplyVolts" className="input" inputMode="decimal" defaultValue={part?.supplyVolts ?? ""} /></div>
        <div className="field"><label htmlFor="pt-lv">Logic (V)</label><input id="pt-lv" name="logicVolts" className="input" inputMode="decimal" defaultValue={part?.logicVolts ?? ""} /></div>
        <div className="field"><label htmlFor="pt-ca">Current (A)</label><input id="pt-ca" name="currentA" className="input" inputMode="decimal" defaultValue={part?.currentA ?? ""} /></div>
        <div className="field"><label htmlFor="pt-pa">Peak or stall (A)</label><input id="pt-pa" name="peakA" className="input" inputMode="decimal" defaultValue={part?.peakA ?? ""} /></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="pt-spec">Electrical specs are</label><select id="pt-spec" name="specStatus" className="select" defaultValue={part?.specStatus ?? "provisional"}>{SPEC_STATUSES.map((s) => <option key={s} value={s}>{s === "verified" ? "Verified (checked against a label or datasheet)" : "Provisional"}</option>)}</select></div>
        <div className="field"><label htmlFor="pt-src">Where the specs came from</label><input id="pt-src" name="specSource" className="input" maxLength={300} defaultValue={part?.specSource ?? ""} /></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="pt-compat">Compatibility</label><select id="pt-compat" name="compat" className="select" defaultValue={part?.compat ?? "unchecked"}>{COMPAT_STATUSES.map((s) => <option key={s} value={s}>{COMPAT_LABEL[s]}</option>)}</select></div>
        <div className="field"><label htmlFor="pt-cn">Compatibility note</label><input id="pt-cn" name="compatNote" className="input" maxLength={1000} defaultValue={part?.compatNote ?? ""} /></div>
      </div>
      <div className="field"><label htmlFor="pt-sharing">Counting</label><select id="pt-sharing" name="sharing" className="select" defaultValue={part?.sharing ?? "per_module"}>{SHARING.map((s) => <option key={s} value={s}>{SHARING_LABEL[s]}</option>)}</select></div>
      <fieldset className="stack" style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 12 }}>
        <legend>Quantity used in each module</legend>
        {modules.map((m) => <div className="row" key={m.id} style={{ justifyContent: "space-between" }}><label htmlFor={`qty-${m.id}`}>{m.name}</label><input id={`qty-${m.id}`} name={`qty-${m.id}`} className="input" style={{ width: 90 }} inputMode="decimal" defaultValue={have.get(m.id) ?? (m.id === defaultModule && !part ? 1 : "")} placeholder="0" /></div>)}
        <span className="hint">For a shared part the largest number is bought once. For a per-module part the numbers add up.</span>
      </fieldset>
      <label className="inline-check"><input type="checkbox" name="hold" defaultChecked={part?.hold} /> On hold: do not order yet</label>
      <div className="field"><label htmlFor="pt-notes">Notes</label><textarea id="pt-notes" name="notes" className="textarea" rows={3} maxLength={2000} defaultValue={part?.notes ?? ""} /></div>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={onDone}>Cancel</button><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : part ? "Save changes" : "Add component"}</button></div>
    </form>
  );
}

function StatusSelect({ projectId, part }: { projectId: string; part: PartView }) {
  const { pending, error, run } = useRun();
  return (
    <span>
      <select className="select" aria-label={`Status of ${part.name}`} value={part.status} disabled={pending} onChange={(e) => run(() => setPartStatus(projectId, part.id, e.target.value))}>{PART_STATUSES.map((s) => <option key={s} value={s}>{PART_STATUS_LABEL[s]}</option>)}</select>
      <ErrorLine error={error} />
    </span>
  );
}

function OwnedInput({ projectId, part }: { projectId: string; part: PartView }) {
  const { pending, error, run } = useRun();
  const [v, setV] = useState(String(part.qtyOwned));
  return (
    <span>
      <input className="input" style={{ width: 80 }} inputMode="decimal" aria-label={`Quantity owned of ${part.name}`} value={v} disabled={pending} onChange={(e) => setV(e.target.value)} onBlur={() => { const n = Number(v); if (v.trim() !== "" && n !== part.qtyOwned) run(() => setPartOwned(projectId, part.id, n)); }} />
      <ErrorLine error={error} />
    </span>
  );
}

function PartCard({ projectId, part, modules }: { projectId: string; part: PartView; modules: ModuleRef[] }) {
  const [editing, setEditing] = useState(false);
  const del = useRun();
  const l = partLine(calc(part));
  const name = (id: string) => modules.find((m) => m.id === id);
  return (
    <article className="card section" aria-labelledby={`pn-${part.id}`}>
      <div className="section-head">
        <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", gap: 12 }}>
          {part.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={part.imageUrl} alt="" width={56} height={56} style={{ objectFit: "cover", borderRadius: 8 }} />
          ) : null}
          <div>
            <h3 id={`pn-${part.id}`} style={{ margin: 0 }}>{part.productUrl ? <a href={part.productUrl} target="_blank" rel="noopener noreferrer">{part.name}</a> : part.name}</h3>
            <p className="hint">{[part.manufacturer, part.model].filter(Boolean).join(" · ") || "Maker and model not set"}</p>
            <div className="row">
              <span className={`badge ${part.specStatus === "verified" ? "badge-ok" : "badge-warn"}`}>{part.specStatus === "verified" ? "Specs verified" : "Specs provisional"}</span>
              <span className={`badge ${COMPAT_BADGE[part.compat]}`}>{COMPAT_LABEL[part.compat]}</span>
              {part.sharing === "shared" ? <span className="badge badge-type">Shared, counted once</span> : null}
              {part.hold ? <span className="badge badge-bad">On hold: do not order</span> : null}
            </div>
          </div>
        </div>
        <div className="row no-print"><StatusSelect projectId={projectId} part={part} /><button type="button" className="btn btn-sm" onClick={() => setEditing(true)} aria-label={`Edit ${part.name}`}>Edit</button></div>
      </div>
      <dl className="def-list">
        <div><dt>Needed</dt><dd><b>{q(l.required)}</b></dd></div>
        <div><dt>Owned</dt><dd><OwnedInput projectId={projectId} part={part} /></dd></div>
        <div><dt>To buy</dt><dd><b>{q(l.toBuy)}</b>{packsToBuy({ packSize: part.packSize, toBuy: l.toBuy }) !== null ? <span className="hint block">{packsToBuy({ packSize: part.packSize, toBuy: l.toBuy })} pack{packsToBuy({ packSize: part.packSize, toBuy: l.toBuy }) === 1 ? "" : "s"} of {q(part.packSize ?? 0)}</span> : null}</dd></div>
        <div><dt>Unit price</dt><dd>{money(part.unitPrice)}</dd></div>
        <div><dt>Total cost</dt><dd>{money(l.lineCost)}</dd></div>
        <div><dt>Voltage</dt><dd>{[part.supplyVolts !== null ? `supply ${part.supplyVolts} V` : null, part.logicVolts !== null ? `logic ${part.logicVolts} V` : null].filter(Boolean).join(", ") || "not set"}</dd></div>
        <div><dt>Current</dt><dd>{[part.currentA !== null ? `${part.currentA} A` : null, part.peakA !== null ? `peak ${part.peakA} A` : null].filter(Boolean).join(", ") || "not set"}</dd></div>
        <div><dt>Used in</dt><dd>{part.allocations.length ? part.allocations.map((a) => { const m = name(a.moduleId); return m ? <Link key={a.moduleId} className="chip" href={`/projects/${projectId}/modules/${m.key}`}>{m.name} × {q(a.qty)}</Link> : null; }) : <span className="hint">no module yet</span>}</dd></div>
      </dl>
      {part.compatNote ? <p className="hint prewrap">{part.compatNote}</p> : null}
      {part.notes ? <p className="hint prewrap">{part.notes}</p> : null}
      {part.measuredFit ? <p className="hint prewrap">Measured fit: {part.measuredFit}</p> : null}
      <p className="hint">{part.datasheetUrl ? <><a href={part.datasheetUrl} target="_blank" rel="noopener noreferrer">Datasheet</a> · </> : null}{part.specSource ? `Source: ${part.specSource}` : ""}</p>
      <Modal open={editing} onClose={() => setEditing(false)} title={`Edit ${part.name}`} wide>
        <PartForm projectId={projectId} part={part} modules={modules} onDone={() => setEditing(false)} />
        <hr />
        <ConfirmDelete label="Delete component" what={part.name.slice(0, 40)} pending={del.pending} onConfirm={() => del.run(() => deletePart(projectId, part.id), () => setEditing(false))} />
        <ErrorLine error={del.error} />
      </Modal>
    </article>
  );
}

export function ArchivedRow({ projectId, part }: { projectId: string; part: PartView }) {
  const { pending, error, run } = useRun();
  return (
    <li className="check-row">
      <div className="check-main"><span><b>{part.name}</b><span className="hint block">{[part.archiveReason, part.unitPrice !== null ? `price kept: ${money(part.unitPrice)}` : null, part.qtyOwned ? `${q(part.qtyOwned)} owned` : null, PART_STATUS_LABEL[part.status]].filter(Boolean).join(" · ")}</span></span></div>
      <span className="no-print"><button type="button" className="btn btn-sm" disabled={pending} onClick={() => run(() => setPartArchived(projectId, part.id, false))}>Restore</button><ErrorLine error={error} /></span>
    </li>
  );
}

export function HardwareTracker({ projectId, parts: all, modules }: { projectId: string; parts: PartView[]; modules: ModuleRef[] }) {
  const [adding, setAdding] = useState(false);
  // Parts replaced by a newer plan stay in the project (with their prices and history) but out of every total.
  const parts = all.filter((p) => !p.archived);
  const archived = all.filter((p) => p.archived);
  const [mod, setMod] = useState("");
  const [status, setStatus] = useState("");
  const b = budget(parts.map(calc));
  const shown = parts.filter((p) => (!mod || p.allocations.some((a) => a.moduleId === mod)) && (!status || p.status === status));
  const counts = PART_STATUSES.map((s) => ({ s, n: parts.filter((p) => p.status === s).length }));
  return (
    <div className="stack">
      <div className="sum-grid">
        <div className="sum-tile"><span className="label">components</span><strong>{b.parts}</strong></div>
        <div className="sum-tile"><span className="label">{b.unpriced ? `${b.unpriced} have no price yet` : "every part has a price"}</span><strong>{b.unpriced ? `${b.parts - b.unpriced} priced` : "all priced"}</strong></div>
        <div className="sum-tile"><span className="label">total cost of what is priced</span><strong>{money(b.totalCost)}</strong></div>
        <div className="sum-tile"><span className="label">still to buy (after what you own{b.held ? `; ${b.held} on hold left out` : ""})</span><strong>{money(b.cashNeeded)}</strong></div>
        <div className="sum-tile"><span className="label">saved by counting shared parts once</span><strong>{money(b.savedBySharing)}</strong></div>
      </div>
      <p className="hint">{counts.map((c) => `${c.n} ${PART_STATUS_LABEL[c.s].toLowerCase()}`).join(" · ")}. Costs leave out parts without a price, so they are a floor, not an estimate.</p>
      <div className="filters no-print">
        <label>Module <select className="select" value={mod} onChange={(e) => setMod(e.target.value)}><option value="">All modules</option>{modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Status <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{PART_STATUSES.map((s) => <option key={s} value={s}>{PART_STATUS_LABEL[s]}</option>)}</select></label>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add component</button>
      </div>
      {shown.length === 0 ? <p className="empty-inline">{parts.length ? "Nothing matches those filters." : "No components yet."}</p> : shown.map((p) => <PartCard key={p.id} projectId={projectId} part={p} modules={modules} />)}
      {archived.length ? (
        <details className="card section">
          <summary><b>Superseded parts ({archived.length})</b> <span className="hint">kept with their prices, left out of every total</span></summary>
          <ul className="checklist" style={{ listStyle: "none", padding: 0, margin: 0 }}>{archived.map((p) => <ArchivedRow key={p.id} projectId={projectId} part={p} />)}</ul>
        </details>
      ) : null}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add component" wide><PartForm projectId={projectId} modules={modules} defaultModule={mod || undefined} onDone={() => setAdding(false)} /></Modal>
    </div>
  );
}

// What one module needs, and what of that is still to buy. Shared parts show this module's quantity but are never added to a total here.
export function ModuleHardware({ projectId, moduleId, parts, modules, holdNote }: { projectId: string; moduleId: string; parts: PartView[]; modules: ModuleRef[]; holdNote: boolean }) {
  const [adding, setAdding] = useState(false);
  const live = parts.filter((p) => !p.archived);
  const mine = live.filter((p) => p.allocations.some((a) => a.moduleId === moduleId));
  const lines = new Map(moduleLines(live.map(calc), moduleId).map((l) => [l.id, l]));
  const shopping = mine.filter((p) => partLine(calc(p)).toBuy > 0);
  const own = budget(mine.filter((p) => p.sharing === "per_module").map((p) => ({ ...calc(p), allocations: p.allocations.filter((a) => a.moduleId === moduleId) })));
  return (
    <div className="stack">
      {holdNote ? <div className="notice" role="status">This module is on hold. Do not order its parts yet; see the review list.</div> : null}
      <p className="hint">{mine.length} component{mine.length === 1 ? "" : "s"}, {shopping.length} still to buy. Parts only this module needs cost {money(own.totalCost)} here{own.unpriced ? ` (${own.unpriced} without a price are left out)` : ""}. Shared parts are counted once in the <Link href={`/projects/${projectId}/hardware`}>master list</Link>.</p>
      {mine.length === 0 ? <p className="empty-inline">No components yet.</p> : (
        <ul className="checklist" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {mine.map((p) => {
            const l = partLine(calc(p)), here = lines.get(p.id);
            return (
              <li key={p.id} className="check-row">
                <div className="check-main">
                  <span><b>{here ? q(here.qty) : "?"} ×</b> {p.productUrl ? <a href={p.productUrl} target="_blank" rel="noopener noreferrer">{p.name}</a> : p.name}
                    <span className="hint block">{[p.sharing === "shared" ? "shared, counted once" : null, p.hold ? "on hold" : null, l.toBuy > 0 ? `${q(l.toBuy)} still to buy` : "covered", p.compat === "conflict" || p.compat === "incompatible" ? COMPAT_LABEL[p.compat] : null, p.specStatus === "provisional" ? "specs provisional" : null].filter(Boolean).join(" · ")}</span></span>
                </div>
                <span className="row no-print"><StatusSelect projectId={projectId} part={p} /></span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="row"><button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add component</button><Link className="btn" href={`/projects/${projectId}/hardware`}>Open master hardware list</Link></div>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add component" wide><PartForm projectId={projectId} modules={modules} defaultModule={moduleId} onDone={() => setAdding(false)} /></Modal>
    </div>
  );
}
