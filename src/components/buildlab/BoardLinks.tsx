"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorLine, useRun } from "@/components/project/ui";
import { createProjectFromBoard, linkBoard, unlinkBoard } from "@/lib/actions/boards";
import { MAX_ACTIVE, STAGE_LABEL, stageOf } from "@/lib/projects";
import type { BoardProject } from "@/lib/boards";

// On a board: which projects it is linked to, link another, or turn the board into a new project (the board is linked, not copied).
export default function BoardLinks({ boardId, linked, others, activeCount }: { boardId: string; linked: BoardProject[]; others: BoardProject[]; activeCount: number }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  const [pick, setPick] = useState("");
  const [np, setNp] = useState("");
  const [stage, setStage] = useState<"backlog" | "active">("backlog");
  const full = activeCount >= MAX_ACTIVE;
  return (
    <section className="bl-panel stack" aria-labelledby="bl-links">
      <h2 id="bl-links">Projects</h2>
      {linked.length === 0 ? <p className="hint">Not linked to a project. It works fine on its own.</p> : (
        <ul className="file-list">
          {linked.map((p) => (
            <li key={p.id} className="file-item">
              <div><strong>{p.name}</strong> <span className="hint">{stageOf(p.status) ? STAGE_LABEL[stageOf(p.status)!] : ""}</span></div>
              <div className="card-actions"><Link className="btn btn-sm" href={`/projects/${p.id}`}>Open project</Link><button type="button" className="btn btn-sm" disabled={pending} aria-label={`Unlink ${p.name}`} onClick={() => run(() => unlinkBoard(boardId, p.id), () => router.refresh())}>Unlink</button></div>
            </li>
          ))}
        </ul>
      )}
      {linked.length > 0 && <p className="hint">Unlinking only removes the link. The board and everything on it stay.</p>}
      {others.length > 0 && (
        <div className="row" style={{ alignItems: "flex-end", gap: 10 }}>
          <div className="field" style={{ flex: 1 }}><label htmlFor="bl-pick">Link to a project</label>
            <select id="bl-pick" className="select" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose a project…</option>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <button type="button" className="btn" disabled={!pick || pending} onClick={() => run(() => linkBoard(boardId, pick), () => { setPick(""); router.refresh(); })}>Link</button>
        </div>
      )}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => createProjectFromBoard(boardId, { name: np, stage: full ? "backlog" : stage }), (d) => { if (d) router.push(`/projects/${d.id}`); }); }}>
        <div className="field"><label htmlFor="bl-np">Create a project from this board</label><input id="bl-np" className="input" value={np} maxLength={120} onChange={(e) => setNp(e.target.value)} placeholder="New project name" autoComplete="off" /></div>
        <div className="chips">
          <label className="inline-check"><input type="radio" name="bl-stage" checked={stage === "backlog" || full} onChange={() => setStage("backlog")} /> Planning (locked)</label>
          <label className="inline-check"><input type="radio" name="bl-stage" checked={stage === "active" && !full} disabled={full} onChange={() => setStage("active")} /> Active</label>
        </div>
        {full && <p className="hint">All {MAX_ACTIVE} active slots are taken, so the project is created in Planning.</p>}
        <p className="hint">The project links to this board. Nothing on the board is copied.</p>
        <div className="row"><button className="btn btn-primary" disabled={pending || !np.trim()}>{pending ? "Creating…" : "Create project"}</button></div>
      </form>
      <ErrorLine error={error} />
    </section>
  );
}
