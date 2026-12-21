"use client";

import Link from "next/link";
import { useState } from "react";
import { addReview, deleteReview, resolveReview } from "@/app/(app)/projects/[id]/modules/actions";
import { REVIEW_KINDS, REVIEW_KIND_BADGE, REVIEW_KIND_LABEL, type ReviewKind } from "@/lib/modules/types";
import Modal from "../Modal";
import { ConfirmDelete, ErrorLine, Meter, useRun } from "../project/ui";
import type { ModuleRef } from "./Hardware";

export type ReviewView = { id: string; moduleId: string | null; partName: string | null; kind: ReviewKind; subject: string; detail: string | null; source: string | null; resolved: boolean; resolution: string | null };

function ResolveForm({ projectId, item, onDone }: { projectId: string; item: ReviewView; onDone: () => void }) {
  const { pending, error, run } = useRun();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => resolveReview(projectId, item.id, true, String(new FormData(e.currentTarget).get("resolution") ?? "")), onDone); }}>
      <p><b>{item.subject}</b></p>
      <div className="field"><label htmlFor="rv-res">What was decided or found</label><textarea id="rv-res" name="resolution" className="textarea" rows={4} maxLength={2000} autoFocus /><span className="hint">Optional. Write any size in both mm and in.</span></div>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={onDone}>Cancel</button><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Mark resolved"}</button></div>
    </form>
  );
}

function Row({ projectId, item, modules, resolveOnly, moduleHref }: { projectId: string; item: ReviewView; modules: ModuleRef[]; resolveOnly?: boolean; moduleHref?: (key: string) => string }) {
  const [resolving, setResolving] = useState(false);
  const reopen = useRun();
  const del = useRun();
  const m = modules.find((x) => x.id === item.moduleId);
  return (
    <li className="check-row" data-done={item.resolved} aria-busy={reopen.pending || del.pending}>
      <label className="check-main">
        <input type="checkbox" checked={item.resolved} disabled={reopen.pending} onChange={(e) => (e.target.checked ? setResolving(true) : reopen.run(() => resolveReview(projectId, item.id, false)))} aria-label={`Resolved: ${item.subject}`} />
        <span>
          <b>{item.subject}</b>
          <span className="row" style={{ marginTop: 4 }}>
            <span className={`badge ${REVIEW_KIND_BADGE[item.kind]}`}>{REVIEW_KIND_LABEL[item.kind]}</span>
            {m ? ((moduleHref ?? (resolveOnly ? undefined : (k: string) => `/projects/${projectId}/modules/${k}`)) ? <Link className="chip" href={(moduleHref ?? ((k: string) => `/projects/${projectId}/modules/${k}`))(m.key)}>{m.name}</Link> : <span className="chip">{m.name}</span>) : <span className="chip">Whole project</span>}
            {item.partName ? <span className="chip">{item.partName}</span> : null}
          </span>
          {item.detail ? <span className="hint block prewrap">{item.detail}</span> : null}
          {item.source ? <span className="hint block">Source: {item.source}</span> : null}
          {item.resolved && item.resolution ? <span className="block prewrap"><span className="hint">Resolved: </span>{item.resolution}</span> : null}
        </span>
      </label>
      {resolveOnly ? null : <span className="row no-print"><ConfirmDelete label="Delete" what="this review item" pending={del.pending} onConfirm={() => del.run(() => deleteReview(projectId, item.id))} /></span>}
      <ErrorLine error={reopen.error ?? del.error} />
      <Modal open={resolving} onClose={() => setResolving(false)} title="Resolve review item"><ResolveForm projectId={projectId} item={item} onDone={() => setResolving(false)} /></Modal>
    </li>
  );
}

export function AddReview({ projectId, modules, moduleId }: { projectId: string; modules: ModuleRef[]; moduleId?: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useRun();
  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>Flag something for review</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Flag for review">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => addReview(projectId, { kind: f.get("kind"), subject: f.get("subject"), detail: f.get("detail"), source: f.get("source"), moduleId: f.get("module") ? String(f.get("module")) : null }), () => setOpen(false)); }}>
          <div className="field"><label htmlFor="ar-subject">What needs review</label><input id="ar-subject" name="subject" className="input" required maxLength={200} autoFocus /></div>
          <div className="two">
            <div className="field"><label htmlFor="ar-kind">Type</label><select id="ar-kind" name="kind" className="select" defaultValue="missing">{REVIEW_KINDS.map((k) => <option key={k} value={k}>{REVIEW_KIND_LABEL[k]}</option>)}</select></div>
            <div className="field"><label htmlFor="ar-mod">Module</label><select id="ar-mod" name="module" className="select" defaultValue={moduleId ?? ""}><option value="">Whole project</option>{modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
          </div>
          <div className="field"><label htmlFor="ar-detail">Details</label><textarea id="ar-detail" name="detail" className="textarea" rows={4} maxLength={2000} /></div>
          <div className="field"><label htmlFor="ar-src">Where it came from</label><input id="ar-src" name="source" className="input" maxLength={200} /></div>
          <ErrorLine error={error} />
          <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Add"}</button></div>
        </form>
      </Modal>
    </>
  );
}

// resolveOnly: tick items off or reopen them, with no adding or deleting (used where the list is only a reminder, as in 2.0 Build).
export function ReviewList({ projectId, items, modules, moduleId, resolveOnly, moduleHref }: { projectId: string; items: ReviewView[]; modules: ModuleRef[]; moduleId?: string; resolveOnly?: boolean; moduleHref?: (key: string) => string }) {
  const [kind, setKind] = useState("");
  const [mod, setMod] = useState(moduleId ?? "");
  const [showDone, setShowDone] = useState(false);
  const scoped = items.filter((i) => (!kind || i.kind === kind) && (!mod || i.moduleId === mod));
  const open = scoped.filter((i) => !i.resolved), closed = scoped.filter((i) => i.resolved);
  const all = items.filter((i) => !mod || i.moduleId === mod);
  return (
    <div className="stack">
      <div><Meter done={all.filter((i) => i.resolved).length} total={all.length} label="Review items resolved" /><p className="hint">{all.filter((i) => i.resolved).length} of {all.length} resolved</p></div>
      <div className="filters no-print">
        <label>Type <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option>{REVIEW_KINDS.map((k) => <option key={k} value={k}>{REVIEW_KIND_LABEL[k]}</option>)}</select></label>
        {moduleId ? null : <label>Module <select className="select" value={mod} onChange={(e) => setMod(e.target.value)}><option value="">All modules</option>{modules.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
        <label className="inline-check"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show resolved</label>
        {resolveOnly ? null : <AddReview projectId={projectId} modules={modules} moduleId={moduleId} />}
      </div>
      {open.length === 0 ? <p className="empty-inline">{items.length ? "Nothing open here." : "Nothing flagged yet."}</p> : <ul className="checklist">{open.map((i) => <Row key={i.id} projectId={projectId} item={i} modules={modules} resolveOnly={resolveOnly} moduleHref={moduleHref} />)}</ul>}
      {showDone && closed.length ? <><h3>Resolved</h3><ul className="checklist">{closed.map((i) => <Row key={i.id} projectId={projectId} item={i} modules={modules} resolveOnly={resolveOnly} moduleHref={moduleHref} />)}</ul></> : null}
    </div>
  );
}
