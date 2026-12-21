"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { applyImportV2, createGroup, createStepV2, duplicateStepV2, moveStepV2, setStepArchived } from "@/app/(v2)/v2/actions";
import Modal from "@/components/Modal";
import PhaseSettings from "@/components/modules/PhaseSettings";
import { ReviewList } from "@/components/modules/Review";
import { ErrorLine, useRun } from "@/components/project/ui";
import { phaseStates, type PhaseState } from "@/lib/modules/phases";
import { TEMPLATES } from "@/lib/v2/templates";
import type { V2Build } from "@/lib/v2/types";
import StepEditor, { type Asset, type Hist } from "./StepEditor";

type Toast = { msg: string; undo?: () => void } | null;
const PHASE_LABEL: Record<PhaseState, string> = { done: "Done", in_progress: "In progress", ready: "Ready to start", blocked: "Waiting", empty: "" };

export default function BuildEditor({ build, assets, history, selectedId, newMode, canWrite }: { build: V2Build; assets: Asset[]; history: Hist[]; selectedId: string | null; newMode: boolean; canWrite: boolean }) {
  const router = useRouter();
  const [, startNav] = useTransition();
  const [q, setQ] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [newTitle, setNewTitle] = useState("");
  const [groupName, setGroupName] = useState("");
  const [tpl, setTpl] = useState(false);
  const [phaseOpen, setPhaseOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const act = useRun();
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = build.steps.filter((s) => !s.archived);
  const archived = build.steps.filter((s) => s.archived);
  const selected = build.steps.find((s) => s.id === selectedId) ?? null;
  const groupOf = (id: string | null) => build.groups.find((g) => g.id === id);

  // Phase state comes from the same rule as Classic's Build sequence: finished when every step is done or skipped.
  const isDone = (id: string) => ["done", "skipped"].includes(build.results[id]?.status ?? "");
  const states = phaseStates(build.groups.map((g) => { const st = live.filter((s) => s.groupId === g.id); return { id: g.id, total: st.length, done: st.filter((s) => isDone(s.id)).length }; }), build.groups.flatMap((g) => g.dependsOn.map((d) => ({ phaseId: g.id, dependsOn: d }))));
  const phaseOf = (id: string | null) => build.groups.find((g) => g.id === id);

  const needle = q.trim().toLowerCase();
  const match = (s: (typeof live)[number]) => !needle || [s.title, s.instructions ?? "", ...s.blocks.map((b) => b.text), ...s.checks.map((c) => c.text)].join("\n").toLowerCase().includes(needle);
  const sections = useMemo(() => {
    const out: { id: string | null; name: string; steps: typeof live }[] = [];
    const none = live.filter((s) => !s.groupId || !groupOf(s.groupId));
    if (none.length) out.push({ id: null, name: build.groups.length ? "No group" : "", steps: none });
    for (const g of build.groups) { const st = live.filter((s) => s.groupId === g.id); out.push({ id: g.id, name: g.name, steps: st }); }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build]);

  const select = (id: string | null) => startNav(() => router.replace(id ? `?step=${id}` : "?", { scroll: false }));
  const say = (t: Toast) => { setToast(t); if (toastTimer.current) clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(null), 9000); };
  const refresh = () => startNav(() => router.refresh());

  function position(id: string): { groupId: string | null; index: number } {
    const s = build.steps.find((x) => x.id === id)!;
    const list = live.filter((x) => (x.groupId ?? null) === (s.groupId ?? null));
    return { groupId: s.groupId ?? null, index: list.findIndex((x) => x.id === id) };
  }
  function moveTo(id: string, groupId: string | null, index: number, label: string) {
    const prev = position(id);
    act.run(() => moveStepV2(id, { groupId, index }), () => { say({ msg: label, undo: () => act.run(() => moveStepV2(id, { groupId: prev.groupId, index: prev.index }), () => { setToast(null); refresh(); }) }); refresh(); });
  }
  function nudge(id: string, d: number) {
    const p = position(id);
    const list = live.filter((x) => (x.groupId ?? null) === p.groupId);
    const to = p.index + d;
    if (to < 0 || to >= list.length) return;
    moveTo(id, p.groupId, to, d < 0 ? "Moved up." : "Moved down.");
  }
  function drop(targetGroup: string | null, beforeId: string | null) {
    if (!drag) return;
    const list = live.filter((x) => (x.groupId ?? null) === targetGroup && x.id !== drag);
    const index = beforeId ? Math.max(0, list.findIndex((x) => x.id === beforeId)) : list.length;
    setDrag(null); setOver(null);
    moveTo(drag, targetGroup, index, "Moved.");
  }
  function addStep(e: React.FormEvent) {
    e.preventDefault();
    const after = selected && !selected.archived ? selected.id : null;
    act.run(() => createStepV2(build.project.id, { title: newTitle.trim() || "New step", afterStepId: after }), (d) => { setNewTitle(""); if (d) select(d.id); refresh(); });
  }

  return (
    <div className="stack">
      <div className="v2-head">
        <div><h1>Build</h1><p className="hint">{live.length} step{live.length === 1 ? "" : "s"}. Edit the instructions here, then use Workshop Mode at the bench.</p></div>
        <div className="row">
          <Link className="btn btn-primary" href={`/v2/projects/${build.project.id}/workshop`}>Workshop Mode</Link>
          <Link className="btn" href={`/v2/projects/${build.project.id}/build/import`}>Paste or import a guide</Link>
          <Link className="btn" href={`/v2/projects/${build.project.id}/build/print`}>Print instructions</Link>
          <button type="button" className="btn" onClick={() => setTpl(true)} disabled={!canWrite}>Use template</button>
        </div>
      </div>
      <ErrorLine error={act.error} />
      {build.reviews.length > 0 && (
        <details className="card section" id="review" open={build.reviews.some((r) => !r.resolved && r.kind === "hold")}>
          <summary><b>Review items</b> <span className="hint">{build.reviews.filter((r) => !r.resolved).length} still open · tick one off once it is settled</span></summary>
          <ReviewList projectId={build.project.id} items={build.reviews} modules={build.modules} resolveOnly />
        </details>
      )}
      <div className="v2-two">
        <aside className="stack" aria-label="Steps">
          <form className="row" onSubmit={addStep}>
            <input className="input" style={{ flex: 1 }} aria-label="New step title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="New step title" maxLength={200} autoFocus={newMode} disabled={!canWrite} />
            <button className="btn btn-primary" disabled={!canWrite || act.pending}>New step</button>
          </form>
          <input className="input" type="search" aria-label="Search steps" placeholder="Search steps" value={q} onChange={(e) => setQ(e.target.value)} />
          {live.length === 0 && <p className="empty-inline">No steps yet. Name the first one above, or import a guide.</p>}
          {sections.map((sec) => (
            <div key={sec.id ?? "none"} onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(`end:${sec.id}`); } }} onDrop={(e) => { e.preventDefault(); drop(sec.id, null); }}>
              {sec.name && <div className="v2-group">{sec.name}{sec.id && PHASE_LABEL[states.get(sec.id)?.state ?? "empty"] ? <span className="hint"> · {PHASE_LABEL[states.get(sec.id)!.state]}</span> : null}</div>}
              {sec.id && (() => {
                const g = phaseOf(sec.id)!; const waiting = states.get(sec.id)?.waitingOn ?? [];
                return (
                  <>
                    {g.dependsOn.length > 0 && <p className="hint">Waits on: {g.dependsOn.map((d) => `${phaseOf(d)?.name ?? "a removed phase"}${waiting.includes(d) ? " (not finished)" : " (finished)"}`).join(", ")}</p>}
                    {g.criteria && <p className="hint prewrap">Finished when: {g.criteria}</p>}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPhaseOpen(g.id)} aria-label={`Criteria and dependencies of ${g.name}`}>Criteria &amp; dependencies</button>
                  </>
                );
              })()}
              <ul className="v2-outline">
                {sec.steps.filter(match).map((s, i, arr) => {
                  const r = build.results[s.id];
                  return (
                    <li key={s.id} className={`v2-item ${drag === s.id ? "dragging" : ""} ${over === s.id ? "over" : ""}`} aria-current={selectedId === s.id ? "true" : undefined}
                      draggable={canWrite && !needle} onDragStart={(e) => { setDrag(s.id); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { setDrag(null); setOver(null); }}
                      onDragOver={(e) => { if (drag && drag !== s.id) { e.preventDefault(); e.stopPropagation(); setOver(s.id); } }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(sec.id, s.id); }}>
                      <span className="v2-grip" aria-hidden="true">⠿</span>
                      <button type="button" className="t" onClick={() => select(s.id)}>
                        {r && (r.status === "done" || r.status === "skipped") && <span className="v2-done" aria-label="Done">✓ </span>}
                        {s.title}{s.optional ? " (optional)" : ""}
                        {r && r.status === "done" && r.source === "v2" && r.stepRevision < s.revision && <span className="v2-flag" style={{ marginLeft: 6 }}>Review needed</span>}
                      </button>
                      <span className="v2-mini">
                        <button type="button" aria-label={`Move ${s.title} up`} disabled={!canWrite || needle !== "" || i === 0} onClick={() => nudge(s.id, -1)}>↑</button>
                        <button type="button" aria-label={`Move ${s.title} down`} disabled={!canWrite || needle !== "" || i === arr.length - 1} onClick={() => nudge(s.id, 1)}>↓</button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {needle && live.filter(match).length === 0 && <p className="empty-inline">No step matches “{q}”.</p>}
          <form className="row" onSubmit={(e) => { e.preventDefault(); act.run(() => createGroup(build.project.id, groupName), () => { setGroupName(""); refresh(); }); }}>
            <input className="input" style={{ flex: 1 }} aria-label="New group name" placeholder="New group (optional)" value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={120} disabled={!canWrite} />
            <button className="btn btn-sm" disabled={!canWrite || !groupName.trim() || act.pending}>Add group</button>
          </form>
          {archived.length > 0 && (
            <div>
              <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>{showArchived ? "Hide" : "Show"} archived ({archived.length})</button>
              {showArchived && (
                <ul className="v2-outline">
                  {archived.map((s) => (
                    <li key={s.id} className="v2-item"><span className="t" style={{ padding: 6 }}>{s.title}</span><button type="button" className="btn btn-sm" disabled={!canWrite} onClick={() => act.run(() => setStepArchived(s.id, false), () => refresh())}>Restore</button></li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="v2-kbd">Drag the ⠿ handle, or use the arrow buttons to move a step.</p>
        </aside>

        <div>
          {selected && !selected.archived ? (
            <div className="stack">
              <div className="row">
                <button type="button" className="btn btn-sm" disabled={!canWrite || act.pending} onClick={() => act.run(() => duplicateStepV2(selected.id), (d) => { if (d) select(d.id); setToast({ msg: "Duplicated. The copy starts as not done." }); refresh(); })}>Duplicate</button>
                <button type="button" className="btn btn-sm" disabled={!canWrite || act.pending} onClick={() => act.run(() => setStepArchived(selected.id, true), () => { say({ msg: `Archived “${selected.title}”.`, undo: () => act.run(() => setStepArchived(selected.id, false), () => { setToast(null); select(selected.id); refresh(); }) }); select(null); refresh(); })}>Archive</button>
                <Link className="btn btn-sm" href={`/v2/projects/${build.project.id}/workshop?step=${selected.id}`}>Open in Workshop Mode</Link>
              </div>
              {selected.moduleId && build.modules.find((m) => m.id === selected.moduleId) ? <p className="hint">Module: <span className="chip">{build.modules.find((m) => m.id === selected.moduleId)!.name}</span></p> : null}
              <StepEditor key={`${selected.id}:${selected.revision}`} step={selected} steps={build.steps} groups={build.groups} resources={build.resources} assets={assets} history={history} projectId={build.project.id} canWrite={canWrite} onSaved={refresh} />
            </div>
          ) : (
            <div className="empty"><h2>{live.length ? "Pick a step to edit" : "Start your instructions"}</h2><p>{live.length ? "Choose a step on the left." : "Add a step, paste a guide, or start from a template."}</p></div>
          )}
        </div>
      </div>
      {toast && <div className="v2-toast" role="status">{toast.msg}{toast.undo && <button type="button" onClick={() => { toast.undo?.(); }}>Undo</button>}</div>}
      <Modal open={phaseOpen !== null} onClose={() => setPhaseOpen(null)} title={phaseOpen ? `${phaseOf(phaseOpen)?.name ?? "Phase"}: criteria and dependencies` : ""} wide>
        {phaseOpen && phaseOf(phaseOpen) ? <PhaseSettings key={phaseOpen} projectId={build.project.id} phaseId={phaseOpen} criteria={phaseOf(phaseOpen)!.criteria} dependsOn={phaseOf(phaseOpen)!.dependsOn} phases={build.groups.map((g) => ({ id: g.id, name: g.name }))} onSaved={() => { setPhaseOpen(null); refresh(); }} /> : null}
      </Modal>
      <Modal open={tpl} onClose={() => setTpl(false)} title="Use a template">
        <TemplateList projectId={build.project.id} onDone={(id) => { setTpl(false); if (id) select(id); refresh(); }} />
      </Modal>
    </div>
  );
}

function TemplateList({ projectId, onDone }: { projectId: string; onDone: (firstId?: string) => void }) {
  const r = useRun();
  return (
    <div className="stack">
      <p className="hint">A template adds its steps after the ones you already have. Nothing is changed or removed. Importing it again later will not duplicate anything.</p>
      {TEMPLATES.map((t) => (
        <div key={t.id} className="card stack">
          <strong>{t.title}</strong><span className="hint">{t.summary}</span>
          <button type="button" className="btn" disabled={r.pending} onClick={() => r.run(() => applyImportV2(projectId, { kind: "template", templateId: t.id }), () => onDone())}>{r.pending ? "Adding…" : "Add these steps"}</button>
        </div>
      ))}
      <ErrorLine error={r.error} />
    </div>
  );
}
