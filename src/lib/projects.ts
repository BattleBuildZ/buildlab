// Project stages. Three live in the database status column already: planning (shown as Backlog), in_progress (Active),
// completed. Nothing else about a project changes when its stage does, so no data has to move.

export const MAX_ACTIVE = 3;
export type Stage = "active" | "backlog" | "completed";
export const STAGES: Stage[] = ["active", "backlog", "completed"];
export const STAGE_LABEL: Record<Stage, string> = { active: "In Progress", backlog: "Backlog", completed: "Completed" };
export const STAGE_STATUS: Record<Stage, "in_progress" | "planning" | "completed"> = { active: "in_progress", backlog: "planning", completed: "completed" };

/** The stage a project is shown under. Archived projects are hidden everywhere, as before. */
export function stageOf(status: string): Stage | null {
  if (status === "in_progress") return "active";
  if (status === "planning") return "backlog";
  if (status === "completed") return "completed";
  return null;
}

/** Backlog projects keep every planning tool, but building (Workshop Mode, finishing steps) waits until the project is started. */
export const isLocked = (status: string) => status === "planning";
export const LOCKED_MESSAGE = "This project is in Backlog. Start it to use Workshop Mode and to finish steps. Planning, notes, files and boards stay open.";
export const FULL_MESSAGE = `You already have ${MAX_ACTIVE} active projects. Finish one or move one to Backlog first.`;

export type StageAction = "start" | "backlog" | "complete" | "reopen";
export const ACTION_LABEL: Record<StageAction, string> = { start: "Start project", backlog: "Move to Backlog", complete: "Mark completed", reopen: "Reopen project" };
export const ACTION_STATUS: Record<StageAction, "in_progress" | "planning" | "completed"> = { start: "in_progress", backlog: "planning", complete: "completed", reopen: "in_progress" };

/** Which actions make sense for a project in this status. Starting and reopening need a free slot. */
export function actionsFor(status: string): StageAction[] {
  if (status === "planning") return ["start"];
  if (status === "in_progress") return ["complete", "backlog"];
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
