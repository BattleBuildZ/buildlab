import { boardGpios, chipOf, pinInfo, type BoardDef } from "./boards";
import { supports } from "./chips";
import { FN_INFO, MOTOR_FNS, SHAREABLE_FNS, type Fn, type Status } from "./functions";

// Checks on a set of pin assignments for one board. They are advice, not proof that a circuit is safe.

export type Severity = "error" | "warning";
export type Issue = { code: string; severity: Severity; message: string; acknowledged?: string };

export type Assign = {
  id: string;
  gpio: number | null;
  fn: Fn | null;
  signal: string;
  componentName?: string | null;
  logicVoltage: number | null;
  pull: "none" | "up" | "down";
  bootState: "unknown" | "low" | "high" | "hi_z";
  bus: string | null;
  status: Status;
  isDraft: boolean;
  acknowledged: Record<string, string>;
};

const name = (a: Assign) => a.signal || a.componentName || "another connection";

export function validate(board: BoardDef, all: Assign[]): Map<string, Issue[]> {
  const chip = chipOf(board);
  const onHeader = new Set(boardGpios(board));
  const out = new Map<string, Issue[]>();
  for (const a of all) {
    const issues: Issue[] = [];
    const add = (code: string, severity: Severity, message: string) => {
      const ack = severity === "warning" ? a.acknowledged[code]?.trim() : undefined;
      issues.push({ code, severity, message, acknowledged: ack || undefined });
    };
    out.set(a.id, issues);
    if (a.gpio === null) continue;
    if (!onHeader.has(a.gpio)) { add("not_on_board", "error", `GPIO${a.gpio} is not on this board's headers.`); continue; }
    const info = pinInfo(board, a.gpio);
    if (!info.exists) { add("no_such_gpio", "error", `GPIO${a.gpio} does not exist on the ${chip.label}.`); continue; }
    if (info.reserved) add("reserved", "error", `GPIO${a.gpio} cannot be used. ${info.reserved}`);

    if (a.fn) {
      const s = supports(chip, info, a.fn);
      if (!s.ok) {
        const wantsOut = FN_INFO[a.fn].dir === "output" || FN_INFO[a.fn].dir === "bidirectional";
        add(wantsOut && !info.canOut && info.canIn ? "input_only_output" : "unsupported_function", "error", `${FN_INFO[a.fn].label} is not possible on GPIO${a.gpio}. ${s.why ?? ""}`.trim());
      } else if (s.note === "mux") add("bus_unverified", "warning", "Which pins can carry this bus on this chip was not confirmed. Check the chip's pin table before wiring.");
    }

    // the same GPIO used twice
    for (const o of all) {
      if (o.id === a.id || o.gpio !== a.gpio) continue;
      const shared = a.fn && o.fn && a.fn === o.fn && SHAREABLE_FNS.includes(a.fn) && (a.bus ?? "") === (o.bus ?? "");
      if (shared) continue;
      add("duplicate_gpio", "error", `GPIO${a.gpio} is already used by ${name(o)}. Two connections cannot share a pin unless they share one I2C bus.`);
      break;
    }

    if (a.logicVoltage !== null && a.logicVoltage > chip.logicV + 0.3) add("voltage", "error", `This signal is ${a.logicVoltage} V but the board is ${chip.logicV} V. Use a level shifter or a different part. Do not connect it directly.`);
    if (a.pull === "up" && !info.pullUp) add("pull_unavailable", "warning", `GPIO${a.gpio} has no internal pull-up here. Add an external resistor.`);
    if (a.pull === "down" && !info.pullDown) add("pull_unavailable", "warning", `GPIO${a.gpio} has no internal pull-down here. Add an external resistor.`);
    for (const r of info.restricted) add(r.code, "warning", `GPIO${a.gpio}: ${r.text}`);
    if (a.fn === "analog_input" && info.adc?.wifiConflict) add("adc2_wifi", "warning", `GPIO${a.gpio} is on ADC2, which does not work while Wi-Fi is on. Use an ADC1 pin if the device uses Wi-Fi.`);
    if (a.fn && MOTOR_FNS.includes(a.fn)) {
      add("motor_driver", "warning", "A GPIO pin only sends a signal. Never power a motor or actuator from it: use a motor driver with its own power supply. Motor control also needs direction interlocking, a movement timeout and a way to cut power that does not depend on this software.");
      if (a.bootState === "unknown") add("boot_state_required", "error", "Choose the state this pin must have while the board boots (for a motor, usually inactive). It is required for motor signals.");
    }
    if (a.componentName && a.logicVoltage === null) add("unknown_electrical", "warning", "The signal voltage is not filled in, so voltage checks were skipped.");
  }
  return out;
}

export const openIssues = (xs: Issue[]) => xs.filter((i) => i.severity === "error" || !i.acknowledged);
export const errorsOf = (xs: Issue[]) => xs.filter((i) => i.severity === "error");

export type Summary = { assigned: number; available: number; tested: number; conflicts: number; planned: number };
export function summarize(board: BoardDef, all: Assign[], issues: Map<string, Issue[]>): Summary {
  const used = new Set(all.filter((a) => a.gpio !== null).map((a) => a.gpio as number));
  const free = boardGpios(board).filter((g) => !used.has(g) && !pinInfo(board, g).reserved);
  return {
    assigned: all.filter((a) => a.gpio !== null).length,
    available: free.length,
    tested: all.filter((a) => a.status === "passed").length,
    conflicts: all.filter((a) => (issues.get(a.id) ?? []).some((i) => i.severity === "error")).length,
    planned: all.filter((a) => a.gpio === null).length,
  };
}

// How a pin should look on the board: assignment state is separate from what the pin is able to do.
export type PinState = { state: "available" | "assigned" | "conflict" | "reserved"; restricted: boolean; inputOnly: boolean; tested: boolean };
export function pinState(board: BoardDef, gpio: number, all: Assign[], issues: Map<string, Issue[]>): PinState {
  const info = pinInfo(board, gpio);
  const here = all.filter((a) => a.gpio === gpio);
  const conflict = here.some((a) => (issues.get(a.id) ?? []).some((i) => i.severity === "error" && i.code !== "reserved"));
  return {
    state: info.reserved ? "reserved" : conflict ? "conflict" : here.length ? "assigned" : "available",
    restricted: info.restricted.length > 0,
    inputOnly: info.exists && info.canIn && !info.canOut,
    tested: here.some((a) => a.status === "passed"),
  };
}

// A change that makes earlier test results no longer apply to the new configuration.
export const ELECTRICAL_FIELDS = ["gpio", "fn", "project_component_id", "terminal", "pull", "inverted", "active_low", "boot_state", "logic_voltage", "bus", "pwm_hz"] as const;
export function invalidatesTests(before: Record<string, unknown>, after: Record<string, unknown>) {
  return ELECTRICAL_FIELDS.some((k) => (before[k] ?? null) !== (after[k] ?? null));
}
