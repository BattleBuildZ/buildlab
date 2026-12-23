"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Modal from "@/components/Modal";
import { ErrorLine, useRun } from "@/components/project/ui";
import { boardImpact, deleteBoard, duplicateBoard, setBoardArchived, updateBoard } from "@/lib/actions/boards";
import { affectedText } from "@/lib/boards";

type B = { id: string; name: string; description: string | null; archived: boolean };
type Mode = null | "rename" | "copy" | "delete";

// Rename, duplicate, archive and delete one board. Delete names every project the board is linked to before it asks.
export default function BoardActions({ board, afterDelete, size = "sm" }: { board: B; afterDelete?: string; size?: "sm" | "md" }) {
  const router = useRouter();
  const { pending, error, setError, run } = useRun();
  const [mode, setMode] = useState<Mode>(null);
  const [name, setName] = useState(board.name);
  const [desc, setDesc] = useState(board.description ?? "");
  const [impact, setImpact] = useState<{ projects: { id: string; name: string }[]; items: number } | null>(null);
  const close = () => { setMode(null); setError(null); setImpact(null); };
  const btn = `btn${size === "sm" ? " btn-sm" : ""}`;
  function openDelete() {
    setMode("delete"); setImpact(null);
    run(() => boardImpact(board.id), (d) => setImpact(d ?? null));
  }
  return (
    <div className="card-actions">
      <button type="button" className={btn} onClick={() => { setName(board.name); setDesc(board.description ?? ""); setMode("rename"); }}>Rename</button>
      <button type="button" className={btn} onClick={() => { setName(`${board.name} copy`); setMode("copy"); }}>Duplicate</button>
      <button type="button" className={btn} disabled={pending} onClick={() => run(() => setBoardArchived(board.id, !board.archived), () => router.refresh())}>{board.archived ? "Restore" : "Archive"}</button>
      <button type="button" className={`${btn} btn-danger`} onClick={openDelete}>Delete</button>
      {!mode && <ErrorLine error={error} />}

      <Modal open={mode === "rename"} onClose={close} title="Rename board">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => updateBoard(board.id, { name, description: desc }), () => { close(); router.refresh(); }); }}>
          <div className="field"><label htmlFor={`bn-${board.id}`}>Name</label><input id={`bn-${board.id}`} className="input" value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label htmlFor={`bd-${board.id}`}>Description (optional)</label><textarea id={`bd-${board.id}`} className="textarea" rows={3} value={desc} maxLength={2000} onChange={(e) => setDesc(e.target.value)} /></div>
          <ErrorLine error={error} />
          <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button></div>
        </form>
      </Modal>

      <Modal open={mode === "copy"} onClose={close} title="Duplicate board">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => duplicateBoard(board.id, name), (d) => { close(); if (d) router.push(`/boards/${d.id}`); }); }}>
          <p className="hint">Copies everything on the board. Pictures and files are not copied twice: both boards use the same stored files. The copy is not linked to any project.</p>
          <div className="field"><label htmlFor={`bc-${board.id}`}>Name of the copy</label><input id={`bc-${board.id}`} className="input" value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} /></div>
          <ErrorLine error={error} />
          <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn btn-primary" disabled={pending}>{pending ? "Copying…" : "Duplicate"}</button></div>
        </form>
      </Modal>

      <Modal open={mode === "delete"} onClose={close} title={`Delete “${board.name}”?`}>
        <div className="stack">
          {!impact && !error && <p className="hint" role="status">Checking which projects use this board…</p>}
          {impact && (
            <>
              <p>{impact.items === 0 ? "This board is empty." : `This deletes the board and its ${impact.items} item${impact.items === 1 ? "" : "s"}.`} {affectedText(impact.projects)}</p>
              {impact.projects.length > 0 && <ul>{impact.projects.map((p) => <li key={p.id}>{p.name}</li>)}</ul>}
              <p className="hint">This cannot be undone. To keep it but hide it, use Archive instead.</p>
            </>
          )}
          <ErrorLine error={error} />
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn" onClick={close}>Cancel</button>
            <button type="button" className="btn btn-danger-solid" disabled={pending || !impact} onClick={() => run(() => deleteBoard(board.id), () => { close(); if (afterDelete) router.push(afterDelete); else router.refresh(); })}>Yes, delete the board</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
