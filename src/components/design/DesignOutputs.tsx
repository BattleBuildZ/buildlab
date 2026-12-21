"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { attachDesign, previewDesignParts, sendDesignCutList, sendDesignParts, type DesignPartsPreview } from "@/lib/actions/designs";
import Modal from "@/components/Modal";
import { evaluateDoc } from "@/lib/design/engine";
import { objFile, outlineDxf, outlineSvg, polygonPaths, sketchPaths, threeMf, type NamedTris } from "@/lib/design/export";
import { toPrintFrame, triBounds, trisOf } from "@/lib/design/mesh";
import { loadManifold } from "@/lib/design/wasm";
import { cutCsv, cutRows } from "@/lib/design/cutlist";
import type { Body } from "@/lib/design/types";
import { checkMesh, stlBinary } from "@/lib/model/geometry";
import { zipStore } from "@/lib/model/zip";
import { discardUpload, uploadProjectFile } from "@/lib/upload";
import type { DesignEditor } from "./useDesignEditor";

const NET = "Could not reach the server. Nothing was changed. Check your connection and try again.";
const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "design";

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const sizeTag = (min: number[], max: number[]) => [0, 1, 2].map((i) => parseFloat((max[i] - min[i]).toFixed(2))).join("x");

async function sha(bytes: Uint8Array) {
  const d = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// projectBase / instructionsPath let the 2.0 Design tab reuse this dialog with its own project addresses (classic defaults).
export default function DesignOutputs({ ed, designId, designName, projects, initialProjectId, projectBase = "/projects", instructionsPath = "instructions", cutSheetPath = "cut-sheet" }: { ed: DesignEditor; designId: string; designName: string; projects: { id: string; name: string }[]; initialProjectId: string | null; projectBase?: string; instructionsPath?: string; cutSheetPath?: string }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState<string | null>(initialProjectId);
  const [pick, setPick] = useState<string>(initialProjectId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const top = ed.doc.bodies.filter((b) => b.parent === null && !b.hidden);
  const sel = ed.selected && !ed.selected.parent ? ed.selected : null;
  const ready = ed.engine === "ready" && ed.current;
  const project = projects.find((p) => p.id === projectId) ?? null;

  // The triangles of a body, or the reason it cannot be exported.
  function trisFor(b: Body): { ok: true; tris: ReturnType<typeof trisOf> } | { ok: false; why: string } {
    const ev = ed.evals.get(b.id);
    if (!ev) return { ok: false, why: "it has not been built yet" };
    if (!ev.ok) return { ok: false, why: ev.problem };
    const t = trisOf(ev.mesh);
    if (!checkMesh(t).closed) return { ok: false, why: "it is not a closed solid (two shapes may only touch along an edge: move one a little)" };
    return { ok: true, tris: t };
  }

  function exportMeshes(kind: "stl" | "3mf" | "obj", bodies: Body[], fileBase: string) {
    setError(null); setNote(null);
    if (!bodies.length) { setError("There is nothing visible to export."); return; }
    const parts: NamedTris[] = [];
    const bad: string[] = [];
    for (const b of bodies) { const r = trisFor(b); if (r.ok) parts.push({ name: b.name, tris: r.tris }); else bad.push(`${b.name}: ${r.why}`); }
    if (bad.length) { setError(`Not exported. ${bad.join("; ")}.`); return; }
    if (kind === "stl") {
      const files = parts.map((p) => {
        const t = toPrintFrame(p.tris), bb = triBounds(t);
        return { name: `${safe(p.name)}_${sizeTag(bb.min, bb.max)}mm.stl`, data: stlBinary(t, "BuildLab") };
      });
      if (files.length === 1) download(files[0].name, files[0].data as BlobPart, "model/stl");
      else download(`${safe(fileBase)}-stl.zip`, zipStore(files) as BlobPart, "application/zip");
      setNote(`${files.length} STL file${files.length === 1 ? "" : "s"} exported, each from the bed corner (0, 0, 0), in millimetres.`);
    } else if (kind === "3mf") {
      download(`${safe(fileBase)}.3mf`, threeMf(parts, fileBase) as BlobPart, "model/3mf");
      setNote("3MF exported in millimetres, with every body in its place.");
    } else {
      download(`${safe(fileBase)}.obj`, objFile(parts, fileBase), "text/plain");
      setNote("OBJ exported in millimetres (Z is up).");
    }
  }

  async function exportOutline(b: Body, kind: "svg" | "dxf", source: "sketch" | "top") {
    setError(null); setNote(null);
    setBusy(true);
    try {
      let paths;
      if (source === "sketch" && b.kind === "extrude") paths = sketchPaths(b.profiles);
      else {
        const api = await loadManifold();
        const ev = evaluateDoc(api, ed.doc, { outlines: [b.id] }).get(b.id);
        if (!ev || !ev.ok) { setError(`${b.name}: ${ev && !ev.ok ? ev.problem : "it could not be built"}`); return; }
        paths = polygonPaths(ev.outline ?? []);
      }
      if (!paths.length) { setError(`${b.name} has no outline to export.`); return; }
      const label = source === "sketch" ? "sketch" : "top-view";
      if (kind === "svg") { const svg = outlineSvg(paths, `${b.name} ${label} outline`); if (svg) download(`${safe(b.name)}-${label}.svg`, svg, "image/svg+xml"); }
      else download(`${safe(b.name)}-${label}.dxf`, outlineDxf(paths), "application/dxf");
      setNote(`${kind.toUpperCase()} ${label} outline exported in millimetres${source === "top" ? " (the shadow of the body seen from above, straight-sided)" : " with circles and arcs kept exact"}.`);
    } catch { setError("The outline could not be made."); } finally { setBusy(false); }
  }

  async function attach(next: string | null) {
    setBusy(true); setError(null); setNote(null);
    let r: Awaited<ReturnType<typeof attachDesign>>;
    try { r = await attachDesign(designId, next); } catch { setBusy(false); setError(NET); return; }
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setProjectId(next);
    setPick(next ?? "");
    setNote(next ? "Attached. Mark bodies as printed parts, then send them to the project's Print Checklist." : "Detached from the project. Parts already sent stay in its checklist.");
    router.refresh();
  }

  const printable = top.concat(ed.doc.bodies.filter((b) => b.parent === null && b.hidden)).filter((b) => b.print);
  const saving = ed.save === "saving" || ed.dirty;

  return (
    <div className="ws-body">
      <div>
        <h2>Export files</h2>
        <p className="ws-in" style={{ margin: "4px 0 0" }}>All files are in millimetres. STL files start at the bed corner and are checked to be closed solids first.</p>
      </div>

      <fieldset className="ws-fieldset" disabled={!ready || busy}>
        <legend>{sel ? `Selected: ${sel.name}` : "Selected body"}</legend>
        {!sel ? <p className="ws-in" style={{ margin: 0 }}>Choose a body that is not inside a combine.</p> : (
          <>
            <div className="ws-actions" style={{ margin: 0 }}>
              <button type="button" className="ws-btn ws-btn-sm" onClick={() => exportMeshes("stl", [sel], sel.name)}>STL</button>
              <button type="button" className="ws-btn ws-btn-sm" onClick={() => exportMeshes("3mf", [sel], sel.name)}>3MF</button>
              <button type="button" className="ws-btn ws-btn-sm" onClick={() => exportMeshes("obj", [sel], sel.name)}>OBJ</button>
            </div>
            <div className="ws-actions" style={{ margin: 0 }}>
              <button type="button" className="ws-btn ws-btn-sm" onClick={() => void exportOutline(sel, "svg", "top")}>SVG top view</button>
              <button type="button" className="ws-btn ws-btn-sm" onClick={() => void exportOutline(sel, "dxf", "top")}>DXF top view</button>
            </div>
            {sel.kind === "extrude" ? (
              <div className="ws-actions" style={{ margin: 0 }}>
                <button type="button" className="ws-btn ws-btn-sm" onClick={() => void exportOutline(sel, "svg", "sketch")}>SVG sketch (exact)</button>
                <button type="button" className="ws-btn ws-btn-sm" onClick={() => void exportOutline(sel, "dxf", "sketch")}>DXF sketch (exact)</button>
              </div>
            ) : null}
          </>
        )}
      </fieldset>

      <fieldset className="ws-fieldset" disabled={!ready || busy}>
        <legend>Everything visible ({top.length})</legend>
        <div className="ws-actions" style={{ margin: 0 }}>
          <button type="button" className="ws-btn ws-btn-sm" onClick={() => exportMeshes("stl", top, designName)}>STL files (zip)</button>
          <button type="button" className="ws-btn ws-btn-sm" onClick={() => exportMeshes("3mf", top, designName)}>One 3MF</button>
          <button type="button" className="ws-btn ws-btn-sm" onClick={() => exportMeshes("obj", top, designName)}>One OBJ</button>
        </div>
      </fieldset>

      <CutListPart ed={ed} designId={designId} designName={designName} projectId={projectId} projectBase={projectBase} instructionsPath={instructionsPath} cutSheetPath={cutSheetPath} onNote={(n, e) => { setNote(n); setError(e); }} />

      {error ? <p className="error" role="alert" style={{ margin: 0 }}>{error}</p> : null}
      {note ? <p className="ws-in" role="status" style={{ margin: 0 }}>{note}</p> : null}

      <div>
        <h2>Project and 3D printing</h2>
        <p className="ws-in" style={{ margin: "4px 0 0" }}>Attach this design to a project to send its printed parts to that project&apos;s Print Checklist.</p>
      </div>
      <fieldset className="ws-fieldset" disabled={busy}>
        <legend>Attached project</legend>
        <label className="ws-field-row">
          <span className="ws-sr">Project</span>
          <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Project to attach this design to">
            <option value="">Not attached to a project</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="ws-actions" style={{ margin: 0 }}>
          <button type="button" className="ws-btn ws-btn-sm" disabled={pick === (projectId ?? "")} onClick={() => void attach(pick || null)}>{pick ? "Attach" : "Detach"}</button>
          {project ? <Link className="ws-btn ws-btn-sm" href={`${projectBase}/${project.id}`}>Open {project.name}</Link> : null}
        </div>
        {projects.length === 0 ? <p className="ws-in" style={{ margin: 0 }}>You have no projects yet. Create one from Projects, then attach it here.</p> : null}
      </fieldset>

      <fieldset className="ws-fieldset">
        <legend>Printed parts ({printable.length})</legend>
        {printable.length === 0 ? <p className="ws-in" style={{ margin: 0 }}>No body is marked as a printed part. Select a body and tick &ldquo;Printed part&rdquo; under 3D printing.</p> : (
          <ul className="ws-plan" style={{ maxHeight: 160 }}>
            {printable.map((b) => {
              const s = ed.solids.get(b.id);
              return <li key={b.id}><b>{b.name}</b> × {b.qty}{b.material ? ` · ${b.material}` : ""}{s && !s.closed ? " · not a closed solid" : ""}</li>;
            })}
          </ul>
        )}
        <div className="ws-actions" style={{ margin: 0 }}>
          <button type="button" className="ws-btn ws-btn-primary ws-btn-sm" disabled={!projectId || printable.length === 0 || !ready || saving} onClick={() => setOpen(true)}>Send to Print Checklist…</button>
        </div>
        {!projectId ? <p className="ws-in" style={{ margin: 0 }}>Attach a project first.</p> : saving ? <p className="ws-in" style={{ margin: 0 }}>Waiting for the design to finish saving…</p> : null}
      </fieldset>

      <SendDialog open={open} onClose={() => setOpen(false)} ed={ed} designId={designId} projectId={projectId} projectName={project?.name ?? ""} projectBase={projectBase} trisFor={trisFor} />
    </div>
  );
}

/* ------------------------------------------------------------------ wood cut list */

function CutListPart({ ed, designId, designName, projectId, projectBase, instructionsPath, cutSheetPath, onNote }: { ed: DesignEditor; designId: string; designName: string; projectId: string | null; projectBase: string; instructionsPath: string; cutSheetPath: string; onNote: (note: string | null, error: string | null) => void }) {
  const { rows, problems } = cutRows(ed.doc, ed.evals);
  const ready = ed.engine === "ready" && ed.current;
  const [busy, setBusy] = useState(false);
  const saved = !ed.dirty && ed.save !== "saving";
  async function sendToProject() {
    setBusy(true);
    try {
      const r = await sendDesignCutList(designId, ed.revision, rows.map((x) => ({ bodyId: x.id, dims: x.dims })));
      if (!r.ok || !r.data) { onNote(null, r.ok ? "The cut list was not sent." : r.error); return; }
      const { added, changed, kept, flagged } = r.data;
      onNote(`Project cut list updated: ${added} added, ${changed} changed${kept ? `, ${kept} hand-edited size${kept === 1 ? "" : "s"} left as you set ${kept === 1 ? "it" : "them"}` : ""}${flagged ? `, ${flagged} flagged for review` : ""}.`, null);
    } catch {
      onNote(null, "The cut list could not be sent. Check your connection and try again.");
    } finally { setBusy(false); }
  }
  return (
    <fieldset className="ws-fieldset" disabled={!ready}>
      <legend>Wood cut list ({rows.length})</legend>
      {rows.length === 0 && problems.length === 0 ? <p className="ws-in" style={{ margin: 0 }}>No body is marked Wood. Select a body and choose Wood under Fabrication. Boards added with Add Part are wood already.</p> : null}
      {rows.length ? (
        <ul className="ws-plan" style={{ maxHeight: 180 }}>
          {rows.map((r) => <li key={r.id}><b>{r.name}</b> × {r.qty}{r.material ? ` · ${r.material}` : ""} <span className="ws-num">· {r.dims.map((d) => `${parseFloat(d.mm.toFixed(3))}`).join(" × ")} mm ({r.dims.map((d) => `${parseFloat((d.mm / 25.4).toFixed(4))}`).join(" × ")} in)</span></li>)}
        </ul>
      ) : null}
      {problems.length ? <p className="error" role="alert" style={{ margin: 0 }}>Left out: {problems.map((p) => `${p.name} (${p.why})`).join("; ")}.</p> : null}
      {!projectId && rows.length ? <p className="ws-in" style={{ margin: 0 }}>Attach this design to a project below to send the list to that project&apos;s cut list.</p> : null}
      <div className="ws-actions" style={{ margin: 0 }}>
        <button type="button" className="ws-btn ws-btn-sm" disabled={rows.length === 0} onClick={() => { download(`${safe(designName)}-cut-list.csv`, cutCsv(rows), "text/csv"); onNote("Cut list exported. It has separate millimetre and inch columns, and sizes are along each part's own axes.", null); }}>Export cut list (CSV)</button>
        <button type="button" className="ws-btn ws-btn-primary ws-btn-sm" disabled={!projectId || !saved || busy || (rows.length === 0 && problems.length === 0)} onClick={() => void sendToProject()}>{busy ? "Sending…" : "Update the project cut list"}</button>
        {projectId ? <Link className="ws-btn ws-btn-sm" href={`${projectBase}/${projectId}/${cutSheetPath}`}>Open the project cut sheet</Link> : null}
        {projectId ? <Link className="ws-btn ws-btn-sm" href={`${projectBase}/${projectId}/${instructionsPath}`}>Build instructions</Link> : null}
      </div>
    </fieldset>
  );
}

/* ------------------------------------------------------------------ send to the print checklist */

type Row = { body: Body; hash: string; bytes: Uint8Array; status: "add" | "file" | "same" };
type TrisFor = (b: Body) => { ok: true; tris: Float32Array } | { ok: false; why: string };

function SendDialog({ open, onClose, ed, designId, projectId, projectName, trisFor, projectBase }: { projectBase: string; open: boolean; onClose: () => void; ed: DesignEditor; designId: string; projectId: string | null; projectName: string; trisFor: TrisFor }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title="Send printed parts to the Print Checklist" wide>
      {projectId ? <SendBody ed={ed} designId={designId} projectId={projectId} projectName={projectName} projectBase={projectBase} trisFor={trisFor} onBusy={setBusy} onClose={onClose} /> : null}
    </Modal>
  );
}

function SendBody({ ed, designId, projectId, projectName, projectBase, trisFor, onBusy, onClose }: { projectBase: string; ed: DesignEditor; designId: string; projectId: string; projectName: string; trisFor: TrisFor; onBusy: (b: boolean) => void; onClose: () => void }) {
  const router = useRouter();
  const [data, setData] = useState<DesignPartsPreview | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // The dialog body is mounted fresh each time it opens, and the design cannot change while the dialog is up, so the
  // preview is built once from what is on screen at that moment.
  const snap = useRef({ ed, trisFor });
  useEffect(() => { snap.current = { ed, trisFor }; });
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { ed, trisFor } = snap.current;
        const r = await previewDesignParts(designId);
        if (!live) return;
        if (!r.ok || !r.data) { setError(r.ok ? "The preview could not be made." : r.error); return; }
        const pv = r.data;
        const out: Row[] = [];
        const bad: string[] = [];
        for (const b of ed.doc.bodies.filter((x) => x.parent === null && x.print)) {
          const t = trisFor(b);
          if (!t.ok) { bad.push(`${b.name}: ${t.why}`); continue; }
          const bytes = stlBinary(toPrintFrame(t.tris), "BuildLab");
          const hash = await sha(bytes);
          const have = pv.rows.find((x) => x.bodyId === b.id);
          out.push({ body: b, hash, bytes, status: !have ? "add" : have.hash === hash ? "same" : "file" });
        }
        if (!live) return;
        setData(pv); setRows(out); setProblems(bad);
      } catch { if (live) setError(NET); }
    })();
    return () => { live = false; };
  }, [designId]);
  useEffect(() => { onBusy(Boolean(busy)); }, [busy, onBusy]);

  const removed = data && rows ? data.rows.filter((x) => !x.bodyId || !rows.some((r) => r.body.id === x.bodyId)) : [];
  const nothing = rows ? rows.every((r) => r.status === "same") && removed.every((x) => x.note) : true;

  async function send() {
    if (!data || !rows) return;
    setError(null);
    const uploaded: { bodyId: string; hash: string; meta?: Awaited<ReturnType<typeof uploadProjectFile>> extends infer R ? (R extends { ok: true; meta: infer M } ? M : never) : never }[] = [];
    const need = rows.filter((r) => r.status !== "same");
    let n = 0;
    const cleanup = async () => { for (const u of uploaded) if (u.meta) await discardUpload(u.meta); };
    for (const r of rows) {
      if (r.status === "same") { uploaded.push({ bodyId: r.body.id, hash: r.hash }); continue; }
      setBusy(`Creating and uploading STL ${++n} of ${need.length}…`);
      const name = `${safe(r.body.name)}${r.body.qty > 1 ? `_x${r.body.qty}` : ""}.stl`;
      const file = new File([r.bytes as BlobPart], name, { type: "model/stl" });
      let up: Awaited<ReturnType<typeof uploadProjectFile>>;
      try { up = await uploadProjectFile(projectId, file, { mode: "print" }); } catch { up = { ok: false, error: NET } as Awaited<ReturnType<typeof uploadProjectFile>>; }
      if (!up.ok) { setBusy(null); setError(`${r.body.name}: ${up.error}`); await cleanup(); return; }
      uploaded.push({ bodyId: r.body.id, hash: r.hash, meta: up.meta });
    }
    setBusy("Saving to the print checklist…");
    let res: Awaited<ReturnType<typeof sendDesignParts>>;
    try { res = await sendDesignParts(designId, data.revision, uploaded); } catch { setBusy(null); setError(NET); await cleanup(); return; }
    setBusy(null);
    if (!res.ok) { setError(res.error); return; } // the server removes any upload it did not attach
    const d = res.data!;
    setDone(`Print Checklist updated: ${d.added} part${d.added === 1 ? "" : "s"} added, ${d.changed} changed, ${d.files} STL file${d.files === 1 ? "" : "s"} attached${d.flagged ? `, ${d.flagged} flagged` : ""}.`);
    router.refresh();
  }

  return (
    <div className="stack">
      {error ? <p className="error" role="alert">{error}</p> : null}
      {!data && !error ? <p>Checking the design against the Print Checklist…</p> : null}
      {problems.length ? (
        <div className="error" role="alert"><b>These parts cannot be sent:</b><ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul></div>
      ) : null}
      {rows && !done ? (
        <>
          <p className="ws-num">Project: {projectName}. {rows.filter((r) => r.status === "add").length} to add · {rows.filter((r) => r.status === "file").length} with a new file · {rows.filter((r) => r.status === "same").length} already up to date</p>
          <ul className="ws-plan">
            {rows.map((r) => (
              <li key={r.body.id}>
                <b>{r.body.name}</b> × {r.body.qty} <span className="ws-num">{r.status === "add" ? "· new part with its STL" : r.status === "file" ? "· the STL changed, the file is replaced" : "· already up to date"}</span>
              </li>
            ))}
            {removed.filter((x) => !x.note).map((x) => <li key={x.rowId}><b>{x.name}</b> <span className="ws-num">· no longer a printed part in the design: it stays in the checklist with a note</span></li>)}
          </ul>
          <p className="ws-in" style={{ margin: 0 }}>Names and quantities you changed by hand in the checklist are kept. Nothing is ever deleted from it.</p>
        </>
      ) : null}
      {done ? <p role="status"><b>{done}</b></p> : null}
      {busy ? <p role="status">{busy}</p> : null}
      <div className="row ws-dialog-actions">
        <button type="button" className="btn" onClick={onClose} disabled={Boolean(busy)}>{done ? "Close" : "Cancel"}</button>
        {done ? <Link className="btn btn-primary" href={`${projectBase}/${projectId}`}>Open the project</Link> : (
          <button type="button" className="btn btn-primary" disabled={!rows || Boolean(busy) || nothing || problems.length > 0} onClick={() => void send()}>{busy ? "Working…" : nothing && rows ? "Nothing to send" : "Send to Print Checklist"}</button>
        )}
      </div>
    </div>
  );
}
