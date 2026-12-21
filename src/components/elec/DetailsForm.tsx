"use client";

import { useState } from "react";
import { updateElectronicsDetails } from "@/lib/actions/elec-projects";
import { DEV_STATUSES, DEV_STATUS_LABEL, DIFFICULTIES, DIFFICULTY_LABEL, FIRMWARES, FIRMWARE_LABEL, PLATFORMS, PLATFORM_LABEL, type DevStatus, type Difficulty, type Firmware, type Platform } from "@/lib/elec-project";
import { ErrorLine, useRun } from "../project/ui";

export type Details = { platform: Platform; firmware: Firmware; difficulty: Difficulty; dev_status: DevStatus; category: string; microcontroller: string; power_requirements: string; objective: string; enabled_tabs: string[] };

export default function DetailsForm({ projectId, initial }: { projectId: string; initial: Details }) {
  const { pending, error, run } = useRun();
  const [d, setD] = useState<Details>(initial);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof Details>(k: K, v: Details[K]) => { setD({ ...d, [k]: v }); setSaved(false); };
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => updateElectronicsDetails(projectId, d), () => setSaved(true)); }}>
      <div className="two">
        <div className="field"><label htmlFor="d-status">Development status</label>
          <select id="d-status" className="select" value={d.dev_status} onChange={(e) => set("dev_status", e.target.value as DevStatus)}>{DEV_STATUSES.map((s) => <option key={s} value={s}>{DEV_STATUS_LABEL[s]}</option>)}</select></div>
        <div className="field"><label htmlFor="d-diff">Difficulty</label>
          <select id="d-diff" className="select" value={d.difficulty} onChange={(e) => set("difficulty", e.target.value as Difficulty)}>{DIFFICULTIES.map((s) => <option key={s} value={s}>{DIFFICULTY_LABEL[s]}</option>)}</select></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="d-plat">Platform</label>
          <select id="d-plat" className="select" value={d.platform} onChange={(e) => set("platform", e.target.value as Platform)}>{PLATFORMS.map((s) => <option key={s} value={s}>{PLATFORM_LABEL[s]}</option>)}</select></div>
        <div className="field"><label htmlFor="d-fw">Firmware</label>
          <select id="d-fw" className="select" value={d.firmware} onChange={(e) => set("firmware", e.target.value as Firmware)}>{FIRMWARES.map((s) => <option key={s} value={s}>{FIRMWARE_LABEL[s]}</option>)}</select></div>
      </div>
      <div className="two">
        <div className="field"><label htmlFor="d-mcu">Microcontroller / board</label><input id="d-mcu" className="input" maxLength={160} value={d.microcontroller} onChange={(e) => set("microcontroller", e.target.value)} /></div>
        <div className="field"><label htmlFor="d-cat">Category</label><input id="d-cat" className="input" maxLength={80} value={d.category} onChange={(e) => set("category", e.target.value)} /></div>
      </div>
      <div className="field"><label htmlFor="d-pow">Power requirements</label><input id="d-pow" className="input" maxLength={300} value={d.power_requirements} onChange={(e) => set("power_requirements", e.target.value)} /></div>
      <div className="field"><label htmlFor="d-obj">Objective and requirements</label><textarea id="d-obj" className="textarea" rows={8} maxLength={6000} value={d.objective} onChange={(e) => set("objective", e.target.value)} /></div>
      <ErrorLine error={error} />
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save details"}</button>
        {saved && !pending ? <span className="hint" role="status">Saved on the server</span> : null}
      </div>
    </form>
  );
}
