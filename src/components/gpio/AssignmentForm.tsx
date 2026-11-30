"use client";

import { useMemo, useState } from "react";
import { saveAssignment } from "@/app/(app)/electronics/projects/gpio-actions";
import { allPins, chipOf, pinInfo, type BoardDef } from "@/lib/gpio/boards";
import { supports } from "@/lib/gpio/chips";
import { BOOT_LABEL, BOOT_STATES, FN_INFO, FUNCTIONS, type Fn } from "@/lib/gpio/functions";
import { toAssign, type CompOpt, type ExpOpt, type Row } from "@/lib/gpio/rows";
import { validate, type Assign } from "@/lib/gpio/validate";
import { ErrorLine, useRun } from "../project/ui";

export type Preset = { gpio?: number | null; headerPin?: string | null };

// Add or change one connection. The basics come first; wire colour, pull, boot state and the rest are under Advanced settings.
export default function AssignmentForm({ projectId, board, boardId, row, preset, rows, components, experiments, onDone }: {
  projectId: string; board: BoardDef; boardId: string; row?: Row; preset?: Preset; rows: Row[]; components: CompOpt[]; experiments: ExpOpt[]; onDone: () => void;
}) {
  const { pending, error, run } = useRun();
  const chip = chipOf(board);
  const pins = useMemo(() => allPins(board).filter((p) => p.kind === "gpio" && p.gpio !== undefined), [board]);
  const [signal, setSignal] = useState(row?.signal_name ?? "");
  const [comp, setComp] = useState(row?.project_component_id ?? "");
  const [terminal, setTerminal] = useState(row?.terminal ?? "");
  const [gpio, setGpio] = useState<string>(row ? (row.gpio === null ? "" : String(row.gpio)) : preset?.gpio != null ? String(preset.gpio) : "");
  const [fn, setFn] = useState<string>(row?.function ?? "");
  const [exp, setExp] = useState(row?.experiment_id ?? "");
  const [draft, setDraft] = useState(row?.is_draft ?? false);
  const [volt, setVolt] = useState(row?.logic_voltage == null ? "" : String(row.logic_voltage));
  const [pull, setPull] = useState<"none" | "up" | "down">(row?.pull ?? "none");
  const [inverted, setInverted] = useState(row?.inverted ?? false);
  const [activeLow, setActiveLow] = useState(row?.active_low ?? false);
  const [boot, setBoot] = useState<(typeof BOOT_STATES)[number]>(row?.boot_state ?? "unknown");
  const [wire, setWire] = useState(row?.wire_color ?? "");
  const [bus, setBus] = useState(row?.bus ?? "");
  const [pwm, setPwm] = useState(row?.pwm_hz == null ? "" : String(row.pwm_hz));
  const [atten, setAtten] = useState(row?.adc_atten ?? "");
  const [notes, setNotes] = useState(row?.notes ?? "");
  const [acks, setAcks] = useState<Record<string, string>>(row?.acknowledged ?? {});

  const g = gpio === "" ? null : Number(gpio);
  const fnVal = (fn || null) as Fn | null;
  const others = rows.filter((r) => r.id !== row?.id && r.board_id === boardId);
  const compName = components.find((c) => c.id === comp)?.name ?? null;

  // The functions this pin can really do. With no pin chosen yet, every function is listed.
  const options = useMemo(() => {
    if (g === null) return FUNCTIONS;
    const info = pinInfo(board, g);
    return FUNCTIONS.filter((f) => supports(chip, info, f).ok);
  }, [g, board, chip]);
  const fnValid = fnVal === null || options.includes(fnVal);

  const issues = useMemo(() => {
    const cand: Assign = { id: row?.id ?? "new", gpio: g, fn: fnVal, signal, componentName: compName, logicVoltage: volt === "" ? null : Number(volt), pull, bootState: boot, bus: bus || null, status: "assigned", isDraft: draft, acknowledged: acks };
    const list = [...others.map((r) => toAssign(r)), cand];
    return validate(board, list).get(cand.id) ?? [];
  }, [row?.id, g, fnVal, signal, compName, volt, pull, boot, bus, draft, acks, others, board]);
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    run(() => saveAssignment(projectId, row?.id ?? null, {
      boardId, gpio: g, headerPin: g === null ? null : pins.find((p) => p.gpio === g)?.id ?? preset?.headerPin ?? null, projectComponentId: comp || null, terminal, signalName: signal,
      fn: fnVal, logicVoltage: volt === "" ? null : Number(volt), pull, inverted, activeLow, bootState: boot, wireColor: wire, bus, pwmHz: pwm === "" ? null : Number(pwm),
      adcAtten: atten, experimentId: exp || null, isDraft: draft, acks, notes,
    }), onDone);
  }

  return (
    <form onSubmit={submit} className="stack">
      <div className="field">
        <label htmlFor="ga-signal">What is this connection for?</label>
        <input id="ga-signal" className="input" required maxLength={120} value={signal} onChange={(e) => setSignal(e.target.value)} placeholder="For example: Router button" autoFocus />
      </div>
      <div className="two">
        <div className="field">
          <label htmlFor="ga-comp">Component</label>
          <select id="ga-comp" className="select" value={comp} onChange={(e) => setComp(e.target.value)}>
            <option value="">Not decided / not in the list</option>
            {components.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {components.length === 0 ? <span className="hint">Add parts on the Components tab and they will appear here.</span> : null}
        </div>
        <div className="field">
          <label htmlFor="ga-term">Terminal on the part</label>
          <input id="ga-term" className="input" maxLength={80} value={terminal} onChange={(e) => setTerminal(e.target.value)} placeholder="For example: NO, COM, OUT" />
        </div>
      </div>
      <div className="two">
        <div className="field">
          <label htmlFor="ga-pin">Board pin</label>
          <select id="ga-pin" className="select" value={gpio} onChange={(e) => setGpio(e.target.value)}>
            <option value="">No pin yet (planned)</option>
            {pins.map((p) => {
              const info = pinInfo(board, p.gpio as number);
              const used = others.filter((r) => r.gpio === p.gpio).length;
              return <option key={p.id} value={p.gpio} disabled={Boolean(info.reserved) && String(p.gpio) !== gpio}>{p.label} (GPIO{p.gpio}){info.reserved ? " – not usable" : used ? " – in use" : ""}</option>;
            })}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ga-fn">What the pin does</label>
          <select id="ga-fn" className="select" value={fn} onChange={(e) => setFn(e.target.value)}>
            <option value="">{g === null ? "Not decided yet" : "Choose…"}</option>
            {options.map((f) => <option key={f} value={f}>{FN_INFO[f].label}</option>)}
            {fnVal && !fnValid ? <option value={fnVal}>{FN_INFO[fnVal].label} (not possible on this pin)</option> : null}
          </select>
          <span className="hint">Only functions this pin supports on this board are listed.</span>
        </div>
      </div>
      <div className="field">
        <label htmlFor="ga-exp">Experiment it belongs to (optional)</label>
        <select id="ga-exp" className="select" value={exp} onChange={(e) => setExp(e.target.value)}>
          <option value="">None</option>
          {experiments.map((x) => <option key={x.id} value={x.id}>Experiment {String(x.number).padStart(3, "0")} · {x.name}</option>)}
        </select>
      </div>

      <details className="gp-adv">
        <summary>Advanced settings</summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="two">
            <div className="field"><label htmlFor="ga-volt">Signal voltage of the part (V)</label><input id="ga-volt" className="input" inputMode="decimal" value={volt} onChange={(e) => setVolt(e.target.value)} placeholder={`Board is ${chip.logicV} V`} /><span className="hint">Leave empty if you do not know it. The check then says it was skipped.</span></div>
            <div className="field"><label htmlFor="ga-pull">Pull resistor</label>
              <select id="ga-pull" className="select" value={pull} onChange={(e) => setPull(e.target.value as "none" | "up" | "down")}><option value="none">None</option><option value="up">Internal pull-up</option><option value="down">Internal pull-down</option></select></div>
          </div>
          <div className="two">
            <div className="field"><label htmlFor="ga-boot">State while the board boots</label>
              <select id="ga-boot" className="select" value={boot} onChange={(e) => setBoot(e.target.value as (typeof BOOT_STATES)[number])}>{BOOT_STATES.map((b) => <option key={b} value={b}>{BOOT_LABEL[b]}</option>)}</select></div>
            <div className="field"><label htmlFor="ga-wire">Wire colour</label><input id="ga-wire" className="input" maxLength={40} value={wire} onChange={(e) => setWire(e.target.value)} /></div>
          </div>
          <div className="row">
            <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={inverted} onChange={(e) => setInverted(e.target.checked)} />Invert the signal</label>
            <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={activeLow} onChange={(e) => setActiveLow(e.target.checked)} />Active when low</label>
          </div>
          <div className="two">
            <div className="field"><label htmlFor="ga-bus">Bus name (for parts sharing I2C)</label><input id="ga-bus" className="input" maxLength={40} value={bus} onChange={(e) => setBus(e.target.value)} placeholder="For example: main" /></div>
            {fnVal && ["pwm_output", "servo", "motor_pwm"].includes(fnVal) ? <div className="field"><label htmlFor="ga-pwm">PWM frequency (Hz)</label><input id="ga-pwm" className="input" inputMode="numeric" value={pwm} onChange={(e) => setPwm(e.target.value)} /></div> : null}
            {fnVal === "analog_input" ? <div className="field"><label htmlFor="ga-atten">ADC range setting</label><input id="ga-atten" className="input" maxLength={20} value={atten} onChange={(e) => setAtten(e.target.value)} /></div> : null}
          </div>
          <div className="field"><label htmlFor="ga-notes">Notes</label><textarea id="ga-notes" className="textarea" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
      </details>

      {g !== null || fnVal ? (
        <div aria-live="polite">
          {errors.map((i) => <div key={i.code + i.message} className="gp-issue" data-sev="error"><b>Must fix:</b> {i.message}</div>)}
          {warnings.map((i) => (
            <div key={i.code + i.message} className="gp-issue" data-sev="warning">
              <b>Check:</b> {i.message}
              <div className="gp-ack">
                <input className="input" aria-label={`Why this is acceptable: ${i.code}`} placeholder="Why is this fine? (optional, saved with the pin)" maxLength={300} value={acks[i.code] ?? ""} onChange={(e) => setAcks({ ...acks, [i.code]: e.target.value })} />
              </div>
            </div>
          ))}
          {errors.length === 0 && warnings.length === 0 ? <div className="gp-issue" data-sev="ok">No problems found. This is a check of the pin, not proof the circuit is safe.</div> : null}
        </div>
      ) : null}

      <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />Save as a draft (allowed even with problems above)</label>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={pending || !signal.trim() || (g !== null && !fnVal)}>{pending ? "Saving…" : row ? "Save changes" : "Save connection"}</button>
      </div>
    </form>
  );
}
