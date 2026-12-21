import { buildAppendPlan, buildImportPlan, type Choices, type Destination, type Plan, type RpcPlan, NO_CHOICES } from "@/lib/build/merge";
import { digest, slug, unsafePath, validateGuideText, type Doc, type Issue } from "@/lib/build/guide";
import { parseMarkdown, type SplitRule } from "@/lib/build/markdown";
import { templateById } from "@/lib/build/templates";
import { loadImportState, type Supa } from "./build-data";

export type ImportInput = {
  kind: "auto" | "paste" | "markdown" | "json" | "template";
  text?: string; templateId?: string; sourceKey?: string; split?: SplitRule; projectTitle?: string;
  files?: Record<string, string>;
  dest?: Destination; choices?: Partial<Choices>;
};
export const LIMITS = { text: 1_000_000, file: 600_000, files: 40, total: 2_000_000 };

export type Prepared = { ok: true; doc: Doc; sourceKey: string; kind: "paste" | "markdown" | "json" | "template"; text: string; files: Record<string, string>; digest: string } | { ok: false; errors: Issue[] };

// Turns what the person gave us (JSON, Markdown, pasted text or a template) into the one internal document. Writes nothing.
export function prepareSource(input: ImportInput): Prepared {
  const files: Record<string, string> = {};
  let total = 0, count = 0;
  for (const [p, c] of Object.entries(input.files ?? {})) {
    const bad = unsafePath(p);
    if (bad) return { ok: false, errors: [{ path: `files.${p}`, message: `File "${p}": ${bad}` }] };
    if (typeof c !== "string" || c.length > LIMITS.file) return { ok: false, errors: [{ path: `files.${p}`, message: `File "${p}" is too large (limit ${LIMITS.file / 1000} KB of text).` }] };
    total += c.length; count++;
    files[p] = c;
  }
  if (count > LIMITS.files || total > LIMITS.total) return { ok: false, errors: [{ path: "files", message: "Too many or too large companion files." }] };

  if (input.kind === "template") {
    const t = input.templateId ? templateById(input.templateId) : undefined;
    if (!t) return { ok: false, errors: [{ path: "template", message: "Unknown template." }] };
    const f = { ...t.files, ...files };
    return { ok: true, doc: t.doc, sourceKey: t.doc.sourceKey, kind: "template", text: `template:${t.id}`, files: f, digest: digest(`template:${t.id}\n${JSON.stringify(f)}`) };
  }
  const text = input.text ?? "";
  if (text.length > LIMITS.text) return { ok: false, errors: [{ path: "text", message: "That is too much text for one import (limit 1 MB)." }] };
  if (!text.trim()) return { ok: false, errors: [{ path: "text", message: "Paste some text or choose a file first." }] };
  const kind = input.kind === "auto" ? (/^\s*\{/.test(text) ? "json" : "markdown") : input.kind;
  const fileDigest = digest(JSON.stringify(Object.entries(files).sort()));
  if (kind === "json") {
    const v = validateGuideText(text);
    if (!v.ok) return { ok: false, errors: v.errors };
    return { ok: true, doc: v.doc, sourceKey: v.doc.sourceKey, kind: "json", text, files, digest: digest(text + fileDigest) };
  }
  const heading = /^#\s+(.+)$/m.exec(text)?.[1];
  const key = slug(input.sourceKey?.trim() || heading || "pasted-guide");
  const doc = parseMarkdown(text, { sourceKey: key, split: input.split, projectTitle: input.projectTitle });
  if (!doc.steps.length) return { ok: false, errors: [{ path: "text", message: "No steps were found. Try a different way of splitting the text." }] };
  return { ok: true, doc, sourceKey: key, kind: kind === "paste" ? "paste" : "markdown", text, files, digest: digest(text + `|${input.split ?? "h2"}|` + fileDigest) };
}

export type Computed =
  | { ok: false; errors: Issue[] }
  | { ok: true; prepared: Extract<Prepared, { ok: true }>; mode: "sequence"; plan: Plan }
  | { ok: true; prepared: Extract<Prepared, { ok: true }>; mode: "step"; append: ReturnType<typeof buildAppendPlan>; stepTitle: string };

// Reads the project fresh and works out what applying would do. Used for the preview and again at apply time, so a stale preview cannot be applied.
export async function computeImport(supabase: Supa, projectId: string, input: ImportInput): Promise<Computed> {
  const prepared = prepareSource(input);
  if (!prepared.ok) return prepared;
  const dest: Destination = input.dest ?? { mode: "sequence", after: "end" };
  const choices: Choices = { ...NO_CHOICES, ...(input.choices ?? {}), step: { ...(input.choices?.step ?? {}) }, match: { ...(input.choices?.match ?? {}) }, resource: { ...(input.choices?.resource ?? {}) }, resourceConflict: { ...(input.choices?.resourceConflict ?? {}) } };
  if (dest.mode === "step") {
    const all = await loadImportState(supabase, projectId, "__append__");
    const step = all.steps.find((s) => s.id === dest.stepId && !s.archived);
    if (!step) return { ok: false, errors: [{ path: "dest", message: "That step no longer exists." }] };
    const append = buildAppendPlan({ step, doc: prepared.doc, files: prepared.files, newId: () => crypto.randomUUID(), resources: all.resources });
    return { ok: true, prepared, mode: "step", append, stepTitle: step.title };
  }
  const state = await loadImportState(supabase, projectId, prepared.sourceKey);
  const plan = buildImportPlan({ state, doc: prepared.doc, files: prepared.files, dest, choices, sourceDigest: prepared.digest, newId: () => crypto.randomUUID() });
  return { ok: true, prepared, mode: "sequence", plan };
}
export type { RpcPlan };
