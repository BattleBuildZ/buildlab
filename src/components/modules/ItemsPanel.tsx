"use client";

import { useState } from "react";
import { deleteItem, saveItem, setItemDone, setTestResult } from "@/app/(app)/projects/[id]/modules/actions";
import { TEST_RESULTS, TEST_RESULT_BADGE, TEST_RESULT_LABEL, type ItemKind, type TestResult } from "@/lib/modules/types";
import Modal from "../Modal";
import { ConfirmDelete, ErrorLine, Meter, useRun } from "../project/ui";

export type ItemView = {
  id: string; title: string; detail: string | null; extra: string | null; url: string | null; done: boolean;
  // Test results (migration 0011). Before it a test is Pass when ticked and Pending otherwise.
  result?: TestResult; observed?: string | null; operator?: string | null; testedOn?: string | null; firmwareVersion?: string | null; evidenceUrl?: string | null; group?: string | null;
};

const COPY: Record<Exclude<ItemKind, never>, { add: string; title: string; detail?: string; extra?: string; url?: boolean; empty: string }> = {
  test: { add: "Add check", title: "What to check", detail: "Notes", extra: "Expected result", empty: "No checks yet. Add the first one." },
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

function ResultForm({ projectId, item, onDone }: { projectId: string; item: ItemView; onDone: () => void }) {
  const { pending, error, run } = useRun();
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => setTestResult(projectId, item.id, { result: f.get("result"), observed: f.get("observed") ?? "", operator: f.get("operator") ?? "", testedOn: f.get("testedOn") ?? "", firmwareVersion: f.get("firmwareVersion") ?? "", evidenceUrl: f.get("evidenceUrl") ?? "" }), onDone); }}>
      <p><b>{item.title}</b></p>
      {item.extra ? <p className="hint prewrap">Expected: {item.extra}</p> : null}
      <div className="field"><label htmlFor="tr-result">Result</label><select id="tr-result" name="result" className="select" defaultValue={item.result ?? (item.done ? "pass" : "pending")}>{TEST_RESULTS.map((r) => <option key={r} value={r}>{TEST_RESULT_LABEL[r]}</option>)}</select></div>
      <div className="field"><label htmlFor="tr-obs">What you observed</label><textarea id="tr-obs" name="observed" className="textarea" rows={3} maxLength={2000} defaultValue={item.observed ?? ""} /></div>
      <div className="two">
        <div className="field"><label htmlFor="tr-op">Operator</label><input id="tr-op" name="operator" className="input" maxLength={120} defaultValue={item.operator ?? ""} /></div>
        <div className="field"><label htmlFor="tr-date">Date</label><input id="tr-date" name="testedOn" className="input" type="date" defaultValue={item.testedOn ?? ""} /></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="tr-fw">Firmware version</label><input id="tr-fw" name="firmwareVersion" className="input" maxLength={80} defaultValue={item.firmwareVersion ?? ""} /></div>
        <div className="field"><label htmlFor="tr-ev">Evidence link (photo, video, log)</label><input id="tr-ev" name="evidenceUrl" className="input" type="url" maxLength={500} defaultValue={item.evidenceUrl ?? ""} placeholder="https://" /></div>
      </div>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={onDone}>Cancel</button><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save result"}</button></div>
    </form>
  );
}

function Row({ projectId, moduleId, kind, item }: { projectId: string; moduleId: string; kind: ItemKind; item: ItemView }) {
  const [editing, setEditing] = useState(false);
  const [recording, setRecording] = useState(false);
  const toggle = useRun();
  const del = useRun();
  const res: TestResult = item.result ?? (item.done ? "pass" : "pending");
  const actions = (
    <span className="row no-print">
      {kind === "test" ? <button type="button" className="btn btn-sm" onClick={() => setRecording(true)} aria-label={`Record result for ${item.title}`}>Record result</button> : null}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} aria-label={`Edit ${item.title}`}>Edit</button>
      <ConfirmDelete label="Delete" what={item.title.slice(0, 40)} pending={del.pending} onConfirm={() => del.run(() => deleteItem(projectId, item.id))} />
    </span>
  );
  return (
    <li className={kind === "test" ? "check-row" : "card section"} data-done={kind === "test" ? item.done : undefined} aria-busy={toggle.pending || del.pending}>
      {kind === "test" ? (
        <label className="check-main">
          <input type="checkbox" checked={item.done} disabled={toggle.pending} onChange={(e) => toggle.run(() => setItemDone(projectId, item.id, e.target.checked))} />
          <span>
            <b>{item.title}</b> <span className={`badge ${TEST_RESULT_BADGE[res]}`}>{TEST_RESULT_LABEL[res]}</span>
            {item.extra ? <span className="hint block prewrap">Expected: {item.extra}</span> : null}
            {item.detail ? <span className="hint block prewrap">{item.detail}</span> : null}
            {item.observed ? <span className="hint block prewrap">Observed: {item.observed}</span> : null}
            {item.operator || item.testedOn || item.firmwareVersion || item.evidenceUrl ? (
              <span className="hint block">{[item.operator ? `by ${item.operator}` : null, item.testedOn, item.firmwareVersion ? `firmware ${item.firmwareVersion}` : null].filter(Boolean).join(" · ")}{item.evidenceUrl ? <>{item.operator || item.testedOn || item.firmwareVersion ? " · " : ""}<a href={item.evidenceUrl} target="_blank" rel="noopener noreferrer">Evidence</a></> : null}</span>
            ) : null}
          </span>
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
      {kind === "test" ? <Modal open={recording} onClose={() => setRecording(false)} title="Record result"><ResultForm projectId={projectId} item={item} onDone={() => setRecording(false)} /></Modal> : null}
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit"><ItemForm projectId={projectId} moduleId={moduleId} kind={kind} item={item} onDone={() => setEditing(false)} /></Modal>
    </li>
  );
}

export default function ItemsPanel({ projectId, moduleId, kind, items, intro }: { projectId: string; moduleId: string; kind: ItemKind; items: ItemView[]; intro?: string }) {
  const [adding, setAdding] = useState(false);
  const c = COPY[kind];
  const doneN = items.filter((i) => i.done).length;
  const by = (r: TestResult) => items.filter((i) => (i.result ?? (i.done ? "pass" : "pending")) === r).length;
  const groups = [...new Set(items.map((i) => i.group ?? ""))];
  const list = (rows: ItemView[]) => <ul className={kind === "test" ? "checklist" : "stack"} style={{ listStyle: "none", padding: 0, margin: 0 }}>{rows.map((i) => <Row key={i.id} projectId={projectId} moduleId={moduleId} kind={kind} item={i} />)}</ul>;
  return (
    <div className="stack">
      {intro ? <p className="hint">{intro}</p> : null}
      {kind === "test" && items.length ? <div><Meter done={doneN} total={items.length} label="Checks passed" /><p className="hint">{doneN} of {items.length} passed · {by("pending")} pending · {by("fail")} failed · {by("blocked")} blocked</p></div> : null}
      {items.length === 0 ? <p className="empty-inline">{c.empty}</p> : kind === "test" && groups.some(Boolean) ? groups.map((g) => { const rows = items.filter((i) => (i.group ?? "") === g); return <div key={g || "other"} className="stack"><h3>{g || "Other checks"} <span className="hint">{rows.filter((r) => r.done).length} of {rows.length} passed</span></h3>{list(rows)}</div>; }) : list(items)}
      <div><button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>{c.add}</button></div>
      <Modal open={adding} onClose={() => setAdding(false)} title={c.add}><ItemForm projectId={projectId} moduleId={moduleId} kind={kind} onDone={() => setAdding(false)} /></Modal>
    </div>
  );
}
