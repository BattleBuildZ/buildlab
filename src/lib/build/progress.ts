// How far along a step is. Every check on the step counts equally: a tick is 0 or 1, a piece counter is its count out of
// its target (2 of 10 printed = 0.2), a reading is 1 once it has a value. A finished (or skipped) step is always 1.
import type { ExCheck } from "./merge";
import type { BuildData, BuildStep, StepResult } from "./types";

export function checksFraction(checks: ExCheck[], ticks: Record<string, boolean>, values: Record<string, string>): number {
  if (checks.length === 0) return 0;
  let sum = 0;
  for (const c of checks) {
    if (c.kind === "count") {
      const target = c.min ?? 0;
      const n = Math.floor(Number(values[c.id] ?? "0") || 0);
      sum += target > 0 ? Math.min(1, Math.max(0, n / target)) : 0;
    } else if (c.kind === "reading") sum += (values[c.id] ?? "").trim() !== "" ? 1 : 0;
    else sum += ticks[c.id] ? 1 : 0;
  }
  return sum / checks.length;
}

const valuesOf = (r: StepResult | undefined) => Object.fromEntries(Object.entries(r?.readings ?? {}).map(([k, v]) => [k, v?.value ?? ""]));

export function stepFraction(step: BuildStep, result: StepResult | undefined): number {
  if (result?.status === "done" || result?.status === "skipped") return 1;
  return checksFraction(step.checks, result?.checks ?? {}, valuesOf(result));
}

// Whole percent. Never shows 100 until the step is really finished.
export function toPercent(fraction: number, finished: boolean): number {
  if (finished) return 100;
  return Math.min(99, Math.max(0, Math.round(fraction * 100)));
}

export const stepPercent = (step: BuildStep, result: StepResult | undefined) => toPercent(stepFraction(step, result), result?.status === "done" || result?.status === "skipped");

// Share of a list of steps that is done, counting part-finished steps by how far along they are.
export function groupPercent(steps: BuildStep[], results: BuildData["results"]): number {
  if (steps.length === 0) return 0;
  const finished = steps.every((s) => ["done", "skipped"].includes(results[s.id]?.status ?? ""));
  return toPercent(steps.reduce((n, s) => n + stepFraction(s, results[s.id]), 0) / steps.length, finished);
}
