// What the assistant may propose, and how an approved proposal becomes a change.
// The model's output is untrusted text: it is parsed, checked against a strict schema, and turned into changes by code here, never executed.
import { z } from "zod";
import { hasActiveContent, validateGuide, type Issue } from "@/lib/build/guide";
import type { ExBlock, ExCheck } from "@/lib/build/merge";
import { checkDisplay, checkPreviewHtml, previewPath } from "@/lib/ai/preview";
import { memoryItemsSchema } from "@/lib/ai/memory";
import { CODE_FIND_MAX, CODE_MAX_EDITS, CODE_NEW_MAX, CODE_REPLACE_MAX, newFileName } from "@/lib/ai/code";

const AUTHORED = ["text", "warning", "action", "troubleshooting", "note"] as const;
const KEPT = new Set(["resource", "media"]); // blocks the assistant cannot author or remove: they point at files, models and photos
const txt = (max: number) => z.string().trim().min(1).max(max).refine((s) => !hasActiveContent(s), "Scripts and active content are not allowed.");
const aiBlock = z.object({ type: z.enum(AUTHORED), text: txt(2000) }).strict();
const aiCheck = z.object({ text: txt(300), required: z.boolean().default(true) }).strict();
const body = { blocks: z.array(aiBlock).min(1, "A step needs at least one block.").max(30), checks: z.array(aiCheck).max(20) };

export const stepContentSchema = z.object({
  kind: z.literal("step_content"), title: txt(120), summary: z.string().trim().max(300).default(""),
  step: z.object({ title: txt(200).optional(), ...body }).strict(),
}).strict();
export const newStepsSchema = z.object({
  kind: z.literal("new_steps"), title: txt(120), summary: z.string().trim().max(300).default(""),
  steps: z.array(z.object({ title: txt(200), ...body }).strict()).min(1).max(12),
}).strict();
// A screen preview: one self-contained page and the size of the screen it imitates. Saved only as a code file when the person applies it.
export const previewSchema = z.object({
  kind: z.literal("preview"), title: txt(120), summary: z.string().trim().max(300).default(""),
  file: z.string().trim().min(1).max(60).refine((f) => previewPath(f) !== null, "Give the preview a short file name."),
  display: z.object({ width: z.number(), height: z.number(), label: z.string().max(80).default("") }).strict()
    .superRefine((d, ctx) => { const c = checkDisplay(d); if (!c.ok) ctx.addIssue({ code: "custom", message: c.error }); }),
  html: z.string().max(120_000).superRefine((h, ctx) => { const c = checkPreviewHtml(h); if (!c.ok) ctx.addIssue({ code: "custom", message: c.error }); }),
}).strict();
// A change to one existing code file, as exact find-and-replace edits. The server fills in resourceId itself, whatever the model wrote.
export const codeChangeSchema = z.object({
  kind: z.literal("code_change"), title: txt(120), summary: z.string().trim().max(300).default(""),
  file: z.string().trim().min(1).max(200),
  // Either exact edits to an existing file, or the whole text of a brand new file (never both).
  edits: z.array(z.object({ find: z.string().min(1).max(CODE_FIND_MAX), replace: z.string().max(CODE_REPLACE_MAX) }).strict()).min(1).max(CODE_MAX_EDITS).optional(),
  body: z.string().min(1).max(CODE_NEW_MAX).optional(),
  resourceId: z.string().uuid().optional(),
}).strict().superRefine((c, ctx) => {
  if ((c.edits === undefined) === (c.body === undefined)) ctx.addIssue({ code: "custom", message: "A code proposal is either edits to an existing file or the text of a new file." });
  if (c.body !== undefined && !newFileName(c.file)) ctx.addIssue({ code: "custom", message: "A new file needs a plain name such as scoreboard.ino (letters, digits, dot, dash, underscore)." });
});
export const proposalSchema = z.discriminatedUnion("kind", [stepContentSchema, newStepsSchema, previewSchema, codeChangeSchema, memoryItemsSchema]);
export type CodeChangeProposal = z.infer<typeof codeChangeSchema>;
export type PreviewProposal = z.infer<typeof previewSchema>;
export type StepContentProposal = z.infer<typeof stepContentSchema>;
export type NewStepsProposal = z.infer<typeof newStepsSchema>;
export type Proposal = z.infer<typeof proposalSchema>;

const FENCE = /```buildlab-proposal[ \t]*\r?\n([\s\S]*?)```/g;
export type Parsed = { prose: string; proposal: Proposal | null; error: string | null; extra: number };
// Splits an answer into the words for the person and at most one proposal. A bad proposal never blocks the words.
export function parseReply(reply: string): Parsed {
  const blocks = [...reply.matchAll(FENCE)];
  const prose = reply.replace(FENCE, "").replace(/\n{3,}/g, "\n\n").trim();
  if (!blocks.length) return { prose: reply.trim(), proposal: null, error: null, extra: 0 };
  let raw: unknown;
  try { raw = JSON.parse(blocks[0][1]); } catch { return { prose, proposal: null, error: "The assistant wrote a proposal that could not be read, so none was saved. Ask it to try again.", extra: blocks.length - 1 }; }
  const v = proposalSchema.safeParse(raw);
  if (!v.success) {
    const m = v.error.issues[0];
    const where = m.path.length ? ` (${m.path.join(".")})` : "";
    return { prose, proposal: null, error: `The assistant's proposal was not accepted${where}: ${m.code === "unrecognized_keys" ? `it used a field it is not allowed to use (${(m as { keys?: string[] }).keys?.join(", ")})` : m.message}. Nothing was saved.`, extra: blocks.length - 1 };
  }
  return { prose, proposal: v.data, error: null, extra: blocks.length - 1 };
}

// ---------------------------------------------------------------- step_content
export type CurrentStep = { title: string; revision: number; blocks: ExBlock[]; checks: ExCheck[] };
type RpcBlock = { id: string; type: string; text: string; payload: Record<string, unknown>; resource_id: string | null; locator: string | null; quantity: number | null; qty_kind: string; captured_revision: number | null };
type RpcCheck = { id: string; kind: "check" | "reading" | "count"; text: string; required: boolean; unit: string | null; min_value: number | null; max_value: number | null };
const norm = (s: string) => s.trim().replace(/\s+/g, " ");

// Builds the step document for v2_write_step. Resource and media blocks and measured readings are never touched: they keep their place and id.
// Wording that did not change keeps its id (so a ticked check stays the same check); the rest is new.
export function stepContentDoc(cur: CurrentStep, p: StepContentProposal, newId: () => string): { title?: string; blocks: RpcBlock[]; checks: RpcCheck[] } {
  const keptB = cur.blocks.map((b, i) => ({ b, i })).filter((x) => KEPT.has(x.b.type));
  const pool = new Map<string, ExBlock[]>();
  for (const b of cur.blocks) if (!KEPT.has(b.type)) { const k = b.type + "\u0000" + norm(b.text); pool.set(k, [...(pool.get(k) ?? []), b]); }
  const authored: RpcBlock[] = p.step.blocks.map((nb) => {
    const hit = pool.get(nb.type + "\u0000" + norm(nb.text))?.shift();
    return hit ? rpcBlock(hit) : { id: newId(), type: nb.type, text: nb.text, payload: {}, resource_id: null, locator: null, quantity: null, qty_kind: "reference", captured_revision: null };
  });
  const blocks = authored.slice();
  for (const { b, i } of keptB) blocks.splice(Math.min(i, blocks.length), 0, rpcBlock(b));

  const keptC = cur.checks.map((c, i) => ({ c, i })).filter((x) => x.c.kind !== "check");
  const cpool = new Map<string, ExCheck[]>();
  for (const c of cur.checks) if (c.kind === "check") { const k = norm(c.text); cpool.set(k, [...(cpool.get(k) ?? []), c]); }
  const checks: RpcCheck[] = p.step.checks.map((nc) => {
    const hit = cpool.get(norm(nc.text))?.shift();
    return { id: hit?.id ?? newId(), kind: "check", text: nc.text, required: nc.required, unit: null, min_value: null, max_value: null };
  });
  for (const { c, i } of keptC) checks.splice(Math.min(i, checks.length), 0, { id: c.id, kind: c.kind === "count" ? "count" : "reading", text: c.text, required: c.required, unit: c.unit, min_value: c.min, max_value: c.max });
  return { ...(p.step.title ? { title: p.step.title } : {}), blocks, checks };
}
function rpcBlock(b: ExBlock): RpcBlock {
  return { id: b.id, type: b.type, text: b.text, payload: b.payload ?? {}, resource_id: b.resourceId, locator: b.locator || null, quantity: b.quantity ?? null, qty_kind: b.qtyKind ?? "reference", captured_revision: b.captured ?? null };
}

// A plain-text picture of a step, used for the before/after preview.
export function stepText(title: string, blocks: { type: string; text: string; resourceId?: string | null }[], checks: { text: string; required: boolean; kind?: string }[]): string {
  const out = [`Title: ${title}`, ""];
  for (const b of blocks) out.push(`[${b.type}] ${KEPT.has(b.type) ? (b.text || "(linked item, kept as is)") : b.text}`);
  if (checks.length) out.push("");
  for (const c of checks) out.push(`${c.kind === "reading" ? "[reading]" : c.kind === "count" ? "[counter]" : "[ ]"} ${c.text}${c.required ? "" : " (optional)"}`);
  return out.join("\n");
}
export function proposedText(cur: CurrentStep, p: StepContentProposal): string {
  const d = stepContentDoc(cur, p, () => "new");
  const title = d.title ?? cur.title;
  return stepText(title, d.blocks.map((b) => ({ type: b.type, text: b.type === "resource" || b.type === "media" ? (cur.blocks.find((x) => x.id === b.id)?.text ?? "") : b.text })), d.checks);
}

// ---------------------------------------------------------------- new_steps -> the guide format the import engine already understands
// The import engine is what applies it, so undo, history and the "nothing is written by a preview" rule are the ones already tested.
export function newStepsGuide(p: NewStepsProposal, proposalId: string, projectTitle: string): { ok: true; text: string; sourceKey: string } | { ok: false; errors: Issue[] } {
  const sourceKey = "ai-" + proposalId.replace(/-/g, "").slice(0, 12).toLowerCase();
  const prefix: Record<string, string> = { troubleshooting: "If something goes wrong: ", note: "Note: " };
  const raw = {
    schemaVersion: 1, sourceKey, projectTitle: projectTitle || "Project", resources: [],
    steps: p.steps.map((s, i) => ({
      id: `s${i + 1}`, title: s.title, requires: [],
      blocks: s.blocks.map((b, j) => ({ id: `s${i + 1}-b${j + 1}`, type: b.type === "troubleshooting" || b.type === "note" ? "text" : b.type, text: (prefix[b.type] ?? "") + b.text })),
      checks: s.checks.map((c, j) => ({ id: `s${i + 1}-c${j + 1}`, text: c.text, required: c.required })),
    })),
  };
  const v = validateGuide(raw);
  return v.ok ? { ok: true, text: JSON.stringify(raw), sourceKey } : v;
}
export function newStepsText(p: NewStepsProposal): string {
  return p.steps.map((s, i) => [`${i + 1}. ${s.title}`, ...s.blocks.map((b) => `   [${b.type}] ${b.text}`), ...s.checks.map((c) => `   [ ] ${c.text}${c.required ? "" : " (optional)"}`)].join("\n")).join("\n\n");
}

// A proposal can only be applied while the step is still the revision it was written against.
export const isStale = (baseRevision: number | null, currentRevision: number | null) => baseRevision == null || currentRevision == null || baseRevision !== currentRevision;
