"use client";

import { useState } from "react";
import { addHardware, deleteHardware, setHardwareReady, updateHardware } from "@/app/(app)/projects/[id]/actions";
import { deletePart, setPartStatus } from "@/app/(app)/projects/[id]/modules/actions";
import { findDuplicates, normName, type Dup, type HwLine, type PartLineIn } from "@/lib/hardware/unified";
import { partLine } from "@/lib/modules/budget";
import { PART_STATUS_LABEL } from "@/lib/modules/types";
import type { Hardware } from "@/lib/project-types";
import Modal from "../Modal";
import { ArchivedRow, PartForm, calc, type ModuleRef, type PartView } from "../modules/Hardware";
import { ConfirmDelete, ErrorLine, Meter, useRun } from "./ui";

const q = (v: number | string | null) => (v === null ? "" : String(parseFloat(String(v))));
const money = (v: number | string) => `$${Number(v).toFixed(2)}`;

function HardwareForm({ projectId, item, onDone }: { projectId: string; item?: Hardware; onDone: () => void }) {
  const { pending, error, run } = useRun();
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const input = {
      name: f.get("name"),
      quantity_required: f.get("req"),
      quantity_acquired: f.get("have"),
      notes: f.get("notes") ?? "",
      product_url: f.get("url") ?? "",
      unit_price: f.get("price") ?? "",
    };
    run(() => (item ? updateHardware(projectId, item.id, input) : addHardware(projectId, input)), onDone);
  }
  return (
    <form onSubmit={submit} className="stack">
      <div className="field">
        <label htmlFor="hw-name">Name and size</label>
        <input id="hw-name" name="name" className="input" required maxLength={160} defaultValue={item?.name} autoFocus
          placeholder="e.g. M6 × 25 mm (1 in) hex bolt" />
        <span className="hint">Put the size in both mm and in, the way you want to read it at the bench.</span>
      </div>
      <div className="two">
        <div className="field">
          <label htmlFor="hw-req">Quantity needed</label>
          <input id="hw-req" name="req" className="input" inputMode="decimal" defaultValue={q(item?.quantity_required ?? null)} />
        </div>
        <div className="field">
          <label htmlFor="hw-have">Quantity on hand</label>
          <input id="hw-have" name="have" className="input" inputMode="decimal" defaultValue={q(item?.quantity_acquired ?? null)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="hw-price">Price each (optional)</label>
        <input id="hw-price" name="price" className="input" inputMode="decimal" defaultValue={q(item?.unit_price ?? null)} placeholder="e.g. 0.45" />
        <span className="hint">Used for the project cost summary. Leave blank if you don&apos;t know it yet.</span>
      </div>
      <div className="field">
        <label htmlFor="hw-url">Link (optional)</label>
        <input id="hw-url" name="url" className="input" type="url" maxLength={2000} defaultValue={item?.product_url ?? ""} />
      </div>
      <div className="field">
        <label htmlFor="hw-notes">Notes (optional)</label>
        <textarea id="hw-notes" name="notes" className="textarea" maxLength={1000} defaultValue={item?.notes ?? ""} />
      </div>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : item ? "Save changes" : "Add hardware"}</button>
      </div>
    </form>
  );
}

function Row({ projectId, item, flag }: { projectId: string; item: Hardware; flag?: string }) {
  const toggle = useRun();
  const del = useRun();
  const [editing, setEditing] = useState(false);
  const need = item.quantity_required, have = item.quantity_acquired;
  const short = need !== null && have !== null && Number(have) < Number(need);
  return (
    <li className="check-row" data-done={item.is_ready} aria-busy={toggle.pending || del.pending}>
      <label className="check-main">
        <input
          type="checkbox"
          checked={item.is_ready}
          disabled={toggle.pending}
          onChange={(e) => toggle.run(() => setHardwareReady(projectId, item.id, e.target.checked))}
        />
        <span>
          <b>{item.name}</b>
          <span className="hint block">
            {need !== null && <>Need {q(need)}</>}
            {need !== null && have !== null && " · "}
            {have !== null && <>Have {q(have)}</>}
            {short && <> · <span className="warn-text">short by {parseFloat((Number(need) - Number(have)).toFixed(3))}</span></>}
            {item.unit_price !== null && item.unit_price !== undefined && <> · {money(item.unit_price)} each</>}
            {item.notes && <> · {item.notes}</>}
          </span>
          {flag ? <span className="hint block warn-text">{flag}</span> : null}
        </span>
      </label>
      <span className="row">
        {item.product_url && <a className="btn btn-ghost btn-sm" href={item.product_url} target="_blank" rel="noreferrer noopener">Link</a>}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} aria-label={`Edit ${item.name}`}>Edit</button>
        <ConfirmDelete label="Delete" what={item.name} pending={del.pending} onConfirm={() => del.run(() => deleteHardware(projectId, item.id))} />
      </span>
      <ErrorLine error={toggle.error ?? del.error} />
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit hardware">
        <HardwareForm projectId={projectId} item={item} onDone={() => setEditing(false)} />
      </Modal>
    </li>
  );
}

const READY_STATUS = ["received", "installed", "tested"];
const num = (n: number) => String(Number(n.toFixed(2)));

// A Smart Workbench part, shown in the same list as the project's hardware lines. Editing, status and delete write to the part's own record.
function PartRow({ projectId, part, modules }: { projectId: string; part: PartView; modules: ModuleRef[] }) {
  const toggle = useRun();
  const del = useRun();
  const [editing, setEditing] = useState(false);
  const line = partLine(calc(part));
  const ready = READY_STATUS.includes(part.status);
  const used = part.allocations.map((a) => ({ a, m: modules.find((m) => m.id === a.moduleId) })).filter((x) => x.m);
  return (
    <li className="check-row" data-done={ready} aria-busy={toggle.pending || del.pending}>
      <label className="check-main">
        <input type="checkbox" checked={ready} disabled={toggle.pending} onChange={(e) => toggle.run(() => setPartStatus(projectId, part.id, e.target.checked ? "received" : "ordered"))} />
        <span>
          <b>{part.name}</b>
          <span className="hint block">
            Need {num(line.required)} · Have {num(part.qtyOwned)}
            {line.toBuy > 0 && <> · <span className="warn-text">short by {num(line.toBuy)}</span></>}
            {part.unitPrice !== null && <> · ${part.unitPrice.toFixed(2)} each</>}
            {" · "}{PART_STATUS_LABEL[part.status]}{part.hold ? " · on hold, do not order yet" : ""}
            {part.notes && <> · {part.notes}</>}
          </span>
          {used.length > 0 && <span className="hint block">Used in: {used.map(({ a, m }) => `${m!.name} × ${num(a.qty)}`).join(", ")}{part.sharing === "shared" ? " (one shared part)" : ""}</span>}
        </span>
      </label>
      <span className="row">
        {part.productUrl && <a className="btn btn-ghost btn-sm" href={part.productUrl} target="_blank" rel="noreferrer noopener">Link</a>}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} aria-label={`Edit ${part.name}`}>Edit</button>
        <ConfirmDelete label="Delete" what={part.name} pending={del.pending} onConfirm={() => del.run(() => deletePart(projectId, part.id))} />
      </span>
      <ErrorLine error={toggle.error ?? del.error} />
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit hardware" wide>
        <PartForm projectId={projectId} part={part} modules={modules} onDone={() => setEditing(false)} />
      </Modal>
    </li>
  );
}

const toHw = (i: Hardware): HwLine => ({ id: i.id, name: i.name, required: i.quantity_required === null ? null : Number(i.quantity_required), acquired: i.quantity_acquired === null ? null : Number(i.quantity_acquired), unitPrice: i.unit_price === null || i.unit_price === undefined ? null : Number(i.unit_price), productUrl: i.product_url, componentId: i.component_id ?? null });
const dupText = (d: Dup, partName: string) => `Possible duplicate of “${partName}” (${d.why}). ${d.strong ? "Not counted in the project cost; the part is." : "Both are counted until you review them."}`;

// One hardware list. With no Smart Workbench parts this is exactly the project's Hardware & Fasteners list; with parts, both appear in
// the same list and each line is edited in the record it is stored in. A line that strongly matches a part is shown but counted once.
export default function HardwareSection({ projectId, items, parts = [], modules = [] }: { projectId: string; items: Hardware[]; parts?: PartView[]; modules?: ModuleRef[] }) {
  const [adding, setAdding] = useState(false);
  const live = parts.filter((p) => !p.archived);
  const archived = parts.filter((p) => p.archived);
  const partIn: PartLineIn[] = live.map((p) => ({ ...calc(p), name: p.name, productUrl: p.productUrl, inventoryComponentId: p.inventoryComponentId ?? null }));
  const dups = findDuplicates(items.map(toHw), partIn);
  const counted = items.filter((i) => !dups.get(i.id)?.strong);
  const entries = [
    ...items.map((i) => ({ kind: "hw" as const, id: i.id, name: i.name, item: i })),
    ...live.map((p) => ({ kind: "part" as const, id: p.id, name: p.name, part: p })),
  ];
  if (live.length) entries.sort((a, b) => normName(a.name).localeCompare(normName(b.name)));
  const total = counted.length + live.length;
  const ready = counted.filter((i) => i.is_ready).length + live.filter((p) => READY_STATUS.includes(p.status)).length;
  const flagged = items.filter((i) => dups.has(i.id)).length;
  return (
    <section id="hardware" className="card section" aria-labelledby="h-hardware">
      <div className="section-head">
        <div>
          <h2 id="h-hardware">Hardware &amp; Fasteners</h2>
          <p className="hint">Check each line off once it is in your hands — ready, not just listed.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add hardware</button>
      </div>
      {entries.length === 0 ? (
        <p className="empty-inline">No hardware yet. Add screws, nuts, brackets and anything else you need to buy or pull from stock.</p>
      ) : (
        <>
          <div className="row between">
            <span className="hint" aria-live="polite">{ready} of {total} ready</span>
          </div>
          <Meter done={ready} total={total} label="Hardware ready" />
          {flagged > 0 && <p className="hint">{flagged} line{flagged === 1 ? " looks" : "s look"} like the same item as another line. Nothing is merged or deleted; a close match is counted once in the project cost.</p>}
          <ul className="checklist">
            {entries.map((e) => e.kind === "hw"
              ? <Row key={e.id} projectId={projectId} item={e.item} flag={dups.has(e.id) ? dupText(dups.get(e.id)!, live.find((p) => p.id === dups.get(e.id)!.partId)?.name ?? "a part") : undefined} />
              : <PartRow key={e.id} projectId={projectId} part={e.part} modules={modules} />)}
          </ul>
        </>
      )}
      {archived.length > 0 && (
        <details>
          <summary><b>Superseded parts ({archived.length})</b> <span className="hint">kept with their prices, left out of every total</span></summary>
          <ul className="checklist" style={{ listStyle: "none", padding: 0, margin: 0 }}>{archived.map((p) => <ArchivedRow key={p.id} projectId={projectId} part={p} />)}</ul>
        </details>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add hardware">
        <HardwareForm projectId={projectId} onDone={() => setAdding(false)} />
      </Modal>
    </section>
  );
}
