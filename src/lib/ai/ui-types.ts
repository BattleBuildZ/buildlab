import type { ManifestItem } from "./context";
import type { Hunk } from "./code";
import type { Level, Mode, ProviderId } from "./types";

export type ConvRow = { id: string; stepId: string | null; title: string; mode: Mode; level: Level; updatedAt: string };
export type PropRow = { id: string; messageId: string | null; kind: "step_content" | "new_steps" | "preview" | "code_change"; title: string; summary: string; status: "draft" | "applied" | "rejected" | "undone" | "stale"; stepId: string | null; baseRevision: number | null; appliedRevision: number | null; hasBatch: boolean };
export type MsgRow = { id: string; role: "user" | "assistant"; content: string; manifest: ManifestItem[] | null; createdAt: string };
export type ConvDetail = { conv: ConvRow; messages: MsgRow[]; proposals: PropRow[] };
export type PanelStatus =
  | { state: "off" | "setup"; reason: string }
  | { state: "ready"; enabled: boolean; projectEnabled: boolean; problem: string | null; provider: ProviderId; model: string; level: Level; limitCents: number; spentMicros: number; providers: ProviderId[] };
export type PreviewData = { kind: "step_content"; stale: boolean; currentRevision: number | null; before: string; after: string; stepTitle: string } | { kind: "new_steps"; text: string; count: number }
  | { kind: "code_change"; isNew: boolean; shownLines: number; fileId: string; file: string; stale: boolean; currentRevision: number; hunks: Hunk[]; added: number; removed: number; tooBig: boolean; problem: string | null }
  | { kind: "preview"; html: string; width: number; height: number; label: string; file: string; stale: boolean; exists: boolean };
// A screen preview shown in the workspace: the page, the screen size, and where it stands.
export type ScreenPreview = { proposalId: string | null; title: string; file: string; html: string; width: number; height: number; label: string; status: "draft" | "applied" | "saved"; resourceId: string | null };

export type CodeFileRow = { id: string; title: string; path: string | null; currentRevision: number; updatedAt: string; isPreview: boolean };
export type CodeFileData = { id: string; title: string; path: string | null; revision: number; currentRevision: number; body: string; revisions: { revision: number; note: string; createdAt: string }[] };
