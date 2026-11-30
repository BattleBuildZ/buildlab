"use client";

import { useId, useMemo, useState } from "react";
import { saveAssignment } from "@/app/(app)/electronics/projects/gpio-actions";
import { allPins, chipOf, type BoardDef } from "@/lib/gpio/boards";
import { esphomeSupported, paramVisible, suggestTemplate, TEMPLATE_BY_ID, TEMPLATES, wiringSteps, type Param, type Vals } from "@/lib/gpio/parts";
import { planPins, type ConnPlan } from "@/lib/gpio/recommend";
import { toAssign, type BoardRow, type CompOpt, type Row } from "@/lib/gpio/rows";
import { ErrorLine } from "../project/ui";
import WiringDiagram from "./WiringDiagram";

const STEPS = ["Choose a part", "About your part", "Pick pins", "Wire it", "Firmware and test"];

// A guided path from "I have this part" to wired, flashed and tested. Everything shown comes from the part's template and the
// board's verified pin rules; where a fact is missing the wizard stops and asks.
export default function GuidedSetup({ projectId, def, board, rows, components, row, onDone }: {
  projectId: string; def: BoardDef; board: BoardRow; rows: Row[]; components: CompOpt[]; row?: Row; onDone: () => void;
}) {
  const chipV = chipOf(def).logicV;
  const start = row ? suggestTemplate(row.function, row.signal_name) : null;
  const [tplId, setTplId] = useState<string | null>(start);
  const [step, setStep] = useState(start ? 1 : 0);
  const [vals, setVals] = useState<Vals>({});
  const [name, setName] = useState(row?.signal_name ?? (start ? TEMPLATE_BY_ID.get(start)!.name : ""));
  const [comp, setComp] = useState(row?.project_component_id ?? "");
  const [over, setOver] = useState<Record<string, number | undefined>>({});
  const [confirmed, setConfirmed] = useState<Record<number, boolean>>({});
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string[] | null>(null);

  // What is already on the board when the guide opens. Frozen, so the pins this guide saves do not count against themselves.
  const [existing] = useState(() => rows.filter((r) => r.board_id === board.id && r.gpio !== null && r.id !== row?.id).map((r) => toAssign(r, components.find((c) => c.id === r.project_component_id)?.name)));

  const tpl = tplId ? TEMPLATE_BY_ID.get(tplId) ?? null : null;
  const need = tpl ? tpl.needs(vals, chipV) : null;
  const ready = Boolean(tpl && need?.ok && name.trim());
  const conns = useMemo(() => (tpl && need?.ok ? tpl.conns(vals, chipV) : []), [tpl, need?.ok, vals, chipV]);
  const plans: ConnPlan[] = useMemo(() => (tpl && conns.length ? planPins(def, existing, conns, name.trim() || tpl.name, over) : []), [def, existing, conns, name, over, tpl]);
  const pins: Record<string, number | undefined> = {};
  for (const p of plans) pins[p.conn.key] = p.chosen ?? undefined;
  const ctx = { vals, def, pins, name: name.trim() || tpl?.name || "part" };
  const wires = tpl && plans.length ? tpl.wires(ctx) : [];
  const steps = tpl ? wiringSteps(wires, tpl.after) : [];
  const yaml = tpl && plans.length ? tpl.yaml(ctx) : "";
  const warnings = tpl && need?.ok ? tpl.warnings(vals, chipV) : [];
  const pinsOk = plans.length > 0 && plans.every((p) => p.chosen !== null);
  const confirmsOk = tpl ? tpl.confirm.every((_, i) => confirmed[i]) : false;
  const presetIdx = row ? Math.max(0, conns.findIndex((c) => c.fn === row.function)) : -1;

  function choose(id: string) {
    setTplId(id); setVals({}); setOver({}); setConfirmed({}); setTicked({}); setError(null);
    if (!row) setName(TEMPLATE_BY_ID.get(id)!.name);
    setStep(1);
  }
  const setVal = (k: string, v: string) => { setVals((o) => ({ ...o, [k]: v })); setOver({}); setConfirmed({}); };

  async function copy() {
    try { await navigator.clipboard.writeText(yaml); setCopied(true); } catch { setCopied(false); setError("Copy did not work here. Select the text and copy it by hand."); }
  }

  async function save() {
    if (!tpl) return;
    setSaving(true); setError(null);
    const made: string[] = [];
    for (let i = 0; i < plans.length; i++) {
      const p = plans[i];
      const gpio = p.chosen as number;
      const pin = allPins(def).find((x) => x.gpio === gpio);
      const base = name.trim();
      const sig = i === presetIdx && row ? row.signal_name : plans.length === 1 ? base : tpl.signalName ? tpl.signalName(base, p.conn, i) : `${base} ${p.conn.label}`;
      const res = await saveAssignment(projectId, i === presetIdx && row ? row.id : null, {
        boardId: board.id, gpio, headerPin: pin?.id ?? null, projectComponentId: comp || null, terminal: p.conn.terminal, signalName: sig, fn: p.conn.fn,
        logicVoltage: p.conn.volt, pull: p.conn.pull, inverted: p.conn.inverted ?? false, activeLow: false, bootState: p.conn.boot, wireColor: p.conn.wire,
        bus: p.conn.bus ?? "", experimentId: i === presetIdx && row ? row.experiment_id : null, isDraft: false, acks: {},
        notes: i === presetIdx && row?.notes ? row.notes : `Set up with the guided setup (${tpl.name}).`,
      });
      if (!res.ok) { setError(`${sig}: ${res.error}${made.length ? ` Already saved: ${made.join(", ")}.` : ""}`); setSaving(false); return; }
      made.push(sig);
    }
    setSaved(made); setSaving(false);
  }

  const next = () => { setError(null); setStep((s) => Math.min(4, s + 1)); };
  const back = () => { setError(null); setStep((s) => Math.max(0, s - 1)); };
  const canNext = step === 0 ? false : step === 1 ? ready : step === 2 ? pinsOk : step === 3 ? confirmsOk : false;

  return (
    <div className="stack">
      <ol className="gw-steps" aria-label="Progress">
        {STEPS.map((s, i) => <li key={s} data-n={i + 1} data-done={i < step} aria-current={i === step ? "step" : undefined}>{s}</li>)}
      </ol>
      {!def.verified ? <div className="notice" role="note">This board&apos;s pin layout is not verified. Compare every pin label below with the printing on your board before you wire anything.</div> : null}

      {step === 0 ? (
        <div>
          <p>Pick the part you want to connect. I will work out the pins, the wiring, the ESPHome config and how to test it. You do not need to know the pinout.</p>
          {["Inputs", "Outputs", "Sensors", "Motors"].map((g) => (
            <div key={g}>
              <h3 className="gw-group">{g}</h3>
              <div className="gw-cards">
                {TEMPLATES.filter((t) => t.group === g).map((t) => <button key={t.id} type="button" className="gw-card" aria-pressed={tplId === t.id} onClick={() => choose(t.id)}><b>{t.name}</b><span>{t.blurb}</span></button>)}
              </div>
            </div>
          ))}
          <p className="hint" style={{ marginTop: 12 }}>Not on the list? Use <b>Add a connection</b> and set it up by hand.</p>
        </div>
      ) : null}

      {step === 1 && tpl ? (
        <div className="stack">
          <h3 style={{ margin: 0 }}>{tpl.name}</h3>
          <p className="hint" style={{ margin: 0 }}>{tpl.blurb} I only ask for what I need to get this right.</p>
          <div className="field">
            <label htmlFor="gw-name">What do you call it?</label>
            <input id="gw-name" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            <small className="hint">Used for the connection name and in the ESPHome config, for example Router button.</small>
          </div>
          {components.length ? (
            <div className="field">
              <label htmlFor="gw-comp">Which project component is it? (optional)</label>
              <select id="gw-comp" className="select" value={comp} onChange={(e) => setComp(e.target.value)}><option value="">Not linked</option>{components.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </div>
          ) : null}
          {tpl.params.filter((p) => paramVisible(p, vals)).map((p) => <ParamField key={p.key} p={p} value={vals[p.key] ?? ""} onChange={(v) => setVal(p.key, v)} />)}
          {need && !need.ok ? <div className="gw-ask" role="status"><b>{need.title}</b>{need.body}</div> : null}
          {!name.trim() ? <p className="hint">Give it a name to continue.</p> : null}
        </div>
      ) : null}

      {step === 2 && tpl ? (
        <div className="stack">
          <p style={{ margin: 0 }}>I checked every pin on your board against its real limits and what is already connected. Here is what I recommend, and why.</p>
          {plans.map((p) => <PinChoice key={p.conn.key} plan={p} def={def} value={over[p.conn.key]} onPick={(g) => setOver((o) => ({ ...o, [p.conn.key]: g }))} />)}
          <details className="gp-adv">
            <summary>Advanced: what gets saved</summary>
            <ul>{plans.map((p) => <li key={p.conn.key}><b>{p.conn.label}</b>: function {p.conn.fn.replace(/_/g, " ")}, pull {p.conn.pull}, boot state {p.conn.boot}, {p.conn.volt} V{p.conn.inverted ? ", inverted" : ""}{p.conn.bus ? `, ${p.conn.bus}` : ""}.</li>)}</ul>
          </details>
        </div>
      ) : null}

      {step === 3 && tpl ? (
        <div className="stack">
          <WiringDiagram boardName={board.name} partName={ctx.name} wires={wires} />
          {warnings.map((w) => <div key={w} className="gp-issue" data-sev="warning"><b>Important:</b> {w}</div>)}
          {(tpl.derived?.(vals, chipV) ?? []).map((d) => <div key={d.label} className="hint"><b>{d.label}:</b> {d.value}</div>)}
          <h3 style={{ margin: "6px 0 0", fontSize: 16 }}>Do it in this order</h3>
          <ul className="checklist">
            {steps.map((s, i) => (
              <li key={i} className="check-row" data-done={Boolean(ticked[`w${i}`])}>
                <label className="check-main"><input type="checkbox" checked={Boolean(ticked[`w${i}`])} onChange={(e) => setTicked((t) => ({ ...t, [`w${i}`]: e.target.checked }))} /><span><b>{i + 1}.</b> {s}</span></label>
              </li>
            ))}
          </ul>
          <p className="hint" style={{ margin: 0 }}>These ticks are only for this screen. Record progress with Mark wired in the connections table.</p>
          {tpl.confirm.length ? (
            <div className="gw-ask">
              <b>Before you go on, confirm:</b>
              {tpl.confirm.map((c, i) => <label key={c} className="gw-alt"><input type="checkbox" checked={Boolean(confirmed[i])} onChange={(e) => setConfirmed((o) => ({ ...o, [i]: e.target.checked }))} /><span>{c}</span></label>)}
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 4 && tpl ? (
        <div className="stack">
          <h3 style={{ margin: 0, fontSize: 16 }}>ESPHome config</h3>
          {esphomeSupported(def) ? (
            <>
              <p className="hint" style={{ margin: 0 }}>Paste this into your ESPHome file (ESPHome Builder creates the base file with your Wi-Fi details). If your file already has a section with the same heading, such as <code>switch:</code>, add the items under it instead of repeating the heading.{board.esphome_board ? "" : " Set your ESPHome board name in the board settings so you can find it later."}</p>
              <div className="gw-code">
                <pre tabIndex={0} aria-label="ESPHome YAML">{yaml}</pre>
                <div className="row" style={{ marginTop: 6 }}><button type="button" className="btn btn-sm" onClick={copy}>{copied ? "Copied" : "Copy the config"}</button></div>
              </div>
              <details className="gp-adv"><summary>Where this syntax comes from</summary><ul>{tpl.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.note}</a></li>)}</ul></details>
            </>
          ) : <div className="notice">ESPHome does not run on this board, so I cannot generate a config for it. The pins and wiring above still apply.</div>}
          <h3 style={{ margin: "6px 0 0", fontSize: 16 }}>Test it</h3>
          <ul className="checklist">
            {tpl.test(ctx).map((s, i) => (
              <li key={i} className="check-row" data-done={Boolean(ticked[`t${i}`])}>
                <label className="check-main"><input type="checkbox" checked={Boolean(ticked[`t${i}`])} onChange={(e) => setTicked((t) => ({ ...t, [`t${i}`]: e.target.checked }))} /><span>{s}</span></label>
              </li>
            ))}
          </ul>
          <p className="hint" style={{ margin: 0 }}>When it works, press Record test on the connection to keep the result.</p>
          {saved ? <div className="gw-done" role="status"><b>Saved.</b> {saved.join(", ")}. They are in the connections table as Assigned. Press Mark wired once the wires are on, then Ready to test.</div> : null}
        </div>
      ) : null}

      <ErrorLine error={error} />
      <div className="gw-foot">
        <div className="row">
          {step > 0 && !saved ? <button type="button" className="btn" onClick={back}>Back</button> : null}
          <button type="button" className="btn btn-ghost" onClick={onDone}>{saved ? "Close" : "Cancel"}</button>
        </div>
        <div className="row">
          {step >= 1 && step <= 3 ? <button type="button" className="btn btn-primary" disabled={!canNext} onClick={next}>{step === 3 ? "Next: config and test" : "Next"}</button> : null}
          {step === 4 && !saved ? <button type="button" className="btn btn-primary" disabled={saving || !pinsOk} onClick={save}>{saving ? "Saving…" : "Save these connections"}</button> : null}
        </div>
      </div>
    </div>
  );
}

function ParamField({ p, value, onChange }: { p: Param; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field"><label htmlFor={id}>{p.label}{p.unit ? ` (${p.unit})` : ""}</label>
      {p.kind === "choice" ? (
        <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{p.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      ) : (
        <input id={id} className="input" value={value} type={p.kind === "number" ? "number" : "text"} inputMode={p.kind === "number" ? "decimal" : undefined} min={p.min} max={p.max} step={p.step} placeholder={p.placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
      <small className="hint">{p.help}</small>
    </div>
  );
}

function PinChoice({ plan, def, value, onPick }: { plan: ConnPlan; def: BoardDef; value: number | undefined; onPick: (g: number | undefined) => void }) {
  const { conn, picks, ruledOut } = plan;
  const chosen = picks.find((p) => p.gpio === plan.chosen);
  const top = picks[0];
  const alts = picks.filter((p) => p.gpio !== plan.chosen).slice(0, 4);
  const rest = picks.filter((p) => p.gpio !== plan.chosen).slice(4);
  const label = (g: number) => allPins(def).find((p) => p.gpio === g)?.label ?? `GPIO${g}`;
  if (!chosen) {
    return <div className="gw-pin"><h4>{conn.label}</h4><div className="gp-issue" data-sev="error">No free pin on this board can do this. {conn.why} Free up a pin or choose a different board.</div></div>;
  }
  return (
    <div className="gw-pin">
      <h4>{conn.label[0].toUpperCase() + conn.label.slice(1)}</h4>
      <p className="hint" style={{ margin: "0 0 6px" }}>{conn.why}</p>
      <div className="gw-rec">
        <b>{value !== undefined && value !== top?.gpio ? "Your choice" : "Recommended"}: {label(chosen.gpio)} (GPIO{chosen.gpio})</b>
        <ul>{chosen.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        {chosen.cautions.map((c) => <div key={c} className="gp-issue" data-sev="warning"><b>Be careful:</b> {c}</div>)}
      </div>
      {value !== undefined && value !== top?.gpio ? <button type="button" className="btn btn-sm" onClick={() => onPick(undefined)}>Use the recommendation instead</button> : null}
      {alts.length || rest.length ? (
        <details className="gp-adv" style={{ marginTop: 8 }}>
          <summary>Other pins that work ({picks.length - 1})</summary>
          {alts.map((a) => (
            <label key={a.gpio} className="gw-alt"><input type="radio" name={`alt-${conn.key}`} onChange={() => onPick(a.gpio)} />
              <span><b>{label(a.gpio)} (GPIO{a.gpio})</b>{a.cautions.length ? <small className="gw-caution">{a.cautions.join(" ")}</small> : <small>No restrictions.</small>}</span>
            </label>
          ))}
          {rest.length ? (
            <div className="field" style={{ marginTop: 8 }}><label htmlFor={`more-${conn.key}`}>More pins</label>
              <select id={`more-${conn.key}`} className="select" value="" onChange={(e) => e.target.value && onPick(Number(e.target.value))}><option value="">Choose another pin…</option>{rest.map((a) => <option key={a.gpio} value={a.gpio}>{label(a.gpio)} (GPIO{a.gpio}){a.cautions.length ? " – has a restriction" : ""}</option>)}</select>
            </div>
          ) : null}
        </details>
      ) : null}
      {ruledOut.length ? (
        <details className="gp-adv" style={{ marginTop: 8 }}>
          <summary>Pins I ruled out and why ({ruledOut.length})</summary>
          <ul>{ruledOut.map((r) => <li key={r.gpio}><b>{label(r.gpio)} (GPIO{r.gpio})</b>: {r.why}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}
