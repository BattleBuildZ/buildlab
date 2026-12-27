"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { ErrorLine, useRun } from "@/components/project/ui";
import { getSlotInfo, setProjectStage } from "@/lib/actions/project-stage";
import { MAX_ACTIVE, START_MESSAGE } from "@/lib/projects";
import { Icon } from "./icons";

type Info = { used: number; max: number; active: { id: string; name: string }[] } | { error: string };
const REOPEN_MESSAGE = `Reopening uses one of your ${MAX_ACTIVE} active build slots until you mark this project complete again.`;

// Starting (or reopening) a project is a commitment, so it is confirmed here. The slot count comes from the server when the dialog opens.
export default function StartProjectDialog({ open, mode, projectId, onClose }: { open: boolean; mode: "start" | "reopen"; projectId: string; onClose: () => void }) {
  const router = useRouter();
  const [info, setInfo] = useState<Info | null>(null);
  const { pending, error, run } = useRun();
  useEffect(() => {
    if (!open) return;
    let live = true;
    void getSlotInfo().then((r) => { if (live) setInfo(r.ok ? r.data! : { error: r.error }); });
    return () => { live = false; setInfo(null); };
  }, [open]);
  const full = !!info && !("error" in info) && info.used >= info.max;
  const go = () => run(() => setProjectStage({ projectId, action: mode }), () => { onClose(); router.refresh(); });
  return (
    <Modal open={open} onClose={onClose} title={mode === "start" ? "Start this project?" : "Reopen this project?"}>
      <div className="stack" data-testid="start-dialog">
        <p>{mode === "start" ? START_MESSAGE : REOPEN_MESSAGE}</p>
        {!info && <p className="hint" role="status">Checking your active slots…</p>}
        {info && "error" in info && <p className="error" role="alert">{info.error}</p>}
        {info && !("error" in info) && (
          <div data-testid="slot-count">
            <p><b>Active build slots: {info.used} of {info.max} in use</b></p>
            {info.active.length > 0 && (
              <ul className="hint" style={{ margin: "4px 0 0", paddingLeft: 18 }}>{info.active.map((a) => <li key={a.id}><Link href={`/projects/${a.id}`}>{a.name}</Link></li>)}</ul>
            )}
            {full && <p className="hint" role="status">All {info.max} slots are taken. Mark one of these projects completed to free a slot. You can keep planning here with the Assistant in the meantime.</p>}
          </div>
        )}
        <ErrorLine error={error} />
        <div className="card-actions">
          <button type="button" className="btn" onClick={onClose}>Continue Planning</button>
          <button type="button" className="btn btn-primary" disabled={pending || !info || "error" in info || full} onClick={go}><Icon name="play" size={16} />{pending ? "Saving…" : mode === "start" ? "Start Project" : "Reopen project"}</button>
        </div>
      </div>
    </Modal>
  );
}

// A button that opens the dialog. Used wherever a Planning project can be started.
export function StartProjectButton({ projectId, small, primary = true, mode = "start" }: { projectId: string; small?: boolean; primary?: boolean; mode?: "start" | "reopen" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`btn${primary ? " btn-primary" : ""}${small ? " btn-sm" : ""}`} onClick={() => setOpen(true)}><Icon name="play" size={16} />{mode === "start" ? "Start Project" : "Reopen project"}</button>
      <StartProjectDialog open={open} mode={mode} projectId={projectId} onClose={() => setOpen(false)} />
    </>
  );
}
