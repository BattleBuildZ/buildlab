"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ErrorLine, useRun } from "@/components/project/ui";
import { setProjectStage } from "@/lib/actions/project-stage";
import { ACTION_LABEL, STAGE_LABEL, actionsFor, needsSlot, stageOf, type StageAction } from "@/lib/projects";
import { Icon } from "./icons";
import StartProjectDialog from "./StartProjectDialog";

// The project's status as a menu: Start, Mark completed or Reopen live here instead of a row of buttons. Start and Reopen ask first.
// `full` greys out the actions that need a free slot (all three are taken); the server still decides, so a stale page can never take a fourth slot.
export default function StatusMenu({ projectId, status, full }: { projectId: string; status: string; full: boolean }) {
  const router = useRouter();
  const stage = stageOf(status);
  const actions = actionsFor(status);
  const [open, setOpen] = useState(false);
  const [dlg, setDlg] = useState<"start" | "reopen" | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const { pending, error, run } = useRun();
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box.current?.querySelector<HTMLButtonElement>(".bl-status-btn")?.focus(); } };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  if (!stage) return null;
  const choose = (a: StageAction) => { if (a === "start" || a === "reopen") { setOpen(false); setDlg(a); return; } run(() => setProjectStage({ projectId, action: a }), () => { setOpen(false); router.refresh(); }); };
  const anyBlocked = actions.some((a) => needsSlot(a)) && full;
  return (
    <div className="bl-status" ref={box}>
      <button type="button" className={`badge bl-stage bl-stage-${stage} bl-status-btn`} aria-haspopup="menu" aria-expanded={open} aria-label={`Project status: ${STAGE_LABEL[stage]}. Change status`} disabled={actions.length === 0} onClick={() => setOpen((o) => !o)}>
        {STAGE_LABEL[stage]}{actions.length > 0 && <Icon name="chevron" size={14} />}
      </button>
      <StartProjectDialog open={dlg !== null} mode={dlg ?? "start"} projectId={projectId} onClose={() => setDlg(null)} />
      {open && (
        <div className="bl-status-menu" role="menu" aria-label="Change project status">
          {actions.map((a) => {
            return (
              <button key={a} type="button" role="menuitem" className="bl-status-item" disabled={pending} onClick={() => choose(a)}>
                {a === "start" && <Icon name="play" size={16} />}{a === "complete" && <Icon name="check" size={16} />}{pending ? "Saving…" : ACTION_LABEL[a]}
              </button>
            );
          })}
          {anyBlocked && <p className="hint bl-status-note">All 3 active slots are taken. Mark a project completed to free a slot.</p>}
          <ErrorLine error={error} />
        </div>
      )}
    </div>
  );
}
