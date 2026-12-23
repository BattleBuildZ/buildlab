"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorLine, useRun } from "@/components/project/ui";
import { createBoard, linkBoard, unlinkBoard } from "@/lib/actions/boards";
import type { BoardRow } from "@/lib/boards";
import { BoardTile } from "./BoardsView";

// The boards linked to a project, on its Overview. Unlinking never deletes a board. Boards stay editable in every project state.
export default function ProjectBoards({ projectId, linked, others }: { projectId: string; linked: BoardRow[]; others: { id: string; name: string }[] }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  const [pick, setPick] = useState("");
  const [name, setName] = useState("");
  return (
    <section className="stack" aria-labelledby="pb-h">
      <h2 id="pb-h">Boards</h2>
      {linked.length === 0 ? <p className="empty-inline">No boards linked yet. Link one you already have or make a new one for this project.</p> : (
        <div className="bl-tiles">
          {linked.map((b) => (
            <div key={b.id} className="stack">
              <BoardTile b={b} />
              <button type="button" className="btn btn-sm" disabled={pending} aria-label={`Unlink ${b.name} from this project`} onClick={() => run(() => unlinkBoard(b.id, projectId), () => router.refresh())}>Unlink (keeps the board)</button>
            </div>
          ))}
        </div>
      )}
      <div className="bl-filters">
        {others.length > 0 && (
          <div className="field bl-grow"><label htmlFor="pb-pick">Link an existing board</label>
            <div className="row"><select id="pb-pick" className="select" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose a board…</option>{others.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              <button type="button" className="btn" disabled={!pick || pending} onClick={() => run(() => linkBoard(pick, projectId), () => { setPick(""); router.refresh(); })}>Link</button></div></div>
        )}
        <form className="field bl-grow" onSubmit={(e) => { e.preventDefault(); run(() => createBoard({ name, projectId }), (d) => { setName(""); if (d) router.push(`/boards/${d.id}`); }); }}>
          <label htmlFor="pb-new">New board for this project</label>
          <div className="row"><input id="pb-new" className="input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Board name" autoComplete="off" /><button className="btn" disabled={!name.trim() || pending}>Create</button></div>
        </form>
      </div>
      <ErrorLine error={error} />
    </section>
  );
}
