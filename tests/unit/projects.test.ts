import { describe, expect, it } from "vitest";
import { ACTION_LABEL, ACTION_STATUS, MAX_ACTIVE, START_MESSAGE, STAGE_LABEL, actionsFor, activeCount, filterProjects, isLocked, isLockedMessage, lockedMessage, needsSlot, stageOf } from "@/lib/projects";

const rows = [
  { name: "Plywood stool", status: "in_progress", presets: ["woodworking"] },
  { name: "Family Portrait", status: "planning", presets: ["printing"] },
  { name: "ESP card tracker", status: "planning", presets: ["electronics", "programming", "printing"] },
  { name: "Old bench", status: "completed", presets: ["woodworking"] },
  { name: "Hidden", status: "archived", presets: [] },
];
const all = { q: "", stage: "all" as const, type: "all" };

describe("project stages", () => {
  it("maps database status to stage and hides archived", () => {
    expect(stageOf("planning")).toBe("backlog");
    expect(stageOf("in_progress")).toBe("active");
    expect(stageOf("completed")).toBe("completed");
    expect(stageOf("archived")).toBeNull();
  });
  it("locks building in Planning and Completed, never in an active project", () => {
    expect(isLocked("planning")).toBe(true);
    expect(isLocked("in_progress")).toBe(false);
    expect(isLocked("completed")).toBe(true);
  });
  it("offers the right actions and flags the ones that need a slot", () => {
    expect(actionsFor("planning")).toEqual(["start"]);
    expect(actionsFor("in_progress")).toEqual(["complete"]);
    expect(actionsFor("completed")).toEqual(["reopen"]);
    expect(actionsFor("archived")).toEqual([]);
    expect(needsSlot("start") && needsSlot("reopen")).toBe(true);
    expect(needsSlot("complete")).toBe(false);
    expect(MAX_ACTIVE).toBe(3);
  });
  it("counts active projects", () => { expect(activeCount(rows)).toBe(1); });
});

describe("filterProjects", () => {
  it("returns every non-archived project with no filter", () => { expect(filterProjects(rows, all).map((r) => r.name)).toEqual(["Plywood stool", "Family Portrait", "ESP card tracker", "Old bench"]); });
  it("searches names ignoring case and extra spaces", () => { expect(filterProjects(rows, { ...all, q: "  FAMILY   port " }).map((r) => r.name)).toEqual(["Family Portrait"]); });
  it("filters by stage and by type, and combines them", () => {
    expect(filterProjects(rows, { ...all, stage: "backlog" })).toHaveLength(2);
    expect(filterProjects(rows, { ...all, type: "printing" })).toHaveLength(2);
    expect(filterProjects(rows, { q: "esp", stage: "backlog", type: "printing" }).map((r) => r.name)).toEqual(["ESP card tracker"]);
  });
  it("searches the project type label too", () => { expect(filterProjects(rows, { ...all, q: "3d print" }, (p) => (p === "printing" ? "3D Printing" : p))).toHaveLength(2); });
  it("returns nothing when nothing matches", () => { expect(filterProjects(rows, { ...all, q: "zzz" })).toEqual([]); });
});

describe("project commitment", () => {
  it("has no way back to Planning once a project is started", () => {
    expect(actionsFor("in_progress")).toEqual(["complete"]);
    expect(Object.keys(ACTION_LABEL)).toEqual(["start", "complete", "reopen"]);
    expect(ACTION_STATUS.complete).toBe("completed");
    expect(Object.values(ACTION_STATUS)).not.toContain("planning");
  });
  it("uses the Planning wording and the exact start confirmation text", () => {
    expect(STAGE_LABEL.backlog).toBe("Planning");
    expect(START_MESSAGE).toBe("This project will occupy one of your 3 active build slots until you mark it complete. You can continue planning without starting the build.");
    expect(ACTION_LABEL.start).toBe("Start Project");
  });
  it("explains why a Planning or Completed project cannot be built, and recognises those messages", () => {
    expect(lockedMessage("planning")).toMatch(/Planning/);
    expect(lockedMessage("completed")).toMatch(/Reopen/);
    expect(isLockedMessage(lockedMessage("planning"))).toBe(true);
    expect(isLockedMessage(lockedMessage("completed"))).toBe(true);
    expect(isLockedMessage("Something else")).toBe(false);
    expect(isLockedMessage(null)).toBe(false);
  });
});
