import type { Fn, Status } from "./functions";
import type { Assign } from "./validate";

// A gpio_assignments row as the pages read it.
export type Row = {
  id: string; board_id: string; gpio: number | null; header_pin: string | null; project_component_id: string | null; terminal: string | null;
  signal_name: string; function: Fn | null; direction: string | null; signal_type: string | null; logic_voltage: number | string | null;
  pull: "none" | "up" | "down"; inverted: boolean; active_low: boolean; boot_state: "unknown" | "low" | "high" | "hi_z"; wire_color: string | null;
  bus: string | null; pwm_hz: number | null; adc_atten: string | null; experiment_id: string | null; is_draft: boolean;
  acknowledged: Record<string, string>; status: Status; notes: string | null;
};
export type BoardRow = { id: string; name: string; board_key: string; custom_definition: unknown; esphome_board: string | null; reference_url: string | null; inventory_component_id: string | null };
export type TestRow = { id: string; assignment_id: string | null; outcome: "passed" | "failed"; tested_at: string; firmware_version: string | null; expected_result: string | null; actual_result: string | null; measured_voltage: number | string | null; measured_state: string | null; notes: string | null };
export type CompOpt = { id: string; name: string };
export type ExpOpt = { id: string; number: number; name: string };

export const toAssign = (r: Row, componentName?: string | null): Assign => ({
  id: r.id, gpio: r.gpio, fn: r.function, signal: r.signal_name, componentName: componentName ?? null,
  logicVoltage: r.logic_voltage === null || r.logic_voltage === undefined ? null : Number(r.logic_voltage),
  pull: r.pull, bootState: r.boot_state, bus: r.bus, status: r.status, isDraft: r.is_draft, acknowledged: r.acknowledged ?? {},
});
