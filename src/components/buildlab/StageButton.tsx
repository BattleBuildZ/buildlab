"use client";

import { useRouter } from "next/navigation";
import { ErrorLine, useRun } from "@/components/project/ui";
import { setProjectStage } from "@/lib/actions/project-stage";
import { ACTION_LABEL, actionsFor, needsSlot, type StageAction } from "@/lib/projects";
import { Icon } from "./icons";
import { StartProjectButton } from "./StartProjectDialog";

// Start, complete or reopen. Start and reopen are confirmed first (the dialog shows the slot count). `full` greys out the buttons that need a free slot (all three are taken);
// the server still decides, so a stale page can never take a fourth slot.
export default function StageButtons({ projectId, status, full, small }: { projectId: string; status: string; full: boolean; small?: boolean }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  const go = (action: StageAction) => run(() => setProjectStage({ projectId, action }), () => router.refresh());
  const actions = actionsFor(status);
  if (!actions.length) return null;
  return (
    <div className="bl-stage-actions">
      <div className="card-actions">
        {actions.map((a, i) => {
          const blocked = needsSlot(a) && full;
          if (a === "start" || a === "reopen") return <StartProjectButton key={a} projectId={projectId} mode={a} small={small} primary={i === 0} />;
          return (
            <button key={a} type="button" className={`btn${i === 0 && !blocked ? " btn-primary" : ""}${small ? " btn-sm" : ""}`} disabled={pending || blocked} aria-describedby={blocked ? `full-${projectId}` : undefined} onClick={() => go(a)}>
              {a === "complete" && <Icon name="check" size={16} />}{pending ? "Saving…" : ACTION_LABEL[a]}
            </button>
          );
        })}
      </div>
      {actions.some((a) => needsSlot(a)) && full && <p id={`full-${projectId}`} className="hint">All 3 active slots are taken. Mark a project completed to free a slot.</p>}
      <ErrorLine error={error} />
    </div>
  );
}
