"use client";

import { useState } from "react";
import { deleteItem, saveItem, setItemDone } from "@/app/(app)/projects/[id]/modules/actions";
import type { ItemKind } from "@/lib/modules/types";
import Modal from "../Modal";
import { ConfirmDelete, ErrorLine, Meter, useRun } from "../project/ui";

export type ItemView = { id: string; title: string; detail: string | null; extra: string | null; url: string | null; done: boolean };

const COPY: Record<Exclude<ItemKind, never>, { add: string; title: string; detail?: string; extra?: string; url?: boolean; empty: string }> = {
  test: { add: "Add check", title: "What to check", detail: "Result or note", empty: "No checks yet. Add the first one." },
  troubleshooting: { add: "Add problem", title: "Symptom", detail: "Likely cause", extra: "What to check or do", empty: "No troubleshooting entries yet." },
  note: { add: "Add note", title: "Heading", detail: "Note", empty: "No notes yet." },
  revision: { add: "Add revision", title: "Revision (for example Rev B)", detail: "What changed", empty: "No revisions recorded yet." },
  reference: { add: "Add link", title: "Name", detail: "What it is for", url: true, empty: "No reference links yet. Upload files such as the PDF under Files on the project page." },
};

function ItemForm({ projectId, moduleId, kind, item, onDone }: { projectId: string; moduleId: string; kind: ItemKind; item?: ItemView; onDone: () => void }) {
  const c = COPY[kind];
  const { pending, error, run } = useRun();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => saveItem(projectId, moduleId, item?.id ?? null, { kind, title: f.get("title"), detail: f.get("detail") ?? "", extra: f.get("extra") ?? "", url: f.get("url") ?? "" }), onDone); }}>
      <div className="field"><label htmlFor="it-title">{c.title}</label><input id="it-title" name="title" className="input" required maxLength={300} defaultValue={item?.title} autoFocus /></div>
      {c.url ? <div className="field"><label htmlFor="it-url">Link</label><input id="it-url" name="url" className="input" type="url" maxLength={500} defaultValue={item?.url ?? ""} placeholder="https://" /></div> : null}
      {c.detail ? <div className="field"><label htmlFor="it-detail">{c.detail}</label><textarea id="it-detail" name="detail" className="textarea" rows={kind === "note" || kind === "revision" ? 6 : 3} maxLength={6000} defaultValue={item?.detail ?? ""} /></div> : null}
      {c.extra ? <div className="field"><label htmlFor="it-extra">{c.extra}</label><textarea id="it-extra" name="extra" className="textarea" rows={3} maxLength={6000} defaultValue={item?.extra ?? ""} /></div> : null}
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={onDone}>Cancel</button><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : item ? "Save changes" : c.add}</button></div>
    </form>
  );
}

function Row({ projectId, moduleId, kind, item }: { projectId: string; moduleId: string; kind: ItemKind; item: ItemView }) {
  const [editing, setEditing] = useState(false);
  const toggle = useRun();
  const del = useRun();
  const actions = (
    <span className="row no-print">
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} aria-label={`Edit ${item.title}`}>Edit</button>
      <ConfirmDelete label="Delete" what={item.title.slice(0, 40)} pending={del.pending} onConfirm={() => del.run(() => deleteItem(projectId, item.id))} />
    </span>
  );
  return (
    <li className={kind === "test" ? "check-row" : "card section"} data-done={kind === "test" ? item.done : undefined} aria-busy={toggle.pending || del.pending}>
      {kind === "test" ? (
        <label className="check-main">
          <input type="checkbox" checked={item.done} disabled={toggle.pending} onChange={(e) => toggle.run(() => setItemDone(projectId, item.id, e.target.checked))} />
          <span><b>{item.title}</b>{item.detail ? <span className="hint block prewrap">{item.detail}</span> : null}</span>
        </label>
      ) : (
        <div className="stack" style={{ gap: 4 }}>
          <b>{item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a> : item.title}</b>
          {kind === "troubleshooting" ? (
            <>
              {item.detail ? <span className="prewrap"><span className="hint">Likely cause: </span>{item.detail}</span> : null}
              {item.extra ? <span className="prewrap"><span className="hint">Check or do: </span>{item.extra}</span> : null}
            </>
          ) : item.detail ? <span className="prewrap hint">{item.detail}</span> : null}
        </div>
      )}
      {actions}
      <ErrorLine error={toggle.error ?? del.error} />
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit"><ItemForm projectId={projectId} moduleId={moduleId} kind={kind} item={item} onDone={() => setEditing(false)} /></Modal>
    </li>
  );
}

export default function ItemsPanel({ projectId, moduleId, kind, items, intro }: { projectId: string; moduleId: string; kind: ItemKind; items: ItemView[]; intro?: string }) {
  const [adding, setAdding] = useState(false);
  const c = COPY[kind];
  const doneN = items.filter((i) => i.done).length;
  return (
    <div className="stack">
      {intro ? <p className="hint">{intro}</p> : null}
      {kind === "test" && items.length ? <div><Meter done={doneN} total={items.length} label="Checks passed" /><p className="hint">{doneN} of {items.length} checked off</p></div> : null}
      {items.length === 0 ? <p className="empty-inline">{c.empty}</p> : <ul className={kind === "test" ? "checklist" : "stack"} style={{ listStyle: "none", padding: 0, margin: 0 }}>{items.map((i) => <Row key={i.id} projectId={projectId} moduleId={moduleId} kind={kind} item={i} />)}</ul>}
      <div><button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>{c.add}</button></div>
      <Modal open={adding} onClose={() => setAdding(false)} title={c.add}><ItemForm projectId={projectId} moduleId={moduleId} kind={kind} onDone={() => setAdding(false)} /></Modal>
    </div>
  );
}
