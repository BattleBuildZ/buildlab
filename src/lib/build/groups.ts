// What the group tiles on Overview and Build show: each build group with its step counts and whether it still waits on others.
import { phaseStates, type PhaseState } from "./phases";
import { groupPercent } from "./progress";
import type { BuildData, BuildStep } from "./types";

export const NO_GROUP = "none";
export type GroupTile = { id: string; name: string; done: number; total: number; pct: number; state: PhaseState; waitingOn: string[]; steps: BuildStep[] };

const isDone = (b: BuildData, id: string) => ["done", "skipped"].includes(b.results[id]?.status ?? "");

export function groupTiles(b: BuildData): GroupTile[] {
  const live = b.steps.filter((s) => !s.archived);
  const known = new Set(b.groups.map((g) => g.id));
  const states = phaseStates(
    b.groups.map((g) => { const st = live.filter((s) => s.groupId === g.id); return { id: g.id, total: st.length, done: st.filter((s) => isDone(b, s.id)).length }; }),
    b.groups.flatMap((g) => g.dependsOn.map((d) => ({ phaseId: g.id, dependsOn: d }))),
  );
  const tiles: GroupTile[] = [];
  const none = live.filter((s) => !s.groupId || !known.has(s.groupId));
  if (none.length) tiles.push({ id: NO_GROUP, name: "No group", done: none.filter((s) => isDone(b, s.id)).length, total: none.length, pct: groupPercent(none, b.results), state: "ready", waitingOn: [], steps: none });
  for (const g of b.groups) {
    const steps = live.filter((s) => s.groupId === g.id);
    const st = states.get(g.id) ?? { state: "empty" as PhaseState, waitingOn: [] };
    tiles.push({ id: g.id, name: g.name, done: steps.filter((s) => isDone(b, s.id)).length, total: steps.length, pct: groupPercent(steps, b.results), state: st.state, waitingOn: st.waitingOn, steps });
  }
  return tiles;
}

// Which tile is selected: the one asked for, else the one holding the step being edited, else the one holding the next step to do, else the first.
export function selectedGroup(tiles: GroupTile[], asked: string | null | undefined, stepId: string | null | undefined, nextStepId: string | null | undefined): GroupTile | null {
  const byId = (id: string | null | undefined) => (id ? tiles.find((t) => t.id === id) : undefined);
  const holding = (id: string | null | undefined) => (id ? tiles.find((t) => t.steps.some((s) => s.id === id)) : undefined);
  return byId(asked) ?? holding(stepId) ?? holding(nextStepId) ?? tiles[0] ?? null;
}
