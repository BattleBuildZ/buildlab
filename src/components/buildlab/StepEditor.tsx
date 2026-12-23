"use client";

import StepInventoryPanel from "./StepInventoryPanel";
import type { InvStepData } from "@/lib/inventory";
import { BambuButton } from "@/components/project/ModelOpen";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { addNote, createLinkResource, linkAssetResource, restoreStepRevision, saveStep } from "@/lib/actions/build";
import Modal from "@/components/Modal";
import { ErrorLine, useRun } from "@/components/project/ui";
import { addProjectFile } from "@/lib/actions/project-files";
import { describeLocator, parseLocator } from "@/lib/build/guide";
import { MAX_UPLOAD_BYTES, PRINT_ACCEPT, PRINT_EXT_MIME, extOf } from "@/lib/files";
import { discardUpload, uploadProjectFile } from "@/lib/upload";
import type { BuildGroup, StepResource, BuildStep } from "@/lib/build/types";

export type Asset = { id: string; name: string; mime: string | null };
export type Hist = { revision: number; reason: string | null; at: string };

type DB = { key: string; id?: string; type: string; text: string; resourceId: string | null; locator: string; qtyKind: "reference" | "additional"; quantity: string; captured: number | null; payload: Record<string, unknown> };
type DC = { key: string; id?: string; kind: "check" | "reading" | "count"; text: string; required: boolean; unit: string; min: string; max: string };
let n = 0;
const k = () => `k${++n}`;

const TEXT_TYPES = ["text", "action", "warning", "troubleshooting", "note"];
const TYPE_LABEL: Record<string, string> = { text: "Text", action: "Numbered action", warning: "Warning", troubleshooting: "Troubleshooting", note: "Note", resource: "Linked resource", media: "Media" };
const RESOURCE_KINDS: Record<string, string[]> = { photo: ["image"], video: ["video"], pdf: ["pdf"], file: ["file", "link"], drawing: ["image", "pdf", "file"], code: ["code"] };
const KIND_HINT: Record<string, string> = { photo: "Photo", video: "Video", pdf: "PDF", file: "File or link", drawing: "Drawing", code: "Code revision" };
const LOC_HINT: Record<string, string> = { video: "t=1:30-2:00", pdf: "page=4", code: "lines=10-20", image: "", file: "section=wiring" };

export default function StepEditor({ step, steps, groups, resources, assets, history, projectId, onSaved, inventory }: {
  step: BuildStep; steps: BuildStep[]; groups: BuildGroup[]; resources: StepResource[]; assets: Asset[]; history: Hist[]; projectId: string; onSaved: () => void; inventory?: InvStepData | null;
}) {
  const save = useRun();
  const [title, setTitle] = useState(step.title);
  const [instructions, setInstructions] = useState(step.instructions ?? "");
  const [notes, setNotes] = useState(step.notes ?? "");
  const [groupId, setGroupId] = useState(step.groupId ?? "");
  const [optional, setOptional] = useState(step.optional);
  const [est, setEst] = useState(step.estMinutes === null ? "" : String(step.estMinutes));
  const [requires, setRequires] = useState<string[]>(step.requires);
  const [blocks, setBlocks] = useState<DB[]>(() => step.blocks.map((b) => ({ key: k(), id: b.id, type: b.type, text: b.text, resourceId: b.resourceId, locator: b.locator, qtyKind: (b.qtyKind as "reference") ?? "reference", quantity: b.quantity == null ? "" : String(b.quantity), captured: b.captured ?? null, payload: b.payload })));
  const [checks, setChecks] = useState<DC[]>(() => step.checks.map((c) => ({ key: k(), id: c.id, kind: c.kind, text: c.text, required: c.required, unit: c.unit ?? "", min: c.min == null ? "" : String(c.min), max: c.max == null ? "" : String(c.max) })));
  const [revision, setRevision] = useState(step.revision);
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [picker, setPicker] = useState<string | null>(null); // which resource kind group is being picked
  const [note, setNote] = useState("");
  const noteRun = useRun();
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (step.title === "New step" || step.title === "") titleRef.current?.select(); else titleRef.current?.focus({ preventScroll: true }); }, [step.id, step.title]);
  const touch = () => { setDirty(true); setSavedAt(null); };
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const byId = useMemo(() => new Map(resources.map((r) => [r.id, r])), [resources]);
  const other = steps.filter((s) => s.id !== step.id && !s.archived);
  const backlinks = useMemo(() => steps.filter((s) => s.id !== step.id && s.requires.includes(step.id)), [steps, step.id]);

  function doSave() {
    setConflict(false);
    const doc = {
      title, instructions: instructions || null, notes: notes || null, est_minutes: est.trim() === "" ? null : Number(est), optional, group_id: groupId || null, requires,
      blocks: blocks.map((b) => ({ ...(b.id ? { id: b.id } : {}), type: b.type, text: b.text, payload: b.payload, resource_id: b.resourceId, locator: b.locator.trim() ? b.locator : null, quantity: b.quantity.trim() === "" ? null : Number(b.quantity), qty_kind: b.qtyKind, captured_revision: b.captured })),
      checks: checks.map((c) => ({ ...(c.id ? { id: c.id } : {}), kind: c.kind, text: c.text, required: c.required, unit: c.kind === "reading" ? c.unit || null : null, min_value: (c.kind === "reading" || c.kind === "count") && c.min.trim() !== "" ? Number(c.min) : null, max_value: c.kind === "reading" && c.max.trim() !== "" ? Number(c.max) : null })),
    };
    if (Number.isNaN(doc.est_minutes as number)) { save.setError("Minutes must be a number."); return; }
    save.setError(null);
    save.run(async () => {
      const r = await saveStep(step.id, doc, revision);
      if (!r.ok && r.conflict) setConflict(true);
      return r;
    }, (d) => { if (d) { setRevision(d.revision); setDirty(false); setSavedAt(new Date().toLocaleTimeString()); onSaved(); } });
  }
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!save.pending) doSave(); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const upd = <T extends { key: string }>(set: React.Dispatch<React.SetStateAction<T[]>>, key: string, patch: Partial<T>) => { set((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x))); touch(); };
  const move = <T,>(set: React.Dispatch<React.SetStateAction<T[]>>, i: number, d: number) => { set((l) => { const a = [...l]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; }); touch(); };
  const addBlock = (type: string, extra: Partial<DB> = {}) => { setBlocks((l) => [...l, { key: k(), type, text: "", resourceId: null, locator: "", qtyKind: "reference", quantity: "", captured: null, payload: {}, ...extra }]); touch(); };
  const addCheck = (kind: "check" | "reading" | "count") => { setChecks((l) => [...l, { key: k(), kind, text: "", required: true, unit: kind === "reading" ? "mm" : "", min: kind === "count" ? "6" : "", max: "" }]); touch(); };

  return (
    <section className="stack" aria-label="Step editor">
      <div className="field">
        <label htmlFor="bl-step-title">Step title</label>
        <input id="bl-step-title" ref={titleRef} className="input bl-title-input" value={title} maxLength={200} onChange={(e) => { setTitle(e.target.value); touch(); }} />
      </div>

      <div className="field">
        <label htmlFor="bl-step-desc">Description</label>
        <textarea id="bl-step-desc" className="textarea" rows={3} value={instructions} onChange={(e) => { setInstructions(e.target.value); touch(); }} placeholder="Optional." />
      </div>

      <div className="row">
        <div className="field" style={{ minWidth: 180 }}>
          <label htmlFor="bl-step-group">Group</label>
          <select id="bl-step-group" className="select" value={groupId} onChange={(e) => { setGroupId(e.target.value); touch(); }}>
            <option value="">No group</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
        <div className="field" style={{ width: 130 }}>
          <label htmlFor="bl-step-est">Minutes</label>
          <input id="bl-step-est" className="input" inputMode="numeric" value={est} onChange={(e) => { setEst(e.target.value); touch(); }} />
        </div>
        <label className="inline-check"><input type="checkbox" checked={optional} onChange={(e) => { setOptional(e.target.checked); touch(); }} /> Optional (can be skipped with a reason)</label>
      </div>

      {other.length > 0 && (
        <details>
          <summary>Waits for ({requires.length})</summary>
          <p className="hint">Workshop Mode will not let this step be completed until these are done.</p>
          <div className="stack">
            {other.map((s) => (
              <label key={s.id} className="inline-check"><input type="checkbox" checked={requires.includes(s.id)} onChange={(e) => { setRequires((r) => e.target.checked ? [...r, s.id] : r.filter((x) => x !== s.id)); touch(); }} /> {s.title}</label>
            ))}
          </div>
        </details>
      )}
      {backlinks.length > 0 && <p className="hint">Needed by: {backlinks.map((s) => s.title).join(", ")}</p>}

      <h3>Content</h3>
      {blocks.length === 0 && <p className="empty-inline">No content yet. Add text, an action, a warning or a linked file below.</p>}
      <div className="stack">
        {blocks.map((b, i) => {
          const res = b.resourceId ? byId.get(b.resourceId) : undefined;
          return (
            <div key={b.key} className={`bl-block ${b.type === "warning" ? "warning" : ""}`}>
              <div className="bl-block-h">
                <span className="bl-kind">{TYPE_LABEL[b.type] ?? b.type}{b.type === "action" ? ` ${blocks.slice(0, i + 1).filter((x) => x.type === "action").length}` : ""}</span>
                <span className="bl-mini">
                  <button type="button" aria-label="Move block up" disabled={i === 0} onClick={() => move(setBlocks, i, -1)}>↑</button>
                  <button type="button" aria-label="Move block down" disabled={i === blocks.length - 1} onClick={() => move(setBlocks, i, 1)}>↓</button>
                  <button type="button" aria-label="Remove block" onClick={() => { setBlocks((l) => l.filter((x) => x.key !== b.key)); touch(); }}>×</button>
                </span>
              </div>
              {TEXT_TYPES.includes(b.type) || b.type === "media" ? (
                <textarea className="textarea" aria-label={TYPE_LABEL[b.type]} rows={b.type === "warning" || b.type === "action" ? 2 : 3} value={b.text} onChange={(e) => upd(setBlocks, b.key, { text: e.target.value })} />
              ) : (
                <>
                  {res ? (
                    <div className="row">
                      <strong>{res.title}</strong><span className="badge badge-type">{res.kind}</span>
                      {res.kind === "code" && <Link href={`/projects/${projectId}/code/${res.id}?from=${step.id}${b.locator ? `&loc=${encodeURIComponent(b.locator)}` : ""}${b.captured ? `&rev=${b.captured}` : ""}`}>Open</Link>}
                      {res.url && <a href={res.url} target="_blank" rel="noreferrer noopener">Open link</a>}
                      {res.refTable === "project_assets" && res.refId && <BambuButton projectId={projectId} assetId={res.refId} filename={res.title} />}
                      {res.currentRevision === 0 && (res.kind === "code" || (res.kind === "file" && !res.refTable && !res.url)) && <span className="bl-flag">File missing</span>}
                      {b.captured !== null && res.currentRevision > b.captured && (
                        <span className="row"><span className="bl-flag">Newer version {res.currentRevision} (this step uses {b.captured})</span><button type="button" className="btn btn-sm" onClick={() => upd(setBlocks, b.key, { captured: res.currentRevision })}>Use newer</button></span>
                      )}
                    </div>
                  ) : <span className="warn-text">This resource is no longer available.</span>}
                  <textarea className="textarea" aria-label="Note for this resource" rows={2} value={b.text} onChange={(e) => upd(setBlocks, b.key, { text: e.target.value })} placeholder="What to do with it in this step" />
                  <div className="row">
                    <div className="field" style={{ minWidth: 200, flex: 1 }}>
                      <label htmlFor={`loc-${b.key}`}>Location in it (optional)</label>
                      <input id={`loc-${b.key}`} className="input" value={b.locator} onChange={(e) => upd(setBlocks, b.key, { locator: e.target.value })} placeholder={LOC_HINT[res?.kind ?? "file"] || "page=1"} aria-invalid={b.locator.trim() !== "" && !parseLocator(b.locator)} />
                      {b.locator.trim() !== "" && (parseLocator(b.locator) ? <span className="hint">{describeLocator(parseLocator(b.locator))}</span> : <span className="error-inline">Use page=4, t=1:30-2:00, lines=10-20, section=name or pins=D2,D3</span>)}
                    </div>
                    <div className="field" style={{ width: 130 }}>
                      <label htmlFor={`q-${b.key}`}>Quantity</label>
                      <input id={`q-${b.key}`} className="input" inputMode="decimal" value={b.quantity} onChange={(e) => upd(setBlocks, b.key, { quantity: e.target.value })} />
                    </div>
                    <div className="field" style={{ width: 190 }}>
                      <label htmlFor={`qk-${b.key}`}>Counts as</label>
                      <select id={`qk-${b.key}`} className="select" value={b.qtyKind} onChange={(e) => upd(setBlocks, b.key, { qtyKind: e.target.value as "reference" })}>
                        <option value="reference">Reference (not extra)</option>
                        <option value="additional">Additional (adds to totals)</option>
                      </select>
                    </div>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      <h3>Checks and measurements</h3>
      {checks.length === 0 && <p className="empty-inline">No checks. Add one to make Workshop Mode ask for it before moving on.</p>}
      <div className="stack">
        {checks.map((c, i) => (
          <div key={c.key} className="bl-block">
            <div className="bl-block-h">
              <span className="bl-kind">{c.kind === "reading" ? "Measurement" : c.kind === "count" ? "Counter" : "Check"}</span>
              <span className="bl-mini">
                <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(setChecks, i, -1)}>↑</button>
                <button type="button" aria-label="Move down" disabled={i === checks.length - 1} onClick={() => move(setChecks, i, 1)}>↓</button>
                <button type="button" aria-label="Remove" onClick={() => { setChecks((l) => l.filter((x) => x.key !== c.key)); touch(); }}>×</button>
              </span>
            </div>
            <input className="input" aria-label="Check text" value={c.text} onChange={(e) => upd(setChecks, c.key, { text: e.target.value })} placeholder={c.kind === "reading" ? "What to measure" : c.kind === "count" ? "What to count, such as black grids printed" : "What must be true"} />
            <div className="row">
              <label className="inline-check"><input type="checkbox" checked={c.required} onChange={(e) => upd(setChecks, c.key, { required: e.target.checked })} /> Required to continue</label>
              {c.kind === "count" && (
                <label className="inline-check">Target <input className="input" style={{ width: 90 }} aria-label="Target count" inputMode="numeric" value={c.min} onChange={(e) => upd(setChecks, c.key, { min: e.target.value.replace(/\D/g, "").slice(0, 4) })} placeholder="6" /> pieces</label>
              )}
              {c.kind === "reading" && (
                <>
                  <input className="input" style={{ width: 90 }} aria-label="Unit" value={c.unit} onChange={(e) => upd(setChecks, c.key, { unit: e.target.value })} placeholder="Unit" />
                  <input className="input" style={{ width: 110 }} aria-label="Smallest allowed" inputMode="decimal" value={c.min} onChange={(e) => upd(setChecks, c.key, { min: e.target.value })} placeholder="Min" />
                  <input className="input" style={{ width: 110 }} aria-label="Largest allowed" inputMode="decimal" value={c.max} onChange={(e) => upd(setChecks, c.key, { max: e.target.value })} placeholder="Max" />
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      <h3>Add block</h3>
      <div className="bl-menu" role="group" aria-label="Add block">
        <button type="button" className="btn btn-sm" onClick={() => addBlock("text")}>Text</button>
        <button type="button" className="btn btn-sm" onClick={() => addBlock("action")}>Numbered action</button>
        <button type="button" className="btn btn-sm" onClick={() => addBlock("warning")}>Warning</button>
        <button type="button" className="btn btn-sm" onClick={() => setPicker("photo")}>Photo</button>
        <button type="button" className="btn btn-sm" onClick={() => setPicker("video")}>Video</button>
        <button type="button" className="btn btn-sm" onClick={() => setPicker("pdf")}>PDF</button>
        <button type="button" className="btn btn-sm" onClick={() => setPicker("file")}>File or link</button>
        <button type="button" className="btn btn-sm" onClick={() => setPicker("drawing")}>Drawing</button>
        <button type="button" className="btn btn-sm" onClick={() => setPicker("code")}>Code revision</button>
        <button type="button" className="btn btn-sm" onClick={() => addCheck("check")}>Checklist item</button>
        <button type="button" className="btn btn-sm" onClick={() => addCheck("count")}>Counter</button>
        <button type="button" className="btn btn-sm" onClick={() => addCheck("reading")}>Measurement</button>
        <button type="button" className="btn btn-sm" onClick={() => addBlock("troubleshooting")}>Troubleshooting</button>
        <button type="button" className="btn btn-sm" disabled title="Planned for Milestone 2">Pin diagram (M2)</button>
        <button type="button" className="btn btn-sm" disabled title="Planned for Milestone 2">Saved 3D view (M2)</button>
        <button type="button" className="btn btn-sm" disabled title="Planned for Milestone 2">Exploded view (M2)</button>
      </div>

      <StepInventoryPanel projectId={projectId} stepId={step.id} inventory={inventory} />

      <div className="field">
        <label htmlFor="bl-step-notes">Private notes</label>
        <textarea id="bl-step-notes" className="textarea" rows={2} value={notes} onChange={(e) => { setNotes(e.target.value); touch(); }} />
      </div>

      <div className="row" style={{ position: "sticky", bottom: 0, background: "var(--ground)", padding: "8px 0" }}>
        <button type="button" className="btn btn-primary" onClick={doSave} disabled={save.pending || !dirty}>{save.pending ? "Saving…" : "Save step"}</button>
        <span className="bl-saved" role="status">{dirty ? "Unsaved changes" : savedAt ? `Saved at ${savedAt}` : `Version ${revision}`}</span>
        <span className="bl-kbd">Ctrl or ⌘ + S saves</span>
      </div>
      <ErrorLine error={save.error} />
      {conflict && <div className="notice" role="alert">This step was changed somewhere else. Your edits are still here. Reload the page to see the newer version, then re-apply what you need.</div>}

      <details>
        <summary>Notes and history</summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="field">
            <label htmlFor="bl-add-note">Add a note to this step</label>
            <div className="row"><input id="bl-add-note" className="input" style={{ flex: 1 }} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} /><button type="button" className="btn" disabled={noteRun.pending || !note.trim()} onClick={() => noteRun.run(() => addNote(null, step.id, note), () => { setNote(""); })}>Add note</button></div>
            <ErrorLine error={noteRun.error} />
          </div>
          <h4>Earlier versions</h4>
          {history.length === 0 ? <p className="hint">No earlier versions yet. One is kept each time you save.</p> : (
            <ul className="file-list">
              {history.map((h) => <HistRow key={h.revision} h={h} stepId={step.id} />)}
            </ul>
          )}
        </div>
      </details>

      <Modal open={picker !== null} onClose={() => setPicker(null)} title={picker ? `Add ${KIND_HINT[picker]}` : ""}>
        {picker && <Picker group={picker} projectId={projectId} resources={resources.filter((r) => !r.archived && RESOURCE_KINDS[picker].includes(r.kind))} assets={assets} onPick={(resourceId) => { const r = resources.find((x) => x.id === resourceId); addBlock("resource", { resourceId, captured: r ? r.currentRevision : null }); setPicker(null); }} />}
      </Modal>
    </section>
  );
}

function HistRow({ h, stepId }: { h: Hist; stepId: string }) {
  const r = useRun();
  return (
    <li className="file-item">
      <div><strong>Version {h.revision}</strong><div className="hint">{new Date(h.at).toLocaleString()}{h.reason ? ` · ${h.reason}` : ""}</div></div>
      <div className="stack"><button type="button" className="btn btn-sm" disabled={r.pending} onClick={() => r.run(() => restoreStepRevision(stepId, h.revision), () => { window.location.reload(); })}>Restore as a new version</button><ErrorLine error={r.error} /></div>
    </li>
  );
}

function Picker({ group, projectId, resources, assets, onPick }: { group: string; projectId: string; resources: StepResource[]; assets: Asset[]; onPick: (id: string) => void }) {
  const r = useRun();
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const wantsAsset = ["photo", "pdf", "file", "drawing"].includes(group);
  const fitting = assets.filter((a) => group === "photo" ? a.mime?.startsWith("image/") : group === "pdf" ? a.mime === "application/pdf" : group === "drawing" ? (a.mime?.startsWith("image/") || a.mime === "application/pdf") : true);
  const canUrl = group !== "code";
  return (
    <div className="stack">
      {resources.length > 0 && (
        <div className="stack"><h4>Already in this project</h4>
          <ul className="file-list">{resources.map((x) => <li key={x.id} className="file-item"><div><strong>{x.title}</strong><div className="hint">{x.kind}</div></div><button type="button" className="btn btn-sm" onClick={() => onPick(x.id)}>Use</button></li>)}</ul>
        </div>
      )}
      {wantsAsset && fitting.length > 0 && (
        <div className="stack"><h4>From this project&apos;s Files</h4>
          <ul className="file-list">{fitting.map((a) => <li key={a.id} className="file-item"><div><strong>{a.name}</strong></div><button type="button" className="btn btn-sm" disabled={r.pending} onClick={() => r.run(() => linkAssetResource(projectId, a.id), (d) => d && onPick(d.id))}>Use</button></li>)}</ul>
        </div>
      )}
      {group === "file" && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = file; if (!f) return; r.run(async () => {
          if (f.size > MAX_UPLOAD_BYTES) return { ok: false as const, error: `${f.name} is larger than 50 MB.` };
          const up = await uploadProjectFile(projectId, f, { mode: extOf(f.name) in PRINT_EXT_MIME ? "print" : "document" });
          if (!up.ok) return { ok: false as const, error: up.error };
          const reg = await addProjectFile(projectId, { kind: "other", ...up.meta });
          if (!reg.ok) { await discardUpload(up.meta); return reg; }
          return linkAssetResource(projectId, reg.data!.id);
        }, (d) => d && onPick(d.id)); }}>
          <h4>Upload a file</h4>
          <p className="hint">STL, 3MF, STEP, G-code, OBJ, ZIP, PDF or an image, up to 50 MB. It is saved in this project&apos;s Files and attached to this step.</p>
          <div className="field"><label htmlFor="pk-file">File</label><input id="pk-file" className="input" type="file" accept={`${PRINT_ACCEPT},.pdf,.png,.jpg,.jpeg,.webp`} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
          <button className="btn" disabled={r.pending || !file}>{r.pending ? "Uploading…" : "Upload and use"}</button>
        </form>
      )}
      {canUrl && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); r.run(() => createLinkResource(projectId, { title, url }), (d) => d && onPick(d.id)); }}>
          <h4>Add a link</h4>
          <div className="field"><label htmlFor="pk-title">Name</label><input id="pk-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></div>
          <div className="field"><label htmlFor="pk-url">Link (https://…)</label><input id="pk-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" /></div>
          <button className="btn" disabled={r.pending || !title.trim() || !url.trim()}>Add and use</button>
        </form>
      )}
      {group === "code" && resources.length === 0 && <p className="hint">No code files yet. Add one in the Code tab (or import a guide that includes a sketch), then link it here.</p>}
      {wantsAsset && assets.length === 0 && resources.length === 0 && <p className="hint">Upload a file in the Files tab first, or add a link.</p>}
      <ErrorLine error={r.error} />
    </div>
  );
}
