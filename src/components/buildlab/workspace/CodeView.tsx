"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { aiCodeFile, aiCodeFiles } from "@/lib/actions/ai";
import type { CodeFileData, CodeFileRow, PreviewData } from "@/lib/ai/ui-types";
import HunkList from "./HunkList";

const MAX_LINES = 3000;
type Draft = Extract<PreviewData, { kind: "code_change" }>;
const when = (iso: string) => { try { return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }); } catch { return ""; } };
const fileName = (t: string) => t.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 100) || "code.txt";

// The project's code files beside the chat: pick a file and a version, copy it, download it, or open the full editor.
// When the assistant proposes a change, the lines that would change are shown first. Reading here changes nothing.
export default function CodeView({ projectId, tick, draft }: { projectId: string; tick: number; draft: Draft | null }) {
  const [files, setFiles] = useState<CodeFileRow[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [data, setData] = useState<CodeFileData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    aiCodeFiles(projectId).then((r) => { if (!alive) return; if (r.ok) { setFiles(r.data ?? []); setErr(null); } else setErr(r.error); }).catch(() => { if (alive) setErr("Could not reach the server."); });
    return () => { alive = false; };
  }, [projectId, tick]);

  const selId = picked && files?.some((f) => f.id === picked) ? picked : (draft && files?.some((f) => f.id === draft.fileId) ? draft.fileId : (files?.[0]?.id ?? null));
  useEffect(() => {
    if (!selId) return;
    let alive = true;
    aiCodeFile(projectId, selId, version).then((r) => { if (!alive) return; if (r.ok && r.data) { setData(r.data); setErr(null); } else if (!r.ok) setErr(r.error); }).catch(() => { if (alive) setErr("Could not reach the server."); });
    return () => { alive = false; };
  }, [projectId, selId, version, tick]);

  const shown = data && data.id === selId ? data : null;
  const choose = (id: string) => { setPicked(id); setVersion(null); setData(null); };
  async function copy() {
    if (!shown) return;
    try { await navigator.clipboard.writeText(shown.body); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setErr("Copy was not allowed by the browser. Use Download instead."); }
  }
  function download() {
    if (!shown) return;
    const url = URL.createObjectURL(new Blob([shown.body], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = fileName(shown.title); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const noFiles = !!files && files.length === 0;
  if (noFiles && !draft) {
    return (
      <div className="aw-empty" data-testid="code-empty">
        <h2>No code files yet</h2>
        <p>Add your sketch as a code file in this project (the Files tab, or Code on the Overview page) and it will show up here. The assistant can then suggest changes to it.</p>
      </div>
    );
  }
  const lines = shown ? shown.body.split("\n") : [];
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();   // the empty piece after a final line end is not a line
  const old = shown && shown.revision !== shown.currentRevision;
  return (
    <div className="aw-code" data-testid="code-view">
      {err && <div className="ai-problem" role="alert">{err}</div>}
      {noFiles && <p className="hint" data-testid="code-nofiles">This project has no code files yet. Applying the new file below creates the first one.</p>}
      {!noFiles && <div className="aw-code-bar">
        <select aria-label="Code file" className="input" value={selId ?? ""} onChange={(e) => choose(e.target.value)}>
          {(files ?? []).map((f) => <option key={f.id} value={f.id}>{f.title}{f.isPreview ? " (screen preview)" : ""}</option>)}
        </select>
        <select aria-label="Version" className="input" value={shown?.revision ?? ""} onChange={(e) => setVersion(Number(e.target.value) === shown?.currentRevision ? null : Number(e.target.value))} disabled={!shown}>
          {(shown?.revisions ?? []).map((r) => <option key={r.revision} value={r.revision}>{r.revision === shown?.currentRevision ? `Current (version ${r.revision})` : `Version ${r.revision}`}{r.note ? ` · ${r.note.slice(0, 40)}` : ""} · {when(r.createdAt)}</option>)}
        </select>
        <button type="button" className="btn btn-sm" onClick={copy} disabled={!shown}>{copied ? "Copied" : "Copy"}</button>
        <button type="button" className="btn btn-sm" onClick={download} disabled={!shown}>Download</button>
        {shown && <Link className="btn btn-sm" href={`/projects/${projectId}/code/${shown.id}`}>Open in editor</Link>}
      </div>}
      {draft && (
        <section className="aw-code-draft" aria-label="Proposed change" data-testid="code-draft">
          {draft.isNew
            ? <p><strong>Proposed new file {draft.file}</strong>: {draft.added} lines. Nothing is created until you press Apply changes in the chat.</p>
            : <p><strong>Proposed change to {draft.file}</strong>: {draft.added} added, {draft.removed} removed. Nothing is changed until you press Apply changes in the chat.</p>}
          {draft.stale && <div className="ai-problem" role="status">{draft.problem ?? "The file changed after this was written."} It cannot be applied. Ask the assistant to write it again.</div>}
          {draft.tooBig ? <p className="hint">This file is too long to show line by line here. Apply it only if you trust the summary.</p> : <HunkList hunks={draft.hunks} />}
          {draft.isNew && draft.added > draft.shownLines && <p className="hint">Showing the first {draft.shownLines} of {draft.added} lines.</p>}
        </section>
      )}
      {old && <p className="hint" role="status">You are looking at version {shown.revision}, not the current version ({shown.currentRevision}). To make it current, use Open in editor and restore it.</p>}
      {noFiles ? null : shown ? (
        <pre className="aw-codebox" aria-label={`Text of ${shown.title}`} tabIndex={0}>
          {lines.slice(0, MAX_LINES).map((l, i) => <span className="aw-cl" key={i}><span className="aw-ln" aria-hidden="true">{i + 1}</span>{l || " "}</span>)}
          {lines.length > MAX_LINES && <span className="hint">Showing the first {MAX_LINES} lines of {lines.length}. Copy or Download gives you all of it.</span>}
        </pre>
      ) : !err && <p className="hint">Loading…</p>}
      <p className="hint aw-sp-note">Read only here. The assistant cannot compile, upload or run code. You do that yourself.</p>
    </div>
  );
}
