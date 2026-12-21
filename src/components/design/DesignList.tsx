"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createDesign, deleteDesign, duplicateDesign } from "@/app/(app)/tools/designs/actions";
import Modal from "@/components/Modal";

export type DesignListItem = { id: string; name: string; project: string | null; projectId: string | null; updated: string };
const NET = "Could not reach the server. Nothing was changed. Check your connection and try again.";
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

// openBase / projectBase let the 2.0 Design tab reuse this list with its own addresses; the defaults are classic BuildLab.
export default function DesignList({ items, openBase = "/tools/designs", projectBase = "/projects" }: { items: DesignListItem[]; openBase?: string; projectBase?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState<DesignListItem | null>(null);

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string; data?: { id: string } }>, openNew = false) {
    setBusy(key); setError(null);
    try {
      const r = await fn();
      if (!r.ok) { setError(r.error ?? "That did not work."); return false; }
      if (openNew && r.data) router.push(`${openBase}/${r.data.id}`); else router.refresh();
      return true;
    } catch { setError(NET); return false; } finally { setBusy(null); }
  }

  return (
    <div className="stack">
      <form className="row" onSubmit={(e) => { e.preventDefault(); void run("new", () => createDesign(name), true); }} aria-label="New design">
        <label className="ws-sr" htmlFor="new-design-name">Name for the new design</label>
        <input id="new-design-name" className="input" style={{ maxWidth: 360 }} placeholder="Name (for example Cable clip)" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={busy !== null}>{busy === "new" ? "Creating…" : "New design"}</button>
      </form>
      {error ? <p className="error" role="alert">{error}</p> : null}

      {items.length === 0 ? (
        <div className="empty"><h2>No designs yet</h2><p>Name your first design above, then add a sketch, box, cylinder or sphere.</p></div>
      ) : (
        <ul className="dl-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {items.map((d) => (
            <li key={d.id} className="dl-row">
              <div style={{ minWidth: 0 }}>
                <Link className="dl-name" href={`${openBase}/${d.id}`}>{d.name}</Link>
                <div className="dl-meta">Edited {when(d.updated)}{d.project ? <> · attached to <Link href={`${projectBase}/${d.projectId}`}>{d.project}</Link></> : " · not attached to a project"}</div>
              </div>
              <div className="row">
                <Link className="btn btn-sm" href={`${openBase}/${d.id}`}>Open</Link>
                <button type="button" className="btn btn-sm" disabled={busy !== null} onClick={() => void run(`dup-${d.id}`, () => duplicateDesign(d.id))}>{busy === `dup-${d.id}` ? "Copying…" : "Copy"}</button>
                <button type="button" className="btn btn-sm btn-danger" disabled={busy !== null} onClick={() => setConfirm(d)}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal open={confirm !== null} onClose={() => setConfirm(null)} title="Delete this design?">
        {confirm ? (
          <div className="stack">
            <p>&ldquo;{confirm.name}&rdquo; will be deleted for good. Printed parts already sent to a project&apos;s Print Checklist, and their STL files, stay there.</p>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => setConfirm(null)}>Keep it</button>
              <button type="button" className="btn btn-danger-solid" disabled={busy !== null} onClick={async () => { const ok = await run(`del-${confirm.id}`, () => deleteDesign(confirm.id)); if (ok) setConfirm(null); }}>{busy ? "Deleting…" : "Delete design"}</button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
