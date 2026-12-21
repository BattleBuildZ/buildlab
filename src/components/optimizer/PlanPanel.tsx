"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { saveRun, saveSettings } from "@/app/(app)/projects/[id]/optimizer/actions";
import { parseInch } from "@/lib/dimensions";
import { compatible, optimize } from "@/lib/optimizer/linear";
import { OBJECTIVE_LABEL, OFFERED_OBJECTIVES, MM_PER_IN, type Objective, type PartIn, type Plan, type Settings, type StockIn } from "@/lib/optimizer/types";
import { both } from "@/lib/optimizer/units";
import { validatePlan } from "@/lib/optimizer/validate";
import { ErrorLine, useRun } from "../project/ui";
import { money } from "./fmt";
import PlanView from "./PlanView";

type Pair = { mm: string; inch: string };
const toPair = (mm: number): Pair => ({ mm: String(parseFloat(mm.toFixed(3))), inch: String(parseFloat((mm / MM_PER_IN).toFixed(4))) });

function PairField({ id, label, hint, value, onChange }: { id: string; label: string; hint: string; value: Pair; onChange: (p: Pair) => void }) {
  return (
    <div className="field">
      <label htmlFor={`${id}-mm`}>{label}</label>
      <div className="ob-pair">
        <input id={`${id}-mm`} className="input" inputMode="decimal" aria-label={`${label} in mm`} placeholder="mm" value={value.mm}
          onChange={(e) => {
            const n = Number(e.target.value);
            onChange({ mm: e.target.value, inch: e.target.value.trim() !== "" && Number.isFinite(n) ? String(parseFloat((n / MM_PER_IN).toFixed(4))) : "" });
          }} />
        <input id={`${id}-in`} className="input" inputMode="decimal" aria-label={`${label} in inches`} placeholder="in" value={value.inch}
          onChange={(e) => {
            const p = parseInch(e.target.value);
            onChange({ inch: e.target.value, mm: p.ok && p.value !== null ? String(parseFloat((p.value * MM_PER_IN).toFixed(3))) : "" });
          }} />
      </div>
      <span className="hint">{hint}</span>
    </div>
  );
}

function readSettings(objective: Objective, kerf: Pair, trim: Pair, off: Pair, preferOwned: boolean): Settings | string {
  const num = (p: Pair, label: string, max: number, required: boolean) => {
    if (p.mm.trim() === "") return required ? `${label}: enter a number (0 if none).` : 0;
    const n = Number(p.mm);
    if (!Number.isFinite(n) || n < 0 || n > max) return `${label} must be a number from 0 to ${max} mm.`;
    return n;
  };
  const k = num(kerf, "Saw kerf", 50, true);
  const t = num(trim, "End trim", 500, false);
  const o = num(off, "Minimum offcut", 100000, false);
  for (const x of [k, t, o]) if (typeof x === "string") return x;
  return { objective, kerfMm: k as number, endTrimMm: t as number, minOffcutMm: o as number, preferOwned };
}
const same = (a: Settings, b: Settings) => a.objective === b.objective && a.kerfMm === b.kerfMm && a.endTrimMm === b.endTrimMm && a.minOffcutMm === b.minOffcutMm && a.preferOwned === b.preferOwned;

export default function PlanPanel({ projectId, cutListHref, parts, stock, settings, hasApproved, onSaved }: { projectId: string; cutListHref: string; parts: PartIn[]; stock: StockIn[]; settings: Settings; hasApproved: boolean; onSaved: () => void }) {
  const [objective, setObjective] = useState<Objective>(settings.objective);
  const [kerf, setKerf] = useState(toPair(settings.kerfMm));
  const [trim, setTrim] = useState(toPair(settings.endTrimMm));
  const [off, setOff] = useState(toPair(settings.minOffcutMm));
  const [preferOwned, setPreferOwned] = useState(settings.preferOwned);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [ranWith, setRanWith] = useState<Settings | null>(null);
  const [sel, setSel] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [savedName, setSavedName] = useState<string | null>(null);
  const save = useRun();

  const current = readSettings(objective, kerf, trim, off, preferOwned);
  const active = useMemo(() => stock.filter((s) => s.active), [stock]);

  const check = useMemo(() => parts.filter((p) => p.qty > 0).map((p) => {
    if (p.lengthMm === null || p.lengthMm <= 0) return { p, ok: false, why: "Needs a size: enter a length in the cut list." };
    if (p.material === "") return { p, ok: false, why: "Needs a material: enter it in the cut list." };
    if (!active.some((s) => compatible(p, s))) return { p, ok: false, why: `No stock for “${p.material}”${stock.some((s) => s.material.trim().toLowerCase() === p.material.trim().toLowerCase()) ? " that matches its size" : ""}. Add it under Stock.` };
    return { p, ok: true, why: "" };
  }), [parts, active, stock]);
  const ready = check.filter((c) => c.ok).length;

  async function run() {
    setMsg(null); setSavedName(null); save.setError(null);
    if (typeof current === "string") { setMsg(current); return; }
    if (!active.length) { setMsg("Add some stock first. The optimizer needs boards to cut from."); return; }
    setBusy(true);
    try {
      if (!same(current, settings)) {
        const r = await saveSettings(projectId, { objective: current.objective, kerf_mm: current.kerfMm, end_trim_mm: current.endTrimMm, min_offcut_mm: current.minOffcutMm, prefer_owned: current.preferOwned });
        if (!r.ok) { setMsg(r.error); return; }
      }
      const problem = { parts, stock: active, settings: current };
      const res = optimize(problem);
      if (res.tooLarge) { setMsg(`That is ${res.unitCount.toLocaleString()} pieces. Plans are limited to 5,000 pieces at a time.`); return; }
      const good = res.plans.filter((p) => validatePlan(problem, p).length === 0);
      if (!good.length) { setMsg(res.plans.length ? "The plan failed its own checks, so it is not shown. Nothing was saved." : "No parts could be placed. See the parts list above for why."); setPlans(null); return; }
      setPlans(good); setRanWith(current); setSel(0);
      setName(`${OBJECTIVE_LABEL[good[0]!.objective]} · ${new Date().toLocaleDateString()}`);
    } finally { setBusy(false); }
  }

  const plan = plans?.[sel] ?? null;
  const stale = Boolean(plans && ranWith && typeof current !== "string" && !same(current, ranWith));

  return (
    <div className="stack">
      <section className="ob-card" aria-labelledby="ob-set">
        <h2 id="ob-set">Settings</h2>
        <div className="field">
          <label htmlFor="ob-obj">What matters most</label>
          <select id="ob-obj" className="select" value={objective} onChange={(e) => setObjective(e.target.value as Objective)}>
            {OFFERED_OBJECTIVES.map((o) => <option key={o} value={o}>{OBJECTIVE_LABEL[o]}</option>)}
          </select>
          <span className="hint">Every run also shows the best plan for the other goals, so you can compare.</span>
        </div>
        <PairField id="ob-kerf" label="Saw kerf (blade width)" hint="Taken off every cut. 3.175 mm (0.125 in) is a typical table-saw blade. Measure yours." value={kerf} onChange={setKerf} />
        <PairField id="ob-trim" label="End trim (each end of every board)" hint="Removed from both ends before any part is laid out. 0 if your boards are square." value={trim} onChange={setTrim} />
        <PairField id="ob-off" label="Smallest offcut worth keeping" hint="Leftovers at least this long count as reusable offcuts. Shorter ones count as waste. 0 skips the split." value={off} onChange={setOff} />
        <label className="check-main">
          <input type="checkbox" checked={preferOwned} onChange={(e) => setPreferOwned(e.target.checked)} />
          <span><b>Use stock I already own first</b><span className="hint block">Owned boards cost no cash, so they are filled before anything is bought.</span></span>
        </label>
      </section>

      <section className="ob-card" aria-labelledby="ob-parts">
        <div className="row between">
          <h2 id="ob-parts">Parts from your cut list</h2>
          <span className="hint" aria-live="polite">{ready} of {check.length} ready to plan</span>
        </div>
        {check.length === 0 ? (
          <p className="empty-inline">The cut list has no parts yet. <Link href={cutListHref}>Add parts to the cut list</Link>, then come back.</p>
        ) : (
          <ul className="checklist">
            {check.map(({ p, ok, why }) => (
              <li key={p.id} className="check-row">
                <span className="check-main">
                  <span aria-hidden="true">{ok ? "☑" : "☐"}</span>
                  <span>
                    <b>{p.name}</b> × {p.qty}
                    <span className="hint block">
                      {p.material || "no material"}{p.lengthMm !== null ? ` · ${both(p.lengthMm)}` : ""}
                      {!ok && <> · <span className="warn-text">{why}</span></>}
                      {p.notes.filter((n) => !n.startsWith("No length")).map((n, i) => <span key={i}> · <span className="warn-text">{n}</span></span>)}
                    </span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">Parts only match stock when the Material text is the same. Sizes stay as you typed them in the cut list; the optimizer converts inside its own calculation only.</p>
      </section>

      <div className="row">
        <button type="button" className="btn btn-primary" onClick={run} disabled={busy || check.length === 0}>{busy ? "Working…" : plans ? "Run again" : "Run optimizer"}</button>
        {hasApproved && <span className="hint">An approved plan exists. Running again does not change it until you approve a new one.</span>}
      </div>
      <ErrorLine error={msg} />

      {plans && plan && (
        <section className="stack" aria-labelledby="ob-res">
          <h2 id="ob-res">Plans</h2>
          {stale && <div className="error" role="alert">The settings changed after this was run. Run again before saving.</div>}
          <div className="ob-opts" role="group" aria-label="Plan options">
            {plans.map((p, i) => (
              <button key={i} type="button" className="ob-opt" aria-pressed={i === sel} onClick={() => setSel(i)}>
                <b>{p.wins.map((w) => OBJECTIVE_LABEL[w]).join(" · ")}</b>
                <small>{p.metrics.boards} boards · {money(p.metrics.cash)}{p.metrics.provisional ? "+" : ""} · {Math.round(p.metrics.utilization * 100)}% used</small>
              </button>
            ))}
          </div>
          <PlanView plan={plan} />
          <div className="ob-card no-print">
            <h3>Save this plan</h3>
            <div className="field">
              <label htmlFor="ob-name">Name</label>
              <input id="ob-name" className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <ErrorLine error={save.error} />
            <div className="row">
              <button type="button" className="btn btn-primary" disabled={save.pending || stale || !name.trim()}
                onClick={() => save.run(() => saveRun(projectId, { name, plan }), () => { setSavedName(name); onSaved(); })}>
                {save.pending ? "Saving…" : "Save plan"}
              </button>
              {savedName && <span className="hint" role="status">Saved “{savedName}”. Approve it under Saved plans to make it the one you build from.</span>}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
