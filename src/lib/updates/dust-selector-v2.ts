// Revision `dust-selector-uno-v2` of the standalone Dust Collection project: one Arduino Uno R3 drives a NEMA 17 three-port hose selector
// and a 28BYJ-48 cam that taps the Festool CT 15 MAN button; an ESP32 touchscreen is the local interface.
// Source: "BuildLab | Dust Collection: Three-port selector and Festool button presser, Claude implementation brief, Revision 2".
//
// Plain data, no database access. Rules the data follows:
//  - Only the Uno R3, NEMA 17 and 5 V 28BYJ-48 are confirmed owned. Nothing is priced. No spec is marked verified.
//  - Trial numbers (80 mm spacing, 200 mm travel, 200 pulses/mm) are kept as Assumptions. Measured fields start empty (null).
//  - Lengths in this brief are given in mm only, so only mm is stored; the app shows inches beside them (exactly 25.4).
//  - Every physical test result starts Pending.
import type { CompatStatus, MeasureKind, MeasureStatus, ReviewKind, Sharing, SpecStatus } from "@/lib/modules/types";

export const REVISION = "dust-selector-uno-v2";
export const REVISION_TITLE = "Dust Collection: Uno R3 three-port selector and Festool presser (revision 2)";
export const SOURCE = "Dust selector brief, revision 2";

export type Scope = "selector" | "shaper" | "saw" | "sander";
export type ModuleSpec = { scope: Scope; key: string; name: string; purpose: string; overview?: string; match: RegExp };

export const MODULES: ModuleSpec[] = [
  {
    scope: "selector", key: "selector", name: "Selector and presser (shared)", match: /^selector$/i,
    purpose: "One Arduino Uno R3 drives a NEMA 17 that moves a single hose across three fixed ports, and a 28BYJ-48 that taps the Festool CT 15 MAN button.",
    overview: [
      "Active design: one Arduino Uno R3 controls two distinct motors. The NEMA 17 moves a single hose across three stationary ports. The 5 V 28BYJ-48 turns a removable cam to tap the external MAN button on the Festool CT 15. One 2.8-inch ESP32 capacitive touchscreen runs the local interface. The second display is reserved for a future project.",
      "BuildLab documents the build and stores measurements. All machine operation runs locally and offline. There are no web motion controls, remote starts, lift hardware or cabinet geometry here. The workbench is a separate linked project. Never start a woodworking tool from this page.",
    ].join("\n\n"),
  },
  { scope: "shaper", key: "shaper-workstation", name: "Shaper Workstation", match: /shaper/i, purpose: "Route 1: first port, test input D2." },
  { scope: "saw", key: "festool-csc-sys-50", name: "Festool CSC SYS 50", match: /csc|festool.*sys|table\s*saw|\bsaw\b/i, purpose: "Route 2: middle port, test input D3. The slide passes this port on every trip between the shaper and the sander." },
  { scope: "sander", key: "sander", name: "Sander", match: /sander/i, purpose: "Route 3: last port, test input D4." },
];
// Routes from the earlier plans that stay set aside (not deleted, not counted).
export const INACTIVE_MODULES = /router|general\s*hose/i;

/* ------------------------------------------------------------------ 1. inventory and purchasing */

export type PartSpec = {
  key: string; name: string; match: RegExp; manufacturer?: string; model?: string; productUrl?: string; datasheetUrl?: string; sharing: Sharing; qty: number;
  owned?: number; packSize?: number; hold?: boolean; supplyVolts?: number; logicVolts?: number; currentA?: number; peakA?: number; spec: SpecStatus; specSource?: string;
  compat?: CompatStatus; compatNote?: string; fit?: string; notes: string;
};
const OWNED = "Owned.";
export const PARTS: PartSpec[] = [
  { key: "uno", name: "Arduino Uno R3", match: /\buno\b/, manufacturer: "Arduino", model: "Uno R3", datasheetUrl: "https://docs.arduino.cc/hardware/uno-rev3/", sharing: "shared", qty: 1, owned: 1, logicVolts: 5, spec: "provisional", specSource: "Arduino Uno R3 documentation", notes: `${OWNED} Runs all motion, interlocks, sensors and fault handling.` },
  { key: "touchscreen", name: "XH-32S ESP32 2.8-inch capacitive IPS touchscreen", match: /xh ?32s|2 8 inch|capacitive|touch ?screen/, sharing: "shared", qty: 1, logicVolts: 3.3, spec: "provisional", notes: "Landscape 320 × 240 target. Verify the actual PCB revision, display and touch controllers, vendor example, available serial pins and cable before assigning any GPIO. A second display is reserved for a future project." },
  { key: "uart", name: "Bidirectional UART interface with 5 V and 3.3 V translation", match: /uart|level (shift|translat|convert)/, sharing: "shared", qty: 1, spec: "provisional", notes: "Two independent directions. Use a short cable with shared signal ground. Keep Uno 5 V outputs off ESP32 inputs." },
  { key: "nema17", name: "NEMA 17 bipolar stepper", match: /nema ?17/, sharing: "shared", qty: 1, owned: 1, currentA: 1.7, spec: "provisional", specSource: "Expected values, not yet read from the label", notes: `${OWNED} Expected 42 × 40 mm class, 1.7 A per phase, 1.8° step, 5 mm shaft. Check the label, the coil pairs and the shaft.` },
  { key: "lmyn", name: "LM YN extension board", match: /lm ?yn|extension board/, productUrl: "https://www.amazon.com/dp/B01LWO9DI7", sharing: "shared", qty: 1, spec: "provisional", notes: "Budget separately from the DRV8825 carrier unless the package confirms both are included. Match the labels and the orientation." },
  { key: "drv8825", name: "DRV8825 stepper driver carrier with cooling", match: /drv ?8825/, manufacturer: "Pololu (reference)", model: "DRV8825", datasheetUrl: "https://www.pololu.com/product/2132", sharing: "shared", qty: 1, supplyVolts: 12, spec: "provisional", notes: "Verify ENABLE, RESET, SLEEP, the microstep settings and the current-sense resistors on the actual board. Set the current limit with the board's own formula and a meter." },
  { key: "28byj", name: "5 V 28BYJ-48 stepper motor", match: /28byj/, model: "28BYJ-48 (5 V)", sharing: "shared", qty: 1, owned: 1, supplyVolts: 5, spec: "provisional", notes: `${OWNED} Match the motor connector and the coil sequence. Keep this motor on its own driver.` },
  { key: "uln2003", name: "ULN2003 driver board", match: /uln ?2003/, sharing: "shared", qty: 1, spec: "provisional", notes: "Confirm whether the driver board is owned. Power the motor branch from regulated 5 V." },
  { key: "extrusion", name: "2060 T-slot extrusion, 400 mm", match: /2060|t ?slot|extrusion/, sharing: "shared", qty: 1, spec: "provisional", notes: "400 mm is preferred for mounting room. Keep the 300 mm cart option only if a dimensioned layout passes." },
  { key: "rail", name: "MGN9 linear rail, 300 mm", match: /rail/, model: "MGN9", sharing: "shared", qty: 2, spec: "provisional", notes: "Check mounting holes, slot support and coplanarity of the two rails." },
  { key: "block", name: "MGN9H linear block", match: /mgn ?9h|\bblock/, model: "MGN9H", sharing: "shared", qty: 2, spec: "provisional", notes: "One block per rail. Check the clearance between the blocks, the nut flange and the coupling." },
  { key: "leadscrew", name: "T8×8 lead screw with brass nut, 300 mm", match: /t8|lead ?screw/, sharing: "shared", qty: 1, spec: "provisional", notes: "Verify 8 mm of advance per revolution. Check the usable thread length and the end machining." },
  { key: "coupler", name: "Flexible shaft coupler, 5 × 8 mm", match: /coupler|coupling/, sharing: "shared", qty: 1, spec: "provisional", notes: "5 × 8 mm if the motor shaft and the screw end measure 5 mm and 8 mm. The 5 × 6 mm variant from the cart will not fit an 8 mm end." },
  { key: "supports", name: "Screw supports and axial retention (set)", match: /kp ?08|screw support|bearing support|axial/, sharing: "shared", qty: 1, spec: "provisional", notes: "A fixed thrust support plus a floating radial support, sized to the actual screw ends. A KP08 alone does not establish axial retention. Keep thrust off the motor." },
  { key: "rollers", name: "Roller switch", match: /roller|limit switch|micro ?switch/, sharing: "shared", qty: 6, packSize: 10, spec: "provisional", notes: "Three port confirmations, two end limits and one cam-released switch. Verify contact reliability at logic current. A ten-pack leaves four spare." },
  { key: "protection", name: "Independent protection (set)", match: /independent|protection|travel cutoff|motion disconnect/, sharing: "shared", qty: 1, spec: "provisional", notes: "Directional travel cutoffs independent of firmware, physical stops, an accessible hardware motion disconnect and guarded pinch points. Add separate contacts or sensors where needed." },
  { key: "vacmon", name: "Isolated vacuum running-state monitor", match: /vacuum.*(monitor|sensor)|running ?state|current sensor/, sharing: "shared", qty: 1, spec: "provisional", notes: "Must tell running, stopped and invalid feedback apart. Verify standby separately. Keep the extractor intact. No exposed mains wiring." },
  { key: "power", name: "Power and wiring (set)", match: /power supply|\bpsu\b|buck|converter|power and wiring/, sharing: "shared", qty: 1, supplyVolts: 12, currentA: 5, spec: "provisional", specSource: "Candidate values from the brief", notes: "Candidate: enclosed 12 V 5 A supply and a regulated 5 V 3 A converter, with branch protection, terminals, an enclosure, strain relief and leads. Confirm the simultaneous loads and the startup margin." },
  { key: "mounting", name: "Mounting and selector hardware (set)", match: /t ?nut|mounting|hose fitting|selector hardware/, sharing: "shared", qty: 1, spec: "provisional", notes: "M3 and M5 screws with matching 20-series T-nuts, shims, retainers, hose support, sealant for fixed joints, three fixed fittings and one moving inlet. Count the holes before ordering." },
  { key: "mg90s", name: "MG90S servo (optional fallback)", match: /mg ?90s/, model: "MG90S", productUrl: "https://towerpro.com.tw/product/mg90s-3/", sharing: "shared", qty: 1, hold: true, spec: "provisional", notes: "Optional fallback if the cam fails testing. Do not order unless the cam fails." },
];

// Existing parts from the earlier plans that this revision replaces. Archived (kept, with prices and history), never deleted.
// The MG90S is deliberately not here: it stays as the optional fallback above.
export const SUPERSEDED: { reason: string; match: RegExp }[] = [
  { reason: "rotary dial", match: /rotary|\bdial\b|encoder|knob/ },
  { reason: "Arduino Mega", match: /\bmega\b/ },
  { reason: "standalone ESPHome controller", match: /esphome|esp32 ?s3 dev|devkit|xiao/ },
  { reason: "purchased linear actuator", match: /actuator|zvkv/ },
  { reason: "DC motor and H-bridge", match: /h ?bridge|dc motor|bts7960|l298|l9110/ },
  { reason: "potentiometer", match: /potentiometer|\bpot\b/ },
  { reason: "magnet sensors", match: /magnet|hall/ },
  { reason: "rod kit", match: /rod kit|\brods?\b/ },
  { reason: "printed stage base", match: /stage base|printed stage/ },
  { reason: "duplicate 42CH board", match: /42 ?ch/ },
  { reason: "servo plan", match: /servo/ },
];

/* ------------------------------------------------------------------ 2. measurements, calibration, assumptions */

export type MeasureSpec = { key: string; scope: Scope; kind: MeasureKind; label: string; mm?: number; text?: string; unit?: string; status: MeasureStatus; note?: string };
const TBM = (key: string, scope: Scope, label: string, unit: string, note?: string): MeasureSpec => ({ key, scope, kind: "measure", label, unit, status: "to_measure", note });
export const MEASURES: MeasureSpec[] = [
  // Examples and trial values. These are not measurements.
  { key: "a-spacing", scope: "selector", kind: "assumption", label: "Trial port spacing, center to center", mm: 80, status: "assumed", note: "Example only. Widen it if the sealing face, clamp access or edge fasteners need room. Check the vacuum inlet cannot overlap a neighboring opening when centered." },
  { key: "a-span", scope: "selector", kind: "assumption", label: "Trial span, first port to last port", mm: 160, status: "assumed", note: "Two spacings of 80 mm." },
  { key: "a-travel", scope: "selector", kind: "assumption", label: "Trial usable mechanical travel", mm: 200, status: "assumed", note: "Centered on the 160 mm span. The tutorial's original 150 mm travel is too short for this example." },
  { key: "a-shaper", scope: "shaper", kind: "assumption", label: "Trial position: offset 0 mm from the first port, travel coordinate 20 mm, test input D2", mm: 20, status: "assumed", note: "Example only. Measure the actual port center." },
  { key: "a-saw", scope: "saw", kind: "assumption", label: "Trial position: offset 80 mm from the first port, travel coordinate 100 mm, test input D3", mm: 100, status: "assumed", note: "Example only. Measure the actual port center." },
  { key: "a-sander", scope: "sander", kind: "assumption", label: "Trial position: offset 160 mm from the first port, travel coordinate 180 mm, test input D4", mm: 180, status: "assumed", note: "Example only. Measure the actual port center." },
  // Initial calibration values worked out from the brief's numbers.
  { key: "c-steps", scope: "selector", kind: "calibration", label: "Full steps per revolution", text: "200", unit: "steps/rev", status: "nominal", note: "1.8° motor. Check the label." },
  { key: "c-micro", scope: "selector", kind: "calibration", label: "Microstepping", text: "1/8", status: "nominal", note: "Record the actual driver jumper settings." },
  { key: "c-lead", scope: "selector", kind: "calibration", label: "Screw lead (travel per revolution)", mm: 8, status: "nominal", note: "T8×8. Verify on the actual screw." },
  { key: "c-ppm", scope: "selector", kind: "calibration", label: "Initial pulses per mm", text: "200", unit: "pulses/mm", status: "assumed", note: "200 steps × 8 microsteps ÷ 8 mm. Calibrate from the real centered coordinates and a repeatable home datum." },
  { key: "c-80", scope: "selector", kind: "calibration", label: "Pulses for an 80 mm interval", text: "16000", unit: "pulses", status: "assumed", note: "Use signed 32-bit positions. Step counts estimate position; there is no continuous encoder. Never infer alignment or jam detection from pulse count alone." },
  // To be measured. All start empty.
  TBM("m-sample", "selector", "Sample hole diameter cut in scrap, per fitting", "mm", "Nominal hose sizes are not cut diameters. Measure each socket where it enters the panel."),
  TBM("m-envelope", "selector", "Widest outside envelope of each fitting, including clamp screws", "mm", "Where hardware could collide with its neighbor."),
  TBM("m-span", "selector", "Measured span, first port center to last port center", "mm"),
  TBM("m-room", "selector", "Stopping and adjustment room at each end", "mm", "Required usable travel is the measured span plus this room at each end."),
  TBM("m-travel", "selector", "Required usable travel", "mm", "Check thread engagement, actual block travel and hose clearance independently."),
  TBM("m-drag-start", "selector", "Peak starting force of the slide, each direction", "N", "Spring scale, pulling parallel to the guides. Repeat with the hose bent as installed."),
  TBM("m-drag-run", "selector", "Running force of the slide, each direction", "N"),
  TBM("m-drift", "selector", "Drift after release", "mm"),
  TBM("m-lead", "selector", "Screw lead, measured", "mm"),
  TBM("m-man-force", "selector", "Force needed to press the MAN button", "N"),
  TBM("m-man-travel", "selector", "Travel needed to press the MAN button", "mm"),
  TBM("m-cam", "selector", "Calibrated cam angle", "deg", "Limited angle: rotate, then reverse to release."),
  TBM("m-current", "selector", "DRV8825 current limit set, with the meter reading", "A", "Start conservatively and monitor the temperature."),
  TBM("m-temp", "selector", "Driver and motor temperature after a run", "°C"),
  TBM("p-shaper", "shaper", "Port center, from the first port (Shaper Workstation)", "mm"),
  TBM("p-saw", "saw", "Port center, from the first port (Festool CSC SYS 50)", "mm"),
  TBM("p-sander", "sander", "Port center, from the first port (Sander)", "mm"),
  TBM("e-shaper", "shaper", "Settled position error at this port", "mm", "From the six-route test."),
  TBM("e-saw", "saw", "Settled position error at this port", "mm"),
  TBM("e-sander", "sander", "Settled position error at this port", "mm"),
];

/* ------------------------------------------------------------------ printed parts */

export type PrintSpec = { key: string; name: string; quantity: number | null; notes: string };
export const PRINTS: PrintSpec[] = [
  { key: "motor-mount", name: "Motor mount (NEMA 17)", quantity: 1, notes: "Separate from the nut bracket. Fit-test against the real motor and extrusion." },
  { key: "nut-bracket", name: "Nut bracket", quantity: 1, notes: "Holds the brass nut. Fit-test with the real nut and the carriage." },
  { key: "compliant-link", name: "Compliant link", quantity: 1, notes: "A slotted link so the guides cannot fight each other." },
  { key: "carriage-adapter", name: "Carriage adapter", quantity: 1, notes: "Between the MGN9H blocks and the sliding plate. Count the holes on the real blocks." },
  { key: "switch-mounts", name: "Adjustable switch mounts", quantity: null, notes: "Quantity depends on the switch count: six roller switches in the brief. Confirm after the layout." },
  { key: "trigger-ramp", name: "Trigger ramp", quantity: null, notes: "Quantity not stated in the brief." },
  { key: "covers", name: "Covers", quantity: null, notes: "Shield the screw from sawdust and leave cleaning access. Quantity not stated." },
  { key: "screen-bezel", name: "Screen bezel", quantity: 1, notes: "For the 2.8-inch touchscreen. Needs the actual board's outline." },
  { key: "presser-bracket", name: "Removable presser bracket", quantity: 1, notes: "Removable so the extractor can be used without the presser. Check the unplugged CT 15 fit first." },
  { key: "cam", name: "Rounded cam", quantity: 1, notes: "Removable cam on the 28BYJ-48. Test on a dummy button first." },
  { key: "soft-pad", name: "Soft pad", quantity: 1, notes: "Contact pad for the MAN button." },
];

/* ------------------------------------------------------------------ cut list (wood) */

export type CutSpec = { key: string; name: string; quantity: number; note: string };
export const CUTS: CutSpec[] = [
  { key: "faceplate", name: "Faceplate (three fixed ports)", quantity: 1, note: "One flat wood faceplate with the three fixed ports. Common centerline; trial spacing 80 mm between centers." },
  { key: "slide", name: "Sliding plate (carries the CT hose inlet)", quantity: 1, note: "One smooth sliding plate. Shim until the faces stay together and slide freely. Keep screw heads clear." },
  { key: "guide", name: "Guide (parallel)", quantity: 2, note: "Two parallel guides. Mark all three aligned positions directly on the fixed guide." },
  { key: "strip", name: "Retaining strip (adjustable)", quantity: 2, note: "Two adjustable retaining strips capture the plate at both extremes. Leave one removable for cleaning." },
];
export const CUT_ASSEMBLY = "Selector";
export const CUT_REVIEW = "No dimensions yet. Measure the fittings first (see the Manual fitting checklist).";

/* ------------------------------------------------------------------ checklists (every result starts Pending) */

export type ItemSpec = { key: string; scope: Scope; kind: "test" | "note" | "reference"; group?: string; title: string; detail?: string; expected?: string; url?: string };
const T = (key: string, group: string, title: string, expected?: string, detail?: string, scope: Scope = "selector"): ItemSpec => ({ key, scope, kind: "test", group, title, expected, detail });

export const STAGES = ["Manual fitting", "Uno input test", "Drive", "Six routes", "Presser", "Monitor", "Integration"] as const;
export const ACCEPTANCE: Record<(typeof STAGES)[number], string> = {
  "Manual fitting": "Three centered openings, no adjacent overlap, adequate seal, recorded drag and hose clearance both ways.",
  "Uno input test": "USB only, motors disconnected. Run DustPorts.ino at 115200 baud. Verify D2–D4 individually and together. Then test both limits and cam separately with the revised input test.",
  Drive: "Check direction uncoupled. Isolate before coupling. Guard and test slowly with vacuum disconnected. Verify stopping room, open wires, both cutoffs and loss of power.",
  "Six routes": "Test every ordered pair including both passes through the saw. Log trigger positions, settled errors, times and leakage. Repeat from both directions with hose installed.",
  Presser: "Measure MAN force and travel. Test cam on a dummy button first. Prove release, clearance at rest, no boot tap, no overtravel and accessible manual controls. Check unplugged extractor fit before live testing.",
  Monitor: "Verify standby, running, spin-down, unplugged sensor and manual changes. If standby cannot be distinguished from loss of power, keep auto-start disabled until readiness is independently verified.",
  Integration: "Simulate missed/duplicate messages, busy commands, sensor failure, stalled travel, reset mid-press and lost link. Verify no blind toggle or automatic resume. Test live only after dry tests pass.",
};
const pairs: [string, string, string][] = [
  ["shaper-saw", "Shaper Workstation → Festool CSC SYS 50", "D2 to D3"],
  ["shaper-sander", "Shaper Workstation → Sander (passes the saw port)", "D2 to D4"],
  ["saw-shaper", "Festool CSC SYS 50 → Shaper Workstation", "D3 to D2"],
  ["saw-sander", "Festool CSC SYS 50 → Sander", "D3 to D4"],
  ["sander-shaper", "Sander → Shaper Workstation (passes the saw port)", "D4 to D2"],
  ["sander-saw", "Sander → Festool CSC SYS 50", "D4 to D3"],
];
export const TESTS: ItemSpec[] = [
  T("mf-center", "Manual fitting", "Three openings are centered on one common centerline", "Each socket centered on the line.", "Make a sample hole in scrap first. Nominal hose sizes are not cut diameters."),
  T("mf-overlap", "Manual fitting", "No overlap between adjacent openings when the vacuum inlet is centered", "The inlet never overlaps a neighboring opening."),
  T("mf-seal", "Manual fitting", "Seal is adequate at each fixed port", "Pickup and leakage acceptable with the CT 15 alone.", "Stop the extractor and let suction decay before moving. Disconnect power before adjusting."),
  T("mf-drag", "Manual fitting", "Drag recorded in both directions, straight and with the hose bent as installed", "Starting force, running force and any binding written down.", "Spring scale, pulling parallel to the guides."),
  T("mf-clear", "Manual fitting", "Hose clearance and drift after release checked", "Hose never kinks or snags; the plate stays where it is released."),
  T("ui-single", "Uno input test", "D2, D3 and D4 each read LOW when only that switch is pressed", "LOW only for the pressed switch.", "USB only, motors disconnected. DustPorts.ino at 115200 baud."),
  T("ui-together", "Uno input test", "D2, D3 and D4 pressed together", "All three read LOW together."),
  T("ui-limits", "Uno input test", "Left (D5) and right (D6) travel sense each tested alone", "HIGH when the limit is reached or the wire is open; LOW when clear.", "Needs the revised input test; the current DustPorts.ino covers D2–D4 only."),
  T("ui-cam", "Uno input test", "Cam-released input (A0) tested alone", "LOW only when the cam is physically released; a press needs a leave-and-return transition."),
  T("dr-dir", "Drive", "Direction is correct with the motor uncoupled", "DIR matches the intended travel direction."),
  T("dr-iso", "Drive", "Motor isolated before coupling", "No movement can occur while the coupler is being fitted."),
  T("dr-slow", "Drive", "Guarded slow travel with the vacuum disconnected", "Smooth travel, no binding, no missed steps heard.", "Pinch points guarded."),
  T("dr-room", "Drive", "Stopping room verified at both ends", "Travel stops before the hard stop at each end."),
  T("dr-open", "Drive", "An open limit wire stops motion", "Motion stops and a fault latches."),
  T("dr-cutoff", "Drive", "Both directional cutoffs work independent of firmware", "Each cutoff stops its own direction with the firmware disabled."),
  T("dr-power", "Drive", "Loss of power stops the slide safely", "No coasting into a stop and no movement on return of power."),
  ...pairs.map(([k, label, io]) => T(`rt-${k}`, "Six routes", label, "Lands within the calibrated window and the target input reads LOW at rest.", `Inputs ${io}. Log trigger position, settled error, time and leakage.`)),
  T("rt-both", "Six routes", "Every pair repeated from both directions with the hose installed", "Same result approaching from either side."),
  T("pr-force", "Presser", "MAN force and travel measured", "Values recorded in Measurements."),
  T("pr-dummy", "Presser", "Cam tested on a dummy button first", "Clean press and release with no jam."),
  T("pr-release", "Presser", "Release proven, with clearance at rest", "Cam leaves the button clear and the release input returns."),
  T("pr-boot", "Presser", "No boot tap", "Nothing moves at power-up or reset, including D13 toggling at boot.", "Hardware inhibition of presser power until safely armed."),
  T("pr-over", "Presser", "No overtravel", "The cam never presses past the calibrated angle."),
  T("pr-manual", "Presser", "Manual controls accessible; unplugged extractor fit checked", "The hardware disconnect and MAN are reachable. Fit checked before any live test."),
  T("mo-states", "Monitor", "Standby, running and spin-down each read correctly", "Separate valid bands for each."),
  T("mo-unplug", "Monitor", "An unplugged sensor reads as invalid", "Invalid range detected, not read as stopped."),
  T("mo-manual", "Monitor", "A manual change at MAN is picked up", "The displayed state follows the extractor."),
  T("mo-standby", "Monitor", "Standby can be told apart from loss of power", "If not, auto-start stays disabled until readiness is independently verified."),
  T("in-missed", "Integration", "Missed message", "No action taken; a fault or retry is reported."),
  T("in-dup", "Integration", "Duplicate message", "A repeated ID returns status without a second press."),
  T("in-busy", "Integration", "Busy command", "Rejected or queued by the rules, never overlapping."),
  T("in-sensor", "Integration", "Sensor failure", "Blocks automatic toggles."),
  T("in-stall", "Integration", "Stalled travel", "Detected by timeout or window; motion stops."),
  T("in-reset", "Integration", "Reset in the middle of a press", "No further presses; bounded local retract only if safe."),
  T("in-link", "Integration", "Lost link", "Motion stops; no pending action is replayed on reconnect."),
  T("in-blind", "Integration", "No blind toggle and no automatic resume", "Confirmed after every fault above."),
  T("in-live", "Integration", "Live test", "Only after every dry test above passes."),
  ...PRINTS.map((p) => T(`fit-${p.key}`, "Printed part fit tests", `${p.name}: fit test`, "Fits the real part with no forcing.", "Record the key dimensions under Measurements before printing again.")),
  ...(["shaper", "saw", "sander"] as const).map((s, i) => T(`port-${s}`, "Route confirmation", `Port confirmation switch reads LOW when the slide is centered here (${["D2", "D3", "D4"][i]})`, "LOW only in the calibrated window.", "NO to input, COM to GND, INPUT_PULLUP.", s)),
];

export const NOTES: ItemSpec[] = [
  {
    key: "n-scope", scope: "selector", kind: "note", title: "Local-only operation",
    detail: "BuildLab documents the build and stores measurements. All machine operation runs locally and offline. Do not add web motion controls, remote starts, lift hardware or cabinet geometry. Keep the workbench as a separate linked project. Never start a woodworking tool.",
  },
  {
    key: "n-archived", scope: "selector", kind: "note", title: "Plans replaced by this revision",
    detail: "Archived, not deleted, with their records and actual costs kept: the rotary dial, the Mega, the standalone ESPHome controller, the purchased linear actuator, the DC motor with H-bridge, the potentiometer, the magnet sensors, the rod kit, the printed stage base, the servo plan and the duplicate 42CH board. Archived parts are left out of active estimates. The MG90S stays as an optional fallback if the cam fails testing. Router and General Hose stay inactive.",
  },
  {
    key: "n-power", scope: "selector", kind: "note", title: "Power and wiring rules",
    detail: [
      "Use short sensor wiring away from motor leads.",
      "Power the ULN2003 motor branch from regulated 5 V. Power the DRV8825 motor input from the fused 12 V branch.",
      "Provide a proper board supply for each controller and prevent USB backfeed. Join low-voltage signal grounds where required.",
      "Verify polarity before energizing. Use local bulk capacitance at VMOT, for example 100 µF 35 V if appropriate for this carrier.",
      "Set the driver current limit using the actual board formula and a meter. Start conservatively and monitor the temperature. Disconnect power before moving plugs.",
    ].join("\n"),
  },
  {
    key: "n-pins", scope: "selector", kind: "note", title: "Pins left alone on the Uno",
    detail: "D0 and D1: USB serial, kept for programming and diagnostics. A4 and A5: reserved for extra feedback or an alternate link. A2 and A3 carry the proposed low-speed software UART to the touchscreen (Uno RX and TX) and need a bench test under motion. A1 is a proposed supervised analog input for the vacuum monitor; finalize it after the monitor is chosen. This map replaces the earlier D2–D4 motor assignment, so update diagrams, code constants and labels together.",
  },
  {
    key: "n-ui", scope: "selector", kind: "note", title: "Touchscreen interface (planned, not built)",
    detail: [
      "Use the vendor display example first, then Arduino-compatible LVGL if supported. Landscape 320 × 240 preview with three large route tiles, explicit Vacuum ON and OFF, Home, Stop and a status strip.",
      "Show selected, moving, confirmed, running, stopped, unknown and fault with text as well as color. Show the last confirmed port separately during travel. Stop stays visible; it is a software request, separate from the physical disconnect.",
      "A tap selects a route. Offer Route only and Route + start as deliberate actions. Require local confirmation that tools are stopped and any lifts are stationary before changing routes. Manual operation of MAN must update the displayed state. There is no fourth port for Off.",
    ].join("\n"),
  },
  {
    key: "n-protocol", scope: "selector", kind: "note", title: "Local link protocol (planned, not built)",
    detail: [
      "Bounded newline-delimited messages with a session ID, an increasing request ID, a command, an argument and a checksum. Begin bench tests at 9600 baud.",
      "Commands: STATUS, HOME, ROUTE, ROUTE_START, VAC_ON, VAC_OFF, STOP, RESET_FAULT. Reply with an acknowledgement, then completion or a fault with the actual route, vacuum state, cam status and reason.",
      "Reject malformed, stale, conflicting or duplicate actions. A repeated ID returns status without a second press. Keep a heartbeat and expire stale sessions. Use nonblocking tasks and fixed buffers. Verify worst-case pulse timing during serial traffic and change the transport if timing fails. Never replay pending actions on reconnect.",
    ].join("\n"),
  },
  ...[
    ["Boot disarmed", "Boot disarmed with outputs inhibited. Read the switches and the monitor. Never move, home or tap MAN automatically at startup. If the cam is away from release, require isolated manual recovery before arming."],
    ["Homing", "Home only on a local request with the vacuum confirmed off and the cam released. Use a bounded slow seek, a controlled backoff and a repeat approach. Check the actual switch transitions and direction. A limit already open at startup needs inspection. Never bypass a cutoff to home."],
    ["Changing routes", "Changing routes needs a verified stopped vacuum. If it is running, press MAN once, verify stopped and wait for suction to decay. Block moves on uncertain state. While commissioning with the extractor physically disconnected, allow only supervised dry tests with the presser disabled."],
    ["Moving", "Move with limited acceleration. Allow no port between stations and ignore the intermediate saw signal on the full traverse. Stop on contradictory switches, an unexpected sequence, a missed position window, a timeout, an end cutoff or link loss. Require one stable target input within its calibrated window at rest before reporting success. A stepper can stall undetected between switches, so keep travel bounded and timed."],
    ["Route only, Route + start, OFF", "Route only leaves extraction off after a move. For a route already confirmed, leave the current state unchanged. Route + start or Vacuum ON needs verified alignment, confirmed standby and healthy feedback. Already running means no additional press. OFF leaves the plate aligned and presses only if running. Unknown feedback blocks automatic toggles."],
    ["Pressing MAN", "Start at a verified release, rotate through a calibrated limited angle, then reverse to release. Require the release input to clear and return within deadlines. Verify the requested vacuum state after it settles. Never repeat a failed toggle. On a communication fault during a press, inhibit further presses and allow only a bounded local retract if safe. The hardware disconnect always takes priority. A stuck cam needs manual recovery."],
    ["Stop and faults", "Stop cancels motion and queued starts. Display the actual vacuum state separately. Faults latch with a clear recovery action and clear only after inspection and local acknowledgement. Re-home after position loss. No automatic restart on restored power or communication."],
  ].map(([t, d], i) => ({ key: `rule-${i + 1}`, scope: "selector" as const, kind: "note" as const, title: `Local control rule ${i + 1}: ${t}`, detail: d })),
  { key: "r-video", scope: "selector", kind: "reference", title: "Wood and PVC selector video (fabrication reference)", detail: "Keep magnets out of the assembly.", url: "https://www.youtube.com/watch?v=KzF3f_5afFY" },
  { key: "r-stage", scope: "selector", kind: "reference", title: "Original MakerWorld linear stage (reference only)", detail: "Do not assume the older 290 mm print or its hole template fits the extrusion.", url: "https://makerworld.com/en/models/2841562-linear-stage" },
  { key: "r-pololu", scope: "selector", kind: "reference", title: "Pololu driver precautions (DRV8825)", detail: "Read before wiring or changing plugs.", url: "https://www.pololu.com/product/2132" },
  { key: "r-uno", scope: "selector", kind: "reference", title: "Arduino Uno R3 documentation", url: "https://docs.arduino.cc/hardware/uno-rev3/" },
  { key: "r-lmyn", scope: "selector", kind: "reference", title: "LM YN extension board (supplier listing)", url: "https://www.amazon.com/dp/B01LWO9DI7" },
];

/* ------------------------------------------------------------------ build sequence (phases = acceptance stages) */

export type StepSpec = { key: string; title: string; instructions: string };
export type PhaseSpec = { key: string; name: string; criteria: string; dependsOn: string[]; steps: StepSpec[] };
const S = (key: string, title: string, instructions: string): StepSpec => ({ key, title, instructions });
export const PHASES: PhaseSpec[] = [
  {
    key: "manual", name: "Manual fitting", criteria: ACCEPTANCE["Manual fitting"], dependsOn: [],
    steps: [
      S("mf1", "Lay out the three fittings and make a sample hole", "Use the actual fittings, clamps, a flat scrap panel, pencil, ruler, straightedge, sliding square and spring scale. Unplug the CT 15 and leave the motor disconnected. Lay the three fittings in a row with the clamp screws. Measure each socket where it enters the panel and the widest outside envelope where hardware could collide. Make a sample hole in scrap."),
      S("mf2", "Mark the common centerline and the port spacing", "Trial spacing is 80 mm between centers. Allow room for the sealing face, clamp access and edge fasteners. Widen it if needed. Check the vacuum inlet cannot overlap a neighboring opening when centered."),
      S("mf3", "Build the faceplate and the sliding plate", "One flat wood faceplate with the three fixed ports. One smooth sliding plate with the CT hose inlet, two parallel guides and two adjustable retaining strips. Shim until the faces stay together and slide freely. Keep screw heads clear. Capture the plate at both extremes. Leave one strip removable for cleaning."),
      S("mf4", "Mark the three positions and measure the drag", "Support the moving hose in a slack loop. Mark all three fully aligned positions on the fixed guide. With suction off, pull the plate parallel to its guides with the spring scale in both directions. Record peak starting force, running force and any binding. Repeat with the hose bent as installed. Check for drift after release."),
      S("mf5", "Check pickup and leakage at each position", "Secure each position by hand and check pickup and leakage with the CT 15 alone. Stop it and let suction decay before moving. Disconnect power again before adjusting. Leave powered motion pending until the manual slide passes."),
    ],
  },
  {
    key: "input", name: "Uno input test", criteria: ACCEPTANCE["Uno input test"], dependsOn: ["manual"],
    steps: [
      S("ui1", "Connect the Uno over USB only", "Motors disconnected. Nothing else powered."),
      S("ui2", "Run the existing DustPorts.ino switch test at 115200 baud", "Keep the existing sketch compatible. It covers D2–D4."),
      S("ui3", "Test the two limits and the cam input with the revised input test", "The revised input test is not written yet (see the review list). D5, D6 and A0 need it."),
    ],
  },
  {
    key: "drive", name: "Drive", criteria: ACCEPTANCE.Drive, dependsOn: ["manual", "input"],
    steps: [
      S("dr1", "Draw the motor, coupler, supports, nut, blocks and stops at both travel extremes", "Do this before drilling. Required usable travel equals the measured first-to-last span plus stopping and adjustment room at each end. Check thread engagement, actual block travel and hose clearance independently."),
      S("dr2", "Mount the rails parallel to the selector", "Use a compliant slotted link so the guides cannot fight each other. Shield the screw from sawdust and leave cleaning access."),
      S("dr3", "Record the screw lead, step angle and driver jumpers", "Initial calibration: 200 full steps per revolution, 1/8 microstepping, 8 mm lead gives 200 pulses/mm. Verify before relying on it."),
      S("dr4", "Set the DRV8825 current limit", "Use the actual board formula and a meter. Start conservatively and monitor the temperature."),
      S("dr5", "Check direction uncoupled, then couple and test slowly", "Isolate before coupling. Guard the pinch points. Vacuum disconnected."),
    ],
  },
  {
    key: "routes", name: "Six routes", criteria: ACCEPTANCE["Six routes"], dependsOn: ["drive"],
    steps: [
      S("rt1", "Calibrate the centered coordinates from a repeatable home datum", "Step counts estimate position. There is no continuous encoder."),
      S("rt2", "Run all six ordered pairs, both directions, hose installed", "Log trigger positions, settled errors, times and leakage."),
    ],
  },
  {
    key: "presser", name: "Presser", criteria: ACCEPTANCE.Presser, dependsOn: ["input"],
    steps: [
      S("pr1", "Measure the MAN button force and travel", "Unplug the CT 15 first."),
      S("pr2", "Test the cam on a dummy button", "Then check the fit on the unplugged extractor before any live test."),
      S("pr3", "Prove release, rest clearance, no boot tap and no overtravel", "Hardware inhibition of presser power until safely armed. D13 may toggle at boot."),
    ],
  },
  {
    key: "monitor", name: "Monitor", criteria: ACCEPTANCE.Monitor, dependsOn: ["input"],
    steps: [
      S("mo1", "Choose the isolated vacuum running-state monitor", "Not chosen yet. It must tell running, stopped and invalid apart. No exposed mains wiring."),
      S("mo2", "Verify standby, running, spin-down, an unplugged sensor and manual changes", "If standby cannot be told from loss of power, keep auto-start disabled."),
    ],
  },
  {
    key: "integration", name: "Integration", criteria: ACCEPTANCE.Integration, dependsOn: ["routes", "presser", "monitor"],
    steps: [
      S("in1", "Build the touchscreen interface and the local link", "Not built yet. Verify worst-case pulse timing during serial traffic."),
      S("in2", "Run the dry fault simulations, then the live test", "Live only after the dry tests pass."),
    ],
  },
];

/* ------------------------------------------------------------------ 3. Uno wiring proposal */

export const GPIO_CONFIG = "Dust selector: Uno R3 map (revision 2, proposal)";
export const BOARD = { name: "Arduino Uno R3", boardKey: "arduino-uno-r3", referenceUrl: "https://docs.arduino.cc/hardware/uno-rev3/" };
export type PinSpec = {
  key: string; scope: Scope; gpio: number; label: string; signal: string; fn: "digital_input" | "digital_output" | "limit_switch" | "stepper_step" | "stepper_dir" | "analog_input" | "uart_rx" | "uart_tx";
  pull?: "none" | "up" | "down"; activeLow?: boolean; boot?: "unknown" | "low" | "high" | "hi_z"; notes: string;
};
export const PINS: PinSpec[] = [
  { key: "d2", scope: "shaper", gpio: 2, label: "D2", signal: "Shaper port confirmation", fn: "digital_input", pull: "up", activeLow: true, notes: "NO to input, COM to GND, INPUT_PULLUP. LOW means the switch is pressed." },
  { key: "d3", scope: "saw", gpio: 3, label: "D3", signal: "Saw port confirmation", fn: "digital_input", pull: "up", activeLow: true, notes: "NO to input, COM to GND, INPUT_PULLUP. LOW means the switch is pressed." },
  { key: "d4", scope: "sander", gpio: 4, label: "D4", signal: "Sander port confirmation", fn: "digital_input", pull: "up", activeLow: true, notes: "NO to input, COM to GND, INPUT_PULLUP. LOW means the switch is pressed." },
  { key: "d5", scope: "selector", gpio: 5, label: "D5", signal: "Left / home travel sense (NC)", fn: "limit_switch", pull: "up", notes: "NC to input, COM to GND, INPUT_PULLUP. HIGH means limit or open circuit. Independent cutoffs remain required." },
  { key: "d6", scope: "selector", gpio: 6, label: "D6", signal: "Right travel sense (NC)", fn: "limit_switch", pull: "up", notes: "NC to input, COM to GND, INPUT_PULLUP. HIGH means limit or open circuit. Independent cutoffs remain required." },
  { key: "d7", scope: "selector", gpio: 7, label: "D7", signal: "DRV8825 STEP", fn: "stepper_step", boot: "low", notes: "Verify on the actual board." },
  { key: "d8", scope: "selector", gpio: 8, label: "D8", signal: "DRV8825 DIR", fn: "stepper_dir", boot: "low", notes: "Verify direction uncoupled first." },
  { key: "d9", scope: "selector", gpio: 9, label: "D9", signal: "DRV8825 nENABLE (active low)", fn: "digital_output", activeLow: true, boot: "hi_z", notes: "Verify the active-low enable. The hardware default must be disabled through reset." },
  { key: "d10", scope: "selector", gpio: 10, label: "D10", signal: "ULN2003 IN1", fn: "digital_output", boot: "low", notes: "Verify the coil sequence for the 28BYJ-48." },
  { key: "d11", scope: "selector", gpio: 11, label: "D11", signal: "ULN2003 IN2", fn: "digital_output", boot: "low", notes: "Verify the coil sequence." },
  { key: "d12", scope: "selector", gpio: 12, label: "D12", signal: "ULN2003 IN3", fn: "digital_output", boot: "low", notes: "Verify the coil sequence." },
  { key: "d13", scope: "selector", gpio: 13, label: "D13", signal: "ULN2003 IN4", fn: "digital_output", boot: "unknown", notes: "D13 may toggle at boot (onboard LED). Provide hardware inhibition of presser power until safely armed and prove no startup movement." },
  { key: "a0", scope: "selector", gpio: 14, label: "A0", signal: "Cam released", fn: "digital_input", pull: "up", activeLow: true, notes: "Digital input with pull-up, NO to ground when physically released. Require a leave-and-return transition per press." },
  { key: "a1", scope: "selector", gpio: 15, label: "A1", signal: "Vacuum monitor (proposed)", fn: "analog_input", notes: "Proposed supervised analog signal with separate valid bands and an invalid range. Finalize after the monitor is chosen. Bands are not configured." },
  { key: "a2", scope: "selector", gpio: 16, label: "A2", signal: "Uno RX from touchscreen (proposed)", fn: "uart_rx", notes: "Proposed low-speed software UART through level conversion. Bench-test the timing under motion." },
  { key: "a3", scope: "selector", gpio: 17, label: "A3", signal: "Uno TX to touchscreen (proposed)", fn: "uart_tx", notes: "Proposed low-speed software UART through level conversion. Bench-test the timing under motion." },
];

/* ------------------------------------------------------------------ review list */

export type ReviewSpec = { key: string; scope: Scope; kind: ReviewKind; subject: string; detail: string; part?: string };
const R = (key: string, kind: ReviewKind, subject: string, detail: string, part?: string, scope: Scope = "selector"): ReviewSpec => ({ key, scope, kind, subject, detail, part });
export const REVIEWS: ReviewSpec[] = [
  R("cart", "verify", "Cart items are selected, not bought", "A cart screenshot means selected, pending confirmation. Mark each part In cart until the order is confirmed, then Ordered. Any newer purchase record you already have is kept as it is."),
  R("owned", "verify", "Confirm what you own", "Only the Uno R3, the NEMA 17 and the 5 V 28BYJ-48 are confirmed owned. Check the ULN2003 driver board in particular."),
  R("prices", "missing", "No prices, pack prices or suppliers beyond the links given", "Costs are left blank, not guessed. Parts without a price are left out of the totals and counted."),
  R("touch-pcb", "verify", "XH-32S board documentation", "Check the actual PCB revision, display and touch controllers, the vendor example, the serial pins that are free and the cable before assigning any ESP32 GPIO. No ESP32 pin is configured.", "touchscreen"),
  R("uart-xlate", "verify", "UART level translation", "Confirm a design that keeps Uno 5 V outputs off the ESP32 inputs, with two independent directions and a shared signal ground.", "uart"),
  R("nema-label", "verify", "NEMA 17 label, coil pairs and shaft", "Expected 42 × 40 mm class, 1.7 A per phase, 1.8° step, 5 mm shaft. Read them from the motor.", "nema17"),
  R("drv-board", "verify", "LM YN board and DRV8825 carrier", "Confirm the package contents (budget them separately unless it says both), the labels and orientation, ENABLE, RESET, SLEEP, the microstep settings and the current-sense resistors on the actual boards.", "drv8825"),
  R("uln-owned", "missing", "ULN2003 driver ownership", "Not confirmed in the brief. Match the motor connector and coil sequence.", "uln2003"),
  R("screw", "verify", "Lead screw advance and ends", "Verify 8 mm per revolution, the usable thread length and the end machining.", "leadscrew"),
  R("coupler", "conflict", "Coupler bore", "The 5 × 6 mm variant from the cart will not fit an 8 mm screw end. Use 5 × 8 mm if the shaft and screw end measure 5 mm and 8 mm.", "coupler"),
  R("thrust", "verify", "Axial retention", "A KP08 alone does not establish axial retention. Use a fixed thrust support and a floating radial support sized to the actual screw ends, and keep thrust off the motor.", "supports"),
  R("extrusion", "assumption", "Extrusion length", "400 mm is preferred for mounting room. The 300 mm cart option stays only if a dimensioned layout passes.", "extrusion"),
  R("switch-contacts", "verify", "Roller switch contact reliability", "Verify contact reliability at logic current. Count the mounting holes before ordering.", "rollers"),
  R("monitor-choice", "missing", "Vacuum monitor not chosen", "Pick an isolated monitor that tells running, stopped and invalid apart. Verify standby separately. Until then A1 and its bands stay unconfigured.", "vacmon"),
  R("standby", "verify", "Standby versus power loss", "If standby cannot be told from loss of power, keep auto-start disabled until readiness is independently verified."),
  R("power", "verify", "Simultaneous loads and startup margin", "Confirm the 12 V 5 A supply and the 5 V 3 A converter against the combined load at startup.", "power"),
  R("travel", "assumption", "200 mm travel and 80 mm spacing are trial values", "The tutorial's original 150 mm travel is too short for the 160 mm example span. Measure the actual port centers before drilling."),
  R("ppm", "assumption", "200 pulses/mm is an initial value", "Calibrate from the real centered coordinates and a repeatable home datum. Step counts estimate position only."),
  R("limits-sketch", "missing", "Revised input test sketch", "The existing DustPorts.ino covers D2–D4. Testing D5, D6 and A0 needs a revised input test that does not exist yet. Bring your current DustPorts.ino if you want it kept compatible."),
  R("d13", "hold", "D13 may toggle at boot", "Provide hardware inhibition of presser power until safely armed, and prove no startup movement before connecting the cam motor."),
  R("firmware", "missing", "Firmware, simulator, touchscreen preview and bench-test report not built", "This update covers the records and the manual stage. Uno and ESP32 firmware folders, protocol notes, the state simulator and the touchscreen preview come later. Nothing here has been compiled or run on real boards."),
  R("cut-dims", "missing", "Wood parts have no dimensions yet", "Faceplate, sliding plate, guides and strips need sizes from the fitting step."),
  R("print-dims", "missing", "Printed parts have no dimensions yet", "Each printed part has a dimensions row and a fit test. Fill them in from the real parts."),
  R("mg90s", "hold", "MG90S servo is an optional fallback", "Do not order it unless the cam fails testing."),
  R("workbench", "verify", "Workbench stays a separate project", "No lift hardware or cabinet geometry belongs in this project."),
];
export const OLD_GPIO_REVIEW: ReviewSpec = R("old-gpio", "verify", "Earlier pin assignments exist", "This project already had pin assignments from the earlier plan. They were not changed. The Uno map in this revision replaces the earlier D2–D4 motor assignment, so remove or retire the old rows in the GPIO tab and check nothing is on the same pin twice.");
export const WORKBENCH_REVIEW = { key: "dust-superseded", subject: "Dust Collection module superseded by the standalone Dust Collection project", detail: "The standalone Dust Collection project (revision dust-selector-uno-v2) replaces this module's older one-dial hose-selector design. This module was left as it is." };
