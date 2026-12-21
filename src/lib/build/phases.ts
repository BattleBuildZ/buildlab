// Build phases that wait on other phases. A phase can be worked on while it waits (this is a workshop, not a gate), but it is
// shown as blocked until everything it depends on is finished, and the dependencies can never loop.
export type PhaseIn = { id: string; total: number; done: number };
export type Dep = { phaseId: string; dependsOn: string };
export type PhaseState = "done" | "in_progress" | "ready" | "blocked" | "empty";

export function phaseStates(phases: PhaseIn[], deps: Dep[]): Map<string, { state: PhaseState; waitingOn: string[] }> {
  const byId = new Map(phases.map((p) => [p.id, p]));
  const finished = (id: string) => { const p = byId.get(id); return Boolean(p && p.total > 0 && p.done === p.total); };
  const out = new Map<string, { state: PhaseState; waitingOn: string[] }>();
  for (const p of phases) {
    const waitingOn = deps.filter((d) => d.phaseId === p.id && byId.has(d.dependsOn) && !finished(d.dependsOn)).map((d) => d.dependsOn);
    const state: PhaseState = finished(p.id) ? "done" : p.total === 0 ? "empty" : waitingOn.length ? "blocked" : p.done > 0 ? "in_progress" : "ready";
    out.set(p.id, { state, waitingOn });
  }
  return out;
}

// Would "phase waits on dependsOn" make a loop? True when dependsOn already (directly or not) waits on phase.
export function wouldLoop(deps: Dep[], phaseId: string, dependsOn: string): boolean {
  if (phaseId === dependsOn) return true;
  const seen = new Set<string>();
  const stack = [dependsOn];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === phaseId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const d of deps) if (d.phaseId === cur) stack.push(d.dependsOn);
  }
  return false;
}
