"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { aiApplyProposal, aiArchiveConversation, aiListConversations, aiLoadConversation, aiPanelStatus, aiPreviewProposal, aiRejectProposal, aiScreenPreview, aiSend, aiSetConversation, aiUndoProposal } from "@/lib/actions/ai";
import { ErrorLine, useRun } from "@/components/project/ui";
import Markdown from "./Markdown";
import { Icon, Logo } from "./icons";
import Workspace from "./workspace/Workspace";
import ScreenPreviewView from "./workspace/ScreenPreviewView";
import CodeView from "./workspace/CodeView";
import HunkList from "./workspace/HunkList";
import ModeLauncher from "./workspace/ModeLauncher";
import PlanView from "./workspace/PlanView";
import { assistantHref, backHref, isWorkMode, type WorkMode } from "@/lib/ai/assistant-route";
import { diffLines } from "@/lib/build/diff";
import { onAutoSend, onPrefill, peekAutoSend, takeAutoSend, takePrefill, useWorkspaceOpen, useWorkspaceSlot, type AutoSend } from "@/lib/workspace-store";
import { LEVELS, LEVEL_LABEL, MODES, MODE_HELP, MODE_LABEL, type Level, type Mode } from "@/lib/ai/types";
import type { ConvDetail, ConvRow, PanelStatus, PreviewData, PropRow, ScreenPreview } from "@/lib/ai/ui-types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;
const STATUS_LABEL: Record<PropRow["status"], string> = { draft: "Waiting for your review", applied: "Applied", rejected: "Rejected", undone: "Undone", stale: "Out of date" };
// Fills the question box with instructions for turning pasted text into something the Paste or import a guide page reads well.
// The person pastes their text under the last line and sends it. Nothing is imported or changed by this button.
const IMPORT_LABEL = "Format my text for import";
const IMPORT_PROMPT = `Rewrite the text below as import-ready Markdown for BuildLab's "Paste or import a guide" page.
- Use one # line for the project title, and later # lines for groups.
- Make every ## line one step.
- Use numbered lines (1. 2.) for actions.
- Use "- [ ]" lines for anything to check or tick off.
- When a quantity is needed, such as 6 black grids, write ONE line ending in [x6], like "- [ ] Black grids printed [x6]". It becomes a counter with + and − buttons.
- Start a line with "Warning:" for a warning, or "> Note:" for a note.
- Put every measurement in both mm and in, like 16.60 mm (0.654 in).
- Do not add anything that is not in the text.
Only reply with the Markdown.

My text:
`;

// The Build Assistant. Collapsed by default, available on every screen, and tied to the project (and step) on the page.
export default function AssistantPanel() {
  const path = usePathname();
  const sp = useSearchParams();
  const projectId = /\/projects\/([0-9a-f-]{36})/i.exec(path)?.[1] ?? null;
  const stepParam = sp.get("step");
  const stepId = stepParam && UUID.test(stepParam) ? stepParam : null;
  // Moving to another project starts the panel afresh, so a conversation can never be shown against the wrong project.
  const open = useWorkspaceOpen();
  const onAssistantPage = /\/projects\/[0-9a-f-]{36}\/assistant(\/|$)/i.test(path);
  const here = `${path}${sp.toString() ? `?${sp.toString()}` : ""}`;
  const back = projectId ? backHref(projectId, sp.get("from")) : "/";
  const modeParam = sp.get("mode");
  return <Panel key={projectId ?? "none"} projectId={projectId} stepId={stepId} open={open} onPage={onAssistantPage} currentUrl={here} back={back} initialMode={isWorkMode(modeParam) ? modeParam : null} />;
}

function Panel({ projectId, stepId, open, onPage, currentUrl, back, initialMode }: { projectId: string | null; stepId: string | null; open: boolean; onPage: boolean; currentUrl: string; back: string; initialMode: WorkMode | null }) {
  const router = useRouter();

  const [status, setStatus] = useState<PanelStatus | null>(null);
  const [convs, setConvs] = useState<ConvRow[]>([]);
  const [active, setActive] = useState<string | null>(null);   // null: a new conversation
  const [detailRaw, setDetail] = useState<ConvDetail | null>(null);
  const [scopeChoice, setScopeChoice] = useState<"step" | "project" | null>(null);
  const [modeDraft, setModeDraft] = useState<Mode | null>(null);
  const [levelDraft, setLevelDraft] = useState<Level | null>(null);
  // The first message from "What are we building today?" is addressed to this project. It is only LOOKED AT while drawing (a draw that is
  // thrown away while the page loads must not use it up) and TAKEN once this panel is really on screen.
  const [initial] = useState(() => { const a = peekAutoSend(projectId); return { auto: a, text: takePrefill() ?? a?.text ?? "" }; });
  const [text, setText] = useState(initial.text);
  useEffect(() => onPrefill(setText), []);
  const [auto, setAuto] = useState<AutoSend | null>(initial.auto);
  useEffect(() => {
    const a = takeAutoSend(projectId);
    if (a) queueMicrotask(() => { setAuto(a); setText(a.text); });   // not cleared on cleanup: the message was taken and must still land
    return onAutoSend(projectId, (m) => { setAuto(m); setText(m.text); });
  }, [projectId]);
  const [histOpen, setHistOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [screen, setScreen] = useState<ScreenPreview | null>(null);
  const [codeDraft, setCodeDraft] = useState<Extract<PreviewData, { kind: "code_change" }> | null>(null);
  const send = useRun();
  const tail = useRef<HTMLDivElement>(null);

  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  // Data is fetched in effects and stored when it arrives. `tick` asks for a fresh copy after something changed.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    aiPanelStatus(projectId).then((x) => { if (alive) setStatus(x); }).catch(() => { if (alive) setStatus({ state: "setup", reason: "Could not reach the server." }); });
    if (projectId) aiListConversations(projectId).then((r) => { if (!alive) return; if (r.ok) setConvs(r.data ?? []); else setLoadErr(r.error); }).catch(() => { if (alive) setLoadErr("Could not reach the server."); });
    return () => { alive = false; };
  }, [open, projectId, tick]);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    aiLoadConversation(active).then((r) => { if (!alive) return; if (r.ok && r.data) { setDetail(r.data); setLoadErr(null); } else if (!r.ok) setLoadErr(r.error); }).catch(() => { if (alive) setLoadErr("Could not reach the server."); });
    return () => { alive = false; };
  }, [active, tick]);
  // The Preview view follows the newest preview proposal in this conversation that is still draft or applied; otherwise the newest saved preview file.
  const liveId = (() => { const l = [...(detailRaw?.proposals ?? [])].reverse().find((x) => x.kind === "preview" && (x.status === "draft" || x.status === "applied")); return l && detailRaw?.conv.id === active ? l.id : null; })();
  const liveStatus = liveId ? detailRaw?.proposals.find((x) => x.id === liveId)?.status : null;
  useEffect(() => {
    if (!open || !projectId) return;
    let alive = true;
    aiScreenPreview(projectId, liveId).then((r) => { if (alive && r.ok) setScreen(r.data ?? null); }).catch(() => { /* the view keeps what it had */ });
    return () => { alive = false; };
  }, [open, projectId, liveId, liveStatus, tick]);
  // The Code view shows the newest code change that is still waiting for a decision.
  const draftCodeId = (() => { const l = [...(detailRaw?.proposals ?? [])].reverse().find((x) => x.kind === "code_change" && x.status === "draft"); return l && detailRaw?.conv.id === active ? l.id : null; })();
  useEffect(() => {
    if (!open || !draftCodeId) return;
    let alive = true;
    aiPreviewProposal(draftCodeId).then((r) => { if (alive) setCodeDraft(r.ok && r.data?.kind === "code_change" ? r.data : null); }).catch(() => { if (alive) setCodeDraft(null); });
    return () => { alive = false; };
  }, [open, draftCodeId, tick]);
  const shownDraft = draftCodeId ? codeDraft : null;
  // The newest draft of either kind brings its tab to the front once.
  const newestDraft = [...(detailRaw?.proposals ?? [])].reverse().find((x) => (x.kind === "preview" || x.kind === "code_change") && x.status === "draft");
  const nudge = newestDraft && detailRaw?.conv.id === active ? { id: newestDraft.kind === "preview" ? "preview" : "code", key: newestDraft.id } : null;
  useEffect(() => { tail.current?.scrollIntoView?.({ block: "end" }); }, [detailRaw?.messages.length, thinking]);

  const detail = active && detailRaw?.conv.id === active ? detailRaw : null;
  const scope = scopeChoice ?? (stepId ? "step" : "project");
  const ready = status?.state === "ready" ? status : null;
  const here = convs.filter((c) => (stepId ? c.stepId === stepId : c.stepId === null));
  const others = convs.filter((c) => !here.includes(c));
  const mode: Mode = detail?.conv.mode ?? modeDraft ?? "ask";
  const level: Level = detail?.conv.level ?? levelDraft ?? ready?.level ?? "beginner";
  const canAsk = !!projectId && !!ready && ready.enabled && ready.projectEnabled && !ready.problem;
  // A first message from "What are we building today?" is sent once, as soon as the Assistant for the new project is ready.
  const firedAuto = useRef<AutoSend | null>(null);
  useEffect(() => {
    if (!auto || !canAsk || !open || firedAuto.current === auto) return;
    firedAuto.current = auto;
    setTimeout(() => { setAuto(null); setModeDraft(auto.mode); void submit(auto.text, auto.mode); }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, canAsk, open]);

  async function submit(q: string, forceMode?: Mode) {
    if (!projectId || !q.trim()) return;
    setNotice(null); setThinking(true);
    const useStep = active ? null : scope === "step" ? stepId : null;
    send.run(async () => {
      try {
        return await aiSend({ projectId, stepId: useStep, conversationId: active, mode: forceMode ?? mode, level, text: q });
      } finally { setThinking(false); }
    }, (d) => {
      if (!d) return;
      setText(""); setActive(d.conversationId); setNotice(d.notice);
      reload();
    });
  }
  const changeMode = (m: Mode) => { setModeDraft(m); if (active) void aiSetConversation(active, { mode: m }).then((r) => { if (!r.ok) setLoadErr(r.error); else reload(); }); };
  const changeLevel = (l: Level) => { setLevelDraft(l); if (active) void aiSetConversation(active, { level: l }).then((r) => { if (!r.ok) setLoadErr(r.error); }); };

  const lastManifest = [...(detail?.messages ?? [])].reverse().find((m) => m.manifest)?.manifest ?? null;
  const convMode = mode;

  const slot = useWorkspaceSlot();
  const pid = projectId ?? "";
  const launcher = (title: string, what: string, path: string, label: string) => <ModeLauncher title={title} what={what} href={`/projects/${pid}${path}`} label={label} />;
  const workViews = !projectId ? [] : [
    { id: "plan", label: "Project Plan", icon: <Icon name="tiles" size={18} />, node: <PlanView projectId={projectId} tick={tick} /> },
    { id: "wiring", label: "Wiring", icon: <Icon name="chip" size={18} />, node: launcher("Wiring", "Boards, GPIO pins and connections for this project.", "/wiring", "Open Wiring") },
    { id: "code", label: "Code", icon: <Icon name="code" size={18} />, node: <CodeView projectId={projectId} tick={tick} draft={shownDraft} /> },
    { id: "preview", label: "Screen preview", icon: <Icon name="monitor" size={18} />, node: <ScreenPreviewView p={screen} /> },
    { id: "design", label: "3D Design", icon: <Icon name="ruler" size={18} />, node: launcher("3D Design", "3D models, drawings, dimensions and the cut list.", "/design", "Open Design") },
    { id: "components", label: "Components", icon: <Icon name="parts" size={18} />, node: launcher("Components", "Parts, hardware and materials with quantities and inventory.", "/components", "Open Components") },
    { id: "build", label: "Build Instructions", icon: <Icon name="list" size={18} />, node: launcher("Build Instructions", "The step-by-step build instructions.", "/build", "Open Build") },
    { id: "testing", label: "Testing", icon: <Icon name="flask" size={18} />, node: launcher("Testing", "Tests, results and issues for this build.", "/build/testing", "Open Testing") },
  ];
  const inWorkspace = open && !!slot;
  const notices = (
    <>
      {!status && <p className="hint">Loading…</p>}
      {status && status.state !== "ready" && <p className="hint" role="status">{status.reason}</p>}
      {ready && !projectId && <p className="hint">Open a project to ask about it. The assistant works inside one project at a time.</p>}
      {ready && projectId && ready.problem && (
        <div className="ai-problem" role="status">{ready.problem} <Link href="/settings">Settings</Link></div>
      )}
      <ErrorLine error={loadErr} />
    </>
  );
  const archive = detail ? (<p className="hint">{detail.conv.stepId ? "This conversation is tied to one step." : "This conversation is about the whole project."} <button type="button" className="linklike" onClick={() => { const id = active!; void aiArchiveConversation(id).then((r) => { if (r.ok) { setActive(null); reload(); } else setLoadErr(r.error); }); }}>Archive it</button></p>) : null;
  const controls = projectId && ready ? (
    <>
      <div className="ai-row">
        <label className="label" htmlFor="ai-conv">Conversation</label>
        <select id="ai-conv" className="input" value={active ?? ""} onChange={(e) => { setActive(e.target.value || null); setNotice(null); setHistOpen(false); }}>
          <option value="">{stepId ? "New conversation" : "New conversation about the project"}</option>
          {here.length > 0 && <optgroup label={stepId ? "About this step" : "About the whole project"}>{here.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</optgroup>}
          {others.length > 0 && <optgroup label="Other conversations in this project">{others.map((c) => <option key={c.id} value={c.id}>{c.stepId ? "Step: " : ""}{c.title}</option>)}</optgroup>}
        </select>
      </div>
      {!active && stepId && (
        <fieldset className="ai-row" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label">This conversation is about</legend>
          <div className="chips">
            <label className="inline-check"><input type="radio" name="ai-scope" checked={scope === "step"} onChange={() => setScopeChoice("step")} /> The step I have open</label>
            <label className="inline-check"><input type="radio" name="ai-scope" checked={scope === "project"} onChange={() => setScopeChoice("project")} /> The whole project</label>
          </div>
        </fieldset>
      )}
      {!inWorkspace && archive}

      {inWorkspace ? (
        <div className="aw-opts">
          {archive}
          <div className="ai-row two">
        <div><label className="label" htmlFor="ai-mode">Permission</label>
          <select id="ai-mode" className="input" value={convMode} onChange={(e) => changeMode(e.target.value as Mode)}>
            {MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
          </select></div>
        <div><label className="label" htmlFor="ai-level">Explain at</label>
          <select id="ai-level" className="input" value={level} onChange={(e) => changeLevel(e.target.value as Level)}>
            {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </select></div>
      </div>
      <p className="hint" data-testid="ai-mode-help">{MODE_HELP[convMode]}</p>
        </div>
      ) : (
        <>
        <div className="ai-row two">
        <div><label className="label" htmlFor="ai-mode">Permission</label>
          <select id="ai-mode" className="input" value={convMode} onChange={(e) => changeMode(e.target.value as Mode)}>
            {MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
          </select></div>
        <div><label className="label" htmlFor="ai-level">Explain at</label>
          <select id="ai-level" className="input" value={level} onChange={(e) => changeLevel(e.target.value as Level)}>
            {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
          </select></div>
      </div>
      <p className="hint" data-testid="ai-mode-help">{MODE_HELP[convMode]}</p>
        </>
      )}
    </>
  ) : null;
  const usageInline = ready ? <span data-testid="ai-usage">{money(ready.spentMicros)} of {money(ready.limitCents * 10_000)} this month (estimate)</span> : null;
  const messages = projectId && ready ? (
    <>
      <div className="ai-msgs" aria-live="polite" aria-label="Messages">
        {detail?.messages.map((m) => (
          <div key={m.id} className={`ai-msg ${m.role}`}>
            {inWorkspace && m.role === "assistant" && <span className="aw-avatar"><Logo /></span>}
            <div className={inWorkspace ? "ai-who aw-sr" : "ai-who"}>{m.role === "user" ? "You" : "Assistant"}</div>
            {m.role === "user" ? <div className="ai-text">{m.content}</div> : <div className="ai-text ai-md"><Markdown text={m.content} /></div>}
            {detail.proposals.filter((p) => p.messageId === m.id).map((p) => (
              <ProposalCard key={p.id} p={p} mode={detail.conv.mode} onChanged={() => { reload(); router.refresh(); }} />
            ))}
          </div>
        ))}
        {!detail && canAsk && (
          <div className="ai-quick">
            <button type="button" className="btn btn-sm" onClick={() => { setText(IMPORT_PROMPT); document.getElementById("ai-text")?.focus(); }}>{IMPORT_LABEL}</button>
          </div>
        )}
        {thinking && <div className="ai-msg assistant" role="status">Thinking…</div>}
        <div ref={tail} />
      </div>
      {notice && <div className="ai-problem" role="status" data-testid="ai-notice">{notice}</div>}
      <ErrorLine error={send.error} />
    </>
  ) : null;
  const compose = projectId && ready ? (
    <>
      {canAsk && mode === "ask" && <p className="hint" data-testid="ai-ask-hint">Ask mode: the assistant only answers. For a screen preview or a code change, open the history icon at the top of the chat and set Permission to Suggest.</p>}
      <form className={`ai-compose${inWorkspace ? " aw-form" : ""}`} onSubmit={(e) => { e.preventDefault(); void submit(text); }}>
        <label className={inWorkspace ? "label aw-sr" : "label"} htmlFor="ai-text">Your question</label>
        <div className={inWorkspace ? "aw-compose-row" : undefined}>
          <textarea id="ai-text" className="input" rows={inWorkspace ? 1 : 3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} disabled={!canAsk || send.pending}
            placeholder={inWorkspace ? "Ask about this project…" : undefined}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey || (inWorkspace && !e.shiftKey))) { e.preventDefault(); void submit(text); } }} />
          {inWorkspace && <button type="submit" className="aw-send" aria-label={send.pending ? "Sending…" : "Send"} title="Send" disabled={!canAsk || send.pending || !text.trim()}><Icon name="send" size={20} /></button>}
        </div>
        <div className="ai-row">
          {!inWorkspace && <button type="submit" className="btn btn-primary" disabled={!canAsk || send.pending || !text.trim()}>{send.pending ? "Sending…" : "Send"}</button>}
          <span className="hint">Your project details are sent to {ready.provider === "mock" ? "the built-in test provider (nothing leaves this computer)" : ready.provider === "anthropic" ? "Anthropic" : "OpenAI"} to answer.{inWorkspace && <> {usageInline}</>}</span>
        </div>
      </form>
      {lastManifest && (
        <details className="ai-seen"><summary>What the assistant could see</summary>
          <ul>{lastManifest.map((m) => <li key={m.section}>{m.section}: {m.included}{m.total !== m.included ? ` of ${m.total}` : ""}{m.note ? ` (${m.note})` : ""}</li>)}</ul>
        </details>
      )}
    </>
  ) : null;

  return (
    <>
      {!onPage && projectId && <button type="button" className="ai-fab" onClick={() => router.push(assistantHref(projectId, { from: currentUrl, step: stepId }))}>Assistant</button>}
      {inWorkspace && createPortal(
        <div id="ai-panel" role="region" aria-label="Build Assistant" onKeyDown={(e) => { if (e.key === "Escape" && !(e.target as HTMLElement).closest("select")) router.push(back); }}>
          <Workspace onClose={() => router.push(back)} modeSelect initialView={initialMode ?? "plan"} nudge={nudge} views={workViews}
            leftActions={projectId && ready ? <button type="button" className="aw-ico" aria-label="Conversations and options" title="Conversations and options" aria-expanded={histOpen} onClick={() => setHistOpen((o) => !o)}><Icon name="history" size={20} /></button> : null}
            leftOverlay={histOpen && controls ? <div className="aw-pop" role="region" aria-label="Conversations and options" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setHistOpen(false); } }}>{controls}</div> : null}
            left={
            <div className="aw-chatcol">
              <div className="aw-top">{notices}</div>
              <div className="aw-msgs">{messages}</div>
              <div className="aw-compose">{compose}</div>
            </div>
          } />
        </div>, slot)}
    </>
  );
}

// A proposed change. It can be read, rejected, or (only in Apply mode, only after previewing) applied. Applied changes can be undone.
function ProposalCard({ p, mode, onChanged }: { p: PropRow; mode: Mode; onChanged: () => void }) {
  const [view, setView] = useState<PreviewData | null>(null);
  const r = useRun();
  const act = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => r.run(async () => fn() as Promise<{ ok: true } | { ok: false; error: string }>, () => { setView(null); onChanged(); });
  const lines = view?.kind === "step_content" ? diffLines(view.before, view.after) : null;
  return (
    <div className="ai-prop" data-testid="ai-proposal" data-status={p.status}>
      <div className="ai-prop-h"><strong>{p.kind === "step_content" ? "Proposed change to this step" : p.kind === "preview" ? "Proposed screen preview" : p.kind === "code_change" ? (p.baseRevision == null ? "Proposed new file" : "Proposed code change") : p.kind === "memory_items" ? "Proposed project memory" : "Proposed new steps"}: {p.title}</strong><span className={`badge ${p.status === "applied" ? "badge-ok" : p.status === "draft" ? "" : "badge-warn"}`}>{STATUS_LABEL[p.status]}</span></div>
      {p.summary && <p className="hint">{p.summary}</p>}
      {p.status === "draft" && (
        <div className="ai-row">
          <button type="button" className="btn btn-sm" disabled={r.pending} onClick={() => r.run(() => aiPreviewProposal(p.id), (d) => d && setView(d))}>{view ? "Refresh preview" : "Preview"}</button>
          <button type="button" className="btn btn-sm btn-primary" disabled={r.pending || mode !== "apply" || !view || ((view.kind === "step_content" || view.kind === "preview" || view.kind === "code_change") && view.stale) || (view.kind === "memory_items" && (view.full || view.lines.length === 0))} onClick={() => act(() => aiApplyProposal(p.id))}>Apply changes</button>
          <button type="button" className="btn btn-sm btn-ghost" disabled={r.pending} onClick={() => act(() => aiRejectProposal(p.id))}>Discard</button>
        </div>
      )}
      {p.status === "draft" && mode !== "apply" && <p className="hint">Switch Permission to Apply to be able to apply this. Nothing has changed.</p>}
      {p.status === "draft" && mode === "apply" && !view && <p className="hint">Preview it first. Apply is available after you have looked at the change.</p>}
      {p.status === "applied" && <div className="ai-row"><button type="button" className="btn btn-sm" disabled={r.pending} onClick={() => act(() => aiUndoProposal(p.id))}>Undo this change</button></div>}
      <ErrorLine error={r.error} />
      {view?.kind === "step_content" && (
        <div className="stack">
          {view.stale && <div className="ai-problem" role="status">This step changed after the proposal was written (now version {view.currentRevision}). It cannot be applied. Ask the assistant to write it again.</div>}
          {lines ? <ul className="bl-lines" aria-label="Changes">{lines.map((l, i) => <li key={i} className={l.type === "add" ? "add" : l.type === "del" ? "del" : ""}><span>{l.type === "add" ? "+" : l.type === "del" ? "−" : ""}</span>{l.text || " "}</li>)}</ul>
            : <div className="bl-diff"><pre className="bl-src">{view.before}</pre><pre className="bl-src">{view.after}</pre></div>}
        </div>
      )}
      {view?.kind === "preview" && (
        <div className="stack">
          {view.stale && <div className="ai-problem" role="status">The preview file changed after this was written. It cannot be applied. Ask the assistant to write it again.</div>}
          <p className="hint">Shown in the Preview tab on the right ({view.width} × {view.height}). Applying saves it as a new version of {view.file}{view.exists ? "" : " (a new file)"}.</p>
        </div>
      )}
      {view?.kind === "code_change" && (
        <div className="stack">
          {view.stale && <div className="ai-problem" role="status">{view.problem ?? "The file changed after this was written."} It cannot be applied. Ask the assistant to write it again.</div>}
          {view.isNew
            ? <p className="hint">New file {view.file}: {view.added} lines. Applying creates it in this project&rsquo;s code files. It is not compiled or uploaded.</p>
            : <p className="hint">{view.file}: {view.added} added, {view.removed} removed. Applying saves a new version of the file. It is not compiled or uploaded.</p>}
          {!view.tooBig && <HunkList hunks={view.hunks} />}
        </div>
      )}
      {view?.kind === "memory_items" && (
        <div className="stack">
          {view.full && <div className="ai-problem" role="status">Project memory is full, so this cannot be applied yet. Remove items you no longer need under Project memory in the Project Plan.</div>}
          {view.lines.length > 0 && <ul className="bl-lines" aria-label="Items to save">{view.lines.map((l, i) => <li key={i} className="add"><span>+</span>{l}</li>)}</ul>}
          {view.skipped > 0 && <p className="hint">{view.skipped} already in memory and will be skipped.</p>}
          <p className="hint">Applying saves these to the project&rsquo;s memory (Project Plan, on the right). Undo puts them away again.</p>
        </div>
      )}
      {view?.kind === "new_steps" && <pre className="bl-src" aria-label="New steps">{view.text}</pre>}
    </div>
  );
}
