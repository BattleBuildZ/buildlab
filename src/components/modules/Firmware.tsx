"use client";

import { useState } from "react";
import { addFirmwareVersion, createFirmware, deleteFirmware } from "@/app/(app)/projects/[id]/modules/actions";
import { FIRMWARE_KINDS, FIRMWARE_KIND_LABEL, type FirmwareKind } from "@/lib/modules/types";
import Modal from "../Modal";
import { ConfirmDelete, ErrorLine, useRun } from "../project/ui";

export type FirmwareView = { id: string; name: string; kind: FirmwareKind; filename: string; notes: string | null; moduleId?: string | null; versions: { version: number; content: string; note: string | null; at: string }[] };

// YAML does not allow tabs for indentation. It is the one mistake worth catching before a flash.
const tabWarning = (s: string) => (/^\t/m.test(s) || /^ *\t/m.test(s) ? "This text has a tab used as indentation. YAML does not allow that; use spaces." : null);

function Card({ projectId, cfg, moduleName, downloadBase }: { projectId: string; cfg: FirmwareView; moduleName?: string | null; downloadBase?: string }) {
  const latest = cfg.versions[0];
  const [shown, setShown] = useState(latest?.version ?? 0);
  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const save = useRun();
  const del = useRun();
  const view = cfg.versions.find((v) => v.version === shown) ?? latest;
  return (
    <article className="card section" aria-labelledby={`fw-${cfg.id}`}>
      <div className="section-head">
        <div>
          <h3 id={`fw-${cfg.id}`}>{cfg.name} <span className="badge badge-type">{FIRMWARE_KIND_LABEL[cfg.kind]}</span>{moduleName ? <> <span className="chip">{moduleName}</span></> : null}</h3>
          <p className="hint">{cfg.filename} · version {latest?.version ?? 0} of {cfg.versions.length} kept</p>
        </div>
        <div className="row no-print">
          <a className="btn btn-sm" href={`${downloadBase ?? `/projects/${projectId}/firmware`}/${cfg.id}?v=${shown}`} download>Download version {shown}</a>
          <button type="button" className="btn btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(view?.content ?? ""); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { setCopied(false); } }}>{copied ? "Copied" : "Copy"}</button>
        </div>
      </div>
      {cfg.notes ? <p className="hint prewrap">{cfg.notes}</p> : null}
      {view?.note ? <p className="hint">Version {view.version}: {view.note}</p> : null}
      {cfg.versions.length > 1 ? (
        <div className="field"><label htmlFor={`fv-${cfg.id}`}>Version</label>
          <select id={`fv-${cfg.id}`} className="select" value={shown} onChange={(e) => setShown(Number(e.target.value))}>{cfg.versions.map((v) => <option key={v.version} value={v.version}>v{v.version}, {new Date(v.at).toLocaleString()}{v.note ? `: ${v.note.slice(0, 50)}` : ""}</option>)}</select></div>
      ) : null}
      {draft === null ? (
        <>
          <pre className="prewrap" tabIndex={0} style={{ overflow: "auto", maxHeight: 360, background: "var(--surface-2)", padding: 12, borderRadius: 8, fontSize: 13 }}><code>{view?.content}</code></pre>
          <div className="row no-print"><button type="button" className="btn btn-primary" onClick={() => { setDraft(view?.content ?? ""); setNote(""); }}>Edit as a new version</button><ConfirmDelete label="Delete firmware" what={cfg.filename} pending={del.pending} onConfirm={() => del.run(() => deleteFirmware(projectId, cfg.id))} /></div>
          <ErrorLine error={del.error} />
        </>
      ) : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); save.run(() => addFirmwareVersion(projectId, cfg.id, draft, note), (d) => { setDraft(null); if (d) setShown(d.version); }); }}>
          <div className="field"><label htmlFor={`fe-${cfg.id}`}>File contents</label><textarea id={`fe-${cfg.id}`} className="textarea" style={{ fontFamily: "ui-monospace, monospace", fontSize: 13 }} rows={16} spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} /></div>
          {tabWarning(draft) ? <div className="notice" role="status">{tabWarning(draft)}</div> : null}
          <div className="field"><label htmlFor={`fn-${cfg.id}`}>What changed</label><input id={`fn-${cfg.id}`} className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. press level changed to -5%" /></div>
          <p className="hint">Saving adds a new version. Earlier versions are kept and cannot be edited.</p>
          <ErrorLine error={save.error} />
          <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={() => setDraft(null)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={save.pending}>{save.pending ? "Saving…" : "Save new version"}</button></div>
        </form>
      )}
    </article>
  );
}

export default function FirmwarePanel({ projectId, moduleId, configs, modules, downloadBase }: { projectId: string; moduleId: string | null; configs: FirmwareView[]; modules?: { id: string; name: string }[]; downloadBase?: string }) {
  const [adding, setAdding] = useState(false);
  const { pending, error, run } = useRun();
  return (
    <div className="stack">
      <p className="hint">Every save is kept as a numbered version. Test configs run one component on a spare board; they are never installed on the workbench. Test results and error logs, calibration values and a combined system config come in a later patch. Calibration values are recorded under Measurements.</p>
      {configs.length === 0 ? <p className="empty-inline">No firmware files yet.</p> : configs.map((c) => <Card key={c.id} projectId={projectId} cfg={c} downloadBase={downloadBase} moduleName={moduleId ? null : modules?.find((m) => m.id === c.moduleId)?.name ?? null} />)}
      <div><button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add firmware file</button></div>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add firmware file" wide>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => createFirmware(projectId, { name: f.get("name"), kind: f.get("kind"), filename: f.get("filename"), notes: f.get("notes"), content: f.get("content"), versionNote: f.get("vnote"), moduleId }), () => setAdding(false)); }}>
          <div className="two">
            <div className="field"><label htmlFor="nf-name">Name</label><input id="nf-name" name="name" className="input" required maxLength={120} autoFocus /></div>
            <div className="field"><label htmlFor="nf-file">File name</label><input id="nf-file" name="filename" className="input" required maxLength={80} placeholder="vacuum.yaml" /></div>
          </div>
          <div className="field"><label htmlFor="nf-kind">Kind</label><select id="nf-kind" name="kind" className="select" defaultValue="module">{FIRMWARE_KINDS.map((k) => <option key={k} value={k}>{FIRMWARE_KIND_LABEL[k]}</option>)}</select></div>
          <div className="field"><label htmlFor="nf-content">Paste the file</label><textarea id="nf-content" name="content" className="textarea" style={{ fontFamily: "ui-monospace, monospace", fontSize: 13 }} rows={14} required spellCheck={false} /></div>
          <div className="field"><label htmlFor="nf-notes">Notes</label><textarea id="nf-notes" name="notes" className="textarea" maxLength={2000} /></div>
          <div className="field"><label htmlFor="nf-vnote">Note for version 1</label><input id="nf-vnote" name="vnote" className="input" maxLength={500} /></div>
          <ErrorLine error={error} />
          <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Add firmware"}</button></div>
        </form>
      </Modal>
    </div>
  );
}
