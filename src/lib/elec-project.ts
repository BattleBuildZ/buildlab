// Electronics projects: the fixed lists, labels and the built-in project templates. Plain data, no database access.

export const PLATFORMS = ["esp32", "esp8266", "arduino", "raspberry_pi", "pi_pico", "esphome", "other"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_LABEL: Record<Platform, string> = { esp32: "ESP32", esp8266: "ESP8266", arduino: "Arduino", raspberry_pi: "Raspberry Pi", pi_pico: "Raspberry Pi Pico", esphome: "ESPHome", other: "Other / custom" };

export const FIRMWARES = ["esphome", "arduino", "c_cpp", "micropython", "python", "other"] as const;
export type Firmware = (typeof FIRMWARES)[number];
export const FIRMWARE_LABEL: Record<Firmware, string> = { esphome: "ESPHome", arduino: "Arduino", c_cpp: "C / C++", micropython: "MicroPython", python: "Python", other: "Other" };

export const DIFFICULTIES = ["beginner", "beginner_intermediate", "intermediate", "advanced"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { beginner: "Beginner", beginner_intermediate: "Beginner / Intermediate", intermediate: "Intermediate", advanced: "Advanced" };

export const DEV_STATUSES = ["planning", "prototyping", "testing", "assembling", "deployed", "maintenance", "retired"] as const;
export type DevStatus = (typeof DEV_STATUSES)[number];
export const DEV_STATUS_LABEL: Record<DevStatus, string> = { planning: "Planning", prototyping: "Prototyping", testing: "Testing", assembling: "Assembling", deployed: "Deployed", maintenance: "Maintenance", retired: "Retired" };

export const EXPERIMENT_STATUSES = ["not_started", "ready", "in_progress", "passed", "failed", "needs_adjustment", "retest_required"] as const;
export type ExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];
export const EXPERIMENT_STATUS_LABEL: Record<ExperimentStatus, string> = { not_started: "Not started", ready: "Ready", in_progress: "In progress", passed: "Passed", failed: "Failed", needs_adjustment: "Needs adjustment", retest_required: "Retest required" };
export const EXPERIMENT_STATUS_BADGE: Record<ExperimentStatus, string> = { not_started: "badge-type", ready: "badge-type", in_progress: "badge-warn", passed: "badge-ok", failed: "badge-bad", needs_adjustment: "badge-warn", retest_required: "badge-warn" };

// The tabs that exist so far. More are added as they are built; a project can switch these on or off.
export const TABS = ["components", "experiments", "gpio", "criteria"] as const;
export type Tab = (typeof TABS)[number];
export const TAB_LABEL: Record<Tab, string> = { components: "Components", experiments: "Experiments", gpio: "GPIO", criteria: "Completion criteria" };

export type Step = { text: string; done: boolean };
export type ExperimentSeed = { number: number; name: string; objective: string; steps: string[] };
export type Template = {
  id: string;
  label: string;
  name: string;
  platform: Platform;
  firmware: Firmware;
  difficulty: Difficulty;
  category: string;
  microcontroller: string;
  power: string;
  description: string;
  objective: string;
  experiments: ExperimentSeed[];
  criteria: string[];
};

const exp = (number: number, name: string, steps: string[]): ExperimentSeed => ({ number, name, objective: "", steps });

// Taken as written from the Electronics Lab specification. Expected results are left empty for you to fill in as each
// experiment is defined, rather than guessed here.
export const VACUUM_CENTER: Template = {
  id: "vacuum-center",
  label: "ESPHome Vacuum Center (ELEC-001)",
  name: "ESPHome Vacuum Center",
  platform: "esp32",
  firmware: "esphome",
  difficulty: "beginner_intermediate",
  category: "Workshop Automation",
  microcontroller: "ESP32 (board to be identified in Experiment 001)",
  power: "Plug-in power. No battery.",
  description: "An automated dust-collection control system: pick a workshop tool, the matching blast gate is positioned, and the Festool dust extractor is switched on mechanically.",
  objective:
    "Build an automated dust-collection control system that allows the user to select a workshop tool, automatically position the appropriate blast gate and mechanically activate a Festool dust extractor. The system must operate independently without requiring Home Assistant.\n\n" +
    "System requirements:\n" +
    "- Physical tool-selection buttons\n- Illuminated status indicators\n- Dedicated vacuum-off button\n- Motorized blast-gate mechanism\n- Linear actuator position control\n- Position feedback\n" +
    "- Mechanical activation of the Festool vacuum button\n- Local ESPHome automation\n- Optional local browser control\n- Plug-in power, no battery\n- No internal modification of the vacuum\n- No direct switching of mains electricity\n\n" +
    "The mechanical design uses a shared actuator mechanism for gate positioning and vacuum-button activation. A separate vacuum activation motor is not assumed.",
  experiments: [
    exp(1, "ESP32 Setup", ["Identify the ESP32 board.", "Install ESPHome.", "Connect to Wi-Fi.", "Enable local web controls.", "Confirm communication."]),
    exp(2, "Physical Buttons", ["Connect one momentary pushbutton.", "Configure a GPIO binary sensor.", "Test button presses.", "Implement debouncing."]),
    exp(3, "Illuminated Buttons", ["Connect an indicator LED.", "Control the LED independently.", "Test selected and unselected states."]),
    exp(4, "Linear Actuator", ["Identify actuator specifications.", "Select a compatible motor driver.", "Connect the external power supply.", "Test extension and retraction.", "Test travel limits.", "Test position feedback."]),
    exp(5, "Blast-Gate Positioning", ["Establish individual gate positions.", "Calibrate travel distances.", "Test repeated positioning.", "Verify gate opening and closing.", "Test mechanical resistance."]),
    exp(6, "Vacuum Activation", ["Design the mechanical button-pressing linkage.", "Verify the Festool MAN button behavior.", "Calibrate the activation mechanism.", "Test vacuum activation and deactivation."]),
    exp(7, "System Integration", ["Integrate tool-selection buttons.", "Integrate position control.", "Integrate indicator lights.", "Integrate vacuum activation.", "Configure fault handling.", "Test power-loss behavior.", "Test emergency/manual shutdown."]),
    exp(8, "Final Assembly", ["Design the electronics enclosure.", "Design mounting brackets.", "Generate 3D-printing files.", "Create a final wiring diagram.", "Generate a complete BOM.", "Create assembly instructions.", "Install and test the system."]),
  ],
  criteria: [
    "Tool selection works reliably.",
    "The correct gate opens.",
    "Unselected gates remain closed.",
    "Vacuum activation works reliably.",
    "Vacuum shutdown works reliably.",
    "Position feedback is accurate.",
    "Mechanical jams are detected or safely handled.",
    "The actuator stops at its intended travel limits.",
    "The system does not automatically restart the vacuum after a power interruption.",
    "Manual vacuum control remains accessible.",
  ],
};
export const TEMPLATES: Template[] = [VACUUM_CENTER];

export const codeText = (n: number) => `ELEC-${String(n).padStart(3, "0")}`;
// The next free code, given the codes already used.
export function nextCode(used: string[]): string {
  let max = 0;
  for (const c of used) { const m = /^ELEC-(\d+)$/.exec(c); if (m) max = Math.max(max, Number(m[1])); }
  return codeText(max + 1);
}

export const toSteps = (texts: string[]): Step[] => texts.map((text) => ({ text, done: false }));

// How many of the experiments are passed, and how many criteria are met: the project's progress.
export function progress(experiments: { status: string }[], criteria: { met: boolean }[]) {
  return { passed: experiments.filter((e) => e.status === "passed").length, experiments: experiments.length, met: criteria.filter((c) => c.met).length, criteria: criteria.length };
}

// Components still to buy: what the project needs minus what is on the shelf. Never negative.
export const toBuy = (required: number, onHand: number) => Math.max(0, required - Math.max(0, onHand));
