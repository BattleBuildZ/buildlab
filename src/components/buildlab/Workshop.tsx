"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isLockedMessage } from "@/lib/projects";
import { addNote, completeStep, moveCursor, reopenStep, reportIssue, saveProgress, startBuildRun } from "@/lib/actions/build";
import Modal from "@/components/Modal";
import { BambuButton, DownloadButton } from "@/components/project/ModelOpen";
import { ErrorLine, Meter, useRun } from "@/components/project/ui";
import { describeLocator, parseLocator } from "@/lib/build/guide";
import { CutListCard, OpenAt, StepImage, StepList, jump, partHref, useNarrow } from "./WorkshopParts";
import { fmtQty } from "@/lib/inventory";
import { checksFraction, groupPercent, toPercent } from "@/lib/build/progress";
import type { BuildData, StepResult, BuildStep } from "@/lib/build/types";

type Sync = "saved" | "saving" | "failed";
const isDone = (r: StepResult | undefined) => r?.status === "done" || r?.status === "skipped";
const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable); };

export default function Workshop({ build, initialId, cutItems = 0 }: { build: BuildData; initialId: string | null; cutItems?: number }) {
  const router = useRouter();
  const steps = build.steps;
  const [currentId, setCurrentId] = useState<string | null>(initialId ?? steps[0]?.id ?? null);
  const start = useRun();
  const [full, setFull] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  useEffect(() => { const h = () => setFull(!!document.fullscreenElement); document.addEventListener("fullscreenchange", h); return () => document.removeEventListener("fullscreenchange", h); }, []);
  const toggleFull = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { /* not allowed here; the page still works */ } };

  const idx = steps.findIndex((s) => s.id === currentId);
  const step = idx >= 0 ? steps[idx] : null;
  const total = steps.length;
  const done = steps.filter((s) => isDone(build.results[s.id])).length;
  const projectHref = `/projects/${build.project.id}`;

  const go = useCallback((id: string) => {
    setCurrentId(id);
    window.history.replaceState(null, "", `?step=${id}`);
    if (build.runId) void moveCursor(build.runId, id);
  }, [build.runId]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || idx < 0) return;
      if (e.key === "ArrowRight" && idx < total - 1) { e.preventDefault(); go(steps[idx + 1].id); }
      if (e.key === "ArrowLeft" && idx > 0) { e.preventDefault(); go(steps[idx - 1].id); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [idx, total, steps, go]);

  if (total === 0) return (
    <div className="ws"><div className="ws-body"><h1>No steps yet</h1><p className="lede">Add the first step, then come back.</p><Link className="btn btn-primary ws-big" href={`${projectHref}/build?new=1`}>Add first step</Link><Link href={projectHref}>Back to project</Link></div></div>
  );
  if (!build.runId) return (
    <div className="ws"><div className="ws-body">
      <h1>{build.project.name}</h1>
      <p className="lede">{total} steps. Starting a build keeps track of what you finish.</p>
      <button type="button" className="btn btn-primary ws-big" disabled={start.pending} onClick={() => start.run(() => startBuildRun(build.project.id), () => router.refresh())}>{start.pending ? "Starting…" : "Start build"}</button>
      <ErrorLine error={start.error} />
      <Link href={projectHref}>Back to project</Link>
    </div></div>
  );
  if (!step) return null;

  return (
    <div className="ws">
      <header className="ws-bar">
        <Link className="btn btn-sm" href={projectHref}>Exit</Link>
        <div className="grow"><strong>{build.project.name}</strong><div className="hint">Step {idx + 1} of {total} · {done} done</div></div>
        <div style={{ width: 160 }}><Meter done={groupPercent(steps, build.results)} total={100} label="Build progress" /></div>
        <button type="button" className="btn btn-sm" onClick={toggleFull} aria-pressed={full}>{full ? "Leave full screen" : "Full screen"}</button>
      </header>
      {listError && <div className="ws-warn" role="alert" style={{ margin: "8px 16px" }}>{listError} <button type="button" className="btn btn-sm" onClick={() => setListError(null)}>Dismiss</button></div>}
      {notice && <div className="ws-warn" role="status" style={{ margin: "8px 16px" }}><strong>Inventory. </strong>{notice} <button type="button" className="btn btn-sm" onClick={() => setNotice(null)}>Dismiss</button></div>}
      <StepView key={step.id} build={build} step={step} idx={idx} total={total} steps={steps} go={go} notify={setNotice} listError={setListError} cutItems={cutItems} />
    </div>
  );
}

// A piece counter: the target comes from the step, the count is saved with the step's readings.
function Counter({ text, required, target, value, onChange }: { text: string; required: boolean; target: number; value: string; onChange: (v: string) => void }) {
  const n = Math.min(target, Math.max(0, Math.floor(Number(value)) || 0));
  return (
    <div className="ws-check ws-count" role="group" aria-label={`${text}: ${n} of ${target}`} style={{ cursor: "default", flexWrap: "wrap" }}>
      <span style={{ flex: 1, minWidth: 180 }}>{text}{required ? " *" : ""}</span>
      <button type="button" className="btn" style={{ minWidth: 56, minHeight: 56, fontSize: 28 }} aria-label={`One fewer: ${text}`} disabled={n <= 0} onClick={() => onChange(String(n - 1))}>−</button>
      <strong className="ws-count-n" aria-live="polite">{n} of {target}</strong>
      <button type="button" className="btn btn-primary" style={{ minWidth: 56, minHeight: 56, fontSize: 28 }} aria-label={`One more: ${text}`} disabled={n >= target} onClick={() => onChange(String(n + 1))}>+</button>
    </div>
  );
}

function StepView({ build, step, idx, total, steps, go, notify, listError: setListError, cutItems }: { build: BuildData; step: BuildStep; idx: number; total: number; steps: BuildStep[]; go: (id: string) => void; notify: (m: string | null) => void; listError: (m: string | null) => void; cutItems: number }) {
  const router = useRouter();
  const runId = build.runId as string;
  const result = build.results[step.id];
  const [checks, setChecks] = useState<Record<string, boolean>>(result?.checks ?? {});
  const [readings, setReadings] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(result?.readings ?? {}).map(([k, v]) => [k, v?.value ?? ""])));
  const [sync, setSync] = useState<Sync>("saved");
  const latest = useRef({ checks, readings });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveError = useRef<string | null>(null);
  const complete = useRun();
  const reopen = useRun();
  const [blockedBy, setBlockedBy] = useState<string | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [skipWhy, setSkipWhy] = useState("");
  const [issue, setIssue] = useState(false);
  const [issueText, setIssueText] = useState("");
  const [issueBlock, setIssueBlock] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const side = useRun();
  const narrow = useNarrow();
  const [tab, setTab] = useState<"list" | "close">("close");
  const [act, setAct] = useState(0);
  const [doneActs, setDoneActs] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<{ id: string; on: boolean } | null>(null);
  const res = useMemo(() => new Map(build.resources.map((r) => [r.id, r])), [build.resources]);
  // Show the tick the moment it is saved; drop it once the refreshed data agrees.
  const liveBusy = busy && isDone(build.results[busy.id]) !== busy.on ? busy : null;
  const finished = isDone(result);
  const needsReview = result?.status === "done" && result.source === "v2" && result.stepRevision < step.revision;
  const prereq = step.requires.map((id) => steps.find((s) => s.id === id)).filter((s): s is BuildStep => !!s && !isDone(build.results[s.id]));
  const issues = build.notes[step.id]?.issues ?? 0;
  const phase = build.groups.find((g) => g.id === step.groupId) ?? null;
  const groupSteps = phase ? steps.filter((s) => s.groupId === phase.id) : [];
  const stageNo = phase ? build.groups.findIndex((g) => g.id === phase.id) + 1 : 0;
  const posInGroup = groupSteps.findIndex((s) => s.id === step.id) + 1;
  const stepPct = toPercent(checksFraction(step.checks, checks, readings), finished);

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setSync("saving");
    const { checks: c, readings: r } = latest.current;
    const payload: Record<string, { value: string } | null> = {};
    for (const [k, v] of Object.entries(r)) payload[k] = v.trim() === "" ? null : { value: v.trim() };
    try {
      const out = await saveProgress(runId, step.id, c, payload);
      saveError.current = out.ok ? null : out.error;
      setSync(out.ok ? "saved" : "failed");
      return out.ok;
    } catch {
      // Offline or the server could not be reached: keep everything on screen and let the person retry.
      setSync("failed");
      return false;
    }
  }, [runId, step.id]);
  const schedule = () => { setSync("saving"); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => { void flush(); }, 500); };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const tick = (id: string, v: boolean) => { const c = { ...checks, [id]: v }; setChecks(c); latest.current = { ...latest.current, checks: c }; if (timer.current) clearTimeout(timer.current); void flush(); };
  const read = (id: string, v: string) => { const r = { ...readings, [id]: v }; setReadings(r); latest.current = { ...latest.current, readings: r }; schedule(); };

  async function finish(skipReason?: string) {
    setBlockedBy(null);
    complete.setError(null);
    if (!skipReason && !(await flush())) { complete.setError(isLockedMessage(saveError.current) ? saveError.current : "Your latest ticks and readings could not be saved. Tap Retry next to “Not saved”, then try again."); return; }
    if (!skipReason) {
      const short = step.checks.find((c) => c.kind === "count" && c.required && Math.floor(Number(latest.current.readings[c.id] ?? "0") || 0) < (c.min ?? 0));
      if (short) { complete.setError(`Not finished yet: ${short.text} is ${Math.floor(Number(latest.current.readings[short.id] ?? "0") || 0)} of ${short.min}.`); return; }
    }
    complete.run(async () => {
      const r = await completeStep(runId, step.id, skipReason);
      if (!r.ok) { if (r.blockedBy) setBlockedBy(r.blockedBy); return r; }
      return r;
    }, (d) => { setSkipping(false); setSkipWhy(""); notify(d?.inventory ? `Not everything was available: ${d.inventory}.` : null); router.refresh(); if (d?.next) go(d.next); });
  }

  // Ticking a step in the list is the same as Complete (or Reopen): the server still checks required checks and "blocked until".
  async function tickStep(s: BuildStep, on: boolean) {
    setListError(null);
    if (s.id === step.id) { if (on) void finish(); else reopen.run(() => reopenStep(runId, s.id), () => router.refresh()); return; }
    setBusy({ id: s.id, on });
    try {
      if (on) {
        const r = await completeStep(runId, s.id);
        if (!r.ok) { setListError(`${s.title}: ${r.error}`); setBusy(null); go(s.id); return; }
        notify(r.data?.inventory ? `Not everything was available: ${r.data.inventory}.` : null);
      } else {
        const r = await reopenStep(runId, s.id);
        if (!r.ok) { setListError(`${s.title}: ${r.error}`); setBusy(null); return; }
      }
      router.refresh();
    } catch { setListError("That could not be saved. Check your connection and try again."); setBusy(null); }
  }

  const warnings = step.blocks.filter((b) => b.type === "warning");
  const rest = step.blocks.filter((b) => b.type !== "warning");
  const partKinds = ["part", "tool", "component", "board"];
  const partsAndTools = rest.filter((b) => b.type === "resource" && b.resourceId && partKinds.includes(res.get(b.resourceId)?.kind ?? ""));
  const isImage = (b: BuildStep["blocks"][number]) => (b.type === "resource" || b.type === "media") && !!b.resourceId && res.get(b.resourceId)?.kind === "image";
  const pictures = rest.filter(isImage);
  const body = rest.filter((b) => !partsAndTools.includes(b) && !isImage(b));
  const actions = body.filter((b) => b.type === "action");
  const files = body.filter((b) => (b.type === "resource" || b.type === "media") && b.resourceId);
  const curAct = actions[Math.min(act, Math.max(0, actions.length - 1))];
  const hardwareCount = partsAndTools.reduce((n, b) => n + (b.quantity ?? 1), 0);
  const showCut = cutItems > 0 || build.project.presets.some((x) => x === "woodworking" || x === "fabrication");
  let actionNo = 0;

  const checksEl = step.checks.length > 0 ? (
    <section className="stack wsx-checks" aria-label="Checks"><h2>Checks</h2>
      {step.checks.map((c) => c.kind === "count" ? (
        <Counter key={c.id} text={c.text} required={c.required} target={c.min ?? 0} value={readings[c.id] ?? ""} onChange={(v) => { read(c.id, v); void flush(); }} />
      ) : c.kind === "reading" ? (
        <div key={c.id} className="ws-check" style={{ cursor: "default", flexWrap: "wrap" }}>
          <label htmlFor={`rd-${c.id}`} style={{ flex: 1, minWidth: 180 }}>{c.text}{c.required ? " *" : ""}{(c.min != null || c.max != null) && <span className="hint"> ({c.min ?? "…"} to {c.max ?? "…"} {c.unit ?? ""})</span>}</label>
          <input id={`rd-${c.id}`} className="input" style={{ width: 140, fontSize: 20, minHeight: 52 }} inputMode="decimal" value={readings[c.id] ?? ""} onChange={(e) => read(c.id, e.target.value)} onBlur={() => void flush()} /> <span>{c.unit}</span>
        </div>
      ) : (
        <label key={c.id} className="ws-check"><input type="checkbox" checked={!!checks[c.id]} onChange={(e) => tick(c.id, e.target.checked)} /> <span>{c.text}{c.required ? " *" : ""}</span></label>
      ))}
      <div className={`ws-sync ${sync === "failed" ? "bad" : ""}`} role="status">
        {sync === "saved" && "Saved"}{sync === "saving" && "Saving…"}
        {sync === "failed" && <>Not saved. Your entries are still here. <button type="button" className="btn btn-sm" onClick={() => void flush()}>Retry</button></>}
      </div>
    </section>
  ) : null;

  return (
    <>
      <div className="wsx" data-tab={narrow ? tab : "both"}>
        {narrow && (
          <div className="wsx-tabs" role="tablist" aria-label="Workshop view">
            <button type="button" role="tab" aria-selected={tab === "list"} className="wsx-tab" onClick={() => setTab("list")}>Checklist</button>
            <button type="button" role="tab" aria-selected={tab === "close"} className="wsx-tab" onClick={() => setTab("close")}>Close-up</button>
          </div>
        )}
        <div className="wsx-left" hidden={narrow && tab !== "list"}>
          <StepList build={build} steps={steps} currentId={step.id} go={(id) => { go(id); setTab("close"); }} onTick={(s, on) => void tickStep(s, on)} busy={liveBusy} issueFor={(id) => build.notes[id]?.issues ?? 0}>
            {narrow ? (
              step.checks.length > 0 ? <p className="hint">{step.checks.filter((c) => c.required).length} required check{step.checks.filter((c) => c.required).length === 1 ? "" : "s"}. They are in the Close-up tab.</p> : null
            ) : checksEl}
          </StepList>
        </div>
        <div className="ws-body wsx-close" hidden={narrow && tab !== "close"}>
        <div className="row">
          {finished && <span className="badge badge-ok">{result?.status === "skipped" ? "Skipped" : "Done"}</span>}
          {step.optional && <span className="badge badge-type">Optional</span>}
          {needsReview && <span className="bl-flag">Review needed: changed after you finished it</span>}
          {issues > 0 && <span className="bl-flag">{issues} issue{issues === 1 ? "" : "s"} reported</span>}
          {result?.status === "blocked" && <span className="bl-flag">Blocked: {result.blockedReason}</span>}
        </div>
        <nav className="bl-crumbs" aria-label="Breadcrumb">
          <Link href={`/projects/${build.project.id}`}>{build.project.name}</Link>
          {phase && <><span aria-hidden="true">›</span><Link href={`/projects/${build.project.id}?group=${phase.id}`}>{phase.name}</Link></>}
          <span aria-hidden="true">›</span><span aria-current="page">{step.title}</span>
        </nav>
        {phase && (
          <p className="hint" aria-label="Group stage" style={{ margin: 0 }}>
            Stage {stageNo} of {build.groups.length}: {phase.name} · Step {posInGroup} of {groupSteps.length} in this stage · {groupPercent(groupSteps, build.results)}% of the stage done
          </p>
        )}
        <h1>{step.title}</h1>
        {(step.checks.length > 0 || finished) && (
          <div className="ws-stepbar" role="status">
            <span>This step: {stepPct}%</span>
            <Meter done={stepPct} total={100} label="This step" />
          </div>
        )}
        {phase && (phase.criteria || phase.dependsOn.length > 0) && (
          <p className="hint prewrap" aria-label="Phase">
            {phase.name}{phase.dependsOn.length > 0 ? ` · waits on ${phase.dependsOn.map((d) => `${build.groups.find((g) => g.id === d)?.name ?? "a removed phase"}`).join(", ")}` : ""}{phase.criteria ? `\nFinished when: ${phase.criteria}` : ""}
          </p>
        )}
        {step.instructions && <p className="ws-action prewrap">{step.instructions}</p>}

        {(actions.length > 0 || pictures.length > 0 || partsAndTools.length > 0 || files.length > 0 || showCut) && (
          <div className="wsx-jump" role="navigation" aria-label="Jump to">
            <span className="hint">Jump to:</span>
            {actions.length > 0 && <button type="button" className="btn btn-sm" onClick={() => jump("wsx-actions")}>Instructions</button>}
            {pictures.length > 0 && <button type="button" className="btn btn-sm" onClick={() => jump("wsx-pictures")}>Pictures ({pictures.length})</button>}
            {partsAndTools.map((b) => <button key={b.id} type="button" className="btn btn-sm" onClick={() => jump(`part-${b.id}`)}>{res.get(b.resourceId!)?.title}{b.quantity != null ? ` × ${b.quantity}` : ""}</button>)}
            {files.map((b) => <button key={b.id} type="button" className="btn btn-sm" onClick={() => jump(`file-${b.id}`)}>{res.get(b.resourceId!)?.title ?? "File"}{b.locator ? ` (${describeLocator(parseLocator(b.locator))})` : ""}</button>)}
            {showCut && <button type="button" className="btn btn-sm" onClick={() => jump("wsx-cut")}>Cut list</button>}
          </div>
        )}

        {curAct && (
          <section className="wsx-now" aria-label="Current action">
            <div className="hint">Action {actions.indexOf(curAct) + 1} of {actions.length}{doneActs.has(curAct.id) ? " · ticked" : ""}</div>
            <p className="wsx-now-text">{curAct.text}</p>
            <div className="row">
              <button type="button" className="btn" disabled={actions.indexOf(curAct) === 0} onClick={() => setAct(actions.indexOf(curAct) - 1)}>Previous action</button>
              <button type="button" className="btn btn-primary" onClick={() => { setDoneActs((d) => new Set(d).add(curAct.id)); setAct(Math.min(actions.length - 1, actions.indexOf(curAct) + 1)); }}>Done, next action</button>
              <button type="button" className="btn" disabled={actions.indexOf(curAct) >= actions.length - 1} onClick={() => setAct(actions.indexOf(curAct) + 1)}>Skip ahead</button>
            </div>
            <p className="hint">Action ticks help you keep your place on this screen. The step&apos;s checks and Complete are what get saved.</p>
          </section>
        )}

        {prereq.length > 0 && (
          <div className="ws-warn" role="alert">Blocked until you finish: {prereq.map((p, i) => <span key={p.id}>{i > 0 ? ", " : ""}<button type="button" className="btn btn-sm" onClick={() => go(p.id)}>{p.title}</button></span>)}</div>
        )}
        {warnings.map((w) => <div key={w.id} className="ws-warn" role="note"><strong>Warning. </strong>{w.text}</div>)}

        {pictures.length > 0 && (
          <section className="stack" aria-label="Pictures" id="wsx-pictures"><h2>Pictures</h2>
            <div className="wsx-pics">
              {pictures.map((b) => <StepImage key={b.id} projectId={build.project.id} r={res.get(b.resourceId!)!} locator={b.text || (b.locator ? describeLocator(parseLocator(b.locator)) : "")} />)}
            </div>
          </section>
        )}

        {partsAndTools.length > 0 && (
          <section aria-label="Parts and tools" className="stack"><h2>Parts and tools <span className="hint">· {partsAndTools.length} item{partsAndTools.length === 1 ? "" : "s"}, {hardwareCount} piece{hardwareCount === 1 ? "" : "s"} in all</span></h2>
            {partsAndTools.map((b) => {
              const r = res.get(b.resourceId!)!; const link = partHref(build.project.id, r.kind);
              const inv = (build.inventory?.links[step.id] ?? []).find((l) => l.name.trim().toLowerCase() === r.title.trim().toLowerCase());
              return (
                <div key={b.id} id={`part-${b.id}`} className="ws-ref wsx-part">
                  {b.quantity != null && <span className="wsx-qty" aria-label={`Quantity ${b.quantity}`}>× {b.quantity}</span>}
                  <strong>{r.title}</strong><span className="badge badge-type">{r.kind}</span>
                  {inv && <span className="hint">{fmtQty(inv.onHand)} {inv.unit} on hand</span>}
                  {b.text && <span className="hint">{b.text}</span>}
                  {link && <Link className="btn btn-sm" href={link.href}>{link.label}</Link>}
                  {r.url && <a className="btn btn-sm" href={r.url} target="_blank" rel="noreferrer noopener">Open</a>}
                </div>
              );
            })}
          </section>
        )}

        <section className="stack" aria-label="Instructions" id="wsx-actions">
          {body.map((b) => {
            if (b.type === "action") {
              actionNo++; const i = actions.indexOf(b);
              return <div key={b.id} id={`act-${b.id}`} className="ws-action wsx-act" data-current={curAct?.id === b.id} data-ticked={doneActs.has(b.id)}><strong>{actionNo}.</strong> <button type="button" className="wsx-act-btn" onClick={() => setAct(i)} aria-label={`Show action ${actionNo} in the close-up`}>{b.text}</button></div>;
            }
            if (b.type === "resource" || b.type === "media") {
              const r = b.resourceId ? res.get(b.resourceId) : undefined;
              const lc = b.locator ? parseLocator(b.locator) : null;
              const loc = lc ? describeLocator(lc) : "";
              return (
                <div key={b.id} id={`file-${b.id}`} className="ws-ref">
                  <strong>{r?.title ?? "Missing resource"}</strong>{r && <span className="badge badge-type">{r.kind}</span>}{loc && <span>{loc}</span>}
                  {r?.kind === "code" && <Link className="btn btn-sm" href={`/projects/${build.project.id}/code/${r.id}?from=${step.id}${b.locator ? `&loc=${encodeURIComponent(b.locator)}` : ""}`}>{lc?.lines ? `Open code at ${describeLocator({ lines: lc.lines })}` : "Open code"}</Link>}
                  {r && (r.kind === "pdf" || r.kind === "file") && lc?.page && <OpenAt projectId={build.project.id} r={r} page={lc.page} label={`Open at page ${lc.page}`} />}
                  {r?.url && !(lc?.page && (r.kind === "pdf" || r.kind === "file")) && <a className="btn btn-sm" href={r.url} target="_blank" rel="noreferrer noopener">Open</a>}
                  {r && r.refTable === "project_assets" && r.refId && <><BambuButton projectId={build.project.id} assetId={r.refId} filename={r.title} /><DownloadButton projectId={build.project.id} assetId={r.refId} /></>}
                  {r && r.currentRevision === 0 && (r.kind === "code" || (r.kind === "file" && !r.refTable && !r.url)) && <span className="bl-flag">File missing</span>}
                  {b.text && <span className="hint" style={{ flexBasis: "100%" }}>{b.text}</span>}
                </div>
              );
            }
            if (b.type === "troubleshooting") return <details key={b.id} className="ws-ref"><summary>Troubleshooting</summary><p className="prewrap">{b.text}</p></details>;
            return <p key={b.id} className="prewrap" style={{ fontSize: 18 }}>{b.text}</p>;
          })}
        </section>

        {(build.inventory?.links[step.id] ?? []).length > 0 && (
          <section className="stack" aria-label="Uses from inventory"><h2>Uses from inventory</h2>
            <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {(build.inventory?.links[step.id] ?? []).map((l) => (
                <li key={l.id} className="ws-ref"><strong>{fmtQty(l.quantity)} {l.unit} {l.name}</strong><span className="hint">{fmtQty(l.onHand)} {l.unit} on hand{l.onHand !== null && l.quantity > l.onHand ? " · not enough: it will take what is left" : ""}</span></li>
              ))}
            </ul>
            <p className="hint">{finished ? "Taken from your inventory when this step was finished. Reopening it puts it back." : "Taken from your inventory when you complete this step."}</p>
          </section>
        )}

        {showCut && <CutListCard projectId={build.project.id} items={cutItems} />}

        {narrow && checksEl}
        {step.notes && <p className="hint prewrap">{step.notes}</p>}
        <ErrorLine error={complete.error ?? reopen.error ?? side.error} />
        {blockedBy && <button type="button" className="btn" onClick={() => go(blockedBy)}>Go to the step it is waiting for</button>}
        <div className="row">
          <button type="button" className="btn" onClick={() => setIssue(true)}>Report issue</button>
          <button type="button" className="btn" onClick={() => setNoteOpen(true)}>Add note</button>
          <Link className="btn btn-ghost" href={`/projects/${build.project.id}/build?step=${step.id}`}>Edit this step</Link>
        </div>
        <p className="bl-kbd">Left and right arrow keys move between steps (not while typing).</p>
        </div>
      </div>

      <footer className="ws-foot">
        <button type="button" className="btn ws-big" disabled={idx === 0} onClick={() => go(steps[idx - 1].id)}>Previous</button>
        <button type="button" className="btn ws-big" disabled={idx === total - 1} onClick={() => go(steps[idx + 1].id)}>Next</button>
        {finished ? (
          <button type="button" className="btn ws-big" disabled={reopen.pending} onClick={() => reopen.run(() => reopenStep(runId, step.id), () => router.refresh())}>{needsReview ? "Reopen to review" : "Reopen"}</button>
        ) : (
          <>
            {step.optional && <button type="button" className="btn ws-big" disabled={complete.pending} onClick={() => setSkipping(true)}>Skip</button>}
            <button type="button" className="btn btn-primary ws-big" disabled={complete.pending} onClick={() => void finish()}>{complete.pending ? "Saving…" : idx === total - 1 ? "Complete" : "Complete & continue"}</button>
          </>
        )}
      </footer>

      <Modal open={skipping} onClose={() => setSkipping(false)} title="Skip this step">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void finish(skipWhy); }}>
          <div className="field"><label htmlFor="skip-why">Why are you skipping it?</label><input id="skip-why" className="input" value={skipWhy} onChange={(e) => setSkipWhy(e.target.value)} maxLength={500} autoFocus /></div>
          <div className="row"><button className="btn btn-primary" disabled={!skipWhy.trim() || complete.pending}>Skip and continue</button><button type="button" className="btn" onClick={() => setSkipping(false)}>Cancel</button></div>
        </form>
      </Modal>
      <Modal open={issue} onClose={() => setIssue(false)} title="Report an issue">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); side.run(() => reportIssue(runId, step.id, issueText, issueBlock), () => { setIssue(false); setIssueText(""); setIssueBlock(false); router.refresh(); }); }}>
          <div className="field"><label htmlFor="iss">What went wrong?</label><textarea id="iss" className="textarea" rows={4} value={issueText} onChange={(e) => setIssueText(e.target.value)} autoFocus /></div>
          <label className="inline-check"><input type="checkbox" checked={issueBlock} onChange={(e) => setIssueBlock(e.target.checked)} /> Mark this step as blocked</label>
          <div className="row"><button className="btn btn-primary" disabled={!issueText.trim() || side.pending}>Report</button><button type="button" className="btn" onClick={() => setIssue(false)}>Cancel</button></div>
        </form>
      </Modal>
      <Modal open={noteOpen} onClose={() => setNoteOpen(false)} title="Add a note">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); side.run(() => addNote(runId, step.id, noteText), () => { setNoteOpen(false); setNoteText(""); router.refresh(); }); }}>
          <div className="field"><label htmlFor="nt">Note</label><textarea id="nt" className="textarea" rows={4} value={noteText} onChange={(e) => setNoteText(e.target.value)} autoFocus /></div>
          <div className="row"><button className="btn btn-primary" disabled={!noteText.trim() || side.pending}>Save note</button><button type="button" className="btn" onClick={() => setNoteOpen(false)}>Cancel</button></div>
        </form>
      </Modal>
    </>
  );
}
