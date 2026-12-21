import type { Feature, Preset } from "./features";
import type { ExBlock, ExCheck } from "./merge";

// What the V2 screens are given. Plain data only, so it can cross from the server to the browser.
export type V2Group = { id: string; name: string; sortOrder: number; criteria: string | null; dependsOn: string[] };
export type V2Module = { id: string; key: string; name: string };
export type V2Review = { id: string; moduleId: string | null; partName: string | null; kind: "missing" | "conflict" | "assumption" | "verify" | "hold"; subject: string; detail: string | null; source: string | null; resolved: boolean; resolution: string | null };
export type V2Step = {
  id: string; title: string; instructions: string | null; notes: string | null; estMinutes: number | null; optional: boolean;
  groupId: string | null; moduleId?: string | null; sortKey: string | null; revision: number; archived: boolean;
  blocks: ExBlock[]; checks: ExCheck[]; requires: string[]; completedInV1: boolean;
};
export type V2Resource = { id: string; kind: string; title: string; url: string | null; path: string | null; currentRevision: number; archived: boolean; refTable: string | null; refId: string | null };
export type V2Result = { status: "in_progress" | "done" | "skipped" | "blocked"; checks: Record<string, boolean>; readings: Record<string, { value?: string }>; stepRevision: number; source: "v2" | "v1"; skipReason: string | null; blockedReason: string | null; completedAt: string | null };
export type V2Project = { id: string; name: string; description: string | null; status: string; presets: Preset[]; features: Feature[]; hasSettings: boolean };
export type V2Build = {
  project: V2Project; groups: V2Group[]; modules: V2Module[]; reviews: V2Review[]; steps: V2Step[]; resources: V2Resource[];
  runId: string | null; results: Record<string, V2Result>; cursor: string | null;
  notes: Record<string, { notes: number; issues: number }>; keysReady: boolean;
};
