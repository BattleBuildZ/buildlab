import { describe, expect, it } from "vitest";
import { nextCode, progress, TEMPLATES, toBuy, toSteps, VACUUM_CENTER } from "@/lib/elec-project";

describe("electronics project template", () => {
  it("has the eight experiments in order and the ten completion criteria from the spec", () => {
    expect(VACUUM_CENTER.experiments.map((e) => e.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(VACUUM_CENTER.experiments.map((e) => e.name)).toEqual(["ESP32 Setup", "Physical Buttons", "Illuminated Buttons", "Linear Actuator", "Blast-Gate Positioning", "Vacuum Activation", "System Integration", "Final Assembly"]);
    expect(VACUUM_CENTER.criteria).toHaveLength(10);
    expect(VACUUM_CENTER.experiments.every((e) => e.steps.length >= 3)).toBe(true);
    expect(VACUUM_CENTER.platform).toBe("esp32");
    expect(VACUUM_CENTER.firmware).toBe("esphome");
    expect(TEMPLATES).toContain(VACUUM_CENTER);
  });
  it("does not assume a separate vacuum motor and keeps the no-mains rule", () => {
    expect(VACUUM_CENTER.objective).toMatch(/No direct switching of mains|no direct switching of mains/i);
    expect(VACUUM_CENTER.objective).toMatch(/separate vacuum activation motor is not assumed/);
  });
  it("steps start undone", () => {
    expect(toSteps(["a", "b"])).toEqual([{ text: "a", done: false }, { text: "b", done: false }]);
  });
});

describe("codes and progress", () => {
  it("picks the next free ELEC code", () => {
    expect(nextCode([])).toBe("ELEC-001");
    expect(nextCode(["ELEC-001", "ELEC-003"])).toBe("ELEC-004");
    expect(nextCode(["ELEC-999"])).toBe("ELEC-1000");
    expect(nextCode(["junk"])).toBe("ELEC-001");
  });
  it("counts progress", () => {
    expect(progress([{ status: "passed" }, { status: "failed" }, { status: "passed" }], [{ met: true }, { met: false }])).toEqual({ passed: 2, experiments: 3, met: 1, criteria: 2 });
  });
  it("components to buy are never negative", () => {
    expect(toBuy(3, 1)).toBe(2);
    expect(toBuy(2, 5)).toBe(0);
    expect(toBuy(2, -4)).toBe(2);
  });
});
