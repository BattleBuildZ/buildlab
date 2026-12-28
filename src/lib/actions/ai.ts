"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { buildContext, type ManifestItem } from "@/lib/ai/context";
import { systemPrompt } from "@/lib/ai/prompt";
import { newStepsGuide, newStepsText, parseReply, proposedText, stepContentDoc, stepText, isStale, proposalSchema, type CurrentStep, type CodeChangeProposal, type NewStepsProposal, type PreviewProposal, type Proposal, type StepContentProposal } from "@/lib/ai/proposal";
import { PREVIEW_DIR, checkPreviewHtml, isPreviewPath, previewPath } from "@/lib/ai/preview";
import { applyCodeEdits, diffHunks, nameTaken, newFileHunks, newFileName, resolveCodeFile, type CodeFileRef } from "@/lib/ai/code";
import { MEMORY_MAX, MEMORY_SETUP, memoryKey, memoryMm, memoryRow, type MemoryItemsProposal } from "@/lib/ai/memory";
import { both } from "@/lib/ai/context";
import { aiFlag, checkBudget, costMicros, getProvider, modelFor, worstCaseMicros } from "@/lib/ai/providers";
import { AiError, LEVELS, MODES, PROVIDERS, canApplyIn, canPropose, type Level, type Mode, type ProviderId } from "@/lib/ai/types";
import type { ConvDetail, ConvRow, MsgRow, PanelStatus, PlanData, PreviewData, PropRow, ScreenPreview, CodeFileRow, CodeFileData } from "@/lib/ai/ui-types";
import type { ActionResult } from "@/lib/result";
import { AI_SETUP, loadContextData, loadStatus, providerUsable, spentThisMonth } from "@/lib/server/ai-data";
import { isMissing } from "@/lib/server/db";
import { computeImport } from "@/lib/server/build-import";
import { UUID, loadBuild, isSetup, progressOf, resumeStep, rpcMessage, type Supa } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const uuid = z.string().uuid();
const refresh = (projectId?: string) => { revalidatePath("/", "layout"); if (projectId) revalidatePath(`/projects/${projectId}`, "layout"); };

// Everything here needs the AI switch.
async function read(): Promise<{ ok: true; supabase: Supa } | { ok: false; error: string }> {
  if (!aiFlag()) return fail("The AI assistant is switched off on this server.");
  return { ok: true, supabase: await createClient() };
}
const gate = read;
const dbFail = (e: { code?: string; message?: string; details?: string | null } | null) => (e && isMissing(e) ? AI_SETUP : rpcMessage(e).message);

/* ------------------------------------------------------------------ status and settings */

export async function aiPanelStatus(projectId: string | null): Promise<PanelStatus> {
  if (!aiFlag()) return { state: "off", reason: "The AI assistant is switched off on this server." };
  try {
    const s = await loadStatus(await createClient(), projectId && UUID.test(projectId) ? projectId : null);
    if (s.state !== "ready") return s;
    return { state: "ready", enabled: s.settings.enabled, projectEnabled: s.projectEnabled, problem: s.problem, provider: s.settings.provider, model: s.settings.model, level: s.settings.level, limitCents: s.settings.limitCents, spentMicros: s.spentMicros, providers: s.providers };
  } catch (e) { return { state: "setup", reason: (e as Error).message }; }
}

const settingsSchema = z.object({
  enabled: z.boolean(), provider: z.enum(PROVIDERS), model: z.string().trim().max(100).default(""),
  level: z.enum(LEVELS), limitCents: z.number().int().min(0).max(1_000_000),
});
export async function aiSaveSettings(input: unknown): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  const p = settingsSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "Check the settings and try again.");
  if (p.data.provider === "mock" && !providerUsable("mock")) return fail("The test provider is not available here.");
  const { error } = await g.supabase.from("ai_settings").upsert({ enabled: p.data.enabled, provider: p.data.provider, model: p.data.model || null, default_level: p.data.level, monthly_limit_cents: p.data.limitCents, updated_at: new Date().toISOString() }, { onConflict: "owner_id" });
  if (error) return fail(dbFail(error));
  refresh();
  return { ok: true };
}

export async function aiSetProject(projectId: string, enabled: boolean): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  if (!uuid.safeParse(projectId).success) return fail("Unknown project.");
  const { data, error } = await g.supabase.from("project_ai_settings").upsert({ project_id: projectId, enabled: !!enabled, updated_at: new Date().toISOString() }, { onConflict: "project_id" }).select("project_id");
  if (error || (data ?? []).length !== 1) return fail(error ? dbFail(error) : "That project no longer exists.");
  refresh(projectId);
  return { ok: true };
}

/* ------------------------------------------------------------------ conversations */

const convRow = (r: { id: string; step_id: string | null; title: string; mode: string; level: string; updated_at: string }): ConvRow => ({ id: r.id, stepId: r.step_id, title: r.title, mode: r.mode as Mode, level: r.level as Level, updatedAt: r.updated_at });

export async function aiListConversations(projectId: string): Promise<ActionResult<ConvRow[]>> {
  const g = await read(); if (!g.ok) return g;
  if (!uuid.safeParse(projectId).success) return fail("Unknown project.");
  const { data, error } = await g.supabase.from("ai_conversations").select("id,step_id,title,mode,level,updated_at").eq("project_id", projectId).is("archived_at", null).order("updated_at", { ascending: false }).limit(60);
  if (error) return fail(dbFail(error));
  return { ok: true, data: (data ?? []).map(convRow) };
}

export async function aiLoadConversation(conversationId: string): Promise<ActionResult<ConvDetail>> {
  const g = await read(); if (!g.ok) return g;
  if (!uuid.safeParse(conversationId).success) return fail("Unknown conversation.");
  const { supabase } = g;
  const [c, m, p] = await Promise.all([
    supabase.from("ai_conversations").select("id,step_id,title,mode,level,updated_at").eq("id", conversationId).maybeSingle(),
    supabase.from("ai_messages").select("id,role,content,context,created_at").eq("conversation_id", conversationId).order("created_at").limit(200),
    supabase.from("ai_proposals").select("id,message_id,kind,title,summary,status,step_id,base_revision,applied_revision,import_batch_id").eq("conversation_id", conversationId).order("created_at").limit(100),
  ]);
  for (const r of [c, m, p]) if (r.error) return fail(dbFail(r.error));
  if (!c.data) return fail("That conversation no longer exists.");
  return { ok: true, data: {
    conv: convRow(c.data),
    messages: (m.data ?? []).map((x): MsgRow => ({ id: x.id, role: x.role as "user" | "assistant", content: x.content, manifest: ((x.context as { manifest?: ManifestItem[] })?.manifest ?? null), createdAt: x.created_at })),
    proposals: (p.data ?? []).map((x): PropRow => ({ id: x.id, messageId: x.message_id, kind: x.kind as PropRow["kind"], title: x.title, summary: x.summary ?? "", status: x.status as PropRow["status"], stepId: x.step_id, baseRevision: x.base_revision, appliedRevision: x.applied_revision, hasBatch: !!x.import_batch_id })),
  } };
}

export async function aiSetConversation(conversationId: string, patch: { mode?: Mode; level?: Level }): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  const p = z.object({ mode: z.enum(MODES).optional(), level: z.enum(LEVELS).optional() }).safeParse(patch);
  if (!p.success || !uuid.safeParse(conversationId).success) return fail("Unknown conversation.");
  const upd: Record<string, string> = {}; if (p.data.mode) upd.mode = p.data.mode; if (p.data.level) upd.level = p.data.level;
  if (!Object.keys(upd).length) return { ok: true };
  const { data, error } = await g.supabase.from("ai_conversations").update(upd).eq("id", conversationId).select("id");
  if (error || (data ?? []).length !== 1) return fail(error ? dbFail(error) : "That conversation no longer exists.");
  return { ok: true };
}

export async function aiArchiveConversation(conversationId: string): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  if (!uuid.safeParse(conversationId).success) return fail("Unknown conversation.");
  const { data, error } = await g.supabase.from("ai_conversations").update({ archived_at: new Date().toISOString() }).eq("id", conversationId).select("id");
  if (error || (data ?? []).length !== 1) return fail(error ? dbFail(error) : "That conversation no longer exists.");
  return { ok: true };
}

/* ------------------------------------------------------------------ sending a message */

const sendSchema = z.object({
  projectId: z.string().uuid(), stepId: z.string().uuid().nullable(), conversationId: z.string().uuid().nullable(),
  mode: z.enum(MODES), level: z.enum(LEVELS), text: z.string().trim().min(1, "Write a question first.").max(4000, "Keep the question under 4,000 characters."),
});
const HISTORY = 12;

export async function aiSend(input: unknown): Promise<ActionResult<{ conversationId: string; blocked: boolean; notice: string | null }>> {
  const g = await gate(); if (!g.ok) return g;
  const p = sendSchema.safeParse(input); if (!p.success) return fail(p.error.issues[0]?.message ?? "That could not be sent.");
  const { supabase } = g;
  const { projectId, text } = p.data;

  // 1. Is the assistant allowed to answer right now?
  let status; try { status = await loadStatus(supabase, projectId); } catch (e) { return fail((e as Error).message); }
  if (status.state !== "ready") return fail(status.reason);
  if (status.problem) return fail(status.problem);
  const { settings } = status;
  const model = modelFor(settings.provider, settings.model);

  // 2. The conversation: new, or an existing one for this project. Its step and its mode are the ones stored, not the ones the page claims.
  let conv: ConvRow; let stepId: string | null;
  if (p.data.conversationId) {
    const r = await supabase.from("ai_conversations").select("id,project_id,step_id,title,mode,level,updated_at,provider,model").eq("id", p.data.conversationId).maybeSingle();
    if (r.error) return fail(dbFail(r.error));
    if (!r.data || r.data.project_id !== projectId) return fail("That conversation no longer exists.");
    conv = convRow(r.data); stepId = r.data.step_id;
  } else {
    stepId = p.data.stepId;
    if (stepId) { const s = await supabase.from("build_steps").select("id").eq("id", stepId).eq("project_id", projectId).maybeSingle(); if (!s.data) return fail("That step no longer exists."); }
    const ins = await supabase.from("ai_conversations").insert({ project_id: projectId, step_id: stepId, title: text.replace(/\s+/g, " ").slice(0, 80), mode: p.data.mode, level: p.data.level, provider: settings.provider, model }).select("id,step_id,title,mode,level,updated_at");
    if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error ? dbFail(ins.error) : "The conversation was not saved.");
    conv = convRow(ins.data![0]);
  }
  const mode = conv.mode, level = conv.level;

  // 3. What the assistant is shown, built fresh from the project right now.
  let data; try { data = await loadContextData(supabase, projectId, stepId); } catch (e) { return fail((e as Error).message); }
  if (!data) return fail("That project could not be read.");
  const ctx = buildContext(data);
  const step = data.steps.find((s) => s.id === stepId) ?? null;
  const system = systemPrompt({ mode, level, projectContext: ctx.text, stepId: step?.id ?? null, stepRevision: step?.revision ?? null });
  const hist = await supabase.from("ai_messages").select("role,content").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(HISTORY);
  if (hist.error) return fail(dbFail(hist.error));
  const history = (hist.data ?? []).reverse().map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  const messages = [...history, { role: "user" as const, content: text }];
  const maxTokens = canPropose(mode) ? 3000 : 1500;

  // 4. The spending limit is checked before the call, using a worst case, and recorded either way.
  const worst = worstCaseMicros(model, system.length + messages.reduce((n, m) => n + m.content.length, 0), maxTokens);
  const spent = await spentThisMonth(supabase);
  const budget = checkBudget({ spentMicros: spent, limitCents: settings.limitCents, worstCaseMicros: worst });
  if (!budget.ok) {
    await supabase.from("ai_usage").insert({ project_id: projectId, conversation_id: conv.id, provider: settings.provider, model, status: "blocked", error: budget.reason.slice(0, 500) });
    return { ok: true, data: { conversationId: conv.id, blocked: true, notice: budget.reason } };
  }

  // 5. The question is saved first, so it is never lost if the provider fails.
  const um = await supabase.from("ai_messages").insert({ project_id: projectId, conversation_id: conv.id, role: "user", content: text }).select("id");
  if (um.error) return fail(dbFail(um.error));

  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 90_000);
  let result;
  try {
    result = await getProvider(settings.provider).complete({ model, system, messages, maxTokens, signal: ac.signal });
  } catch (e) {
    const msg = e instanceof AiError ? e.message : "The assistant could not answer.";
    await supabase.from("ai_usage").insert({ project_id: projectId, conversation_id: conv.id, provider: settings.provider, model, status: "error", error: msg.slice(0, 500) });
    refresh(projectId);
    return { ok: true, data: { conversationId: conv.id, blocked: true, notice: msg } };
  } finally { clearTimeout(timer); }

  const cost = costMicros(result.model || model, result.inputTokens, result.outputTokens);
  const us = await supabase.from("ai_usage").insert({ project_id: projectId, conversation_id: conv.id, provider: settings.provider, model: result.model || model, input_tokens: result.inputTokens, output_tokens: result.outputTokens, cost_micros: cost, status: "ok" }).select("id");
  const usageId = us.data?.[0]?.id ?? null;

  // 6. Words are saved. A proposal is saved only if the mode allows it and it passes the strict check.
  const parsed = parseReply(result.text);
  let notice: string | null = parsed.error;
  const prose = parsed.prose || "(The assistant sent only a proposal.)";
  if (parsed.proposal && !canPropose(mode)) { notice = "The assistant offered a change, but this conversation is in Ask mode, so nothing was saved. Switch to Suggest mode to get proposals."; parsed.proposal = null; }
  if (parsed.proposal?.kind === "step_content" && !step) { notice = "A change to a step needs a step. Open a conversation from a step to get one."; parsed.proposal = null; }
  let previewBase: number | null = null;
  if (parsed.proposal?.kind === "preview") {
    const f = await findPreviewFile(supabase, projectId, previewPath(parsed.proposal.file) ?? "");
    if (!f.ok) { notice = f.error; parsed.proposal = null; } else previewBase = f.file && f.file.rev > 0 ? f.file.rev : null;
  }
  let codeBase: number | null = null;
  if (parsed.proposal?.kind === "code_change") {
    const cp = parsed.proposal;
    const l = await listCodeFiles(supabase, projectId);
    if (cp.body !== undefined) {
      // A brand new file: a plain name that is not taken. It becomes a file only when the person applies it.
      const nm = newFileName(cp.file);
      if (!l.ok) { notice = l.error; parsed.proposal = null; }
      else if (!nm) { notice = "The assistant gave the new file a name that cannot be used, so nothing was saved."; parsed.proposal = null; }
      else if (nameTaken(l.files, nm)) { notice = `A file called ${nm} already exists in this project, so nothing was saved. Ask for a change to that file instead, or a different name.`; parsed.proposal = null; }
      else parsed.proposal = { ...cp, file: nm };
    } else {
    const m = l.ok ? resolveCodeFile(l.files, cp.file) : null;
    const body = m && m.ok ? await codeBody(supabase, m.file.id, m.file.currentRevision) : null;
    if (!l.ok) { notice = l.error; parsed.proposal = null; }
    else if (m && !m.ok) { notice = m.error; parsed.proposal = null; }
    else if (body === null) { notice = "The file's current text could not be read, so nothing was saved."; parsed.proposal = null; }
    else if (m && m.ok) {
      const a = applyCodeEdits(body, cp.edits ?? []);
      if (!a.ok) { notice = `The assistant's code change did not fit the file, so none was saved (${a.error}) Ask it to try again.`; parsed.proposal = null; }
      else { codeBase = m.file.currentRevision; parsed.proposal = { ...cp, resourceId: m.file.id }; }
    }
    }
  }
  if (parsed.extra > 0) notice = (notice ? notice + " " : "") + "The assistant sent more than one proposal. Only the first was kept.";
  const am = await supabase.from("ai_messages").insert({ project_id: projectId, conversation_id: conv.id, role: "assistant", content: prose, context: { manifest: ctx.manifest, truncated: ctx.truncated, level, mode }, usage_id: usageId }).select("id");
  if (am.error || (am.data ?? []).length !== 1) return fail(am.error ? dbFail(am.error) : "The answer was not saved.");
  if (parsed.proposal) {
    const pr = parsed.proposal;
    const ins = await supabase.from("ai_proposals").insert({
      project_id: projectId, conversation_id: conv.id, message_id: am.data![0].id, step_id: pr.kind === "step_content" ? step!.id : null, kind: pr.kind, title: pr.title, summary: pr.summary || null,
      payload: pr, base_revision: pr.kind === "step_content" ? step!.revision : pr.kind === "preview" ? previewBase : pr.kind === "code_change" ? codeBase : null,
    });
    if (ins.error) notice = pr.kind === "memory_items" && ins.error.code === "23514" ? "The answer was saved, but it cannot offer project memory yet. " + MEMORY_SETUP : "The answer was saved, but its proposed change could not be: " + dbFail(ins.error);
  }
  await supabase.from("ai_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conv.id);
  refresh(projectId);
  return { ok: true, data: { conversationId: conv.id, blocked: false, notice } };
}

/* ------------------------------------------------------------------ screen previews are saved as code files under preview/ */

type PreviewFile = { id: string; rev: number };
async function findPreviewFile(supabase: Supa, projectId: string, path: string): Promise<{ ok: true; file: PreviewFile | null } | { ok: false; error: string }> {
  const r = await supabase.from("resources").select("id,current_revision").eq("project_id", projectId).eq("kind", "code").eq("path", path).is("archived_at", null).limit(1);
  if (r.error) return fail(dbFail(r.error));
  const x = r.data?.[0];
  return { ok: true, file: x ? { id: x.id as string, rev: Number(x.current_revision) } : null };
}

/* ------------------------------------------------------------------ code files the assistant may change */

async function listCodeFiles(supabase: Supa, projectId: string): Promise<{ ok: true; files: (CodeFileRef & { updatedAt: string })[] } | { ok: false; error: string }> {
  const r = await supabase.from("resources").select("id,title,path,current_revision,updated_at").eq("project_id", projectId).eq("kind", "code").is("archived_at", null).order("title").limit(300);
  if (r.error) return fail(dbFail(r.error));
  return { ok: true, files: (r.data ?? []).map((x) => ({ id: x.id as string, title: x.title as string, path: (x.path as string | null) ?? null, currentRevision: Number(x.current_revision), updatedAt: x.updated_at as string })) };
}
async function codeBody(supabase: Supa, resourceId: string, revision: number): Promise<string | null> {
  const r = await supabase.from("resource_revisions").select("body").eq("resource_id", resourceId).eq("revision", revision).maybeSingle();
  return r.error || !r.data ? null : ((r.data.body as string | null) ?? "");
}
// The file a stored code proposal points at, checked again now: it must still be this project's, live, and not a screen preview.
async function codeTarget(supabase: Supa, projectId: string, p: CodeChangeProposal): Promise<{ ok: true; file: CodeFileRef; body: string } | { ok: false; error: string }> {
  if (!p.resourceId) return fail("That proposal does not say which file it changes.");
  const l = await listCodeFiles(supabase, projectId); if (!l.ok) return l;
  const f = l.files.find((x) => x.id === p.resourceId);
  if (!f) return fail("That file no longer exists in this project.");
  if (isPreviewPath(f.path)) return fail("That file is a screen preview, so it cannot be changed this way.");
  const body = f.currentRevision > 0 ? await codeBody(supabase, f.id, f.currentRevision) : null;
  if (body === null) return fail("The file's current text could not be read.");
  return { ok: true, file: f, body };
}

/* ------------------------------------------------------------------ proposals: preview, apply, undo, reject */

type ProposalRecord = { id: string; project_id: string; conversation_id: string; step_id: string | null; kind: string; title: string; payload: unknown; base_revision: number | null; status: string; applied_revision: number | null; import_batch_id: string | null };
async function loadProposal(supabase: Supa, id: string): Promise<{ ok: true; rec: ProposalRecord; proposal: Proposal; mode: Mode } | { ok: false; error: string }> {
  if (!uuid.safeParse(id).success) return fail("Unknown proposal.");
  const r = await supabase.from("ai_proposals").select("id,project_id,conversation_id,step_id,kind,title,payload,base_revision,status,applied_revision,import_batch_id").eq("id", id).maybeSingle();
  if (r.error) return fail(dbFail(r.error));
  if (!r.data) return fail("That proposal no longer exists.");
  // Stored payloads are checked again: the database is not trusted to hold only what the validator allowed.
  const v = proposalSchema.safeParse(r.data.payload);
  if (!v.success) return fail("That proposal is not valid and cannot be used.");
  const c = await supabase.from("ai_conversations").select("mode").eq("id", r.data.conversation_id).maybeSingle();
  return { ok: true, rec: r.data as ProposalRecord, proposal: v.data, mode: (c.data?.mode as Mode) ?? "ask" };
}
async function liveStep(supabase: Supa, projectId: string, stepId: string): Promise<CurrentStep | null> {
  const b = await loadBuild(supabase, projectId);
  if (!b || isSetup(b)) return null;
  const s = b.steps.find((x) => x.id === stepId && !x.archived);
  return s ? { title: s.title, revision: s.revision, blocks: s.blocks, checks: s.checks } : null;
}

export async function aiPreviewProposal(proposalId: string): Promise<ActionResult<PreviewData>> {
  const g = await read(); if (!g.ok) return g;
  const l = await loadProposal(g.supabase, proposalId); if (!l.ok) return l;
  const { proposal, rec } = l;
  if (proposal.kind === "new_steps") return { ok: true, data: { kind: "new_steps", text: newStepsText(proposal), count: proposal.steps.length } };
  if (proposal.kind === "memory_items") {
    const fresh = await freshMemory(g.supabase, rec.project_id, proposal); if (!fresh.ok) return fresh;
    const line = (m: MemoryItemsProposal["items"][number]) => `${m.kind === "decision" ? "Decision" : m.kind === "measurement" ? "Measurement" : "Note"}: ${m.title}${m.kind === "measurement" ? ` = ${both(memoryMm(m), null)}` : ""}${m.detail ? ` (${m.detail})` : ""}`;
    return { ok: true, data: { kind: "memory_items", lines: fresh.items.map(line), skipped: proposal.items.length - fresh.items.length, full: fresh.items.length > fresh.room } };
  }
  if (proposal.kind === "preview") {
    const path = previewPath(proposal.file) ?? "";
    const f = await findPreviewFile(g.supabase, rec.project_id, path); if (!f.ok) return f;
    const stale = rec.status === "draft" && (rec.base_revision ?? 0) !== (f.file?.rev ?? 0);
    return { ok: true, data: { kind: "preview", html: proposal.html, width: proposal.display.width, height: proposal.display.height, label: proposal.display.label, file: path, stale, exists: !!f.file } };
  }
  if (proposal.kind === "code_change" && proposal.body !== undefined) {
    const l = await listCodeFiles(g.supabase, rec.project_id); if (!l.ok) return l;
    const taken = nameTaken(l.files, proposal.file);
    const h = newFileHunks(proposal.body);
    return { ok: true, data: { kind: "code_change", isNew: true, fileId: "", file: proposal.file, stale: rec.status === "draft" && taken, currentRevision: 0, hunks: h.hunks, added: h.added, removed: 0, tooBig: false, shownLines: h.hunks[0].lines.length, problem: taken ? `A file called ${proposal.file} now exists.` : null } };
  }
  if (proposal.kind === "code_change") {
    const t = await codeTarget(g.supabase, rec.project_id, proposal); if (!t.ok) return t;
    const a = applyCodeEdits(t.body, proposal.edits ?? []);
    const stale = rec.status === "draft" && (rec.base_revision !== t.file.currentRevision || !a.ok);
    const h = a.ok ? diffHunks(t.body, a.text) : { hunks: [], added: 0, removed: 0, tooBig: false };
    return { ok: true, data: { kind: "code_change", isNew: false, shownLines: 0, fileId: t.file.id, file: t.file.title, stale, currentRevision: t.file.currentRevision, hunks: h.hunks, added: h.added, removed: h.removed, tooBig: h.tooBig, problem: a.ok ? null : a.error } };
  }
  const cur = rec.step_id ? await liveStep(g.supabase, rec.project_id, rec.step_id) : null;
  if (!cur) return fail("That step no longer exists.");
  // The "before" shown is the step as it is now, so what you review is what would change.
  return { ok: true, data: { kind: "step_content", stale: isStale(rec.base_revision, cur.revision), currentRevision: cur.revision, stepTitle: cur.title, before: stepText(cur.title, cur.blocks, cur.checks), after: proposedText(cur, proposal as StepContentProposal) } };
}

export async function aiRejectProposal(proposalId: string): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  if (!uuid.safeParse(proposalId).success) return fail("Unknown proposal.");
  const { data, error } = await g.supabase.from("ai_proposals").update({ status: "rejected", decided_at: new Date().toISOString() }).eq("id", proposalId).eq("status", "draft").select("project_id");
  if (error) return fail(dbFail(error));
  if ((data ?? []).length !== 1) return fail("That proposal is not waiting for a decision.");
  refresh(data![0].project_id);
  return { ok: true };
}

// The only way an assistant proposal changes anything. It runs only on an explicit click, only in Apply mode, only on a draft,
// and a step change only if the step is still at the revision the proposal was written for.
export async function aiApplyProposal(proposalId: string): Promise<ActionResult<{ revision?: number; batchId?: string }>> {
  const g = await gate(); if (!g.ok) return g;
  const { supabase } = g;
  const l = await loadProposal(supabase, proposalId); if (!l.ok) return l;
  const { rec, proposal, mode } = l;
  if (!canApplyIn(mode)) return fail("This conversation is not in Apply mode. Switch to Apply mode to apply a reviewed change.");
  if (rec.status !== "draft") return fail(rec.status === "applied" ? "That change was already applied." : "That proposal is no longer waiting to be applied.");

  if (proposal.kind === "preview") return applyPreview(supabase, rec, proposal);
  if (proposal.kind === "code_change") return applyCodeChange(supabase, rec, proposal);
  if (proposal.kind === "memory_items") return applyMemory(supabase, rec, proposal);

  if (proposal.kind === "step_content") {
    if (!rec.step_id) return fail("That step no longer exists.");
    const cur = await liveStep(supabase, rec.project_id, rec.step_id);
    if (!cur) return fail("That step no longer exists.");
    if (isStale(rec.base_revision, cur.revision)) {
      await supabase.from("ai_proposals").update({ status: "stale", decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft");
      refresh(rec.project_id);
      return fail("The step changed after this was written, so it was not applied. Ask the assistant to write it again.");
    }
    const doc = stepContentDoc(cur, proposal, () => crypto.randomUUID());
    const w = await supabase.rpc("v2_write_step", { p_step: rec.step_id, p_doc: doc, p_expected: rec.base_revision, p_reason: `AI proposal: ${rec.title}`.slice(0, 200) });
    if (w.error) {
      const m = rpcMessage(w.error);
      if (m.conflict) { await supabase.from("ai_proposals").update({ status: "stale", decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft"); refresh(rec.project_id); return fail("The step changed after this was written, so it was not applied. Ask the assistant to write it again."); }
      return fail(m.message);
    }
    const revision = Number(w.data);
    const mark = await supabase.from("ai_proposals").update({ status: "applied", applied_revision: revision, applied_at: new Date().toISOString(), decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft").select("id");
    refresh(rec.project_id);
    if (mark.error || (mark.data ?? []).length !== 1) return fail("The step was changed, but the proposal could not be marked as applied. Use the step's history to undo it if needed.");
    return { ok: true, data: { revision } };
  }

  // new_steps: through the import engine, so the preview rules, the all-or-nothing apply and the undo are the ones already tested.
  const proj = await supabase.from("projects").select("name").eq("id", rec.project_id).maybeSingle();
  const guide = newStepsGuide(proposal as NewStepsProposal, rec.id, proj.data?.name ?? "Project");
  if (!guide.ok) return fail(guide.errors[0]?.message ?? "That proposal could not be turned into steps.");
  let c; try { c = await computeImport(supabase, rec.project_id, { kind: "json", text: guide.text }); } catch (e) { return fail((e as Error).message); }
  if (!c.ok) return fail(c.errors[0]?.message ?? "That proposal could not be read.");
  if (c.mode !== "sequence" || !c.plan.rpc || !c.plan.view.canApply) return fail(c.mode === "sequence" ? (c.plan.view.blockers[0] ?? "There is nothing new to apply.") : "That proposal could not be applied.");
  const bt = await supabase.from("import_batches").insert({ project_id: rec.project_id, source_key: c.prepared.sourceKey, source_kind: "ai", source_text: c.prepared.text, source_digest: c.prepared.digest, files: [], options: { dest: { mode: "sequence", after: "end" }, proposal: rec.id } }).select("id");
  if (bt.error || (bt.data ?? []).length !== 1) return fail(bt.error ? dbFail(bt.error) : "The change was not saved.");
  const batchId = bt.data![0].id as string;
  const r = await supabase.rpc("v2_apply_import", { p_batch: batchId, p_plan: c.plan.rpc });
  if (r.error) { await supabase.from("import_batches").delete().eq("id", batchId); return fail(rpcMessage(r.error).message); }
  const mark = await supabase.from("ai_proposals").update({ status: "applied", import_batch_id: batchId, applied_at: new Date().toISOString(), decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft").select("id");
  refresh(rec.project_id);
  if (mark.error || (mark.data ?? []).length !== 1) return fail("The steps were added, but the proposal could not be marked as applied. Use Imports to undo them if needed.");
  return { ok: true, data: { batchId } };
}

export async function aiUndoProposal(proposalId: string): Promise<ActionResult> {
  const g = await gate(); if (!g.ok) return g;
  const { supabase } = g;
  const l = await loadProposal(supabase, proposalId); if (!l.ok) return l;
  const { rec, proposal } = l;
  if (rec.status !== "applied") return fail("Only an applied change can be undone.");
  if (proposal.kind === "memory_items") {
    // Puts away the items this proposal added. An item you have edited since is yours now, so it is kept.
    const r = await supabase.from("project_memory").select("id,created_at,updated_at").eq("proposal_id", rec.id).is("archived_at", null);
    if (r.error) return fail(isMissing(r.error) ? MEMORY_SETUP : dbFail(r.error));
    const untouched = (r.data ?? []).filter((x) => x.updated_at === x.created_at).map((x) => x.id as string);
    if ((r.data ?? []).length > 0 && untouched.length === 0) return fail("Those items were edited after they were added, so they were kept. Remove them yourself in Project memory if you no longer want them.");
    if (untouched.length) {
      const a = await supabase.from("project_memory").update({ archived_at: new Date().toISOString() }).in("id", untouched).select("id");
      if (a.error || (a.data ?? []).length !== untouched.length) return fail(a.error ? dbFail(a.error) : "The items could not be put away.");
    }
  } else if (proposal.kind === "preview") {
    const path = previewPath(proposal.file) ?? "";
    const f = await findPreviewFile(supabase, rec.project_id, path); if (!f.ok) return f;
    if (!f.file) return fail("That preview file no longer exists.");
    // Edits made to the file after the apply are never thrown away: the file's own history has every version.
    if (rec.applied_revision != null && f.file.rev !== rec.applied_revision) return fail("The preview file was edited after this change, so it was not undone automatically. Restore the version you want from the file's history.");
    if (rec.base_revision == null) {
      const a = await supabase.from("resources").update({ archived_at: new Date().toISOString() }).eq("id", f.file.id).select("id");
      if (a.error || (a.data ?? []).length !== 1) return fail(a.error ? dbFail(a.error) : "The preview file could not be put away.");
    } else {
      const { data: old } = await supabase.from("resource_revisions").select("body").eq("resource_id", f.file.id).eq("revision", rec.base_revision).maybeSingle();
      if (!old) return fail("The earlier version is no longer available.");
      const w = await supabase.rpc("v2_add_revision", { p_resource: f.file.id, p_body: old.body ?? "", p_expected: f.file.rev, p_note: `undo AI preview: ${rec.title}`.slice(0, 200) });
      if (w.error) return fail(rpcMessage(w.error).message);
    }
  } else if (proposal.kind === "code_change" && proposal.body !== undefined) {
    // A file this proposal created: undo puts it away (its history is kept), unless it was edited since.
    const l = await listCodeFiles(supabase, rec.project_id); if (!l.ok) return l;
    const f = l.files.find((x) => x.title === proposal.file && x.currentRevision >= 1);
    if (!f) return fail("That file no longer exists in this project.");
    if (rec.applied_revision != null && f.currentRevision !== rec.applied_revision) return fail("The file was edited after it was created, so it was not put away automatically. Archive it yourself if you no longer want it.");
    const a = await supabase.from("resources").update({ archived_at: new Date().toISOString() }).eq("id", f.id).select("id");
    if (a.error || (a.data ?? []).length !== 1) return fail(a.error ? dbFail(a.error) : "The file could not be put away.");
  } else if (proposal.kind === "code_change") {
    const l = await listCodeFiles(supabase, rec.project_id); if (!l.ok) return l;
    const f = l.files.find((x) => x.id === proposal.resourceId);
    if (!f) return fail("That file no longer exists in this project.");
    if (rec.applied_revision != null && f.currentRevision !== rec.applied_revision) return fail("The file was edited after this change, so it was not undone automatically. Restore the version you want from the file's history.");
    if (rec.base_revision == null) return fail("The earlier version is not recorded.");
    const old = await codeBody(supabase, f.id, rec.base_revision);
    if (old === null) return fail("The earlier version is no longer available.");
    const w = await supabase.rpc("v2_add_revision", { p_resource: f.id, p_body: old, p_expected: f.currentRevision, p_note: `undo AI change: ${rec.title}`.slice(0, 200) });
    if (w.error) return fail(rpcMessage(w.error).message);
  } else if (proposal.kind === "step_content") {
    if (!rec.step_id || rec.base_revision == null) return fail("That step no longer exists.");
    const cur = await liveStep(supabase, rec.project_id, rec.step_id);
    if (!cur) return fail("That step no longer exists.");
    // If the step was edited after the apply, undoing would also throw those edits away, so it is refused. The history still has every version.
    if (rec.applied_revision != null && cur.revision !== rec.applied_revision) return fail("The step was edited after this change, so it was not undone automatically. Restore the version you want from the step's history.");
    const { data: r } = await supabase.from("step_revisions").select("snapshot").eq("step_id", rec.step_id).eq("revision", rec.base_revision).maybeSingle();
    if (!r) return fail("The earlier version is no longer available.");
    const { requires, ...doc } = r.snapshot as { requires?: string[] } & Record<string, unknown>;
    const w = await supabase.rpc("v2_write_step", { p_step: rec.step_id, p_doc: doc, p_expected: null, p_reason: `undo AI proposal: ${rec.title}`.slice(0, 200) });
    if (w.error) return fail(rpcMessage(w.error).message);
    if (requires) await supabase.rpc("v2_set_requires", { p_step: rec.step_id, p_req: requires });
  } else {
    if (!rec.import_batch_id) return fail("That change cannot be undone from here.");
    const u = await supabase.rpc("v2_undo_import", { p_batch: rec.import_batch_id });
    if (u.error) return fail(rpcMessage(u.error).message);
  }
  const mark = await supabase.from("ai_proposals").update({ status: "undone", decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "applied").select("id");
  refresh(rec.project_id);
  if (mark.error || (mark.data ?? []).length !== 1) return fail("The change was undone, but the proposal could not be marked as undone.");
  return { ok: true };
}

// Saves an approved screen preview as a new version of a code file under preview/. A new file is made the first time.
async function applyPreview(supabase: Supa, rec: ProposalRecord, proposal: PreviewProposal): Promise<ActionResult<{ revision?: number }>> {
  const path = previewPath(proposal.file);
  if (!path) return fail("That preview has no usable file name.");
  const c = checkPreviewHtml(proposal.html); if (!c.ok) return fail(c.error);
  const f = await findPreviewFile(supabase, rec.project_id, path); if (!f.ok) return f;
  const cur = f.file?.rev ?? 0;
  const markStale = async () => { await supabase.from("ai_proposals").update({ status: "stale", decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft"); refresh(rec.project_id); };
  if ((rec.base_revision ?? 0) !== cur) { await markStale(); return fail("That preview file changed after this was written, so it was not applied. Ask the assistant to write it again."); }
  const screen = { width: proposal.display.width, height: proposal.display.height, label: proposal.display.label };
  let rid = f.file?.id ?? null; let created = false;
  if (!rid) {
    const ins = await supabase.from("resources").insert({ project_id: rec.project_id, kind: "code", title: path.slice(PREVIEW_DIR.length), path, source: "AI screen preview", metadata: { screen } }).select("id");
    if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error ? dbFail(ins.error) : "The preview file was not saved.");
    rid = ins.data![0].id as string; created = true;
  }
  const w = await supabase.rpc("v2_add_revision", { p_resource: rid, p_body: proposal.html, p_expected: cur, p_note: `AI preview: ${rec.title}`.slice(0, 200) });
  if (w.error) {
    if (created) await supabase.from("resources").delete().eq("id", rid);
    const m = rpcMessage(w.error);
    if (m.conflict) { await markStale(); return fail("That preview file changed after this was written, so it was not applied. Ask the assistant to write it again."); }
    return fail(m.message);
  }
  const revision = Number(w.data);
  if (!created) await supabase.from("resources").update({ metadata: { screen } }).eq("id", rid);
  const mark = await supabase.from("ai_proposals").update({ status: "applied", applied_revision: revision, applied_at: new Date().toISOString(), decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft").select("id");
  refresh(rec.project_id);
  if (mark.error || (mark.data ?? []).length !== 1) return fail("The preview was saved, but the proposal could not be marked as applied. Use the file's history to undo it if needed.");
  return { ok: true, data: { revision } };
}

// Saves an approved code change as a new version of the file. Nothing is compiled, uploaded or run.
async function applyCodeChange(supabase: Supa, rec: ProposalRecord, proposal: CodeChangeProposal): Promise<ActionResult<{ revision?: number }>> {
  if (proposal.body !== undefined) return applyNewFile(supabase, rec, proposal.file, proposal.body);
  const t = await codeTarget(supabase, rec.project_id, proposal); if (!t.ok) return t;
  const markStale = async () => { await supabase.from("ai_proposals").update({ status: "stale", decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft"); refresh(rec.project_id); };
  const msg = "The file changed after this was written, so it was not applied. Ask the assistant to write it again.";
  if (rec.base_revision !== t.file.currentRevision) { await markStale(); return fail(msg); }
  const a = applyCodeEdits(t.body, proposal.edits ?? []);
  if (!a.ok) { await markStale(); return fail(msg); }
  const w = await supabase.rpc("v2_add_revision", { p_resource: t.file.id, p_body: a.text, p_expected: t.file.currentRevision, p_note: `AI change: ${rec.title}`.slice(0, 200) });
  if (w.error) { const m = rpcMessage(w.error); if (m.conflict) { await markStale(); return fail(msg); } return fail(m.message); }
  const revision = Number(w.data);
  const mark = await supabase.from("ai_proposals").update({ status: "applied", applied_revision: revision, applied_at: new Date().toISOString(), decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft").select("id");
  refresh(rec.project_id);
  if (mark.error || (mark.data ?? []).length !== 1) return fail("The file was changed, but the proposal could not be marked as applied. Use the file's history to undo it if needed.");
  return { ok: true, data: { revision } };
}

// Creates a brand new code file from an approved proposal. The name must still be free.
async function applyNewFile(supabase: Supa, rec: ProposalRecord, name: string, body: string): Promise<ActionResult<{ revision?: number }>> {
  const n = newFileName(name); if (!n) return fail("That file name cannot be used.");
  const l = await listCodeFiles(supabase, rec.project_id); if (!l.ok) return l;
  if (nameTaken(l.files, n)) {
    await supabase.from("ai_proposals").update({ status: "stale", decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft"); refresh(rec.project_id);
    return fail(`A file called ${n} now exists in this project, so nothing was created. Ask the assistant for a different name.`);
  }
  const ins = await supabase.from("resources").insert({ project_id: rec.project_id, kind: "code", title: n, source: "AI new file" }).select("id");
  if (ins.error || (ins.data ?? []).length !== 1) return fail(ins.error ? dbFail(ins.error) : "The file was not created.");
  const rid = ins.data![0].id as string;
  const w = await supabase.rpc("v2_add_revision", { p_resource: rid, p_body: body, p_expected: 0, p_note: `AI new file: ${rec.title}`.slice(0, 200) });
  if (w.error) { await supabase.from("resources").delete().eq("id", rid); return fail(rpcMessage(w.error).message); }
  const revision = Number(w.data);
  const mark = await supabase.from("ai_proposals").update({ status: "applied", applied_revision: revision, applied_at: new Date().toISOString(), decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft").select("id");
  refresh(rec.project_id);
  if (mark.error || (mark.data ?? []).length !== 1) return fail("The file was created, but the proposal could not be marked as applied. Use Undo or archive the file if needed.");
  return { ok: true, data: { revision } };
}

/* ------------------------------------------------------------------ project memory proposals */

// The items of a memory proposal that are not already saved (same kind and title), and how much room is left in this project's memory.
async function freshMemory(supabase: Supa, projectId: string, p: MemoryItemsProposal): Promise<{ ok: true; items: MemoryItemsProposal["items"]; room: number } | { ok: false; error: string }> {
  const ex = await supabase.from("project_memory").select("kind,title").eq("project_id", projectId).is("archived_at", null).limit(500);
  if (ex.error) return fail(isMissing(ex.error) ? MEMORY_SETUP : dbFail(ex.error));
  const have = new Set((ex.data ?? []).map((x) => memoryKey(x as { kind: string; title: string })));
  const items = p.items.filter((m) => { const k = memoryKey(m); if (have.has(k)) return false; have.add(k); return true; });
  return { ok: true, items, room: Math.max(0, MEMORY_MAX - (ex.data ?? []).length) };
}
// Saves the approved items. Anything already in memory is skipped, and nothing is saved if it would not all fit.
async function applyMemory(supabase: Supa, rec: ProposalRecord, p: MemoryItemsProposal): Promise<ActionResult> {
  const f = await freshMemory(supabase, rec.project_id, p); if (!f.ok) return f;
  if (f.items.length === 0) return fail("Everything in this proposal is already in the project's memory. Discard it.");
  if (f.items.length > f.room) return fail(`Project memory holds up to ${MEMORY_MAX} items and this would go over. Remove some items you no longer need, then apply it.`);
  const ins = await supabase.from("project_memory").insert(f.items.map((m) => ({ project_id: rec.project_id, ...memoryRow(m), source: "assistant", proposal_id: rec.id }))).select("id");
  if (ins.error || (ins.data ?? []).length !== f.items.length) return fail(ins.error ? (isMissing(ins.error) ? MEMORY_SETUP : dbFail(ins.error)) : "The items were not saved.");
  const mark = await supabase.from("ai_proposals").update({ status: "applied", applied_at: new Date().toISOString(), decided_at: new Date().toISOString() }).eq("id", rec.id).eq("status", "draft").select("id");
  refresh(rec.project_id);
  if (mark.error || (mark.data ?? []).length !== 1) return fail("The items were saved, but the proposal could not be marked as applied. Remove them in Project memory if needed.");
  return { ok: true };
}

// The Project Plan view: where the project stands (progress, next step, steps by group). Reading it changes nothing.
export async function aiProjectPlan(projectId: string): Promise<ActionResult<PlanData>> {
  const g = await read(); if (!g.ok) return g;
  if (!uuid.safeParse(projectId).success) return fail("Unknown project.");
  const b = await loadBuild(g.supabase, projectId);
  if (!b) return fail("That project no longer exists.");
  if (isSetup(b)) return fail(AI_SETUP);
  const { total, done } = progressOf(b);
  const next = resumeStep(b);
  const stateOf = (id: string): PlanData["groups"][number]["steps"][number]["state"] => { const s = b.results[id]?.status; return s === "done" ? "done" : s === "skipped" ? "skipped" : s === "blocked" ? "blocked" : "open"; };
  const known = new Set(b.groups.map((x) => x.id));
  const mk = (id: string, name: string, steps: typeof b.steps) => ({ id, name, steps: steps.map((s) => ({ id: s.id, title: s.title, state: stateOf(s.id), optional: s.optional })) });
  const groups = [
    ...b.groups.map((x) => mk(x.id, x.name, b.steps.filter((s) => s.groupId === x.id))),
    mk("none", b.groups.length ? "Other steps" : "", b.steps.filter((s) => !s.groupId || !known.has(s.groupId))),
  ].filter((x) => x.steps.length > 0);
  const issues = Object.values(b.notes).reduce((n, e) => n + e.issues, 0);
  return { ok: true, data: { name: b.project.name, description: b.project.description, status: b.project.status, done, total, issues, next: next ? { id: next.id, title: next.title } : null, groups } };
}

// The Code view: the project's code files, and one file at a chosen version.
export async function aiCodeFiles(projectId: string): Promise<ActionResult<CodeFileRow[]>> {
  const g = await read(); if (!g.ok) return g;
  if (!uuid.safeParse(projectId).success) return fail("Unknown project.");
  const l = await listCodeFiles(g.supabase, projectId); if (!l.ok) return l;
  return { ok: true, data: l.files.filter((f) => f.currentRevision > 0).map((f) => ({ id: f.id, title: f.title, path: f.path, currentRevision: f.currentRevision, updatedAt: f.updatedAt, isPreview: isPreviewPath(f.path) })).sort((a, b) => Number(a.isPreview) - Number(b.isPreview) || b.updatedAt.localeCompare(a.updatedAt)) };
}
export async function aiCodeFile(projectId: string, resourceId: string, revision: number | null): Promise<ActionResult<CodeFileData>> {
  const g = await read(); if (!g.ok) return g;
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(resourceId).success) return fail("Unknown file.");
  if (revision !== null && !(Number.isInteger(revision) && revision >= 1)) return fail("Unknown version.");
  const { supabase } = g;
  const l = await listCodeFiles(supabase, projectId); if (!l.ok) return l;
  const f = l.files.find((x) => x.id === resourceId);
  if (!f || f.currentRevision < 1) return fail("That file no longer exists.");
  const rv = await supabase.from("resource_revisions").select("revision,note,created_at").eq("resource_id", resourceId).order("revision", { ascending: false }).limit(100);
  if (rv.error) return fail(dbFail(rv.error));
  const want = revision ?? f.currentRevision;
  const body = await codeBody(supabase, resourceId, want);
  if (body === null) return fail("That version is no longer available.");
  return { ok: true, data: { id: f.id, title: f.title, path: f.path, revision: want, currentRevision: f.currentRevision, body, revisions: (rv.data ?? []).map((x) => ({ revision: Number(x.revision), note: (x.note as string | null) ?? "", createdAt: x.created_at as string })) } };
}

// What the workspace's Preview view shows: a chosen proposal (draft or applied), or else the newest saved preview file.
export async function aiScreenPreview(projectId: string, proposalId: string | null): Promise<ActionResult<ScreenPreview | null>> {
  const g = await read(); if (!g.ok) return g;
  if (!uuid.safeParse(projectId).success) return fail("Unknown project.");
  const { supabase } = g;
  if (proposalId) {
    const l = await loadProposal(supabase, proposalId); if (!l.ok) return l;
    if (l.rec.project_id !== projectId) return fail("That proposal belongs to another project.");
    if (l.proposal.kind !== "preview") return { ok: true, data: null };
    if (l.rec.status !== "draft" && l.rec.status !== "applied") return { ok: true, data: null };
    const pv = l.proposal; const f = await findPreviewFile(supabase, projectId, previewPath(pv.file) ?? "");
    return { ok: true, data: { proposalId: l.rec.id, title: pv.title, file: previewPath(pv.file) ?? "", html: pv.html, width: pv.display.width, height: pv.display.height, label: pv.display.label, status: l.rec.status, resourceId: f.ok ? (f.file?.id ?? null) : null } };
  }
  const r = await supabase.from("resources").select("id,title,path,metadata,current_revision").eq("project_id", projectId).eq("kind", "code").like("path", PREVIEW_DIR + "%").is("archived_at", null).gt("current_revision", 0).order("updated_at", { ascending: false }).limit(1);
  if (r.error) return fail(dbFail(r.error));
  const x = r.data?.[0]; if (!x || !isPreviewPath(x.path)) return { ok: true, data: null };
  const rv = await supabase.from("resource_revisions").select("body").eq("resource_id", x.id).eq("revision", x.current_revision).maybeSingle();
  const html = rv.data?.body ?? "";
  const scr = (x.metadata as { screen?: { width?: number; height?: number; label?: string } } | null)?.screen;
  const w = Number(scr?.width), h = Number(scr?.height);
  // A saved file is shown only if it still passes the same checks, and only if its screen size is known.
  if (!checkPreviewHtml(html).ok || !Number.isInteger(w) || !Number.isInteger(h) || w < 16 || h < 16) return { ok: true, data: null };
  return { ok: true, data: { proposalId: null, title: x.title as string, file: x.path as string, html, width: w, height: h, label: String(scr?.label ?? ""), status: "saved", resourceId: x.id as string } };
}

export type { PanelStatus, ConvDetail, ConvRow, PreviewData, ProviderId };
