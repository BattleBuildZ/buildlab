import { describe, expect, it } from "vitest";
import { phaseStates, wouldLoop } from "@/lib/build/phases";

describe("phase dependencies", () => {
  const phases = [{ id: "a", total: 2, done: 2 }, { id: "b", total: 2, done: 0 }, { id: "c", total: 1, done: 0 }, { id: "d", total: 0, done: 0 }];
  const deps = [{ phaseId: "b", dependsOn: "a" }, { phaseId: "c", dependsOn: "b" }];
  it("blocks a phase until what it waits on is finished", () => {
    const s = phaseStates(phases, deps);
    expect(s.get("a")?.state).toBe("done");
    expect(s.get("b")).toEqual({ state: "ready", waitingOn: [] });
    expect(s.get("c")).toEqual({ state: "blocked", waitingOn: ["b"] });
    expect(s.get("d")?.state).toBe("empty");
  });
  it("shows a started phase as in progress", () => {
    expect(phaseStates([{ id: "a", total: 2, done: 1 }], []).get("a")?.state).toBe("in_progress");
  });
  it("refuses loops, direct or long", () => {
    expect(wouldLoop(deps, "a", "a")).toBe(true);
    expect(wouldLoop(deps, "a", "b")).toBe(true);
    expect(wouldLoop(deps, "a", "c")).toBe(true);
    expect(wouldLoop(deps, "c", "a")).toBe(false);
  });
});
