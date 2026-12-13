"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addModule, deleteModule, updateModule } from "@/app/(app)/projects/[id]/modules/actions";
import { MODULE_STATUSES, MODULE_STATUS_LABEL, type ModuleStatus } from "@/lib/modules/types";
import Modal from "../Modal";
import { ConfirmDelete, ErrorLine, useRun } from "../project/ui";

export function NewModuleButton({ projectId, label = "Add module" }: { projectId: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { pending, error, run } = useRun();
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Add a module">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => addModule(projectId, { name: f.get("name"), purpose: f.get("purpose") }), (d) => { setOpen(false); if (d) router.push(`/projects/${projectId}/modules/${d.key}`); }); }}>
          <div className="field"><label htmlFor="nm-name">Name</label><input id="nm-name" name="name" className="input" required maxLength={120} autoFocus placeholder="e.g. Dust collection" /></div>
          <div className="field"><label htmlFor="nm-purpose">What it is for</label><textarea id="nm-purpose" name="purpose" className="textarea" maxLength={1000} /></div>
          <ErrorLine error={error} />
          <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Adding…" : "Add module"}</button></div>
        </form>
      </Modal>
    </>
  );
}

export function EditModuleButton({ projectId, module: m }: { projectId: string; module: { id: string; name: string; purpose: string | null; overview: string | null; status: ModuleStatus } }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const save = useRun();
  const del = useRun();
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>Edit module</button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Edit ${m.name}`} wide>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); save.run(() => updateModule(projectId, m.id, { name: f.get("name"), purpose: f.get("purpose"), overview: f.get("overview"), status: f.get("status") }), () => setOpen(false)); }}>
          <div className="field"><label htmlFor="em-name">Name</label><input id="em-name" name="name" className="input" required maxLength={120} defaultValue={m.name} /></div>
          <div className="field"><label htmlFor="em-status">Status</label><select id="em-status" name="status" className="select" defaultValue={m.status}>{MODULE_STATUSES.map((s) => <option key={s} value={s}>{MODULE_STATUS_LABEL[s]}</option>)}</select></div>
          <div className="field"><label htmlFor="em-purpose">What it is for</label><textarea id="em-purpose" name="purpose" className="textarea" maxLength={1000} defaultValue={m.purpose ?? ""} /></div>
          <div className="field"><label htmlFor="em-overview">Overview</label><textarea id="em-overview" name="overview" className="textarea" rows={6} maxLength={8000} defaultValue={m.overview ?? ""} /><span className="hint">Write any size in both mm and in.</span></div>
          <ErrorLine error={save.error} />
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span><ConfirmDelete label="Delete module" what={m.name} pending={del.pending} onConfirm={() => del.run(() => deleteModule(projectId, m.id), () => router.push(`/projects/${projectId}/modules`))} /><ErrorLine error={del.error} /></span>
            <span className="row"><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={save.pending}>{save.pending ? "Saving…" : "Save"}</button></span>
          </div>
          <p className="hint">Deleting a module removes its checklists, measurements and part quantities. Steps, printed parts and pin connections that were tagged with it stay, untagged.</p>
        </form>
      </Modal>
    </>
  );
}
