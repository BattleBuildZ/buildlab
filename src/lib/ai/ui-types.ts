import type { ManifestItem } from "./context";
import type { Level, Mode, ProviderId } from "./types";

export type ConvRow = { id: string; stepId: string | null; title: string; mode: Mode; level: Level; updatedAt: string };
export type PropRow = { id: string; messageId: string | null; kind: "step_content" | "new_steps"; title: string; summary: string; status: "draft" | "applied" | "rejected" | "undone" | "stale"; stepId: string | null; baseRevision: number | null; appliedRevision: number | null; hasBatch: boolean };
export type MsgRow = { id: string; role: "user" | "assistant"; content: string; manifest: ManifestItem[] | null; createdAt: string };
export type ConvDetail = { conv: ConvRow; messages: MsgRow[]; proposals: PropRow[] };
export type PanelStatus =
  | { state: "off" | "setup"; reason: string }
  | { state: "ready"; enabled: boolean; projectEnabled: boolean; problem: string | null; provider: ProviderId; model: string; level: Level; limitCents: number; spentMicros: number; providers: ProviderId[]; canWrite: boolean };
export type PreviewData = { kind: "step_content"; stale: boolean; currentRevision: number | null; before: string; after: string; stepTitle: string } | { kind: "new_steps"; text: string; count: number };
