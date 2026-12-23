"use client";

import { stepPercent } from "@/lib/build/progress";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { applyImport, createGroup, createStep, duplicateStep, moveBuildStep, setStepArchived, deleteStep } from "@/lib/actions/build";
import Modal from "@/components/Modal";
import PhaseSettings from "./PhaseSettings";
import { ErrorLine, useRun } from "@/components/project/ui";
import { phaseStates, type PhaseState } from "@/lib/build/phases";
import { TEMPLATES } from "@/lib/build/templates";
import type { BuildData } from "@/lib/build/types";
import StepEditor, { type Asset, type Hist } from "./StepEditor";
import GroupGrid from "./GroupGrid";
import { Icon } from "./icons";
import { NO_GROUP, groupTiles, selectedGroup } from "@/lib/build/groups";

type Toast = { msg: string; undo?: () => void } | null;
const PHASE_LABEL: Record<PhaseState, string> = { done: "Done", in_progress: "In progress", ready: "Ready to start", blocked: "Waiting", empty: "" };

export default function BuildEditor({ build, assets, history, selectedId, newMode, groupId, addGroup, nextId }: { build: BuildData; assets: Asset[]; history: Hist[]; selectedId: string | null; newMode: boolean; groupId: string | null; addGroup: boolean; nextId: string | null }) {
  const router = useRouter();
  const [, startNav] = useTransition();
  const [q, setQ] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [newTitle, setNewTitle] = useState("");
  const [groupName, setGroupName] = useState("");
  const [addingGroup, setAddingGroup] = useState(addGroup);
  const [picked, setPicked] = useState<string | null>(null);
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

  // A phase is finished when every step is done or skipped.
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

  const tiles = useMemo(() => groupTiles(build), [build]);
  const active = selectedGroup(tiles, picked ?? groupId, selectedId, nextId);
  const activeGroup: string | null = active && active.id !== NO_GROUP ? active.id : null;
  const select = (id: string | null) => { setPicked(null); startNav(() => router.replace(id ? `?step=${id}` : "?", { scroll: false })); };
  const say = (t: Toast) => { setToast(t); if (toastTimer.current) clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(null), 9000); };
  const refresh = () => startNav(() => router.refresh());

  function position(id: string): { groupId: string | null; index: number } {
    const s = build.steps.find((x) => x.id === id)!;
    const list = live.filter((x) => (x.groupId ?? null) === (s.groupId ?? null));
    return { groupId: s.groupId ?? null, index: list.findIndex((x) => x.id === id) };
  }
  function moveTo(id: string, groupId: string | null, index: number, label: string) {
    const prev = position(id);
    act.run(() => moveBuildStep(id, { groupId, index }), () => { say({ msg: label, undo: () => act.run(() => moveBuildStep(id, { groupId: prev.groupId, index: prev.index }), () => { setToast(null); refresh(); }) }); refresh(); });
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
    const inActive = selected && !selected.archived && (selected.groupId ?? null) === activeGroup;
    const after = inActive ? selected!.id : null;
    act.run(() => createStep(build.project.id, { title: newTitle.trim() || "New step", afterStepId: after, groupId: after ? undefined : activeGroup }), (d) => { setNewTitle(""); if (d) select(d.id); refresh(); });
  }

  const visible = needle ? sections.map((sec) => ({ ...sec, steps: sec.steps.filter(match) })).filter((sec) => sec.steps.length > 0) : sections.filter((sec) => (sec.id ?? null) === activeGroup);
  const dropProps = (tid: string): React.HTMLAttributes<HTMLElement> => ({
    onDragOver: (e) => { if (drag) { e.preventDefault(); setOver(`tile:${tid}`); } },
    onDragLeave: () => setOver(null),
    onDrop: (e) => { e.preventDefault(); drop(tid === NO_GROUP ? null : tid, null); },
  });

  return (
    <div className="stack">
      <div className="bl-head">
        <div><h1>Build</h1><p className="hint">{live.length} step{live.length === 1 ? "" : "s"}. Edit the instructions here, then use Workshop Mode at the bench.</p></div>
        <div className="row">
          <Link className="btn btn-primary" href={`/projects/${build.project.id}/workshop`}><Icon name="play" size={18} />Workshop Mode</Link>
          <Link className="btn" href={`/projects/${build.project.id}/build/import`}><Icon name="upload" size={18} />Paste or import a guide</Link>
          <Link className="btn" href={`/projects/${build.project.id}/build/print`}><Icon name="printer" size={18} />Print instructions</Link>
          <button type="button" className="btn" onClick={() => setTpl(true)}><Icon name="list" size={18} />Use template</button>
        </div>
      </div>
      <ErrorLine error={act.error} />
      <div className="bl-split">
        <GroupGrid
          tiles={tiles}
          selectedId={active?.id ?? null}
          onSelect={(gid) => setPicked(gid)}
          extra={(tid) => ({ ...dropProps(tid), ...(over === `tile:${tid}` ? { "data-over": "true" } : {}) } as React.HTMLAttributes<HTMLElement>)}
          add={addingGroup ? (
            <form className="bl-tile bl-tile-add" onSubmit={(e) => { e.preventDefault(); act.run(() => createGroup(build.project.id, groupName), () => { setGroupName(""); setAddingGroup(false); refresh(); }); }}>
              <input className="input" aria-label="New group name" placeholder="Group name" value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={120} autoFocus />
              <span className="row" style={{ gap: 6 }}>
                <button className="btn btn-sm btn-primary" disabled={!groupName.trim() || act.pending}>Add group</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setAddingGroup(false); setGroupName(""); }}>Cancel</button>
              </span>
            </form>
          ) : (
            <button type="button" className="bl-tile bl-tile-add" onClick={() => setAddingGroup(true)}><span className="bl-badge"><Icon name="plus" /></span><span className="bl-tile-name">Add group</span></button>
          )}
        />
        <section className="bl-steps stack" aria-label={needle ? "Search results" : `Steps in ${active?.name ?? "this project"}`}>
          {!needle && active && <div><h2>{active.name}</h2><p className="hint" style={{ margin: 0 }}>{active.done} of {active.total} step{active.total === 1 ? "" : "s"} done</p></div>}
          <form className="row" onSubmit={addStep}>
            <input className="input" style={{ flex: 1 }} aria-label="New step title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="New step title" maxLength={200} autoFocus={newMode} />
            <button className="btn btn-primary" disabled={act.pending}><Icon name="plus" size={18} />New step</button>
          </form>
          <input className="input" type="search" aria-label="Search steps" placeholder="Search steps" value={q} onChange={(e) => setQ(e.target.value)} />
          {live.length === 0 && <p className="empty-inline">No steps yet. Name the first one above, or import a guide.</p>}
          {visible.map((sec) => (
            <div key={sec.id ?? "none"} onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(`end:${sec.id}`); } }} onDrop={(e) => { e.preventDefault(); drop(sec.id, null); }}>
              {needle && sec.name && <div className="bl-group">{sec.name}</div>}
              {sec.id && !needle && (() => {
                const g = phaseOf(sec.id)!; const waiting = states.get(sec.id)?.waitingOn ?? [];
                const st = PHASE_LABEL[states.get(sec.id)?.state ?? "empty"];
                return (
                  <>
                    {st && <p className="hint">{st}</p>}
                    {g.dependsOn.length > 0 && <p className="hint">Waits on: {g.dependsOn.map((d) => `${phaseOf(d)?.name ?? "a removed phase"}${waiting.includes(d) ? " (not finished)" : " (finished)"}`).join(", ")}</p>}
                    {g.criteria && <p className="hint prewrap">Finished when: {g.criteria}</p>}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPhaseOpen(g.id)} aria-label={`Criteria and dependencies of ${g.name}`}><Icon name="settings" size={16} />Criteria &amp; dependencies</button>
                  </>
                );
              })()}
              <ul className="bl-outline">
                {sec.steps.map((s, i, arr) => {
                  const r = build.results[s.id];
                  const ok = !!r && (r.status === "done" || r.status === "skipped");
                  return (
                    <li key={s.id} className={`bl-item ${drag === s.id ? "dragging" : ""} ${over === s.id ? "over" : ""}`} aria-current={selectedId === s.id ? "true" : undefined}
                      draggable={!needle} onDragStart={(e) => { setDrag(s.id); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { setDrag(null); setOver(null); }}
                      onDragOver={(e) => { if (drag && drag !== s.id) { e.preventDefault(); e.stopPropagation(); setOver(s.id); } }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(sec.id, s.id); }}>
                      <span className="bl-grip" aria-hidden="true">⠿</span>
                      <span className={`bl-check${ok ? " done" : ""}`} aria-hidden="true">{ok && <Icon name="check" />}</span>
                      <button type="button" className="t" onClick={() => select(s.id)}>
                        {ok && <span className="sr-only">Done: </span>}
                        {s.title}{s.optional ? " (optional)" : ""}
                        {nextId === s.id && <span className="bl-tag" style={{ marginLeft: 8 }}>Up next</span>}
                        {r && r.status === "done" && r.source === "v2" && r.stepRevision < s.revision && <span className="bl-flag" style={{ marginLeft: 6 }}>Review needed</span>}
                      </button>
                      {!ok && s.checks.length > 0 && <span className="bl-pct" aria-label={`${stepPercent(s, r)} percent done`}>{stepPercent(s, r)}%</span>}
                      <span className="bl-mini">
                        <button type="button" aria-label={`Move ${s.title} up`} disabled={needle !== "" || i === 0} onClick={() => nudge(s.id, -1)}>↑</button>
                        <button type="button" aria-label={`Move ${s.title} down`} disabled={needle !== "" || i === arr.length - 1} onClick={() => nudge(s.id, 1)}>↓</button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              {sec.steps.length === 0 && <p className="empty-inline">No steps in this group yet.</p>}
            </div>
          ))}
          {needle && live.filter(match).length === 0 && <p className="empty-inline">No step matches “{q}”.</p>}
          {archived.length > 0 && (
            <div>
              <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>{showArchived ? "Hide" : "Show"} archived ({archived.length})</button>
              {showArchived && (
                <ul className="bl-outline">
                  {archived.map((s) => (
                    <li key={s.id} className="bl-item"><span className="t" style={{ padding: 6 }}>{s.title}</span><button type="button" className="btn btn-sm" onClick={() => act.run(() => setStepArchived(s.id, false), () => refresh())}>Restore</button><DeleteArchived title={s.title} pending={act.pending} onDelete={() => act.run(() => deleteStep(s.id), () => { say({ msg: `Deleted “${s.title}”.` }); refresh(); })} /></li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="bl-kbd">Drag the ⠿ handle, or use the arrow buttons to move a step. Drop a step on a group tile to move it there.</p>
        </section>
      </div>
      <section className="bl-panel" aria-label="Step editor">
        {selected && !selected.archived ? (
          <div className="stack">
            <div className="row">
              <button type="button" className="btn btn-sm" disabled={act.pending} onClick={() => act.run(() => duplicateStep(selected.id), (d) => { if (d) select(d.id); setToast({ msg: "Duplicated. The copy starts as not done." }); refresh(); })}>Duplicate</button>
              <button type="button" className="btn btn-sm" disabled={act.pending} onClick={() => act.run(() => setStepArchived(selected.id, true), () => { say({ msg: `Archived “${selected.title}”.`, undo: () => act.run(() => setStepArchived(selected.id, false), () => { setToast(null); select(selected.id); refresh(); }) }); select(null); refresh(); })}>Archive</button>
              <Link className="btn btn-sm" href={`/projects/${build.project.id}/workshop?step=${selected.id}`}><Icon name="play" size={16} />Open in Workshop Mode</Link>
            </div>
            <StepEditor key={`${selected.id}:${selected.revision}`} step={selected} steps={build.steps} groups={build.groups} resources={build.resources} assets={assets} history={history} projectId={build.project.id} onSaved={refresh} inventory={build.inventory} />
          </div>
        ) : (
          <div className="empty"><h2>{live.length ? "Pick a step to edit" : "Start your instructions"}</h2><p>{live.length ? "Choose a step above." : "Add a step, paste a guide, or start from a template."}</p></div>
        )}
      </section>
      {toast && <div className="bl-toast" role="status">{toast.msg}{toast.undo && <button type="button" onClick={() => { toast.undo?.(); }}>Undo</button>}</div>}
      <Modal open={phaseOpen !== null} onClose={() => setPhaseOpen(null)} title={phaseOpen ? `${phaseOf(phaseOpen)?.name ?? "Phase"}: criteria and dependencies` : ""} wide>
        {phaseOpen && phaseOf(phaseOpen) ? <PhaseSettings key={phaseOpen} projectId={build.project.id} phaseId={phaseOpen} criteria={phaseOf(phaseOpen)!.criteria} dependsOn={phaseOf(phaseOpen)!.dependsOn} phases={build.groups.map((g) => ({ id: g.id, name: g.name }))} onSaved={() => { setPhaseOpen(null); refresh(); }} /> : null}
      </Modal>
      <Modal open={tpl} onClose={() => setTpl(false)} title="Use a template">
        <TemplateList projectId={build.project.id} onDone={(id) => { setTpl(false); if (id) select(id); refresh(); }} />
      </Modal>
    </div>
  );
}

// Two clicks and a second question, because a deleted step cannot be brought back.
function DeleteArchived({ title, onDelete, pending }: { title: string; onDelete: () => void; pending: boolean }) {
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  if (stage === 0) return <button type="button" className="btn btn-sm btn-danger" aria-label={`Delete ${title} permanently`} onClick={() => setStage(1)}>Delete</button>;
  return (
    <span className="row" role="group" aria-label={`Confirm deleting ${title}`}>
      <span className="hint">{stage === 1 ? "Delete this step for good?" : "This cannot be undone. Really delete?"}</span>
      {stage === 1
        ? <button type="button" className="btn btn-sm btn-danger-solid" onClick={() => setStage(2)}>Yes, delete</button>
        : <button type="button" className="btn btn-sm btn-danger-solid" disabled={pending} onClick={() => { onDelete(); setStage(0); }}>Yes, delete for good</button>}
      <button type="button" className="btn btn-sm" onClick={() => setStage(0)}>Cancel</button>
    </span>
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
          <button type="button" className="btn" disabled={r.pending} onClick={() => r.run(() => applyImport(projectId, { kind: "template", templateId: t.id }), () => onDone())}>{r.pending ? "Adding…" : "Add these steps"}</button>
        </div>
      ))}
      <ErrorLine error={r.error} />
    </div>
  );
}
