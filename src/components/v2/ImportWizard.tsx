"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { applyImportV2, previewImportV2, undoImportV2, type PreviewResult } from "@/app/(v2)/v2/actions";
import { ErrorLine, useRun } from "@/components/project/ui";
import type { Choice, Choices, Destination } from "@/lib/v2/merge";
import { NO_CHOICES } from "@/lib/v2/merge";
import { SPLIT_LABEL, type SplitRule } from "@/lib/v2/markdown";
import { TEMPLATES } from "@/lib/v2/templates";

export type LogRow = { id: string; sourceKey: string; kind: string; status: string; at: string; summary: Record<string, number> };
type Opt = { id: string; title: string };

const TEXT_EXT = /\.(md|markdown|txt|json|ino|h|hpp|c|cpp|py|js|ts|yaml|yml|csv)$/i;
const STATUS_TEXT: Record<string, string> = { new: "New", updated: "Changed", unchanged: "Unchanged", kept: "Your edits kept", conflict: "Conflict", archived: "Archived here", review: "Needs your decision", linked: "Linked to existing", missing: "File missing" };

export default function ImportWizard({ projectId, steps, log, canWrite }: { projectId: string; steps: Opt[]; log: LogRow[]; canWrite: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [fileNote, setFileNote] = useState<string | null>(null);
  const [split, setSplit] = useState<SplitRule>("h2");
  const [sourceKey, setSourceKey] = useState("");
  const [files, setFiles] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<"sequence" | "step">("sequence");
  const [after, setAfter] = useState("end");
  const [stepId, setStepId] = useState(steps[0]?.id ?? "");
  const [templateId, setTemplateId] = useState("");
  const [choices, setChoices] = useState<Choices>(NO_CHOICES);
  const [pv, setPv] = useState<PreviewResult | null>(null);
  const [done, setDone] = useState<{ batchId: string; summary: Record<string, number> } | null>(null);
  const [undone, setUndone] = useState(false);
  const prev = useRun();
  const apply = useRun();
  const undo = useRun();

  const dest = (): Destination => (mode === "step" ? { mode: "step", stepId } : { mode: "sequence", after });
  const input = (c: Choices = choices) => ({ kind: templateId ? ("template" as const) : ("auto" as const), templateId: templateId || undefined, text, split, sourceKey: sourceKey || undefined, files, dest: dest(), choices: c });

  async function pickFiles(list: FileList | null) {
    if (!list) return;
    const next = { ...files }; const notes: string[] = []; let main: string | null = null;
    for (const f of Array.from(list)) {
      if (/\.pdf$/i.test(f.name)) { notes.push(`${f.name}: PDF text extraction is planned for a later milestone. Paste the text instead, or attach the PDF in Files.`); continue; }
      if (!TEXT_EXT.test(f.name)) { notes.push(`${f.name}: only text files can be imported.`); continue; }
      if (f.size > 600_000) { notes.push(`${f.name}: too large (limit 600 KB).`); continue; }
      const t = await f.text();
      if (/\.(md|markdown|txt|json)$/i.test(f.name) && main === null && !text.trim()) main = t; else next[f.name] = t;
    }
    if (main !== null) setText(main);
    setFiles(next); setFileNote(notes.join(" ") || null); setPv(null); setDone(null); setTemplateId("");
  }
  function runPreview(c: Choices = choices) { setDone(null); prev.run(async () => { const r = await previewImportV2(projectId, input(c)); setPv(r); return r.ok ? { ok: true as const } : { ok: false as const, error: r.error }; }); }
  const choose = (patch: (c: Choices) => Choices) => { const c = patch(choices); setChoices(c); runPreview(c); };
  function cancel() { setPv(null); setChoices(NO_CHOICES); setDone(null); prev.setError(null); apply.setError(null); }

  const seq = pv && pv.ok && pv.mode === "sequence" ? pv : null;
  const app = pv && pv.ok && pv.mode === "step" ? pv : null;
  const fileKeys = Object.keys(files);

  return (
    <div className="stack">
      <div className="v2-head"><div><h1>Import a guide</h1><p className="hint">Nothing is saved until you press Apply. Cancel leaves the project exactly as it is.</p></div><Link className="btn" href={`/v2/projects/${projectId}/build`}>Back to Build</Link></div>

      {!done && (
        <section className="card stack" aria-labelledby="src">
          <h2 id="src">1. Source</h2>
          <div className="field">
            <label htmlFor="imp-text">Paste Markdown, a JSON guide or plain text</label>
            <textarea id="imp-text" className="textarea" rows={8} value={text} onChange={(e) => { setText(e.target.value); setPv(null); setTemplateId(""); }} disabled={!canWrite} placeholder={"## Cut the legs\n1. Mark the length\n2. Cut\n- [ ] Both legs equal"} />
          </div>
          <div className="row">
            <div className="field"><label htmlFor="imp-file">Or choose files (Markdown, JSON, and any companion code such as .ino)</label><input id="imp-file" type="file" multiple onChange={(e) => pickFiles(e.target.files)} disabled={!canWrite} /></div>
          </div>
          {fileNote && <div className="notice" role="status">{fileNote}</div>}
          {fileKeys.length > 0 && (
            <div className="hint">Companion files: {fileKeys.map((k) => <span key={k} className="badge badge-type" style={{ marginRight: 6 }}>{k}</span>)} <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setFiles({}); setPv(null); }}>Remove</button></div>
          )}
          <div className="row">
            <div className="field" style={{ minWidth: 240 }}><label htmlFor="imp-split">How to split pasted text into steps</label>
              <select id="imp-split" className="select" value={split} onChange={(e) => { setSplit(e.target.value as SplitRule); setPv(null); }}>{(Object.keys(SPLIT_LABEL) as SplitRule[]).map((s) => <option key={s} value={s}>{SPLIT_LABEL[s]}</option>)}</select></div>
            <div className="field" style={{ minWidth: 220 }}><label htmlFor="imp-key">Source name (so a re-import finds the same steps)</label>
              <input id="imp-key" className="input" value={sourceKey} onChange={(e) => { setSourceKey(e.target.value); setPv(null); }} placeholder="Taken from the first heading" /></div>
          </div>
          <div className="row"><span className="hint">Or start from a template:</span>
            {TEMPLATES.map((t) => <button key={t.id} type="button" className={`btn btn-sm ${templateId === t.id ? "btn-primary" : ""}`} aria-pressed={templateId === t.id} onClick={() => { setTemplateId(templateId === t.id ? "" : t.id); setPv(null); }}>{t.title}</button>)}
          </div>
        </section>
      )}

      {!done && (
        <section className="card stack" aria-labelledby="dst">
          <h2 id="dst">2. Where it goes</h2>
          <label className="inline-check"><input type="radio" name="mode" checked={mode === "sequence"} onChange={() => { setMode("sequence"); setPv(null); }} /> Create a sequence of steps</label>
          {mode === "sequence" && (
            <div className="field" style={{ marginLeft: 26, maxWidth: 360 }}><label htmlFor="imp-after">Insert</label>
              <select id="imp-after" className="select" value={after} onChange={(e) => { setAfter(e.target.value); setPv(null); }}>
                <option value="end">At the end</option><option value="start">At the start</option>
                {steps.map((s) => <option key={s.id} value={s.id}>After: {s.title}</option>)}
              </select></div>
          )}
          <label className="inline-check"><input type="radio" name="mode" checked={mode === "step"} disabled={steps.length === 0} onChange={() => { setMode("step"); setPv(null); }} /> Add to the current step (appends its content to one step)</label>
          {mode === "step" && (
            <div className="field" style={{ marginLeft: 26, maxWidth: 360 }}><label htmlFor="imp-step">Step</label>
              <select id="imp-step" className="select" value={stepId} onChange={(e) => { setStepId(e.target.value); setPv(null); }}>{steps.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></div>
          )}
          <div className="row"><button type="button" className="btn btn-primary" disabled={prev.pending || (!text.trim() && !templateId)} onClick={() => { setChoices(NO_CHOICES); runPreview(NO_CHOICES); }}>{prev.pending ? "Checking…" : "Preview"}</button></div>
          <ErrorLine error={prev.error} />
        </section>
      )}

      {pv && !pv.ok && pv.errors && pv.errors.length > 1 && (
        <section className="card stack" role="alert"><h2>Problems found</h2>
          <ul>{pv.errors.slice(0, 40).map((e, i) => <li key={i}>{e.stepId ? <strong>Step “{e.stepId}”: </strong> : null}{e.message} <span className="hint">({e.path})</span></li>)}</ul>
        </section>
      )}

      {(seq || app) && !done && (
        <section className="stack" aria-labelledby="prv">
          <h2 id="prv">3. Preview</h2>
          <div className="v2-diff">
            <div className="stack"><h3>Source</h3><pre className="v2-src" tabIndex={0}>{(templateId ? `Template: ${TEMPLATES.find((t) => t.id === templateId)?.title}` : text).slice(0, 6000)}</pre></div>
            <div className="stack">
              <h3>What will happen</h3>
              {(seq ?? app)!.unstructured && <div className="notice" role="note">This looks like free text, so the steps were guessed from its headings. Check each one before applying.</div>}
              {(seq ?? app)!.warnings.map((w, i) => <div key={i} className="notice" role="note">{w}</div>)}
              {seq && <SeqPreview seq={seq} choices={choices} choose={choose} />}
              {app && <div className="card stack"><strong>Append to “{app.stepTitle}”</strong><span className="hint">{app.blocks} block{app.blocks === 1 ? "" : "s"} and {app.checks} check{app.checks === 1 ? "" : "s"} will be added after the step&apos;s current content{app.newResources ? `, with ${app.newResources} new linked resource${app.newResources === 1 ? "" : "s"}` : ""}. This does not track the source for re-imports.</span></div>}
            </div>
          </div>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={apply.pending || !canWrite || (seq ? !seq.view.canApply : false)} onClick={() => apply.run(async () => { const r = await applyImportV2(projectId, input()); if (r.ok && r.data) { setDone(r.data); setUndone(false); router.refresh(); } return r; })}>{apply.pending ? "Applying…" : "Apply"}</button>
            <button type="button" className="btn" onClick={cancel}>Cancel</button>
            {seq && !seq.view.canApply && seq.view.blockers.length === 0 && <span className="hint">Nothing new to apply.</span>}
          </div>
          <ErrorLine error={apply.error} />
        </section>
      )}

      {done && (
        <section className="card stack" role="status" aria-live="polite">
          <h2>{undone ? "Import undone" : "Imported"}</h2>
          <p>{undone ? "The steps this import added are archived and edited steps are back as they were. It is saved as a new version, so you can still see it in each step's history." : `Done. ${Object.entries(done.summary).filter(([, v]) => v).map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`).join(", ") || "Nothing changed"}.`}</p>
          <div className="row">
            <Link className="btn btn-primary" href={`/v2/projects/${projectId}/build`}>Open Build</Link>
            {!undone && <button type="button" className="btn" disabled={undo.pending} onClick={() => undo.run(() => undoImportV2(done.batchId), () => { setUndone(true); router.refresh(); })}>{undo.pending ? "Undoing…" : "Undo this import"}</button>}
            <button type="button" className="btn btn-ghost" onClick={() => { cancel(); setText(""); setFiles({}); setTemplateId(""); }}>Import another</button>
          </div>
          <ErrorLine error={undo.error} />
        </section>
      )}

      <section className="stack" aria-labelledby="log">
        <h2 id="log">Import log</h2>
        {log.length === 0 ? <p className="empty-inline">No imports yet.</p> : (
          <ul className="file-list">{log.map((l) => <LogItem key={l.id} l={l} canWrite={canWrite} />)}</ul>
        )}
      </section>
    </div>
  );
}

function LogItem({ l, canWrite }: { l: LogRow; canWrite: boolean }) {
  const router = useRouter();
  const r = useRun();
  return (
    <li className="file-item">
      <div><strong>{l.sourceKey}</strong> <span className="badge badge-type">{l.kind}</span> <span className="badge badge-type">{l.status}</span>
        <div className="hint">{new Date(l.at).toLocaleString()} · {Object.entries(l.summary).filter(([, v]) => v).map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`).join(", ") || "no changes"}</div></div>
      <div className="stack">{l.status === "applied" && <button type="button" className="btn btn-sm" disabled={r.pending || !canWrite} onClick={() => r.run(() => undoImportV2(l.id), () => router.refresh())}>Undo</button>}<ErrorLine error={r.error} /></div>
    </li>
  );
}

function SeqPreview({ seq, choices, choose }: { seq: Extract<PreviewResult, { ok: true; mode: "sequence" }>; choices: Choices; choose: (f: (c: Choices) => Choices) => void }) {
  const v = seq.view;
  return (
    <div className="stack">
      <div className="card stack">
        <strong>{seq.docTitle}</strong>
        <span className="hint">{v.counts.newSteps} new · {v.counts.updated} changed · {v.counts.unchanged} unchanged · {v.counts.kept} with your edits kept · {v.counts.conflicts} conflict{v.counts.conflicts === 1 ? "" : "s"} · {v.counts.newResources} new resource{v.counts.newResources === 1 ? "" : "s"}</span>
        {v.sourceUnchanged && <span className="hint">The source is the same as the last import.</span>}
        {v.groupsNew.length > 0 && <span className="hint">New groups: {v.groupsNew.join(", ")}</span>}
      </div>
      <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {v.steps.map((s) => (
          <li key={s.ext} className="v2-block">
            <div className="v2-block-h"><strong>{s.title}</strong><span className={`v2-st ${s.status}`}>{STATUS_TEXT[s.status] ?? s.status}</span></div>
            {s.changes.length > 0 && <ul className="hint">{s.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>}
            {s.kept.length > 0 && <ul className="hint">{s.kept.map((c, i) => <li key={i}>{c}</li>)}</ul>}
            {s.incomplete.length > 0 && <div className="warn-text">Needs a file that was not provided: {s.incomplete.join(", ")}</div>}
            {s.conflicts.length > 0 && (
              <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="label">Conflict</legend>
                {s.conflicts.map((c, i) => <div key={i} className="hint"><strong>{c.label}</strong>: yours “{c.mine}” · source “{c.incoming}”</div>)}
                <div className="chips">
                  {([["mine", "Keep mine"], ["incoming", "Use incoming"], ["both", "Keep both"]] as [Choice, string][]).map(([val, lab]) => (
                    <label key={val} className="inline-check"><input type="radio" name={`c-${s.ext}`} checked={(choices.step[s.ext] ?? "mine") === val} onChange={() => choose((c) => ({ ...c, step: { ...c.step, [s.ext]: val } }))} /> {lab}</label>
                  ))}
                </div>
              </fieldset>
            )}
            {s.needsReview && (
              <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="label">Is this one of your existing steps?</legend>
                {s.candidates.map((c) => <label key={c.id} className="inline-check"><input type="radio" name={`m-${s.ext}`} onChange={() => choose((x) => ({ ...x, match: { ...x.match, [s.ext]: c.id } }))} /> Yes, “{c.title}”</label>)}
                <label className="inline-check"><input type="radio" name={`m-${s.ext}`} onChange={() => choose((x) => ({ ...x, match: { ...x.match, [s.ext]: "new" } }))} /> No, add it as a new step</label>
              </fieldset>
            )}
          </li>
        ))}
      </ul>
      {v.resources.length > 0 && (
        <div className="stack"><h4>Linked resources</h4>
          <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {v.resources.map((r) => (
              <li key={r.ext} className="v2-block">
                <div className="v2-block-h"><span><strong>{r.title}</strong> <span className="badge badge-type">{r.kind}</span></span><span className={`v2-st ${r.status}`}>{STATUS_TEXT[r.status] ?? r.status}</span></div>
                {r.note && <span className="hint">{r.note}</span>}
                {r.status === "review" && r.candidates.length > 0 && (
                  <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}><legend className="label">Use one you already have?</legend>
                    {r.candidates.map((c) => <label key={c.id} className="inline-check"><input type="radio" name={`r-${r.ext}`} onChange={() => choose((x) => ({ ...x, resource: { ...x.resource, [r.ext]: c.id } }))} /> Yes, “{c.title}”</label>)}
                    <label className="inline-check"><input type="radio" name={`r-${r.ext}`} onChange={() => choose((x) => ({ ...x, resource: { ...x.resource, [r.ext]: "new" } }))} /> No, add a new one</label>
                  </fieldset>
                )}
                {r.conflict && (
                  <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}><legend className="label">This file changed here and in the source</legend>
                    <div className="v2-diff"><pre className="v2-src">{r.conflict.mine}</pre><pre className="v2-src">{r.conflict.incoming}</pre></div>
                    <div className="chips">
                      <label className="inline-check"><input type="radio" name={`rc-${r.ext}`} onChange={() => choose((x) => ({ ...x, resourceConflict: { ...x.resourceConflict, [r.ext]: "mine" } }))} /> Keep mine</label>
                      <label className="inline-check"><input type="radio" name={`rc-${r.ext}`} onChange={() => choose((x) => ({ ...x, resourceConflict: { ...x.resourceConflict, [r.ext]: "incoming" } }))} /> Use incoming (saved as a new version)</label>
                    </div>
                  </fieldset>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {v.missing.length > 0 && <div className="notice" role="note">In your project from this source but not in it any more (kept, not removed): {v.missing.map((m) => m.title).join(", ")}</div>}
      {v.blockers.map((b, i) => <div key={i} className="notice" role="alert">{b}</div>)}
      {v.resources.some((r) => r.missingFile) && <label className="inline-check"><input type="checkbox" checked={choices.allowIncomplete} onChange={(e) => choose((c) => ({ ...c, allowIncomplete: e.target.checked }))} /> Save as incomplete. Workshop Mode will not let those steps be completed until the file is added.</label>}
    </div>
  );
}
