"use client";

import { useState } from "react";
import { updateElectronicsDetails } from "@/app/(app)/electronics/projects/actions";
import { DEV_STATUSES, DEV_STATUS_LABEL, DIFFICULTIES, DIFFICULTY_LABEL, FIRMWARES, FIRMWARE_LABEL, PLATFORMS, PLATFORM_LABEL, TABS, TAB_LABEL, type DevStatus, type Difficulty, type Firmware, type Platform, type Tab } from "@/lib/elec-project";
import { ErrorLine, useRun } from "../project/ui";

export type Details = { platform: Platform; firmware: Firmware; difficulty: Difficulty; dev_status: DevStatus; category: string; microcontroller: string; power_requirements: string; objective: string; enabled_tabs: Tab[] };

// hideTabs: the 2.0 Overview has its own workspace switches, so the classic tab list is left out there and kept as it was.
export default function DetailsForm({ projectId, initial, hideTabs = false }: { projectId: string; initial: Details; hideTabs?: boolean }) {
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
      {hideTabs ? null : <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">Tabs to show</legend>
        <div className="row">
          {TABS.map((t) => (
            <label key={t} className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={d.enabled_tabs.includes(t)} onChange={(e) => set("enabled_tabs", e.target.checked ? [...d.enabled_tabs, t] : d.enabled_tabs.filter((x) => x !== t))} />
              {TAB_LABEL[t]}
            </label>
          ))}
        </div>
      </fieldset>}
      <ErrorLine error={error} />
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save details"}</button>
        {saved && !pending ? <span className="hint" role="status">Saved on the server</span> : null}
      </div>
    </form>
  );
}
