"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createElectronicsProject } from "@/app/(app)/electronics/projects/actions";
import { createSmartWorkbench } from "@/app/(app)/electronics/projects/workshop-actions";
import { DIFFICULTIES, DIFFICULTY_LABEL, FIRMWARES, FIRMWARE_LABEL, PLATFORMS, PLATFORM_LABEL, TEMPLATES, type Difficulty, type Firmware, type Platform } from "@/lib/elec-project";
import { SMART_WORKBENCH, SMART_WORKBENCH_NAME } from "@/lib/modules/smart-workbench";
import Modal from "../Modal";
import { ErrorLine, useRun } from "../project/ui";

function Form({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  const [template, setTemplate] = useState<string>(TEMPLATES[0]?.id ?? "blank");
  const workshop = template === SMART_WORKBENCH.id;
  const tpl = TEMPLATES.find((t) => t.id === template);
  const [name, setName] = useState(tpl?.name ?? "");
  const [platform, setPlatform] = useState<Platform>(tpl?.platform ?? "esp32");
  const [firmware, setFirmware] = useState<Firmware>(tpl?.firmware ?? "esphome");
  const [difficulty, setDifficulty] = useState<Difficulty>(tpl?.difficulty ?? "beginner");
  // Picking a template fills the fields in the same event, so there is no effect to keep them in step.
  function pick(id: string) {
    setTemplate(id);
    if (id === SMART_WORKBENCH.id) { setName(SMART_WORKBENCH_NAME); return; }
    const t = TEMPLATES.find((x) => x.id === id);
    if (t) { setName(t.name); setPlatform(t.platform); setFirmware(t.firmware); setDifficulty(t.difficulty); }
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (workshop) { run(() => createSmartWorkbench(name), (d) => { onDone(); if (d) router.push(`/projects/${d.id}/modules`); }); return; }
    run(() => createElectronicsProject({ name, template, platform, firmware, difficulty, category: tpl?.category ?? "" }), (d) => { onDone(); if (d) router.push(`/electronics/projects/${d.id}`); });
  }
  return (
    <form onSubmit={submit} className="stack">
      <div className="field">
        <label htmlFor="ep-template">Start from</label>
        <select id="ep-template" className="select" value={template} onChange={(e) => pick(e.target.value)}>
          {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          <option value={SMART_WORKBENCH.id}>Smart Workbench (8 modules, imported from the One-Dial guide)</option>
          <option value="blank">Blank electronics project</option>
        </select>
        {workshop ? <span className="hint">Adds {SMART_WORKBENCH.modules.length} modules, {SMART_WORKBENCH.parts.length} components, {SMART_WORKBENCH.phases.length} build phases with {SMART_WORKBENCH.phases.reduce((n, p) => n + p.steps.length, 0)} steps, {SMART_WORKBENCH.pins.length} pin connections, {SMART_WORKBENCH.reviews.length} review items and the servo bench-test firmware. Everything can be edited or removed.</span> : null}
        {tpl ? <span className="hint">Adds {tpl.experiments.length} experiments and {tpl.criteria.length} completion criteria. You can edit or remove any of them.</span> : null}
      </div>
      <div className="field">
        <label htmlFor="ep-name">Name</label>
        <input id="ep-name" className="input" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      {workshop ? null : <><div className="two">
        <div className="field">
          <label htmlFor="ep-platform">Platform</label>
          <select id="ep-platform" className="select" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>{PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select>
        </div>
        <div className="field">
          <label htmlFor="ep-firmware">Firmware</label>
          <select id="ep-firmware" className="select" value={firmware} onChange={(e) => setFirmware(e.target.value as Firmware)}>{FIRMWARES.map((p) => <option key={p} value={p}>{FIRMWARE_LABEL[p]}</option>)}</select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="ep-diff">Difficulty</label>
        <select id="ep-diff" className="select" value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)}>{DIFFICULTIES.map((p) => <option key={p} value={p}>{DIFFICULTY_LABEL[p]}</option>)}</select>
      </div></>}
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Creating…" : "Create project"}</button>
      </div>
    </form>
  );
}

export default function NewElecProject({ label = "New electronics project" }: { label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title="New electronics project"><Form onDone={() => setOpen(false)} /></Modal>
    </>
  );
}
