import { describe, expect, it } from "vitest";
import { checksFraction, groupPercent, stepPercent, toPercent } from "@/lib/build/progress";
import type { BuildStep, StepResult } from "@/lib/build/types";
import type { ExCheck } from "@/lib/build/merge";

const chk = (id: string, kind: ExCheck["kind"], min: number | null = null): ExCheck => ({ id, text: id, required: true, kind, unit: null, min, max: null });
const step = (id: string, checks: ExCheck[]): BuildStep => ({ id, title: id, instructions: null, notes: null, estMinutes: null, optional: false, groupId: null, sortKey: null, revision: 1, archived: false, blocks: [], checks, requires: [], completedInV1: false });
const res = (status: StepResult["status"], checks: Record<string, boolean> = {}, readings: Record<string, { value?: string }> = {}): StepResult => ({ status, checks, readings, stepRevision: 1, source: "v2", skipReason: null, blockedReason: null, completedAt: null });

describe("progress", () => {
  it("2 of 10 printed is 20%", () => {
    expect(stepPercent(step("a", [chk("c", "count", 10)]), res("in_progress", {}, { c: { value: "2" } }))).toBe(20);
  });
  it("counters and ticks count equally", () => {
    expect(checksFraction([chk("c", "count", 10), chk("t", "check")], { t: true }, { c: "5" })).toBeCloseTo(0.75);
  });
  it("never shows 100 until finished, and a finished step is 100", () => {
    expect(toPercent(0.999, false)).toBe(99);
    expect(stepPercent(step("a", [chk("t", "check")]), res("done"))).toBe(100);
    expect(stepPercent(step("a", [chk("c", "count", 3)]), res("in_progress", {}, { c: { value: "9" } }))).toBe(99);
  });
  it("a step with no checks is 0 until done", () => {
    expect(stepPercent(step("a", []), res("in_progress"))).toBe(0);
    expect(stepPercent(step("a", []), undefined)).toBe(0);
  });
  it("group percent averages steps, partial steps included", () => {
    const s = [step("a", [chk("c", "count", 10)]), step("b", [])];
    expect(groupPercent(s, { a: res("in_progress", {}, { c: { value: "5" } }) })).toBe(25);
    expect(groupPercent(s, { a: res("done"), b: res("skipped") })).toBe(100);
    expect(groupPercent([], {})).toBe(0);
  });
});
