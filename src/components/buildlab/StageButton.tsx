"use client";

import { useRouter } from "next/navigation";
import { ErrorLine, useRun } from "@/components/project/ui";
import { setProjectStage } from "@/lib/actions/project-stage";
import { ACTION_LABEL, actionsFor, needsSlot, type StageAction } from "@/lib/projects";
import { Icon } from "./icons";

// Start, complete, move to Backlog or reopen. `full` greys out the buttons that need a free slot (all three are taken);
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
          return (
            <button key={a} type="button" className={`btn${i === 0 && !blocked ? " btn-primary" : ""}${small ? " btn-sm" : ""}`} disabled={pending || blocked} aria-describedby={blocked ? `full-${projectId}` : undefined} onClick={() => go(a)}>
              {a === "start" && <Icon name="play" size={16} />}{a === "complete" && <Icon name="check" size={16} />}{pending ? "Saving…" : ACTION_LABEL[a]}
            </button>
          );
        })}
      </div>
      {actions.some((a) => needsSlot(a)) && full && <p id={`full-${projectId}`} className="hint">All 3 active slots are taken. Complete a project or move one to Backlog to free a slot.</p>}
      <ErrorLine error={error} />
    </div>
  );
}
