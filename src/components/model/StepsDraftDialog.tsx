"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Modal from "../Modal";
import { ErrorLine } from "../project/ui";
import { Status } from "@/components/workspace";
import { applyDraftSteps, previewDraftSteps, type StepDraftPreview } from "@/app/(app)/projects/[id]/model-actions";

type Pick = { title: string; instructions: string; on: boolean };

// "Create Draft Build Steps": shows what the project contains turned into steps. Nothing is added until you apply, you can
// untick or retitle any step first, and steps already added from an earlier draft are shown and skipped.
export default function StepsDraftDialog({ open, onClose, projectId }: { open: boolean; onClose: () => void; projectId: string }) {
  return <Modal open={open} onClose={onClose} title="Create Draft Build Steps" wide><StepsBody onClose={onClose} projectId={projectId} /></Modal>;
}

function StepsBody({ onClose, projectId }: { onClose: () => void; projectId: string }) {
  const router = useRouter();
  const [data, setData] = useState<StepDraftPreview | null>(null);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    previewDraftSteps(projectId).then((r) => {
      if (!live) return;
      if (!r.ok || !r.data) { setError(r.ok ? "Could not build the draft." : r.error); return; }
      setData(r.data);
      setPicks(Object.fromEntries(r.data.phases.flatMap((p) => p.steps.map((s) => [s.key, { title: s.title, instructions: s.instructions, on: !s.exists }]))));
    }).catch(() => { if (live) setError("Could not reach the server. Check your connection and try again."); });
    return () => { live = false; };
  }, [projectId]);
  const chosen = Object.entries(picks).filter(([, v]) => v.on);
  return (
      <div className="stack">
        <ErrorLine error={error} />
        {!data && !error ? <p>Reading what this project contains…</p> : null}
        {data && data.phases.length === 0 ? <p>There is nothing to draft yet. Add hardware, cut list rows or print parts first, then come back.</p> : null}
        {data && !done ? (
          <>
            {data.phases.length ? <p>Review the draft. Untick steps you do not want and change any title. Existing steps and ticks are not touched; new steps go after them. You can reorder and edit them afterwards in Build Steps.</p> : null}
            {data.phases.map((ph) => (
              <fieldset key={ph.key} className="ws-fieldset">
                <legend>{ph.name}{ph.exists ? " (phase already in the project)" : ""}</legend>
                {ph.steps.map((s) => {
                  const pk = picks[s.key];
                  if (!pk) return null;
                  return (
                    <div key={s.key} className="ws-draft-step">
                      <label className="check">
                        <input type="checkbox" checked={pk.on} disabled={s.exists} onChange={(e) => setPicks((x) => ({ ...x, [s.key]: { ...pk, on: e.target.checked } }))} />
                        <span className="ws-sr">Include this step</span>
                      </label>
                      <div className="stack" style={{ gap: 4, flex: 1 }}>
                        <input className="input" aria-label={`Title of step: ${s.title}`} value={pk.title} disabled={s.exists || !pk.on} maxLength={200} onChange={(e) => setPicks((x) => ({ ...x, [s.key]: { ...pk, title: e.target.value } }))} />
                        {s.exists ? <span className="hint"><Status kind="done" label="Already added from an earlier draft" /></span> : <pre className="ws-prewrap ws-draft-text">{pk.instructions}</pre>}
                      </div>
                    </div>
                  );
                })}
              </fieldset>
            ))}
            <p className="hint">Blanks like ________ are details this project does not say yet. Fill them in after adding.</p>
          </>
        ) : null}
        {done ? <p role="status"><Status kind="done" label={done} /></p> : null}
        <div className="row ws-dialog-actions">
          <button type="button" className="ws-btn" onClick={onClose}>{done ? "Close" : "Cancel"}</button>
          {!done ? (
            <button
              type="button"
              className="ws-btn ws-btn-primary"
              disabled={!data || busy || chosen.length === 0}
              onClick={async () => {
                setBusy(true); setError(null);
                let r: Awaited<ReturnType<typeof applyDraftSteps>>;
                try { r = await applyDraftSteps(projectId, chosen.map(([key, v]) => ({ key, title: v.title, instructions: v.instructions }))); } catch { setBusy(false); setError("Could not reach the server. Nothing was changed. Check your connection and try again."); return; }
                setBusy(false);
                if (!r.ok) { setError(r.error); return; }
                setDone(`${r.data!.added} step${r.data!.added === 1 ? "" : "s"} added${r.data!.skipped ? `, ${r.data!.skipped} already there` : ""}.`);
                router.refresh();
              }}
            >
              {busy ? "Adding…" : `Add ${chosen.length} step${chosen.length === 1 ? "" : "s"}`}
            </button>
          ) : null}
        </div>
      </div>
  );
}
