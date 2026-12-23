import type { Feature, Preset } from "./features";
import type { InvStepData } from "@/lib/inventory";
import type { ExBlock, ExCheck } from "./merge";

// What the screens are given. Plain data only, so it can cross from the server to the browser.
export type BuildGroup = { id: string; name: string; sortOrder: number; criteria: string | null; dependsOn: string[] };
export type BuildStep = {
  id: string; title: string; instructions: string | null; notes: string | null; estMinutes: number | null; optional: boolean;
  groupId: string | null; sortKey: string | null; revision: number; archived: boolean;
  blocks: ExBlock[]; checks: ExCheck[]; requires: string[]; completedInV1: boolean;
};
export type StepResource = { id: string; kind: string; title: string; url: string | null; path: string | null; currentRevision: number; archived: boolean; refTable: string | null; refId: string | null };
export type StepResult = { status: "in_progress" | "done" | "skipped" | "blocked"; checks: Record<string, boolean>; readings: Record<string, { value?: string }>; stepRevision: number; source: "v2" | "v1"; skipReason: string | null; blockedReason: string | null; completedAt: string | null };
export type ProjectInfo = { id: string; name: string; description: string | null; status: string; presets: Preset[]; features: Feature[]; hasSettings: boolean };
export type BuildData = {
  project: ProjectInfo; groups: BuildGroup[]; steps: BuildStep[]; resources: StepResource[];
  runId: string | null; results: Record<string, StepResult>; cursor: string | null;
  notes: Record<string, { notes: number; issues: number }>; keysReady: boolean;
  inventory?: InvStepData | null;
};
