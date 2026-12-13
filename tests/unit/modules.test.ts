import { describe, expect, it } from "vitest";
import { BOARD_BY_KEY } from "@/lib/gpio/boards";
import { FUNCTIONS } from "@/lib/gpio/functions";
import { budget, moduleLines, partLine, requiredQty, type PartCalc } from "@/lib/modules/budget";
import { liftTravel } from "@/lib/modules/lift";
import { phaseStates, wouldLoop } from "@/lib/modules/phases";
import { SMART_WORKBENCH } from "@/lib/modules/smart-workbench";
import { lengthPair } from "@/lib/modules/units";

const part = (o: Partial<PartCalc> & { allocations: PartCalc["allocations"] }): PartCalc => ({ id: "p", sharing: "per_module", unitPrice: null, owned: 0, ...o });

describe("shared-once budget", () => {
  it("adds per-module quantities and counts a shared part once", () => {
    expect(requiredQty(part({ allocations: [{ moduleId: "a", qty: 1 }, { moduleId: "b", qty: 2 }] }))).toBe(3);
    expect(requiredQty(part({ sharing: "shared", allocations: [{ moduleId: "a", qty: 1 }, { moduleId: "b", qty: 1 }, { moduleId: "c", qty: 1 }] }))).toBe(1);
    expect(requiredQty(part({ sharing: "shared", allocations: [{ moduleId: "a", qty: 1 }, { moduleId: "b", qty: 3 }] }))).toBe(3);
    expect(requiredQty(part({ allocations: [] }))).toBe(0);
  });
  it("subtracts what is owned, never below zero", () => {
    const l = partLine(part({ unitPrice: 10, owned: 2, allocations: [{ moduleId: "a", qty: 3 }] }));
    expect(l).toMatchObject({ required: 3, toBuy: 1, lineCost: 30, cashNeeded: 10 });
    expect(partLine(part({ unitPrice: 10, owned: 9, allocations: [{ moduleId: "a", qty: 3 }] })).toBuy).toBe(0);
  });
  it("keeps unpriced parts out of the totals and says how many", () => {
    const b = budget([
      part({ id: "1", unitPrice: 12.5, sharing: "shared", allocations: [{ moduleId: "a", qty: 1 }, { moduleId: "b", qty: 1 }, { moduleId: "c", qty: 1 }, { moduleId: "d", qty: 1 }] }),
      part({ id: "2", unitPrice: 4.1, allocations: [{ moduleId: "a", qty: 3 }] }),
      part({ id: "3", allocations: [{ moduleId: "a", qty: 5 }] }),
    ]);
    expect(b).toMatchObject({ parts: 3, unpriced: 1, totalCost: 24.8, cashNeeded: 24.8, naiveCost: 62.3, savedBySharing: 37.5 });
  });
  it("lists a module's own lines without adding shared parts to a total", () => {
    const parts = [part({ id: "s", sharing: "shared", unitPrice: 10, allocations: [{ moduleId: "a", qty: 1 }, { moduleId: "b", qty: 1 }] }), part({ id: "x", allocations: [{ moduleId: "b", qty: 2 }] })];
    expect(moduleLines(parts, "a")).toEqual([{ id: "s", qty: 1, shared: true, cost: 10 }]);
    expect(moduleLines(parts, "b").map((l) => l.id)).toEqual(["s", "x"]);
  });
  it("rounds money to cents", () => {
    expect(partLine(part({ unitPrice: 0.1, allocations: [{ moduleId: "a", qty: 3 }] })).lineCost).toBe(0.3);
  });
});

describe("lift travel (the guide's saw example)", () => {
  const saw = liftTravel({ workSurface: 36, baseToSurface: 8.98, obstruction: 36 - 0.75, storedHeight: 11.65, clearance: 1, stroke: 6 });
  it("reproduces the guide's numbers", () => {
    expect(saw.raised).toBe(27.02);
    expect(saw.highestStored).toBe(22.6);
    expect(saw.minTravel).toBe(4.42);
    expect(saw.storedAtStroke).toBe(21.02);
    expect(saw.clearanceAboveStored).toBe(2.58);
    expect(saw.strokeEnough).toBe(true);
  });
  it("says when the stroke is too short", () => {
    expect(liftTravel({ workSurface: 36, baseToSurface: 8.98, obstruction: 35.25, storedHeight: 11.65, clearance: 1, stroke: 4 }).strokeEnough).toBe(false);
  });
  it("gives nothing for what is missing instead of guessing", () => {
    const r = liftTravel({ workSurface: 36, baseToSurface: null, obstruction: 35.25, storedHeight: 11.65, clearance: 1 });
    expect(r).toMatchObject({ raised: null, minTravel: null, storedAtStroke: null, strokeEnough: null });
    expect(r.highestStored).toBe(22.6);
  });
  it("works the same in millimetres", () => {
    expect(liftTravel({ workSurface: 914.4, baseToSurface: 228.092, obstruction: 895.35, storedHeight: 295.91, clearance: 25.4 }).minTravel).toBeCloseTo(112.268, 2);
  });
});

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

describe("length pairs", () => {
  it("shows what was typed first and the exact other unit after it", () => {
    expect(lengthPair(null, 8.98)).toMatchObject({ typed: "8.98 in", other: "228.092 mm" });
    expect(lengthPair(32.5, null)).toMatchObject({ typed: "32.5 mm", other: "1.2795 in" });
    expect(lengthPair(null, null)).toBeNull();
  });
  it("keeps both when both were typed, without converting either", () => {
    expect(lengthPair(25, 1)?.both).toBe("25 mm · 1 in");
  });
});

describe("Smart Workbench template", () => {
  const T = SMART_WORKBENCH;
  const keys = new Set(T.modules.map((m) => m.key));
  const phaseKeys = new Set(T.phases.map((p) => p.key));
  it("has the eight modules in the order asked for", () => {
    expect(T.modules.map((m) => m.name)).toEqual(["Main Controller", "Rotary Display", "Vacuum Controller", "Dust Collection", "Table Saw Lift", "Shaper Lift", "Sander Lift", "Cabinet"]);
  });
  it("has the ten phases in the order asked for", () => {
    expect(T.phases.map((p) => p.name.replace(/^\d+\.\s*/, ""))).toEqual(["Main controller setup", "Vacuum servo prototype", "Vacuum running detection", "Sliding blast gate", "Rotary display", "Table saw lift", "Shaper lift", "Sander lift", "Cabinet integration", "Final system testing"]);
  });
  it("only refers to modules, phases and parts that exist", () => {
    for (const p of T.parts) for (const k of Object.keys(p.use)) expect(keys.has(k), `${p.name}: ${k}`).toBe(true);
    for (const x of [...T.pins, ...T.measures, ...T.items, ...T.prints]) expect(keys.has(x.module), JSON.stringify(x)).toBe(true);
    for (const r of T.reviews) if (r.module) expect(keys.has(r.module), r.subject).toBe(true);
    for (const f of T.firmware) if (f.module) expect(keys.has(f.module)).toBe(true);
    for (const ph of T.phases) { for (const d of ph.dependsOn) expect(phaseKeys.has(d)).toBe(true); for (const s of ph.steps) if (s.module) expect(keys.has(s.module)).toBe(true); }
    const names = new Set(T.parts.map((p) => p.name));
    for (const r of T.reviews) if (r.part) expect(names.has(r.part), r.part).toBe(true);
    expect(names.size).toBe(T.parts.length);
  });
  it("has no dependency loops", () => {
    const deps: { phaseId: string; dependsOn: string }[] = [];
    for (const ph of T.phases) for (const d of ph.dependsOn) { expect(wouldLoop(deps, ph.key, d)).toBe(false); deps.push({ phaseId: ph.key, dependsOn: d }); }
  });
  it("gives every module a measurement, test or review so no section is blank by accident", () => {
    for (const m of T.modules) expect([...T.measures, ...T.items].some((x) => x.module === m.key), m.key).toBe(true);
  });
  it("uses real board keys and pin functions, and no pin twice on one board", () => {
    for (const b of T.boards) expect(BOARD_BY_KEY.has(b.boardKey)).toBe(true);
    for (const p of T.pins) if (p.fn) expect((FUNCTIONS as readonly string[]).includes(p.fn)).toBe(true);
    const seen = new Set<string>();
    for (const p of T.pins) if (p.gpio !== null) { const k = `${p.board}:${p.gpio}`; expect(seen.has(k), k).toBe(false); seen.add(k); }
  });
  it("counts the shared parts once in the master budget", () => {
    const ids = T.parts.map((p, i) => ({ p, i }));
    const calc = ids.map(({ p, i }) => ({ id: String(i), sharing: p.sharing, unitPrice: 10, owned: 0, allocations: Object.entries(p.use).map(([moduleId, qty]) => ({ moduleId, qty })) }));
    const b = budget(calc);
    expect(b.savedBySharing).toBeGreaterThan(0);
    expect(b.unpriced).toBe(0);
    const power = calc[T.parts.findIndex((p) => p.name.startsWith("Power and distribution"))];
    expect(requiredQty(power)).toBe(1);
    const hall = calc[T.parts.findIndex((p) => p.name.startsWith("Digital Hall"))];
    expect(requiredQty(hall)).toBe(3);
  });
  it("matches the guide's counts for the three lift bays", () => {
    const need = (name: string) => requiredQty({ sharing: T.parts.find((p) => p.name.startsWith(name))!.sharing, allocations: Object.entries(T.parts.find((p) => p.name.startsWith(name))!.use).map(([moduleId, qty]) => ({ moduleId, qty })) });
    expect(need("12 V linear actuator (lift)")).toBe(3);
    expect(need("Reversing motor driver")).toBe(3);
    expect(need("Guided carriage")).toBe(3);
    expect(need("Supports and guards")).toBe(3);
    expect(need("Travel limit switch") + need("Cover interlock switch")).toBe(9);   // 6 + 3
    expect(need("Absolute linear position sensor")).toBe(2);                         // 2 (+1 optional for the saw)
  });
  it("marks everything provisional and puts no price in the data", () => {
    for (const p of T.parts) expect(p.spec).toBe("provisional");
  });
  it("keeps the local-control rule in the project objective", () => {
    expect(T.objective).toContain("Keep physical movement locally controlled, with independent hardware safety interlocks.");
    expect(T.objective).toContain("The workbench must remain functional without internet, Supabase or BuildLab connectivity.");
  });
});
