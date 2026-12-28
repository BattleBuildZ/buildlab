// Project memory: what a project has settled. Decisions, named measurements, and requirements or notes.
// Pure: no database. The same checks are used for items you type and items the Assistant proposes.
import { z } from "zod";
import { hasActiveContent } from "@/lib/build/guide";

export const MEMORY_KINDS = ["decision", "measurement", "note"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];
export const MEMORY_LABEL: Record<MemoryKind, string> = { decision: "Decision", measurement: "Measurement", note: "Requirement or note" };
export const MEMORY_PLURAL: Record<MemoryKind, string> = { decision: "Decisions", measurement: "Measurements", note: "Requirements and notes" };
export const MEMORY_MAX = 100;                 // active items per project
export const MM_PER_IN = 25.4;
const MAX_MM = 100_000;

export const MEMORY_SETUP = "Project memory is not set up on this database yet. Run migration 0022 (supabase/pending/0022_project_memory.sql).";

const txt = (max: number) => z.string().trim().min(1).max(max).refine((s) => !hasActiveContent(s), "Scripts and active content are not allowed.");

// One item. A measurement gives its size as millimetres OR inches (not both), and the other is calculated; any other kind has no size.
export const memoryItemSchema = z.object({
  kind: z.enum(MEMORY_KINDS),
  title: txt(200),
  detail: txt(2000).optional(),
  mm: z.number().positive("A size must be more than zero.").max(MAX_MM).optional(),
  inch: z.number().positive("A size must be more than zero.").max(MAX_MM / MM_PER_IN).optional(),
}).strict().superRefine((m, ctx) => {
  const sizes = Number(m.mm !== undefined) + Number(m.inch !== undefined);
  if (m.kind === "measurement" && sizes !== 1) ctx.addIssue({ code: "custom", message: "A measurement needs one size, in mm or in inches." });
  if (m.kind !== "measurement" && sizes > 0) ctx.addIssue({ code: "custom", message: "Only a measurement has a size." });
});
export type MemoryItem = z.infer<typeof memoryItemSchema>;

export const memoryItemsSchema = z.object({
  kind: z.literal("memory_items"), title: txt(120), summary: z.string().trim().max(300).default(""),
  items: z.array(memoryItemSchema).min(1, "Give at least one item.").max(8, "At most 8 items in one proposal."),
}).strict();
export type MemoryItemsProposal = z.infer<typeof memoryItemsSchema>;

/** The size in millimetres as it is stored (three decimals), or null for items without one. Inches are converted exactly. */
export function memoryMm(m: Pick<MemoryItem, "mm" | "inch">): number | null {
  const v = m.mm !== undefined ? m.mm : m.inch !== undefined ? m.inch * MM_PER_IN : null;
  return v === null ? null : Math.round(v * 1000) / 1000;
}
/** The database columns for an item. */
export const memoryRow = (m: MemoryItem) => ({ kind: m.kind, title: m.title, detail: m.detail ?? null, value_mm: m.kind === "measurement" ? memoryMm(m) : null });
/** Two items are the same when they have the same kind and the same title, ignoring case and spacing. */
export const memoryKey = (m: { kind: string; title: string }) => `${m.kind}\u0000${m.title.trim().replace(/\s+/g, " ").toLowerCase()}`;
