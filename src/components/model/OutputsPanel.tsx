"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Modal from "../Modal";
import { ErrorLine } from "../project/ui";
import StepsDraftDialog from "./StepsDraftDialog";
import type { ModelEditor } from "./useModelEditor";
import { Status } from "@/components/workspace";
import {
  applyCutList,
  applyPrintParts,
  previewCutList,
  previewPrintParts,
  type CutPreview,
  type PrintPreview,
} from "@/app/(app)/projects/[id]/model-actions";
import { exportProblem, pieceTriangles, printableProblems, stlBinary, stlFilename } from "@/lib/model/geometry";
import { groupPieces } from "@/lib/model/plan";
import { zipStore } from "@/lib/model/zip";
import type { Piece } from "@/lib/model/types";
import { discardUpload, uploadProjectFile } from "@/lib/upload";

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function ExportProblemsNote({ pieces }: { pieces: Piece[] }) {
  const problems = printableProblems(pieces);
  if (!problems.length) return null;
  return (
    <div className="error" role="alert" style={{ margin: "8px 14px" }}>
      <b>These printed parts cannot be exported:</b>
      <ul>{problems.map((p) => <li key={p.id}>{p.name}: {p.reason}</li>)}</ul>
    </div>
  );
}

const NET = "Could not reach the server. Check your connection and try again.";
const dimsText = (d: { mm: number }[]) => d.map((x) => parseFloat(x.mm.toFixed(2))).join(" × ") + " mm";

/* ------------------------------------------------------------------ cut list */

function CutDialog({ open, onClose, projectId }: { open: boolean; onClose: () => void; projectId: string }) {
  // The body is only mounted while the dialog is open, so each opening starts fresh and reads the current plan.
  return <Modal open={open} onClose={onClose} title="Update Cut List from Model" wide><CutBody onClose={onClose} projectId={projectId} /></Modal>;
}

function CutBody({ onClose, projectId }: { onClose: () => void; projectId: string }) {
  const router = useRouter();
  const [data, setData] = useState<CutPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    previewCutList(projectId).then((r) => { if (!live) return; if (r.ok && r.data) setData(r.data); else if (!r.ok) setError(r.error); }).catch(() => { if (live) setError(NET); });
    return () => { live = false; };
  }, [projectId]);
  const plan = data?.plan;
  const nothing = plan ? plan.counts.add + plan.counts.change + plan.counts.orphan === 0 && !plan.items.some((i) => i.relink) : true;
  return (
      <div className="stack">
        <ErrorLine error={error} />
        {!data && !error ? <p>Checking the model against the cut list…</p> : null}
        {plan && !done ? (
          <>
            <p className="ws-num">
              {plan.counts.add} to add · {plan.counts.change} to change · {plan.counts.same} already up to date · {plan.counts.flagged} to flag for review
            </p>
            {!data?.hasWood && !plan.orphans.length ? <p>The model has no wood pieces yet. Set a piece&rsquo;s fabrication method to Wood to put it on the cut list.</p> : null}
            <ul className="ws-plan">
              {plan.items.filter((i) => i.kind !== "same").map((i) => (
                <li key={i.modelKey}>
                  <b>{i.kind === "add" ? "Add" : "Change"}: {i.quantity} × {i.name}</b> <span className="ws-num">{dimsText(i.dims)}</span>
                  {i.material ? <span className="ws-num"> · {i.material}</span> : null}
                  {i.group ? <span className="ws-num"> · group {i.group}</span> : null}
                  {i.changes.length ? <ul>{i.changes.map((c) => <li key={c}>{c}</li>)}</ul> : null}
                  {i.review ? <p className="error-inline"><Status kind="warn" label={`Will be flagged: ${i.review}`} /></p> : null}
                </li>
              ))}
              {plan.orphans.map((o) => (
                <li key={o.rowId}><b>Review: {o.name}</b><p className="error-inline"><Status kind="warn" label={o.review} /></p></li>
              ))}
            </ul>
            <p className="hint">Rows you added by hand are never touched. Names and materials you edited in the cut list are kept. Inch values you entered are never changed.</p>
          </>
        ) : null}
        {done ? <p role="status"><Status kind="done" label={done} /></p> : null}
        <div className="row ws-dialog-actions">
          <button type="button" className="ws-btn" onClick={onClose}>{done ? "Close" : "Cancel"}</button>
          {!done ? (
            <button
              type="button"
              className="ws-btn ws-btn-primary"
              disabled={!data || busy || nothing}
              onClick={async () => {
                if (!data) return;
                setBusy(true); setError(null);
                let r: Awaited<ReturnType<typeof applyCutList>>;
                try { r = await applyCutList(projectId, data.revision); } catch { setBusy(false); setError(NET); return; }
                setBusy(false);
                if (!r.ok) { setError(r.error); return; }
                const d = r.data!;
                setDone(`Cut list updated: ${d.added} added, ${d.changed} changed, ${d.flagged} flagged for review.`);
                router.refresh();
              }}
            >
              {busy ? "Updating…" : nothing && data ? "Nothing to update" : "Apply to cut list"}
            </button>
          ) : null}
        </div>
      </div>
  );
}

/* ------------------------------------------------------------------ print checklist */

function PrintDialog({ open, onClose, projectId, pieces }: { open: boolean; onClose: () => void; projectId: string; pieces: Piece[] }) {
  const [busy, setBusy] = useState(false);
  // Closing is blocked while STL files are being created and uploaded.
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title="Send printable parts to the Print Checklist" wide>
      <PrintBody onClose={onClose} projectId={projectId} pieces={pieces} onBusy={setBusy} />
    </Modal>
  );
}

function PrintBody({ onClose, projectId, pieces, onBusy }: { onClose: () => void; projectId: string; pieces: Piece[]; onBusy: (b: boolean) => void }) {
  const router = useRouter();
  const [data, setData] = useState<PrintPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    previewPrintParts(projectId).then((r) => { if (!live) return; if (r.ok && r.data) setData(r.data); else if (!r.ok) setError(r.error); }).catch(() => { if (live) setError(NET); });
    return () => { live = false; };
  }, [projectId]);
  useEffect(() => { onBusy(Boolean(busy)); }, [busy, onBusy]);
  const plan = data?.plan;
  const nothing = plan ? plan.items.every((i) => i.kind === "same" && !i.relink) && plan.orphans.length === 0 : true;

  async function apply() {
    if (!data || !plan) return;
    setError(null);
    const uploads: { modelKey: string; meta: Awaited<ReturnType<typeof uploadProjectFile>> extends infer R ? (R extends { ok: true; meta: infer M } ? M : never) : never }[] = [];
    const need = plan.items.filter((i) => i.file !== "current");
    let n = 0;
    for (const it of need) {
      setBusy(`Creating and uploading STL ${++n} of ${need.length}…`);
      const piece = pieces.find((p) => p.id === it.sampleId);
      if (!piece) { setBusy(null); setError(`"${it.name}" is no longer in the model. Open the preview again.`); await cleanup(uploads); return; }
      const reason = exportProblem(piece);
      if (reason) { setBusy(null); setError(`"${it.name}" cannot be exported: ${reason}`); await cleanup(uploads); return; }
      const base = stlFilename(it.name, piece);
      const filename = it.quantity > 1 ? base.replace(/\.stl$/, `_x${it.quantity}.stl`) : base;
      const file = new File([stlBinary(pieceTriangles(piece)) as BlobPart], filename, { type: "model/stl" });
      let up: Awaited<ReturnType<typeof uploadProjectFile>>;
      try { up = await uploadProjectFile(projectId, file, { mode: "print" }); } catch { up = { ok: false, error: NET } as Awaited<ReturnType<typeof uploadProjectFile>>; }
      if (!up.ok) { setBusy(null); setError(`${it.name}: ${up.error}`); await cleanup(uploads); return; }
      uploads.push({ modelKey: it.modelKey, meta: up.meta });
    }
    setBusy("Saving to the print checklist…");
    let r: Awaited<ReturnType<typeof applyPrintParts>>;
    try { r = await applyPrintParts(projectId, data.revision, uploads); } catch { setBusy(null); setError(NET); await cleanup(uploads); return; }
    setBusy(null);
    if (!r.ok) { setError(r.error); return; } // the server removes any upload it did not attach
    const d = r.data!;
    setDone(`Print checklist updated: ${d.added} part${d.added === 1 ? "" : "s"} added, ${d.changed} changed, ${d.files} STL file${d.files === 1 ? "" : "s"} attached.`);
    router.refresh();
  }
  async function cleanup(list: { meta: Parameters<typeof discardUpload>[0] }[]) {
    for (const u of list) await discardUpload(u.meta);
  }

  return (
      <div className="stack">
        <ErrorLine error={error} />
        {!data && !error ? <p>Checking the model against the print checklist…</p> : null}
        {data && data.problems.length ? (
          <div className="error" role="alert">
            <b>These parts cannot be exported and will be skipped:</b>
            <ul>{data.problems.map((p) => <li key={p.id}>{p.name}: {p.reason}</li>)}</ul>
          </div>
        ) : null}
        {plan && !done ? (
          <>
            <p className="ws-num">{plan.counts.add} to add · {plan.counts.change} to change · {plan.counts.same} already up to date</p>
            {!data?.hasPrint ? <p>The model has no 3D printed pieces yet. Set a piece&rsquo;s fabrication method to 3D printed.</p> : null}
            <ul className="ws-plan">
              {plan.items.map((i) => (
                <li key={i.modelKey}>
                  <b>{i.kind === "add" ? "Add" : i.kind === "change" ? "Change" : "Up to date"}: {i.quantity} × {i.name}</b> <span className="ws-num">{dimsText(i.dims)}</span>
                  <span className="ws-num"> · STL {i.file === "current" ? "already attached" : i.file === "replace" ? "will be replaced" : "will be attached"}</span>
                  {i.changes.length ? <ul>{i.changes.map((c) => <li key={c}>{c}</li>)}</ul> : null}
                  {i.note ? <p className="error-inline"><Status kind="warn" label={i.note} /></p> : null}
                </li>
              ))}
              {plan.orphans.map((o) => <li key={o.rowId}><b>Review: {o.name}</b> <span className="error-inline">its model piece was deleted or changed method</span></li>)}
            </ul>
            <p className="hint">Material, infill, supports and orientation stay editable in the print checklist and in your slicer. Identical parts share one STL; set the quantity in your slicer.</p>
          </>
        ) : null}
        {done ? <p role="status"><Status kind="done" label={done} /></p> : null}
        {busy ? <p role="status" aria-live="polite">{busy}</p> : null}
        <div className="row ws-dialog-actions">
          <button type="button" className="ws-btn" disabled={Boolean(busy)} onClick={onClose}>{done ? "Close" : "Cancel"}</button>
          {!done ? (
            <button type="button" className="ws-btn ws-btn-primary" disabled={!data || Boolean(busy) || nothing} onClick={() => { void apply(); }}>
              {busy ? "Working…" : nothing && data ? "Nothing to update" : "Apply to print checklist"}
            </button>
          ) : null}
        </div>
      </div>
  );
}

/* ------------------------------------------------------------------ the panel */

export default function OutputsPanel({ ed, projectId, hasPrinting }: { ed: ModelEditor; projectId: string; hasPrinting: boolean }) {
  const [dlg, setDlg] = useState<null | "cut" | "print" | "steps">(null);
  const [msg, setMsg] = useState<string | null>(null);
  const ready = !ed.dirty && ed.save !== "saving" && ed.save !== "error";
  const pieces = ed.doc.pieces;
  const sel = ed.selected;

  function downloadOne(p: Piece) {
    const reason = exportProblem(p);
    if (reason) { setMsg(`${p.name} cannot be exported: ${reason}`); return; }
    setMsg(null);
    download(stlFilename(p.name, p), stlBinary(pieceTriangles(p)) as BlobPart, "model/stl");
  }
  function downloadAll() {
    const groups = groupPieces(pieces, "print");
    const problems = printableProblems(pieces);
    const files: { name: string; data: Uint8Array }[] = [];
    const used = new Set<string>();
    for (const g of groups) {
      const p = pieces.find((x) => x.id === g.pieceIds[0])!;
      if (exportProblem(p)) continue;
      let name = stlFilename(g.name, p);
      if (g.pieceIds.length > 1) name = name.replace(/\.stl$/, `_x${g.pieceIds.length}.stl`);
      while (used.has(name)) name = name.replace(/\.stl$/, "_2.stl");
      used.add(name);
      files.push({ name, data: stlBinary(pieceTriangles(p)) });
    }
    if (!files.length) { setMsg(problems.length ? `Nothing could be exported: ${problems.map((x) => `${x.name} (${x.reason})`).join("; ")}` : "There are no 3D printed pieces in the model."); return; }
    setMsg(problems.length ? `Skipped, cannot be exported: ${problems.map((x) => x.name).join(", ")}.` : `${files.length} STL file${files.length === 1 ? "" : "s"} in the zip.`);
    download("printable-parts.zip", zipStore(files) as BlobPart, "application/zip");
  }

  return (
    <div className="stack">
      {!ready ? <p className="hint" role="status"><Status kind="info" label={ed.save === "error" ? "Fix the save problem first. The outputs use the saved model." : "Waiting for the model to finish saving…"} /></p> : null}
      <section aria-labelledby="out-wood">
        <h3 id="out-wood" className="ws-label">Woodworking</h3>
        <div className="ws-actions">
          <button type="button" className="ws-btn ws-btn-primary" disabled={!ready} onClick={() => setDlg("cut")}>Update Cut List from Model</button>
          <a className="ws-btn" href={`/projects/${projectId}/cut-list/export`} download>Export Cut List CSV</a>
          <Link className="ws-btn" href={`/projects/${projectId}/cut-sheet`}>Print cut sheet</Link>
        </div>
      </section>
      <section aria-labelledby="out-print">
        <h3 id="out-print" className="ws-label">3D printing</h3>
        <div className="ws-actions">
          <button type="button" className="ws-btn" disabled={!sel || sel.method !== "print"} onClick={() => sel && downloadOne(sel)}>
            {sel && sel.method === "print" ? `Export STL: ${sel.name}` : "Export STL (select a printed piece)"}
          </button>
          <button type="button" className="ws-btn" onClick={downloadAll}>Export all printable parts (.zip)</button>
          <button type="button" className="ws-btn ws-btn-primary" disabled={!ready} onClick={() => setDlg("print")}>Send printable parts to Print Checklist</button>
        </div>
        <p className="hint">Each STL is the part at its true size in millimetres, thickness or length up, with no position or rotation from the assembly.{hasPrinting ? "" : " The Print Checklist section appears once a part is sent."}</p>
        {msg ? <p className="hint" role="status">{msg}</p> : null}
      </section>
      <section aria-labelledby="out-steps">
        <h3 id="out-steps" className="ws-label">Instructions</h3>
        <div className="ws-actions">
          <button type="button" className="ws-btn" onClick={() => setDlg("steps")}>Create Draft Build Steps</button>
          <Link className="ws-btn" href={`/projects/${projectId}/instructions`}>Print Build Instructions</Link>
        </div>
      </section>
      <CutDialog open={dlg === "cut"} onClose={() => setDlg(null)} projectId={projectId} />
      <PrintDialog open={dlg === "print"} onClose={() => setDlg(null)} projectId={projectId} pieces={pieces} />
      <StepsDraftDialog open={dlg === "steps"} onClose={() => setDlg(null)} projectId={projectId} />
    </div>
  );
}
