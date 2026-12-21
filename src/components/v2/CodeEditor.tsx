"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { restoreCodeRevision, saveCodeRevision } from "@/app/(v2)/v2/actions";
import { ErrorLine, useRun } from "@/components/project/ui";
import { diffLines } from "@/lib/v2/diff";
import { describeLocator, parseLocator } from "@/lib/v2/guide";

export type RevRow = { revision: number; note: string | null; at: string };
export type Backlink = { stepId: string; stepTitle: string; locator: string; captured: number | null };

export default function CodeEditor({ projectId, resourceId, title, path, current, revisions, viewRev, viewBody, prevBody, body, from, loc, backlinks, canWrite }: {
  projectId: string; resourceId: string; title: string; path: string | null; current: number; revisions: RevRow[]; viewRev: number; viewBody: string; prevBody: string | null; body: string;
  from: { id: string; title: string } | null; loc: string | null; backlinks: Backlink[]; canWrite: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState(body);
  const [note, setNote] = useState("");
  const [conflict, setConflict] = useState(false);
  const save = useRun();
  const dirty = text !== body;
  const parsed = loc ? parseLocator(loc) : null;
  const hl = parsed?.lines ?? null;
  const viewing = viewRev !== current;
  const lines = viewBody.split("\n");
  const diff = useMemo(() => (prevBody === null ? null : diffLines(prevBody, viewBody)), [prevBody, viewBody]);
  const [mode, setMode] = useState<"view" | "diff">("view");
  const fileName = (path?.split("/").pop() || title).replace(/[^\w.\- ]+/g, "_");

  function download() {
    const url = URL.createObjectURL(new Blob([viewBody], { type: "text/plain" }));
    const a = document.createElement("a"); a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }
  const base = `/v2/projects/${projectId}/code/${resourceId}`;
  return (
    <div className="stack">
      <div className="v2-head">
        <div>
          {from && <div className="crumbs"><Link href={`/v2/projects/${projectId}/build?step=${from.id}`}>← Back to step “{from.title}”</Link></div>}
          <h1>{title}</h1>
          <p className="hint">{path ?? "No file name"} · version {current}{parsed?.lines ? ` · ${describeLocator(parsed)}` : ""}</p>
        </div>
        <div className="row"><button type="button" className="btn" onClick={download}>Download {fileName}</button></div>
      </div>
      <div className="notice" role="note">This is a plain text editor with saved versions. The full code editor (Monaco) and verify/upload through Arduino CLI are planned for Milestone 3, so nothing here is compiled or sent to a board.</div>

      <div className="v2-two" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,300px)" }}>
        <div className="stack">
          {viewing && <div className="notice" role="status">Showing version {viewRev}, not the latest. <Link href={base}>Back to latest</Link></div>}
          {!viewing && current === 0 && <div className="notice" role="note">This file is empty. Paste or type the code below, then save it as version 1.</div>}
          <div className="row">
            <button type="button" className={`btn btn-sm ${mode === "view" ? "btn-primary" : ""}`} onClick={() => setMode("view")}>Lines</button>
            <button type="button" className={`btn btn-sm ${mode === "diff" ? "btn-primary" : ""}`} onClick={() => setMode("diff")} disabled={prevBody === null}>Changes from version {viewRev - 1}</button>
          </div>
          {mode === "view" && viewBody && (
            <ol className="v2-lines" tabIndex={0} aria-label="Code with line numbers">
              {lines.map((l, i) => <li key={i} className={hl && i + 1 >= hl[0] && i + 1 <= hl[1] ? "hl" : ""}><span>{i + 1}</span>{l || " "}</li>)}
            </ol>
          )}
          {mode === "diff" && (diff ? (
            <ol className="v2-lines" tabIndex={0} aria-label="Changes">{diff.map((d, i) => <li key={i} className={d.type === "same" ? "" : d.type}><span>{d.type === "add" ? "+" : d.type === "del" ? "−" : " "}</span>{d.text || " "}</li>)}</ol>
          ) : <p className="hint">This file is too large to compare here.</p>)}

          {!viewing && (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); setConflict(false); save.run(async () => { const r = await saveCodeRevision(resourceId, text, current, note); if (!r.ok && r.conflict) setConflict(true); return r; }, () => { setNote(""); router.refresh(); }); }}>
              <div className="field"><label htmlFor="code-body">Edit</label>
                <textarea id="code-body" className="textarea v2-code" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} disabled={!canWrite} /></div>
              <div className="field"><label htmlFor="code-note">What changed (optional)</label><input id="code-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} disabled={!canWrite} /></div>
              <div className="row"><button className="btn btn-primary" disabled={!canWrite || save.pending || !dirty}>{save.pending ? "Saving…" : "Save as a new version"}</button>{dirty && <span className="v2-saved">Unsaved changes</span>}</div>
              <ErrorLine error={save.error} />
              {conflict && <div className="notice" role="alert">This file was changed somewhere else. Your text is still in the box. Reload to see the newer version, then re-apply your edit.</div>}
            </form>
          )}
        </div>
        <aside className="stack" aria-label="Versions and links">
          <h3>Versions</h3>
          {revisions.length === 0 ? <p className="hint">None yet.</p> : (
            <ul className="file-list">
              {revisions.map((r) => (
                <li key={r.revision} className="file-item" style={{ alignItems: "flex-start" }}>
                  <div><Link href={`${base}?rev=${r.revision}${from ? `&from=${from.id}` : ""}`}>Version {r.revision}</Link>{r.revision === current && <span className="badge badge-type" style={{ marginLeft: 6 }}>latest</span>}<div className="hint">{new Date(r.at).toLocaleString()}{r.note ? ` · ${r.note}` : ""}</div></div>
                  {r.revision !== current && <RestoreButton projectId={projectId} resourceId={resourceId} revision={r.revision} current={current} canWrite={canWrite} />}
                </li>
              ))}
            </ul>
          )}
          <h3>Used in</h3>
          {backlinks.length === 0 ? <p className="hint">Not linked to any step yet. Use “Code revision” when editing a step.</p> : (
            <ul className="file-list">{backlinks.map((b, i) => <li key={i} className="file-item"><div><Link href={`/v2/projects/${projectId}/build?step=${b.stepId}`}>{b.stepTitle}</Link><div className="hint">{b.locator ? describeLocator(parseLocator(b.locator)) : "whole file"}{b.captured !== null ? ` · uses version ${b.captured}${b.captured < current ? " (newer exists)" : ""}` : ""}</div></div></li>)}</ul>
          )}
        </aside>
      </div>
    </div>
  );
}

function RestoreButton({ projectId, resourceId, revision, current, canWrite }: { projectId: string; resourceId: string; revision: number; current: number; canWrite: boolean }) {
  const router = useRouter();
  const r = useRun();
  return <div className="stack"><button type="button" className="btn btn-sm" disabled={!canWrite || r.pending} onClick={() => r.run(() => restoreCodeRevision(resourceId, revision, current), () => router.push(`/v2/projects/${projectId}/code/${resourceId}`))}>Restore</button><ErrorLine error={r.error} /></div>;
}
