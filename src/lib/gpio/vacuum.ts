import type { Fn } from "./functions";

// The connections ELEC-001 (ESPHome Vacuum Center) needs, from section 22 of the GPIO Manager specification.
// They are added as connections without a pin. Final GPIOs stay pending until the board, actuator, driver and feedback
// sensor are chosen. Optional items ("additional buttons, when needed", "gate-position sensors, if required") and the
// external actuator power connections are not added: power rails belong to a later phase.
export type Requirement = { signal: string; fn: Fn | null; notes: string };

export const VACUUM_REQUIREMENTS: Requirement[] = [
  { signal: "Router selection button", fn: "digital_input", notes: "" },
  { signal: "Track saw selection button", fn: "digital_input", notes: "" },
  { signal: "Sander selection button", fn: "digital_input", notes: "" },
  { signal: "Vacuum off button", fn: "digital_input", notes: "A software button is not a safety-rated emergency stop." },
  { signal: "Illuminated button outputs", fn: "digital_output", notes: "One output per illuminated button. Split this into one row per button once the buttons are chosen." },
  { signal: "Linear actuator motor driver", fn: null, notes: "The signals depend on the actuator and driver you choose, which are not decided yet. Needs an inactive boot state, direction interlocking, a movement timeout and an independent way to shut down." },
  { signal: "Linear actuator position feedback", fn: null, notes: "The type of feedback is not decided yet." },
  { signal: "Upper travel limit switch", fn: "limit_switch", notes: "" },
  { signal: "Lower travel limit switch", fn: "limit_switch", notes: "" },
];
