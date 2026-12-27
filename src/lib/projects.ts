// Project stages. Three live in the database status column: planning (shown as Planning), in_progress (In Progress),
// completed. Starting a project is a commitment: it holds one of three active slots until it is marked Completed, and it can
// never go back to Planning (the database refuses it too, see 0021). The internal stage id "backlog" is the old name for Planning.

export const MAX_ACTIVE = 3;
export type Stage = "active" | "backlog" | "completed";
export const STAGES: Stage[] = ["active", "backlog", "completed"];
export const STAGE_LABEL: Record<Stage, string> = { active: "In Progress", backlog: "Planning", completed: "Completed" };
export const STAGE_STATUS: Record<Stage, "in_progress" | "planning" | "completed"> = { active: "in_progress", backlog: "planning", completed: "completed" };

/** The stage a project is shown under. Archived projects are hidden everywhere, as before. */
export function stageOf(status: string): Stage | null {
  if (status === "in_progress") return "active";
  if (status === "planning") return "backlog";
  if (status === "completed") return "completed";
  return null;
}

/** Planning and Completed projects keep every planning tool, but building (Workshop Mode, finishing steps) needs an active project. */
export const isLocked = (status: string) => status === "planning" || status === "completed";
export const lockedMessage = (status: string) => status === "completed"
  ? "This project is completed. Reopen it to build again. Notes, files, the Assistant and your history stay open."
  : "This project is in Planning. Start it to use Workshop Mode and to finish steps. The Assistant, notes, files and boards stay open.";
export const LOCKED_MESSAGE = lockedMessage("planning");
export const isLockedMessage = (m: string | null | undefined) => m === lockedMessage("planning") || m === lockedMessage("completed");
export const FULL_MESSAGE = `You already have ${MAX_ACTIVE} active projects. Mark one completed to free a slot.`;
export const START_MESSAGE = `This project will occupy one of your ${MAX_ACTIVE} active build slots until you mark it complete. You can continue planning without starting the build.`;

// There is deliberately no "back to Planning" action: an active project stays active until it is completed.
export type StageAction = "start" | "complete" | "reopen";
export const ACTION_LABEL: Record<StageAction, string> = { start: "Start Project", complete: "Mark completed", reopen: "Reopen project" };
export const ACTION_STATUS: Record<StageAction, "in_progress" | "planning" | "completed"> = { start: "in_progress", complete: "completed", reopen: "in_progress" };

/** Which actions make sense for a project in this status. Starting and reopening need a free slot. */
export function actionsFor(status: string): StageAction[] {
  if (status === "planning") return ["start"];
  if (status === "in_progress") return ["complete"];
  if (status === "completed") return ["reopen"];
  return [];
}
export const needsSlot = (a: StageAction) => a === "start" || a === "reopen";

export type Filterable = { name: string; status: string; presets: string[] };
export type ProjectFilter = { q: string; stage: Stage | "all"; type: string };

/** Search by name, filter by stage and project type. Case and extra spaces do not matter. */
export function filterProjects<T extends Filterable>(rows: T[], f: ProjectFilter, labelOf: (preset: string) => string = (p) => p): T[] {
  const q = f.q.trim().toLowerCase().replace(/\s+/g, " ");
  return rows.filter((r) => {
    const st = stageOf(r.status);
    if (!st) return false;
    if (f.stage !== "all" && st !== f.stage) return false;
    if (f.type !== "all" && !r.presets.includes(f.type)) return false;
    if (!q) return true;
    return r.name.toLowerCase().replace(/\s+/g, " ").includes(q) || r.presets.some((p) => labelOf(p).toLowerCase().includes(q));
  });
}

export function activeCount(rows: { status: string }[]) { return rows.filter((r) => r.status === "in_progress").length; }
