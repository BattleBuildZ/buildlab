"use client";

import "./gpio.css";
import { useMemo, useState } from "react";
import { addVacuumRequirements, deleteAssignment, setAssignmentStatus } from "@/app/(app)/electronics/projects/gpio-actions";
import { allPins, chipOf, pinInfo, resolveBoard, type Header, type HeaderPin } from "@/lib/gpio/boards";
import { FN_INFO, STATUS_BADGE, STATUS_LABEL } from "@/lib/gpio/functions";
import { toAssign, type BoardRow, type CompOpt, type ExpOpt, type Row, type TestRow } from "@/lib/gpio/rows";
import { pinState, summarize, validate, type Issue } from "@/lib/gpio/validate";
import { VACUUM_REQUIREMENTS } from "@/lib/gpio/vacuum";
import Modal from "../Modal";
import { ConfirmDelete, ErrorLine, useRun } from "../project/ui";
import AssignmentForm, { type Preset } from "./AssignmentForm";
import GuidedSetup from "./GuidedSetup";
import BoardSvg from "./BoardSvg";
import { AddBoard, BoardSettings } from "./BoardForms";
import TestForm from "./TestForm";

type Props = { projectId: string; boards: BoardRow[]; configName: string | null; rows: Row[]; tests: TestRow[]; components: CompOpt[]; experiments: ExpOpt[]; inventory: CompOpt[]; isVacuum: boolean };

export default function GpioTab(p: Props) {
  const [boardId, setBoardId] = useState<string | null>(null);
  const current = p.boards.find((b) => b.id === boardId) ?? p.boards[0];
  if (!current) {
    return (
      <div className="empty">
        <h2>Pick the board you are using</h2>
        <p>Choose your microcontroller board first. The GPIO tab then shows its real pins, which ones are safe to use, and what each can do.</p>
        <AddBoard projectId={p.projectId} inventory={p.inventory} label="Add a board" onAdded={setBoardId} />
      </div>
    );
  }
  return (
    <Workspace key={current.id} {...p} board={current} onPick={setBoardId} />
  );
}

function Workspace({ projectId, boards, board, configName, rows, tests, components, experiments, inventory, isVacuum, onPick }: Props & { board: BoardRow; onPick: (id: string) => void }) {
  const def = useMemo(() => resolveBoard(board.board_key, board.custom_definition), [board]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ row?: Row; preset?: Preset } | null>(null);
  const [guide, setGuide] = useState<{ row?: Row } | null>(null);
  const [testing, setTesting] = useState<Row | null>(null);
  const [fStatus, setFStatus] = useState("");
  const [fComp, setFComp] = useState("");
  const [fExp, setFExp] = useState("");
  const act = useRun();
  const seed = useRun();

  const mine = useMemo(() => rows.filter((r) => r.board_id === board.id), [rows, board.id]);
  const compName = (id: string | null) => components.find((c) => c.id === id)?.name ?? null;
  const assigns = useMemo(() => mine.map((r) => toAssign(r, compName(r.project_component_id))), [mine, components]); // eslint-disable-line react-hooks/exhaustive-deps
  const issues = useMemo<Map<string, Issue[]>>(() => (def ? validate(def, assigns) : new Map()), [def, assigns]);
  if (!def) return <div className="error" role="alert">This board&apos;s definition could not be loaded. Remove it and add it again.</div>;

  const chip = chipOf(def);
  const sum = summarize(def, assigns, issues);
  const pins = allPins(def);
  const selected = pins.find((x) => x.id === selectedId) ?? null;
  const onSelect = (pin: HeaderPin) => setSelectedId(pin.id);
  const shown = mine.filter((r) => (!fStatus || r.status === fStatus) && (!fComp || r.project_component_id === fComp) && (!fExp || r.experiment_id === fExp));
  const pinName = (g: number | null) => (g === null ? null : pins.find((x) => x.gpio === g)?.label ?? `GPIO${g}`);
  const missingVacuum = isVacuum && VACUUM_REQUIREMENTS.some((r) => !mine.some((m) => m.signal_name === r.signal));
  const issuesOf = (id: string) => issues.get(id) ?? [];

  return (
    <div className="stack">
      <div className="row between">
        <div className="row">
          {boards.length > 1 ? (
            <select className="select" style={{ width: "auto" }} aria-label="Board" value={board.id} onChange={(e) => onPick(e.target.value)}>
              {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          ) : <b>{board.name}</b>}
          <span className={`badge ${def.verified ? "badge-ok" : "badge-warn"}`}>{def.verified ? "Layout from manufacturer" : "Layout not verified"}</span>
        </div>
        <div className="row">
          <BoardSettings projectId={projectId} board={board} connectionCount={mine.length} onRemoved={() => onPick("")} />
          <AddBoard projectId={projectId} inventory={inventory} label="Add another board" onAdded={onPick} />
        </div>
      </div>

      <div className="gp-tiles" aria-label="Summary">
        <div className="gp-tile"><b>{chip.logicV} V</b><span>Board logic voltage</span></div>
        <div className="gp-tile"><b style={{ fontSize: 15 }}>{configName ?? "Prototype V1"}</b><span>Configuration</span></div>
        <div className="gp-tile"><b>{sum.assigned}</b><span>Pins assigned</span></div>
        <div className="gp-tile"><b>{sum.available}</b><span>Pins still free</span></div>
        <div className="gp-tile"><b>{sum.tested}</b><span>Tested</span></div>
        <div className="gp-tile" data-alert={sum.conflicts > 0}><b>{sum.conflicts}</b><span>Conflicts</span></div>
        <div className="gp-tile"><b>{sum.planned}</b><span>Needing a pin</span></div>
      </div>

      <div className={def.verified ? "hint" : "notice"} role="note">
        {def.verified ? "" : "Check this board before you wire it. "}{def.verifyNote}
        {board.reference_url ? <> <a href={board.reference_url} target="_blank" rel="noreferrer">Your pinout link</a>.</> : null}
        {board.esphome_board ? <> ESPHome board: <b>{board.esphome_board}</b>.</> : null}
      </div>

      <div className="gp-layout">
        <div>
          <div className="gp-board">
            <BoardSvg board={def} stateOf={(g) => pinState(def, g, assigns, issues)} selectedId={selectedId} onSelect={onSelect} />
          </div>
          <div className="gp-legend" aria-label="Legend">
            <span><i />Free</span><span><i data-s="assigned" />Assigned</span><span><i data-s="conflict" />Conflict (!)</span><span><i data-s="reserved" />Not usable (–)</span>
            <span><i data-s="restricted" />Restricted, read the note</span><span><i data-s="selected" />Selected</span><span><b style={{ color: "var(--accent)" }}>IN</b> Input only</span><span>✓ Tested</span>
          </div>
          <p className="hint" style={{ margin: "6px 2px" }}>Schematic, not to scale. Tap a pin to see what it can do.</p>
        </div>

        <div className="gp-panel" aria-live="polite">
          {!selected ? (
            <>
              <h3>Choose a pin</h3>
              <p className="hint">Tap any pin on the board. You will see what it can do, anything to watch out for, and what is connected to it. Nothing changes until you press Assign.</p>
            </>
          ) : (
            <PinPanel
              def={def} pin={selected} header={selected.header} rows={mine} assigns={assigns} issues={issues} components={components} tests={tests}
              onAssign={() => setEdit({ preset: { gpio: selected.gpio ?? null, headerPin: selected.id } })} onEdit={(r) => setEdit({ row: r })}
            />
          )}
        </div>
      </div>

      <section aria-labelledby="gp-table-h">
        <div className="row between">
          <h2 id="gp-table-h" style={{ margin: 0, fontSize: 20 }}>Connections</h2>
          <div className="row">
            {missingVacuum ? <button type="button" className="btn btn-sm" disabled={seed.pending} onClick={() => seed.run(() => addVacuumRequirements(projectId, board.id))}>Add the ELEC-001 connection list</button> : null}
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setGuide({})}>Guided setup</button>
            <button type="button" className="btn btn-sm" onClick={() => setEdit({})}>Add a connection</button>
          </div>
        </div>
        <ErrorLine error={seed.error} />
        {isVacuum && mine.length === 0 ? <p className="hint">This is the ESPHome Vacuum Center. “Add the ELEC-001 connection list” adds the connections the specification lists, each without a pin until you choose the board, actuator and driver.</p> : null}
        <div className="gp-filters">
          <select className="select" aria-label="Filter by status" value={fStatus} onChange={(e) => setFStatus(e.target.value)}><option value="">All statuses</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="select" aria-label="Filter by component" value={fComp} onChange={(e) => setFComp(e.target.value)}><option value="">All components</option>{components.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select className="select" aria-label="Filter by experiment" value={fExp} onChange={(e) => setFExp(e.target.value)}><option value="">All experiments</option>{experiments.map((x) => <option key={x.id} value={x.id}>Experiment {String(x.number).padStart(3, "0")}</option>)}</select>
        </div>
        {mine.length === 0 ? <div className="empty"><h2>No connections yet</h2><p>New to this? Press Guided setup: choose the part and I will pick the pins, show the wiring, write the ESPHome config and explain how to test it. Or tap a pin on the board and press Assign.</p></div> : (
          <div className="table-wrap">
            <table className="table inv-table">
              <thead><tr><th>Pin</th><th>Connection</th><th>Component</th><th>Function</th><th>Direction</th><th>Voltage</th><th>Wire</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {shown.map((r) => {
                  const iss = issuesOf(r.id);
                  const errs = iss.filter((i) => i.severity === "error").length;
                  const warns = iss.filter((i) => i.severity === "warning" && !i.acknowledged).length;
                  return (
                    <tr key={r.id} className={r.gpio === null ? "gp-planned" : undefined}>
                      <td data-label="Pin">{r.gpio === null ? "Not assigned" : <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedId(pins.find((x) => x.gpio === r.gpio)?.id ?? null)}>{pinName(r.gpio)} (GPIO{r.gpio})</button>}</td>
                      <td data-label="Connection"><b>{r.signal_name}</b>{r.terminal ? <div className="hint">Terminal {r.terminal}</div> : null}{r.is_draft ? <span className="badge badge-warn" style={{ marginLeft: 6 }}>Draft</span> : null}
                        {errs ? <div><span className="badge badge-bad">{errs} to fix</span></div> : null}{warns ? <div><span className="badge badge-warn">{warns} to check</span></div> : null}{r.notes ? <div className="hint">{r.notes}</div> : null}</td>
                      <td data-label="Component">{compName(r.project_component_id) ?? "—"}</td>
                      <td data-label="Function">{r.function ? FN_INFO[r.function].label : "—"}</td>
                      <td data-label="Direction">{r.direction ? r.direction === "bidirectional" ? "Both" : r.direction === "input" ? "Input" : "Output" : "—"}</td>
                      <td data-label="Voltage">{r.logic_voltage === null ? "Unknown" : `${r.logic_voltage} V`}</td>
                      <td data-label="Wire">{r.wire_color ?? "—"}</td>
                      <td data-label="Status"><span className={`badge ${STATUS_BADGE[r.status]}`}>{STATUS_LABEL[r.status]}</span></td>
                      <td data-label="Actions">
                        <div className="row">
                          {r.gpio === null ? <button type="button" className="btn btn-sm btn-primary" onClick={() => setGuide({ row: r })}>Guide me</button> : null}
                          <button type="button" className="btn btn-sm" onClick={() => setEdit({ row: r })}>{r.gpio === null ? "Assign pin by hand" : "Edit"}</button>
                          {r.gpio !== null && r.status === "assigned" ? <button type="button" className="btn btn-sm" disabled={act.pending} onClick={() => act.run(() => setAssignmentStatus(projectId, r.id, "wired"))}>Mark wired</button> : null}
                          {r.gpio !== null && r.status === "wired" ? <button type="button" className="btn btn-sm" disabled={act.pending} onClick={() => act.run(() => setAssignmentStatus(projectId, r.id, "ready_for_testing"))}>Ready to test</button> : null}
                          {r.gpio !== null && ["ready_for_testing", "retest_required", "passed", "failed"].includes(r.status) ? <button type="button" className="btn btn-sm" onClick={() => setTesting(r)}>Record test</button> : null}
                          <ConfirmDelete label="Delete" what={r.signal_name} pending={act.pending} onConfirm={() => act.run(() => deleteAssignment(projectId, r.id))} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <ErrorLine error={act.error} />
      </section>

      <details className="gp-adv">
        <summary>Where this board information comes from</summary>
        <ul>{def.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.note}</a> (checked {s.checked})</li>)}</ul>
        {chip.unverified.length ? <><p style={{ margin: "8px 0 2px" }}><b>Not confirmed from those documents:</b></p><ul>{chip.unverified.map((u) => <li key={u}>{u}</li>)}</ul></> : null}
      </details>
      <p className="hint">These checks are advice. A connection with no warnings is not proven electrically safe. A software button, such as a vacuum-off button, is not a safety-rated emergency stop.</p>

      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit?.row ? "Edit connection" : "Add a connection"} wide>
        {edit ? <AssignmentForm key={edit.row?.id ?? "new"} projectId={projectId} board={def} boardId={board.id} row={edit.row} preset={edit.preset} rows={rows} components={components} experiments={experiments} onDone={() => setEdit(null)} /> : null}
      </Modal>
      <Modal open={guide !== null} onClose={() => setGuide(null)} title="Guided setup" wide>
        {guide ? <GuidedSetup key={guide.row?.id ?? "new"} projectId={projectId} def={def} board={board} rows={rows} components={components} row={guide.row} onDone={() => setGuide(null)} /> : null}
      </Modal>
      <Modal open={testing !== null} onClose={() => setTesting(null)} title={testing ? `Record a test: ${testing.signal_name}` : "Record a test"} wide>
        {testing ? <TestForm projectId={projectId} assignmentId={testing.id} history={tests.filter((t) => t.assignment_id === testing.id)} onDone={() => setTesting(null)} /> : null}
      </Modal>
    </div>
  );
}

function PinPanel({ def, pin, header, rows, assigns, issues, components, tests, onAssign, onEdit }: {
  def: NonNullable<ReturnType<typeof resolveBoard>>; pin: HeaderPin; header: Header; rows: Row[]; assigns: ReturnType<typeof toAssign>[]; issues: ReturnType<typeof validate>;
  components: CompOpt[]; tests: TestRow[]; onAssign: () => void; onEdit: (r: Row) => void;
}) {
  const chip = chipOf(def);
  if (pin.kind !== "gpio" || pin.gpio === undefined) {
    const what = { power: "A power pin", ground: "A ground pin", reset: "A reset or enable pin", nc: "Not connected", gpio: "" }[pin.kind];
    return (
      <>
        <h3>{pin.label}</h3>
        <p className="hint">{header.name} · pin {pin.id}</p>
        <p>{what}. It is not a GPIO, so there is nothing to assign here. Power and ground connections are documented in a later step.</p>
      </>
    );
  }
  const g = pin.gpio;
  const info = pinInfo(def, g);
  const here = rows.filter((r) => r.gpio === g);
  const st = pinState(def, g, assigns, issues);
  const can = info.canIn && info.canOut ? "Input and output" : info.canIn ? "Input only" : "Output only";
  const onboard = def.onboard.find((o) => o.gpio === g);
  return (
    <>
      <h3>{pin.label} <span className="hint">GPIO{g}</span></h3>
      <p className="hint">{header.name} · pin {pin.id}</p>
      <p>
        <span className={`badge ${st.state === "reserved" ? "badge-bad" : st.state === "conflict" ? "badge-bad" : st.state === "assigned" ? "badge-ok" : "badge-type"}`}>{st.state === "reserved" ? "Not usable" : st.state === "conflict" ? "Conflict" : st.state === "assigned" ? "Assigned" : "Free"}</span>
        {st.tested ? <span className="badge badge-ok" style={{ marginLeft: 6 }}>Tested ✓</span> : null}
      </p>
      <dl>
        <dt>Can be</dt><dd>{can}</dd>
        <dt>Logic voltage</dt><dd>{chip.logicV} V</dd>
        <dt>Internal pull resistors</dt><dd>{info.pullUp && info.pullDown ? "Pull-up and pull-down" : info.pullUp ? "Pull-up only" : info.pullDown ? "Pull-down only" : "None"}</dd>
        <dt>Analog input</dt><dd>{info.adc ? `Yes (ADC${info.adc.unit || ""} channel ${info.adc.ch})${info.adc.wifiConflict ? ", stops working while Wi-Fi is on" : ""}` : "No"}</dd>
        <dt>PWM</dt><dd>{info.pwm ? "Yes" : "No"}</dd>
        {info.touch !== undefined ? <><dt>Touch input</dt><dd>Touch {info.touch}</dd></> : null}
        {info.dac ? <><dt>Analog output</dt><dd>DAC</dd></> : null}
        {onboard ? <><dt>On the board</dt><dd>{onboard.text}</dd></> : null}
      </dl>
      {info.reserved ? <div className="gp-issue" data-sev="error"><b>Not usable:</b> {info.reserved}</div> : null}
      {info.restricted.map((r) => <div key={r.code + r.text} className="gp-issue" data-sev="warning"><b>Be careful:</b> {r.text}</div>)}
      <h4 style={{ margin: "12px 0 4px" }}>Connected here</h4>
      {here.length === 0 ? <p className="hint">Nothing yet.</p> : here.map((r) => {
        const iss = issues.get(r.id) ?? [];
        return (
          <div key={r.id} style={{ borderTop: "1px solid var(--border-soft)", padding: "8px 0" }}>
            <b>{r.signal_name}</b> <span className={`badge ${STATUS_BADGE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
            <div className="hint">{components.find((c) => c.id === r.project_component_id)?.name ?? "No component chosen"}{r.function ? ` · ${FN_INFO[r.function].label}` : ""}{r.terminal ? ` · terminal ${r.terminal}` : ""}</div>
            {iss.map((i) => <div key={i.code + i.message} className="gp-issue" data-sev={i.severity}>{i.message}{i.acknowledged ? <div className="hint">Accepted: {i.acknowledged}</div> : null}</div>)}
            <div className="row" style={{ marginTop: 6 }}>
              <button type="button" className="btn btn-sm" onClick={() => onEdit(r)}>Edit</button>
              <span className="hint">{tests.filter((t) => t.assignment_id === r.id).length} test result(s)</span>
            </div>
          </div>
        );
      })}
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="btn btn-primary" onClick={onAssign} disabled={Boolean(info.reserved)}>{here.length ? "Assign another" : "Assign this pin"}</button>
      </div>
      {def.sources[0] ? <p className="hint" style={{ marginTop: 10 }}>Manufacturer documentation: <a href={def.sources[0].url} target="_blank" rel="noreferrer">{def.sources[0].note}</a></p> : null}
    </>
  );
}
