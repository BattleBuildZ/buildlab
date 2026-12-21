"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { buildContext, type ManifestItem } from "@/lib/ai/context";
import { systemPrompt } from "@/lib/ai/prompt";
import { newStepsGuide, newStepsText, parseReply, proposedText, stepContentDoc, stepText, isStale, proposalSchema, type CurrentStep, type NewStepsProposal, type Proposal, type StepContentProposal } from "@/lib/ai/proposal";
import { aiFlag, checkBudget, costMicros, getProvider, modelFor, worstCaseMicros } from "@/lib/ai/providers";
import { AiError, LEVELS, MODES, PROVIDERS, canApplyIn, canPropose, type Level, type Mode, type ProviderId } from "@/lib/ai/types";
import type { ConvDetail, ConvRow, MsgRow, PanelStatus, PreviewData, PropRow } from "@/lib/ai/ui-types";
import type { ActionResult } from "@/lib/result";
import { AI_SETUP, loadContextData, loadStatus, providerUsable, spentThisMonth } from "@/lib/server/ai-data";
import { isMissing } from "@/lib/server/modules-common";
import { computeImport } from "@/lib/server/v2-import";
import { UUID, loadBuild, isSetup, rpcMessage, type Supa } from "@/lib/server/v2-data";
import { v2Enabled, writeTarget } from "@/lib/v2/target";
import { createClient } from "@/lib/supabase/server";

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const uuid = z.string().uuid();
const refresh = (projectId?: string) => { revalidatePath("/v2", "layout"); if (projectId) revalidatePath(`/v2/projects/${projectId}`, "layout"); };

// Reading needs the V2 and AI switches. Anything that writes also needs the write guard.
async function read(): Promise<{ ok: true; supabase: Supa } | { ok: false; error: string }> {
  if (!v2Enabled()) return fail("BuildLab 2.0 is not turned on.");
  if (!aiFlag()) return fail("The AI assistant is switched off on this server.");
  return { ok: true, supabase: await createClient() };
}
async function gate(): Promise<{ ok: true; supabase: Supa } | { ok: false; error: string }> {
  const g = await read(); if (!g.ok) return g;
  const t = writeTarget(); if (!t.allowed) return fail(t.reason);
  return g;
}
const dbFail = (e: { code?: string; message?: string; details?: string | null } | null) => (e && isMissing(e) ? AI_SETUP : rpcMessage(e).message);

/* ------------------------------------------------------------------ status and settings */

export async function aiPanelStatus(projectId: string | null): Promise<PanelStatus> {
  if (!v2Enabled()) return { state: "off", reason: "BuildLab 2.0 is not turned on." };
  if (!aiFlag()) return { state: "off", reason: "The AI assistant is switched off on this server." };
  try {
    const s = await loadStatus(await createClient(), projectId && UUID.test(projectId) ? projectId : null);
    if (s.state !== "ready") return s;
    return { state: "ready", enabled: s.settings.enabled, projectEnabled: s.projectEnabled, problem: s.problem, provider: s.settings.provider, model: s.settings.model, level: s.settings.level, limitCents: s.settings.limitCents, spentMicros: s.spentMicros, providers: s.providers, canWrite: s.canWrite };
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
  if (parsed.extra > 0) notice = (notice ? notice + " " : "") + "The assistant sent more than one proposal. Only the first was kept.";
  const am = await supabase.from("ai_messages").insert({ project_id: projectId, conversation_id: conv.id, role: "assistant", content: prose, context: { manifest: ctx.manifest, truncated: ctx.truncated, level, mode }, usage_id: usageId }).select("id");
  if (am.error || (am.data ?? []).length !== 1) return fail(am.error ? dbFail(am.error) : "The answer was not saved.");
  if (parsed.proposal) {
    const pr = parsed.proposal;
    const ins = await supabase.from("ai_proposals").insert({
      project_id: projectId, conversation_id: conv.id, message_id: am.data![0].id, step_id: pr.kind === "step_content" ? step!.id : null, kind: pr.kind, title: pr.title, summary: pr.summary || null,
      payload: pr, base_revision: pr.kind === "step_content" ? step!.revision : null,
    });
    if (ins.error) notice = "The answer was saved, but its proposed change could not be: " + dbFail(ins.error);
  }
  await supabase.from("ai_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conv.id);
  refresh(projectId);
  return { ok: true, data: { conversationId: conv.id, blocked: false, notice } };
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
  if (proposal.kind === "step_content") {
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

export type { PanelStatus, ConvDetail, ConvRow, PreviewData, ProviderId };
