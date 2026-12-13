import type { WorkshopTemplate, TplFirmware } from "./template-types";

// Smart Workbench, imported from "One-Dial Workbench v2" (9 pages, dimensions in inches) and Servo-Bench-Test.yaml.
// Everything below comes from those two documents. Where they leave something out, nothing is invented: the gap is written
// as a review item instead. Values given in inches are entered in inches as written.
const PDF = "One-Dial Workbench v2";
const p = (n: number | string) => `${PDF}, p. ${n}`;

export const SMART_WORKBENCH_NAME = "Smart Workbench";
export const LIFT_MODULES = ["saw", "shaper", "sander"] as const;

// The servo bench test. The original file was pasted in chat and is not stored with the project files, so this is written back from
// its described contents (board, pin, 50 Hz output, levels, press script, switch filter). Replace it with the original as a new version.
const BENCH_YAML = `# Servo-Bench-Test.yaml  (standalone bench test, spare ESP32-S3-DevKitC-1)
# REBUILT FROM THE DESCRIPTION, NOT THE ORIGINAL FILE. Paste the original over this as a new version before flashing.
# Disconnect lift and gate drivers, unplug the CT 15, and start with the servo horn removed.
# Keep this test firmware off the installed system: no vacuum feedback, gate checks or safety interlocks.
esphome:
  name: servo-bench-test

esp32:
  board: esp32-s3-devkitc-1
  framework:
    type: esp-idf

output:
  - platform: ledc
    pin: GPIO4
    id: servo_pwm
    frequency: 50Hz

servo:
  - id: bench_servo
    output: servo_pwm
    min_level: 5%
    idle_level: 7.5%
    max_level: 10%
    restore: false

script:
  - id: test_press
    then:
      - servo.write:
          id: bench_servo
          level: 0%
      - delay: 500ms
      - servo.write:
          id: bench_servo
          level: 5%
      - delay: 250ms
      - servo.write:
          id: bench_servo
          level: 0%
      - delay: 750ms
      - servo.detach: bench_servo

binary_sensor:
  - platform: gpio
    pin:
      number: GPIO5
      mode: INPUT_PULLUP
      inverted: true
    name: "Test press"
    filters:
      - delayed_on: 35ms
      - delayed_off: 35ms
    on_press:
      - script.execute: test_press
`;

const FIRMWARE: TplFirmware[] = [
  { module: "vacuum", name: "Servo bench test", kind: "component_test", filename: "Servo-Bench-Test.yaml", notes: "Servo only, on a spare board. Never install this on the workbench controller.", content: BENCH_YAML, versionNote: "Rebuilt from the description of the pasted file. Replace with the original." },
];

export const SMART_WORKBENCH: WorkshopTemplate = {
  id: "smart-workbench",
  name: SMART_WORKBENCH_NAME,
  description: "One round dial and display that select a station and set a target. Three independent lift bays (table saw, shaper, sander), a CT 15 vacuum button pusher and a sliding hose selector, all run from an ESP32-S3 in the cabinet.",
  objective:
    "One-dial workbench: a round touchscreen dial (Shaper, CSC SYS 50, Sander, Dust) on a fixed front panel with a guarded hold-to-run button and a latching emergency stop. A main ESP32-S3 runs the sequence.\n\n" +
    "Keep physical movement locally controlled, with independent hardware safety interlocks. The workbench must remain functional without internet, Supabase or BuildLab connectivity.\n\n" +
    `Imported from ${PDF} (preliminary sizing) and Servo-Bench-Test.yaml. Open questions are on the Review list.`,
  modules: [
    { key: "main", name: "Main Controller", purpose: "ESP32-S3 that runs the sequence, power distribution and safety circuit, and the GPIO assignments for every other module.", overview: "The main ESP32 runs the sequence; the rotary display only selects commands. Keep motor power separate from logic power and never feed 12 V into an ESP32 GPIO. Size the supply, fuses and wiring from documented motor currents and cable runs." },
    { key: "dial", name: "Rotary Display", purpose: "Central round touchscreen: turn to browse, tap to select, tap again to arm, then a fresh press of the physical hold-to-run button.", overview: "Four modes: Shaper (work height or store), CSC SYS 50 (flush or store), Sander (work height or store) and Dust (Shaper, Saw, Sander or Off). Dial, guarded hold-to-run button and latching E-stop sit on a fixed front panel clear of the moving tops. Show actual and requested states separately, with words as well as color." },
    { key: "vacuum", name: "Vacuum Controller", purpose: "A servo taps the MAN button on the Festool CT 15; a motor-state monitor reports whether it is really running.", overview: "MAN is a toggle, so a missed press, manual operation or a controller restart can change the expected state. Prove the servo alone on the bench first, then fit and calibrate the bracket, then add monitoring and the slider. Never retry a toggle automatically and never infer vacuum state from the last button command." },
    { key: "dust", name: "Dust Collection", purpose: "Sliding hose selector: the vacuum hose moves over one of three fixed tool inlets, driven by a 12 V actuator.", overview: "The vacuum hose moves over one selected inlet. All three tool hoses stay fixed. Three Hall switches confirm the port; two independent hardwired cutoffs stop overtravel. With no known position at boot, require manual alignment under isolation and never start a blind search." },
    { key: "saw", name: "Table Saw Lift", purpose: "Direct lift for the Festool CSC SYS 50 table saw: stored, in transit, or at work height and locked.", overview: "One of three independent lift bays with a removable cover. Size from the measurements, not from the example numbers: the saw example in the guide assumes a 36 in bench and a 3/4 in cover." },
    { key: "shaper", name: "Shaper Lift", purpose: "Lift for the whole Shaper Workstation, with open space below the front clamping face.", overview: "Measured height of the Workstation surface is shown on the display. Do not assume a 12 in stroke. Build one guided carriage as a full-size mock-up and verify a long vertical board at both working heights." },
    { key: "sander", name: "Sander Lift", purpose: "Adjustable sander platform with a marked reference height on the machine.", overview: "On hold: the guide says not to order the sander lift yet. First verify the sander model, work surface, vibration and hose routing." },
    { key: "cabinet", name: "Cabinet", purpose: "Stationary woodworking cabinet that houses the lifts, controller and power.", overview: "Braced base, leveling feet, three removable panels, fixed ledges, locating pins, flush pulls and cover retainers. The guide gives no cabinet dimensions yet." },
  ],
  parts: [
    // controls and controller
    { name: "Rotary touchscreen, 1.28 in round (IDEAQUX 240 × 240)", manufacturer: "IDEAQUX", model: "Amazon B0HFS1QWSB", sharing: "per_module", use: { dial: 1 }, spec: "provisional", specSource: p(1), compat: "unchecked", compatNote: "Verify firmware and connector access first. Pin voltages are not known.", notes: "Candidate. Obtain the matching schematic, example firmware and recovery instructions before flashing." },
    { name: "ESP32-S3 development board (main controller)", manufacturer: "Espressif", model: "ESP32-S3-DevKitC-1 (variant not chosen)", sharing: "shared", use: { main: 1, dial: 1, vacuum: 1, dust: 1 }, logicVolts: 3.3, spec: "provisional", specSource: p(2), compat: "unchecked", notes: "One board in the cabinet runs everything; the dial talks to it, ideally over a short wired UART. Choose an exposed pin layout with spare inputs and outputs." },
    { name: "USB supplies and test parts (set)", sharing: "per_module", use: { main: 1 }, spec: "provisional", specSource: p(2), notes: "Board-approved USB cables, breadboard, jumpers, LEDs with resistors, pushbutton and multimeter." },
    { name: "Power and distribution (set)", sharing: "shared", use: { main: 1, vacuum: 1, dust: 1, saw: 1, shaper: 1, sander: 1 }, supplyVolts: 12, spec: "provisional", specSource: p(2), compat: "unchecked", compatNote: "Supply size depends on documented motor currents and cable runs.", notes: "Enclosed 12 V supply, regulated logic supply, disconnect, branch fuses, terminals, cable carriers and strain relief. One set for the whole workbench." },
    { name: "Safety controls (set)", sharing: "shared", use: { main: 1, dial: 1, saw: 1, shaper: 1, sander: 1 }, spec: "provisional", specSource: p(2), compat: "unchecked", notes: "Hold-to-run control, latching E-stop, reset, monitored safety circuit and DC-rated power switching. Have the design reviewed before powered testing." },
    // lifts
    { name: "12 V linear actuator (lift)", manufacturer: "RVMARINEPAT (candidate)", model: "Amazon B0CX8Y49JN", sharing: "per_module", use: { saw: 1, shaper: 1, sander: 1 }, supplyVolts: 12, spec: "provisional", specSource: p(3), compat: "unchecked", compatNote: "Verify vertical dynamic rating, holding behavior, stall current and pin-to-pin lengths.", notes: "Candidate: 6 in stroke, 220 lb, 14 mm/s. Select by actual travel, mounting lengths, moving load and vertical duty rating. Do not assume a 12 in Shaper stroke. Do not order the sander lift yet." },
    { name: "Reversing motor driver (lift)", sharing: "per_module", use: { saw: 1, shaper: 1, sander: 1 }, logicVolts: 3.3, spec: "provisional", specSource: p(2), compat: "unchecked", compatNote: "Verify 3.3 V controls, startup and stall protection, continuous current and heat dissipation.", notes: "One per lift. Model not chosen." },
    { name: "Guided carriage (set)", sharing: "per_module", use: { saw: 1, shaper: 1, sander: 1 }, spec: "provisional", specSource: p(2), notes: "Rigid subframe, matched rails and bearing blocks, brackets, pins and retainers. Size for offset loads. Build one as a full-size mock-up first." },
    { name: "Supports and guards (set)", sharing: "per_module", use: { saw: 1, shaper: 1, sander: 1 }, spec: "provisional", specSource: p(2), notes: "Load-rated work locks, anti-drop protection throughout travel, pinch guards and lock confirmation sensors." },
    { name: "Travel limit switch", sharing: "per_module", use: { saw: 2, shaper: 2, sander: 2 }, spec: "provisional", specSource: p(2), notes: "Two travel limits per bay as a starting count." },
    { name: "Cover interlock switch", sharing: "per_module", use: { saw: 1, shaper: 1, sander: 1 }, spec: "provisional", specSource: p(2), notes: "One per bay as a starting count. Add guard monitoring as required." },
    { name: "Absolute linear position sensor", sharing: "per_module", use: { shaper: 1, sander: 1 }, spec: "provisional", specSource: p(2), compat: "unchecked", notes: "For Shaper and sander. The saw uses its two end states; add a third sensor only for numeric saw height." },
    // CT 15 pusher
    { name: "Positional servo (CT 15 button pusher)", manufacturer: "TowerPro", model: "MG90S", productUrl: "https://towerpro.com.tw/product/mg90s-3/", sharing: "per_module", use: { vacuum: 1 }, supplyVolts: 5, logicVolts: 3.3, spec: "provisional", specSource: p(4), compat: "unchecked", compatNote: "Verify the actual voltage and pin order. 3.3 V logic must work, otherwise add a non-inverting 3.3-to-5 V buffer.", notes: "Positional, with horns and center screw. Avoid continuous rotation." },
    { name: "Regulated 5 V supply for the servo", sharing: "per_module", use: { vacuum: 1 }, supplyVolts: 5, currentA: 3, spec: "provisional", specSource: p(4), compat: "unchecked", compatNote: "Check startup draw.", notes: "A dedicated 3 A buck converter from 12 V, or a regulated 5 V bench supply. Fused, enclosed DC source. Keep it off the ESP32 USB and 3.3 V rails." },
    { name: "Soft tip pad (TPU or silicone)", sharing: "per_module", use: { vacuum: 1 }, spec: "provisional", specSource: p(4), notes: "Rounded, compliant tip that stays inside the button perimeter." },
    { name: "Protective liner (CT 15 panel)", sharing: "per_module", use: { vacuum: 1 }, spec: "provisional", specSource: p(4) },
    { name: "Fixings: servo screws, 2 × M3 bolts, washers, locknuts", sharing: "per_module", use: { vacuum: 1 }, spec: "provisional", specSource: p(4), notes: "Use the supplied servo screws. Two M3 bolts, washers and locknuts for the slotted plate. Choose lengths after measuring." },
    { name: "Bench test harness (set)", sharing: "per_module", use: { vacuum: 1 }, spec: "provisional", specSource: p(4), notes: "ESP32-S3-DevKitC-1 (spare board), USB cable, momentary switch, servo extension, terminals, multimeter. The 10 kΩ resistors are listed separately." },
    { name: "ESP32-S3-DevKitC-1 (servo bench-test board)", manufacturer: "Espressif", model: "ESP32-S3-DevKitC-1", sharing: "per_module", use: { vacuum: 1 }, logicVolts: 3.3, spec: "provisional", specSource: p(4), compat: "unchecked", notes: "Spare board that runs Servo-Bench-Test.yaml. Not the main controller." },
    { name: "Resistor, 10 kΩ", sharing: "per_module", use: { vacuum: 3 }, spec: "provisional", specSource: `${p(4)}; ${p(7)}`, notes: "One servo-signal pull-down (GPIO4 to ground), plus one external pull-up to 3.3 V each for the RUN and HEALTHY inputs." },
    { name: "Motor-state monitor (enclosed, plug-through)", sharing: "per_module", use: { vacuum: 1 }, spec: "provisional", specSource: p(4), compat: "unchecked", compatNote: "Must be rated for the extractor motor and inrush, with isolated RUN and HEALTHY status.", notes: "Listed enclosed plug-through monitor. Leave the CT outlet empty. Have a qualified electrician handle any installation that needs access to mains conductors. Model not chosen." },
    // hose selector
    { name: "Linear actuator, 12 V, 200 mm (hose selector)", manufacturer: "ZVKV (candidate)", sharing: "per_module", use: { dust: 1 }, supplyVolts: 12, spec: "provisional", specSource: p(8), compat: "conflict", compatNote: "The guide gives two different ratings: 64 N at 15 mm/s (screenshot) and 32 N at 30 mm/s (text). Check the shipped label and current data.", notes: "200 mm candidate." },
    { name: "Motor driver carrier, Pololu DRV8874 #4035", manufacturer: "Pololu", model: "DRV8874 #4035", productUrl: "https://www.pololu.com/product/4035", sharing: "per_module", use: { dust: 1 }, supplyVolts: 12, logicVolts: 3.3, spec: "provisional", specSource: p(8), compat: "unchecked", compatNote: "Candidate for the gate only. Confirm current and thermal limits. Add DC branch protection and local supply capacitance per the carrier instructions. Set the current limit from verified motor data (VREF).", notes: "Tie PMODE low before wake. Remove the reversing rocker." },
    { name: "Digital Hall switch, 3.3 V compatible", sharing: "per_module", use: { dust: 3 }, logicVolts: 3.3, spec: "provisional", specSource: p(8), notes: "One per port (Shaper, saw, sander). Open-drain outputs pulled up to 3.3 V." },
    { name: "Retained magnet (slider)", sharing: "per_module", use: { dust: 1 }, spec: "provisional", specSource: p(8) },
    { name: "Hardwired travel cutoff (hose selector)", sharing: "per_module", use: { dust: 2 }, spec: "provisional", specSource: p(8), notes: "Two independent, direction-specific, rated for the motor circuit. Must stop overtravel before the printed parts collide while allowing safe retreat." },
    { name: "M5 heat-set inserts", sharing: "per_module", use: { dust: 10 }, spec: "provisional", specSource: p(8) },
    { name: "M5 × 20 bolts", sharing: "per_module", use: { dust: 6 }, spec: "provisional", specSource: p(8) },
    { name: "M5 × 30 countersunk bolts", sharing: "per_module", use: { dust: 4 }, spec: "provisional", specSource: p(8) },
    { name: "Compliant breakaway link, guard and adjustable end stops", sharing: "per_module", use: { dust: 1 }, spec: "provisional", specSource: p(8), notes: "Breakaway link in line with travel; guard; adjustable end stops." },
    // cabinet
    { name: "Stationary cabinet (set)", sharing: "per_module", use: { cabinet: 1 }, spec: "provisional", specSource: p(2), notes: "Braced base, leveling feet, three removable panels, fixed ledges, locating pins, flush pulls and cover retainers. See the cut list for the panels." },
  ],
  boards: [
    { id: "main", name: "Main controller (ESP32-S3)", boardKey: "esp32-s3-devkitc-1", esphomeBoard: "esp32-s3-devkitc-1" },
    { id: "bench", name: "Servo bench-test board (spare ESP32-S3)", boardKey: "esp32-s3-devkitc-1", esphomeBoard: "esp32-s3-devkitc-1" },
  ],
  pins: [
    { board: "bench", module: "vacuum", gpio: 4, signal: "Servo signal (bench test)", fn: "servo", pull: "down", logicVoltage: 3.3, notes: `Servo signal, often orange. 10 kΩ from signal to ground. ${PDF} p. 5. Confirm 3.3 V logic works; otherwise a non-inverting 3.3-to-5 V buffer.` },
    { board: "bench", module: "vacuum", gpio: 5, signal: "Test switch (bench test)", fn: "digital_input", pull: "up", inverted: true, activeLow: true, logicVoltage: 3.3, notes: "Momentary switch to GND. Test input only; keep released during startup. Separate from the lift safety control. YAML: INPUT_PULLUP, inverted, 35 ms filter." },
    { board: "main", module: "vacuum", gpio: 6, signal: "CT 15 RUN feedback", fn: "digital_input", pull: "none", logicVoltage: 3.3, notes: "Isolated dry contact to logic ground with an external 10 kΩ pull-up to 3.3 V. Closed means running. Never connect a voltage output here. Example pin from the guide (p. 7)." },
    { board: "main", module: "vacuum", gpio: 7, signal: "CT 15 HEALTHY feedback", fn: "digital_input", pull: "none", logicVoltage: 3.3, notes: "Second isolated contact to logic ground with its own external 10 kΩ pull-up to 3.3 V. Requires a valid, powered monitor. Example pin from the guide (p. 7)." },
    { board: "main", module: "vacuum", gpio: null, signal: "CT 15 servo signal", fn: "servo", logicVoltage: 3.3, notes: "Final pin not chosen. The bench test used GPIO4 on a separate board." },
    { board: "main", module: "dust", gpio: 8, signal: "Gate driver PH (direction)", fn: "motor_dir", pull: "none", logicVoltage: 3.3, bootState: "low", notes: "Example pin from the guide (p. 8): GPIO8 to PH." },
    { board: "main", module: "dust", gpio: 9, signal: "Gate driver EN", fn: "motor_pwm", pull: "none", logicVoltage: 3.3, bootState: "low", notes: "Example pin from the guide (p. 8): GPIO9 to EN. Hold low during boot." },
    { board: "main", module: "dust", gpio: 10, signal: "Gate driver SLEEP", fn: "digital_output", pull: "none", logicVoltage: 3.3, bootState: "low", notes: "Example pin from the guide (p. 8): GPIO10 to SLEEP. Hold low during boot." },
    { board: "main", module: "dust", gpio: 11, signal: "Selector position: Shaper (Hall)", fn: "digital_input", pull: "none", logicVoltage: 3.3, notes: "Open-drain output pulled up to 3.3 V (guide p. 8)." },
    { board: "main", module: "dust", gpio: 12, signal: "Selector position: Saw (Hall)", fn: "digital_input", pull: "none", logicVoltage: 3.3, notes: "Open-drain output pulled up to 3.3 V (guide p. 8)." },
    { board: "main", module: "dust", gpio: 13, signal: "Selector position: Sander (Hall)", fn: "digital_input", pull: "none", logicVoltage: 3.3, notes: "Open-drain output pulled up to 3.3 V (guide p. 8)." },
    { board: "main", module: "dust", gpio: 14, signal: "Gate driver FAULT", fn: "digital_input", pull: "none", logicVoltage: 3.3, notes: "3.3 V pull-up. Latch faults in the controller (guide p. 8)." },
    { board: "main", module: "dial", gpio: null, signal: "Dial UART TX", fn: "uart_tx", logicVoltage: 3.3, notes: "Short wired UART to the dial, if it exposes compatible pins. Pins and voltage levels unknown until the IDEAQUX schematic is obtained." },
    { board: "main", module: "dial", gpio: null, signal: "Dial UART RX", fn: "uart_rx", logicVoltage: 3.3, notes: "As above." },
    ...(["saw", "shaper", "sander"] as const).flatMap((m) => {
      const n = m === "saw" ? "Saw" : m === "shaper" ? "Shaper" : "Sander";
      return [
        { board: "main" as const, module: m, gpio: null, signal: `${n} lift upper travel limit`, fn: "limit_switch" as const, notes: "Pin not chosen. The hardwired stop must work on its own; this is for display and logging." },
        { board: "main" as const, module: m, gpio: null, signal: `${n} lift lower travel limit`, fn: "limit_switch" as const, notes: "Pin not chosen." },
        { board: "main" as const, module: m, gpio: null, signal: `${n} cover interlock`, fn: "digital_input" as const, notes: "Pin not chosen." },
        { board: "main" as const, module: m, gpio: null, signal: `${n} lift driver control`, fn: null, notes: "Signals depend on the driver chosen (3.3 V controls)." },
      ];
    }),
    { board: "main", module: "shaper", gpio: null, signal: "Shaper height sensor", fn: "analog_input", notes: "Absolute linear sensor. Type and interface not chosen." },
    { board: "main", module: "sander", gpio: null, signal: "Sander height sensor", fn: "analog_input", notes: "Absolute linear sensor. Type and interface not chosen." },
  ],
  measures: [
    // table saw (the guide's example numbers)
    { module: "saw", kind: "assumption", label: "Bench height (assumed)", inch: 36, status: "assumed", note: `Example value in the guide, p. 3.` },
    { module: "saw", kind: "assumption", label: "Cover thickness (assumed)", inch: 0.75, status: "assumed", note: "3/4 in cover assumed in the guide." },
    { module: "saw", kind: "measure", label: "Tool base to working surface (nominal)", inch: 8.98, status: "nominal", note: "Nominal, from the guide. Measure the real tool." },
    { module: "saw", kind: "measure", label: "Transport height (nominal)", inch: 11.65, status: "nominal", note: "Nominal, from the guide. Measure with attachments." },
    { module: "saw", kind: "setting", label: "Clearance under the obstruction", inch: 1, status: "assumed", note: "Clearance used in the guide's example." },
    { module: "saw", kind: "setting", label: "Actuator stroke (candidate)", inch: 6, status: "nominal", note: "RVMARINEPAT B0CX8Y49JN candidate." },
    { module: "saw", kind: "measure", label: "Floor to desired work surface", status: "to_measure" },
    { module: "saw", kind: "measure", label: "Moving weight including carriage", unit: "lb", status: "to_measure" },
    { module: "saw", kind: "measure", label: "Full operating width × depth", status: "to_measure" },
    { module: "saw", kind: "measure", label: "Space for hose and cable bends", status: "to_measure" },
    // shaper and sander: nothing recorded yet
    ...(["shaper", "sander"] as const).flatMap((m) => [
      { module: m, kind: "measure" as const, label: "Floor to desired work surface", status: "to_measure" as const },
      { module: m, kind: "measure" as const, label: "Tool base to working surface", status: "to_measure" as const },
      { module: m, kind: "measure" as const, label: "Stored height with attachments", status: "to_measure" as const },
      { module: m, kind: "measure" as const, label: "Moving weight including carriage", unit: "lb", status: "to_measure" as const },
      { module: m, kind: "measure" as const, label: "Full operating width × depth", status: "to_measure" as const },
      { module: m, kind: "measure" as const, label: "Space for hose and cable bends", status: "to_measure" as const },
    ]),
    // CT 15 bracket (the guide records these in mm)
    { module: "vacuum", kind: "measure", label: "Datum to MAN center, X", status: "to_measure", note: "Measure the angled panel directly; the product photo does not give hole spacing." },
    { module: "vacuum", kind: "measure", label: "Datum to MAN center, Y", status: "to_measure" },
    { module: "vacuum", kind: "measure", label: "MAN button width", status: "to_measure" },
    { module: "vacuum", kind: "measure", label: "MAN button depth", status: "to_measure" },
    { module: "vacuum", kind: "measure", label: "Travel to click", status: "to_measure", note: "Measure gently. Stop as soon as the button actuates." },
    { module: "vacuum", kind: "measure", label: "Servo ears and case, width", status: "to_measure" },
    { module: "vacuum", kind: "measure", label: "Servo ears and case, depth", status: "to_measure" },
    { module: "vacuum", kind: "measure", label: "Horn radius", status: "to_measure", note: "Start with a short horn." },
    { module: "vacuum", kind: "measure", label: "Horn rest gap", mm: 1, status: "nominal", note: "Guide: start with about 1 mm of clearance." },
    { module: "vacuum", kind: "calibration", label: "Final setting: Rest", unit: "ms", status: "to_measure" },
    { module: "vacuum", kind: "calibration", label: "Final setting: Press", unit: "ms", status: "to_measure" },
    { module: "vacuum", kind: "calibration", label: "Final setting: Hold", unit: "ms", status: "to_measure" },
    { module: "vacuum", kind: "calibration", label: "Final setting: clear on power loss", status: "to_measure", note: "Check box on the guide's form: yes or no." },
    { module: "vacuum", kind: "setting", label: "Servo signal frequency", text: "50", unit: "Hz", status: "nominal", note: "Servo-Bench-Test.yaml" },
    { module: "vacuum", kind: "setting", label: "Servo rest pulse", text: "1.50", unit: "ms", status: "nominal", note: "Starts at 1.50 ms (guide p. 5)." },
    { module: "vacuum", kind: "setting", label: "Bench press level", text: "5", unit: "%", status: "nominal", note: "About 1.525 ms for 250 ms. A small offset from center, not an angle or button force. Use −5% if movement is reversed." },
    { module: "vacuum", kind: "setting", label: "Bench press hold", text: "250", unit: "ms", status: "nominal", note: "Servo-Bench-Test.yaml" },
    { module: "vacuum", kind: "calibration", label: "Monitor: standby current", unit: "A", status: "to_measure" },
    { module: "vacuum", kind: "calibration", label: "Monitor: lowest running current", unit: "A", status: "to_measure", note: "Record at each suction setting." },
    { module: "vacuum", kind: "calibration", label: "Monitor: threshold", unit: "A", status: "to_measure", note: "Above maximum standby and below minimum running current." },
    { module: "vacuum", kind: "calibration", label: "Monitor: verified response", unit: "s", status: "to_measure" },
    // hose selector
    { module: "dust", kind: "measure", label: "Hose inside diameter (original)", mm: 32.5, status: "nominal", note: "Of the MakerWorld model. Test-print adapters for the actual mating diameters." },
    { module: "dust", kind: "setting", label: "Actuator stroke (candidate)", mm: 200, status: "nominal" },
    { module: "dust", kind: "measure", label: "Distance, first to last port center", status: "to_measure", note: "Mark each fully aligned center with suction off." },
    { module: "dust", kind: "measure", label: "Available pin spacing", status: "to_measure" },
    { module: "dust", kind: "measure", label: "Pull force through every detent, both directions", unit: "N", status: "to_measure" },
    { module: "dust", kind: "calibration", label: "Driver current limit (VREF)", unit: "A", status: "to_measure", note: "Set from verified motor data. The factory limit may be too high." },
    { module: "dust", kind: "calibration", label: "Selector move timeout", unit: "s", status: "to_measure", note: "Set from measured loaded travel and monitor response." },
    // dial
    { module: "dial", kind: "setting", label: "Display size", inch: 1.28, status: "nominal", note: "240 × 240 pixels, round." },
    // cabinet
    { module: "cabinet", kind: "measure", label: "Overall width", status: "to_measure" },
    { module: "cabinet", kind: "measure", label: "Overall depth", status: "to_measure" },
    { module: "cabinet", kind: "measure", label: "Overall height", status: "to_measure" },
    { module: "cabinet", kind: "measure", label: "Removable panel size (three panels)", status: "to_measure" },
  ],
  items: [
    // main
    { module: "main", kind: "test", title: "Test on the bench with LEDs in place of motors first" },
    { module: "main", kind: "test", title: "Motor power is separate from logic power; no 12 V reaches any ESP32 GPIO" },
    { module: "main", kind: "test", title: "Safety-control design reviewed before powered testing" },
    { module: "main", kind: "test", title: "Boot or reset: all drives disabled, pending commands cleared, standby, feedback and one aligned port verified, fresh local command required" },
    { module: "main", kind: "test", title: "Unknown or fault: motion disabled, new taps blocked, fault shown, never auto-restarts, manual power controls still accessible" },
    { module: "main", kind: "test", title: "The lift E-stop does not unplug the CT 15" },
    { module: "main", kind: "test", title: "With no tools operating, the gate guarded and a person at the power switch: all six route changes and manual overrides work" },
    { module: "main", kind: "test", title: "Verify suction at each tool" },
    // dial
    { module: "dial", kind: "test", title: "Turn direction and touch verified with the vendor demo" },
    { module: "dial", kind: "test", title: "Connector pins available and their voltage levels confirmed" },
    { module: "dial", kind: "test", title: "Turn then tap: browsing never moves anything; opening a menu never runs equipment" },
    { module: "dial", kind: "test", title: "Arming a lift needs a fresh press of the physical button; release stops motion and disarms" },
    { module: "dial", kind: "test", title: "Pending request clears on timeout, restart, mode change and lost communication" },
    { module: "dial", kind: "test", title: "Dust screen needs a separate confirmation tap" },
    { module: "dial", kind: "test", title: "Actual and requested states are shown separately, in words as well as color" },
    { module: "dial", kind: "test", title: "Disconnect the dial and confirm all outputs stay off after reconnection" },
    // vacuum
    { module: "vacuum", kind: "test", title: "With the CT 15 in standby by hand, one brief MAN press starts suction and another stops it" },
    { module: "vacuum", kind: "test", title: "Servo bench test: shaft centers, makes a small motion, returns to center, then releases holding torque" },
    { module: "vacuum", kind: "test", title: "One tap with the CT 15 unplugged clicks MAN without buzzing, stalling or bending the bracket" },
    { module: "vacuum", kind: "test", title: "Ten repeats: the tip releases after every press, including loss of servo power" },
    { module: "vacuum", kind: "test", title: "Controller resets with the CT 15 still unplugged: no spontaneous button contact" },
    { module: "vacuum", kind: "test", title: "Pinch guard and strain relief fitted" },
    { module: "vacuum", kind: "test", title: "Monitor: standby and each suction setting recorded; threshold validated with repeated manual starts and stops" },
    { module: "vacuum", kind: "test", title: "Bad data and loss of monitor power give Unknown: no automatic tap and no motion" },
    { module: "vacuum", kind: "test", title: "A manual MAN press updates the display" },
    { module: "vacuum", kind: "test", title: "A local standby check is required after every power interruption" },
    { module: "vacuum", kind: "test", title: "A failed tap leaves the gate in place and shows CHECK CT 15; a toggle is never retried automatically" },
    { module: "vacuum", kind: "test", title: "Start extraction: if stopped, tap once, retract and verify running; if already running on target, leave it alone" },
    { module: "vacuum", kind: "test", title: "Off: if running, tap once and verify stopped; if stopped, do nothing" },
    // dust
    { module: "dust", kind: "test", title: "Every fully aligned port center marked; first-to-last distance, pin spacing and pull force measured" },
    { module: "dust", kind: "test", title: "No binding through full travel, with room for braking" },
    { module: "dust", kind: "test", title: "Breakaway link, guard, adjustable end stops and hardwired cutoffs fitted; each cutoff verified independently" },
    { module: "dust", kind: "test", title: "Driver tested uncoupled before the actuator is connected" },
    { module: "dust", kind: "test", title: "Calibrated in both directions; alignment verified after settling" },
    { module: "dust", kind: "test", title: "Change hose: if running, tap MAN once and confirm stopped, wait for suction to decay; slider stays still until confirmed" },
    { module: "dust", kind: "test", title: "Move selector: no active sensor between ports; stops on target, settles, confirms exactly that sensor" },
    { module: "dust", kind: "test", title: "Selector stops on timeout, conflicting sensors, driver fault or loss of communication" },
    { module: "dust", kind: "test", title: "Boot with no known position requires manual alignment under isolation; never a blind search" },
    ...(["saw", "shaper", "sander"] as const).flatMap((m) => [
      { module: m, kind: "test" as const, title: "A qualified machine builder has reviewed supports, anti-drop devices and hardwired stops before energizing" },
      { module: m, kind: "test" as const, title: "Tested empty, then with secured ballast" },
      { module: m, kind: "test" as const, title: "Hold-button release stops motion" },
      { module: m, kind: "test" as const, title: "Cover inhibition works" },
      { module: m, kind: "test" as const, title: "Emergency stop works and there is no restart" },
      { module: m, kind: "test" as const, title: "Level checked at every lock" },
    ]),
    { module: "saw", kind: "test", title: "Display shows stored, in transit, or at work height and locked" },
    { module: "shaper", kind: "test", title: "A long vertical board fits at both working heights; open space kept below the front clamping face" },
    { module: "sander", kind: "test", title: "Sander model, work surface, vibration and hose routing verified" },
    // troubleshooting (symptom, likely cause, what to do), all from the guide
    { module: "vacuum", kind: "troubleshooting", title: "Servo moves the wrong way", detail: "Press level has the wrong sign.", extra: "Change the press level to −5% and flash again." },
    { module: "vacuum", kind: "troubleshooting", title: "Servo buzzes, stalls or bends the bracket", detail: "Press magnitude too large or the bracket is not clear.", extra: "Cut servo power and back off. Adjust the bracket first, then raise press magnitude in small steps only until it clicks." },
    { module: "vacuum", kind: "troubleshooting", title: "Servo drifts when detached", detail: "A detached servo can drift.", extra: "Make sure the tip clears MAN without torque. If needed, use a spring-return plunger between the horn and the button." },
    { module: "vacuum", kind: "troubleshooting", title: "A tap did not start or stop the vacuum", detail: "MAN is a toggle; a missed press, manual use or a restart changes the expected state.", extra: "Leave the gate in place, show CHECK CT 15 and check by hand. Never retry the toggle automatically." },
    { module: "vacuum", kind: "troubleshooting", title: "Monitor reads as stopped but the vacuum runs", detail: "A monitor with a single normally open output looks the same as a loose wire.", extra: "Keep automatic operation disabled until faults can be told apart. Use RUN and HEALTHY contacts or live readings with a freshness check." },
    { module: "vacuum", kind: "troubleshooting", title: "Current reading is confusing", detail: "A plugged-in tool can trigger extraction on its own.", extra: "Leave the CT tool socket empty during automated use. The socket can stay live even when suction is off." },
    { module: "vacuum", kind: "troubleshooting", title: "Feedback is unknown or stale", detail: "Monitor or wiring fault.", extra: "Inhibit all taps and selector travel. Require manual inspection and reset." },
    { module: "dust", kind: "troubleshooting", title: "Slide binds or pull force is uneven", detail: "Binding in the slide or hose.", extra: "Fix binding first, then measure again. Support the moving hose in a slack loop." },
    { module: "dust", kind: "troubleshooting", title: "Driver trips or runs hot", detail: "The factory current limit may be too high.", extra: "Set the carrier current limit from verified motor data using its VREF instructions." },
    { module: "dust", kind: "troubleshooting", title: "Printed parts collide at the end of travel", detail: "Cutoffs set too far out.", extra: "Cutoffs must stop overtravel before the printed parts collide while allowing safe retreat. Verify them independently." },
    { module: "dial", kind: "troubleshooting", title: "Turn direction or touch is wrong", detail: "Firmware or board difference.", extra: "Check it with the vendor demo before flashing your own firmware. Keep the recovery instructions to hand." },
    // reference links
    { module: "vacuum", kind: "reference", title: "Festool CT 15 manual", url: "https://www.festoolusa.com/-/media/tts/fcp/festool-usa/downloads/manuals/10696789_d_ct_15_25_e_us.pdf#page=12", detail: "Page 12 of the manual." },
    { module: "vacuum", kind: "reference", title: "TowerPro MG90S", url: "https://towerpro.com.tw/product/mg90s-3/" },
    { module: "vacuum", kind: "reference", title: "ESPHome servo component", url: "https://esphome.io/components/servo/" },
    { module: "dust", kind: "reference", title: "Pololu DRV8874 carrier #4035", url: "https://www.pololu.com/product/4035" },
    { module: "dust", kind: "reference", title: "MakerWorld: shop vac blast gates v1.1 (model 1726260)", url: "https://makerworld.com/en/models/1726260-shop-vac-blast-gates-v-1-1" },
    { module: "dial", kind: "note", title: "Display candidate", detail: "IDEAQUX 1.28 in round touchscreen, Amazon B0HFS1QWSB. Get the matching board schematic, example firmware and recovery instructions before flashing." },
    { module: "main", kind: "note", title: "Source documents", detail: `${PDF} (PDF, 9 pages, dimensions in inches). Upload it under Files on the project page so it stays with the project. Servo-Bench-Test.yaml is under Firmware on the Vacuum Controller.` },
  ],
  phases: [
    { key: "p1", name: "1. Main controller setup", criteria: "Not stated in the guide. To be defined.", dependsOn: [], steps: [
      { module: "main", title: "Buy the first-purchase items: rotary touchscreen, ESP32-S3 dev board, USB supplies and test parts", instructions: "Choose an exposed pin layout with enough spare inputs and outputs. Plan expansion for status signals." },
      { module: "main", title: "Keep motor power separate from logic power", instructions: "Do not feed 12 V into ESP32 GPIO. Size supply, fuses and wiring from documented motor currents and cable runs." },
      { module: "main", title: "Choose the GPIO assignments for each module", instructions: "Example pins from the guide are already entered as draft assignments. Pins for the servo, dial UART and lifts are still to be chosen." },
    ] },
    { key: "p2", name: "2. Vacuum servo prototype", criteria: "From the guide: ten repeated presses release every time, including on loss of servo power; controller resets with the CT 15 unplugged cause no spontaneous button contact (any contact fails the test).", dependsOn: ["p1"], steps: [
      { module: "vacuum", title: "Put the CT 15 in standby by hand and confirm one MAN press starts suction and another stops it", instructions: "Identify the power switch separately. Unplug the CT 15 before fitting hardware. Do not drill into its case or open its electrical compartment." },
      { module: "vacuum", title: "Wire the servo bench harness with power disconnected", instructions: "12 V DC branch to buck IN+ and IN−; buck OUT+ to servo supply; buck OUT− to servo ground and ESP32 GND; GPIO4 to servo signal with 10 kΩ to ground; GPIO5 to a momentary switch to GND; USB powers the board. Set the buck output to the verified servo voltage with the servo disconnected." },
      { module: "vacuum", title: "Run the bench test with the horn removed", instructions: "esphome run Servo-Bench-Test.yaml on the spare board, CT 15 unplugged. After boot, power the servo and tap the switch once." },
      { module: "vacuum", title: "Record the bracket measurements", instructions: "Measure the angled panel directly with the extractor unplugged. See Measurements." },
      { module: "vacuum", title: "Print the PETG cradle and fit the servo", instructions: "Shaft parallel to the sloping panel, horn nearly parallel at rest, rounded compliant tip and an adjustable stop that limits travel. Leave the power switch, indicator lights, socket cover and air openings accessible." },
      { module: "vacuum", title: "Test one tap with the CT 15 unplugged, then adjust", instructions: "Adjust the bracket first, then raise the press magnitude in small steps only until it clicks." },
      { module: "vacuum", title: "Repeat ten times and test controller resets", instructions: "Verify release after every press, including loss of servo power. Fit a pinch guard and strain relief. Record Rest, Press and Hold." },
    ] },
    { key: "p3", name: "3. Vacuum running detection", criteria: "From the guide: unknown or stale feedback inhibits all taps and selector travel; a failed tap shows CHECK CT 15 and is never retried automatically.", dependsOn: ["p2"], steps: [
      { module: "vacuum", title: "Choose a feedback method before enabling automatic taps", instructions: "An enclosed motor-rated monitor with live readings and a freshness check, or isolated voltage-free RUN and HEALTHY contacts." },
      { module: "vacuum", title: "Connect the enclosed monitor with the extractor off and the servo parked clear of MAN", instructions: "Follow the monitor's manual and keep its factory grounding. Use the CT alone on the monitor. A qualified electrician handles any work that needs mains conductors." },
      { module: "vacuum", title: "Record standby and each suction setting, then choose the threshold", instructions: "Above maximum standby and below minimum running current. Validate with repeated manual starts and stops, allowing for update delay and motor rundown." },
      { module: "vacuum", title: "Wire GPIO6 (RUN) and GPIO7 (HEALTHY) with external 10 kΩ pull-ups", instructions: "Isolated dry contacts to logic ground. Closed means running. Never connect a voltage output." },
      { module: "vacuum", title: "Simulate bad data and loss of monitor power", instructions: "With the gate drive disconnected. Expect Unknown, no automatic tap and no motion. Confirm a manual MAN press updates the display." },
    ] },
    { key: "p4", name: "4. Sliding blast gate", criteria: "From the guide: calibrated in both directions with alignment verified after settling; hardwired cutoffs verified independently.", dependsOn: ["p1"], steps: [
      { module: "dust", title: "Check the MakerWorld model has three usable ports and test-print adapters", instructions: "Original hose ID is 32.5 mm. Test-print adapters for the actual mating diameters." },
      { module: "dust", title: "Assemble the slide with the hose supported in a slack loop and mark each aligned center", instructions: "Suction off. Measure first-to-last distance, available pin spacing and pull force through every detent in both directions. Fix binding first." },
      { module: "dust", title: "Fit the breakaway link, guard, adjustable end stops and hardwired travel cutoffs", instructions: "Direction-specific, rated for the motor circuit. They must stop overtravel before the printed parts collide while allowing safe retreat. Verify each independently." },
      { module: "dust", title: "Test the driver uncoupled", instructions: "Fused 12 V to VIN, common return to GND, motor wires to OUT1/OUT2. Remove the reversing rocker. Tie PMODE low before wake. Stop before reversing." },
      { module: "dust", title: "Wire the main controller and set the current limit", instructions: "GPIO8 to PH, GPIO9 to EN, GPIO10 to SLEEP; hold EN and SLEEP low during boot. GPIO11, 12, 13 for Shaper, saw and sander sensors (open-drain, pulled up to 3.3 V); GPIO14 for FAULT with a 3.3 V pull-up; latch faults. Set the carrier current limit from verified motor data (VREF)." },
      { module: "dust", title: "Calibrate in both directions", instructions: "Stop and verify alignment after settling. With no position known at boot, require manual alignment under isolation. Never start a blind search. Guard the assembly before use." },
    ] },
    { key: "p5", name: "5. Rotary display", criteria: "From the guide: disconnecting the dial leaves all outputs off after reconnection; opening a menu never runs equipment.", dependsOn: ["p1"], steps: [
      { module: "dial", title: "Obtain the board schematic, example firmware and recovery instructions before flashing", instructions: "IDEAQUX 1.28 in dial, Amazon B0HFS1QWSB." },
      { module: "dial", title: "Verify turn direction and touch with the vendor demo", instructions: "Confirm which connector pins are available and their voltage levels." },
      { module: "dial", title: "Choose the link to the cabinet ESP32-S3", instructions: "Prefer a short wired UART if the dial exposes compatible pins. Use ESPHome with LVGL where supported; otherwise the vendor Arduino/LVGL example and a matching serial protocol." },
      { module: "dial", title: "Build the screens and the arming flow", instructions: "Turn to browse, tap to select, turn to change the target, tap again to arm one lift, fresh press of the physical button. Release stops and disarms. Separate confirmation tap on the dust screen." },
      { module: "dial", title: "Test with LEDs in place of motors", instructions: "Disconnect the dial and confirm all outputs stay off after reconnection." },
    ] },
    { key: "p6", name: "6. Table saw lift", criteria: "Not stated in the guide beyond the lift tests. To be defined.", dependsOn: ["p1"], steps: [
      { module: "saw", title: "Measure the saw and the bench", instructions: "Floor to desired work surface; base to working surface; stored height with attachments; moving weight including carriage; full operating width × depth; space for hose and cable bends." },
      { module: "saw", title: "Work out the lift travel", instructions: "Raised platform = work surface − base-to-surface. Highest stored platform = underside of lowest obstruction − stored height − clearance. Minimum travel = raised − stored. The calculator on this module does it." },
      { module: "saw", title: "Verify the actuator candidate", instructions: "Vertical dynamic rating, holding behavior, stall current and pin-to-pin lengths." },
      { module: "saw", title: "Build one guided carriage as a full-size mock-up" },
      { module: "saw", title: "Have a qualified machine builder review supports, anti-drop and hardwired stops, then test empty and with secured ballast", instructions: "Verify hold-button release, cover inhibition, emergency stop and no restart." },
    ] },
    { key: "p7", name: "7. Shaper lift", criteria: "Not stated in the guide beyond the lift tests. To be defined.", dependsOn: ["p6"], steps: [
      { module: "shaper", title: "Measure the Shaper Workstation", instructions: "Same six measurements as the saw. Do not assume a 12 in stroke." },
      { module: "shaper", title: "Keep open space below the front clamping face and verify a long vertical board at both working heights" },
      { module: "shaper", title: "Select the actuator from the measured travel, mounting lengths, load and vertical duty rating" },
      { module: "shaper", title: "Have a qualified machine builder review supports, anti-drop and hardwired stops, then test empty and with secured ballast", instructions: "Verify hold-button release, cover inhibition, emergency stop and no restart." },
    ] },
    { key: "p8", name: "8. Sander lift", criteria: "Not stated in the guide beyond the lift tests. To be defined.", dependsOn: ["p7"], steps: [
      { module: "sander", title: "Do not order the sander lift yet", instructions: "On hold in the guide." },
      { module: "sander", title: "Verify the sander model, work surface, vibration and hose routing" },
      { module: "sander", title: "Measure the sander, then size the lift", instructions: "Display shows height at a marked reference on the machine." },
      { module: "sander", title: "Have a qualified machine builder review supports, anti-drop and hardwired stops, then test empty and with secured ballast", instructions: "Verify hold-button release, cover inhibition, emergency stop and no restart." },
    ] },
    { key: "p9", name: "9. Cabinet integration", criteria: "Not stated in the guide. To be defined.", dependsOn: ["p6", "p7", "p8"], steps: [
      { module: "cabinet", title: "Set the cabinet dimensions", instructions: "Not given in the guide. See Measurements." },
      { module: "cabinet", title: "Build the braced base with leveling feet" },
      { module: "cabinet", title: "Make the three removable panels, fixed ledges, locating pins, flush pulls and cover retainers" },
      { module: "cabinet", title: "Mount the lifts, controller, power and wiring", instructions: "Use cable carriers and strain relief." },
    ] },
    { key: "p10", name: "10. Final system testing", criteria: "From the guide, \"Complete before use\": bench test with LEDs first, then with no tools operating, the gate guarded and a person at the power switch; all six route changes and manual overrides; suction verified at each tool; lifts reviewed by a qualified machine builder, tested empty then with secured ballast.", dependsOn: ["p3", "p4", "p5", "p9"], steps: [
      { module: "main", title: "Test on the bench with LEDs first" },
      { module: "main", title: "Test with no tools operating, the gate guarded and a person at the power switch", instructions: "Set timeouts from measured loaded travel and monitor response. Test all six route changes and manual overrides. Verify suction at each tool." },
      { module: "main", title: "Check every row of the guide's event table", instructions: "Boot or reset; Turn then tap; Change hose; Move selector; Start extraction; Off; Unknown or fault." },
      { module: "main", title: "Lifts: qualified review, then empty and secured-ballast tests", instructions: "Verify hold-button release, cover inhibition, emergency stop and no restart. Isolate and block before service. Check level at every lock." },
    ] },
  ],
  prints: [
    { module: "vacuum", name: "Servo cradle with side slots", quantity: 1, material: "PETG", notes: "Side slots for fine adjustment." },
    { module: "vacuum", name: "Slotted adjustment plate", quantity: 1, notes: "Fixed with two M3 bolts, washers and locknuts." },
    { module: "vacuum", name: "Removable clamp", quantity: 1 },
    { module: "vacuum", name: "Horn guard", quantity: 1 },
    { module: "vacuum", name: "Adjustable travel stop", quantity: 1, notes: "Limits servo travel." },
    { module: "dust", name: "Sliding hose selector (MakerWorld 1726260)", quantity: 1, notes: "Check the model for three usable ports. Original hose ID 32.5 mm. Print hardware: 10 M5 inserts, 6 M5 × 20, 4 M5 × 30 countersunk." },
    { module: "dust", name: "Test adapters for the actual hose diameters", quantity: 1, notes: "Number of adapters not stated; one per mating diameter once measured." },
  ],
  firmware: FIRMWARE,
  reviews: [
    // conflicts and mismatches
    { module: "dust", kind: "conflict", subject: "Your module list says \"motorized sliding blast gate\"; the guide describes a sliding hose selector", detail: "In the guide the vacuum hose moves over one of three fixed tool inlets; the tool hoses stay fixed. The MakerWorld model is a set of blast gates. This module follows the guide. Confirm that is what you are building.", source: p(8) },
    { module: "dust", part: "Linear actuator, 12 V, 200 mm (hose selector)", kind: "conflict", subject: "ZVKV actuator ratings disagree: 64 N at 15 mm/s or 32 N at 30 mm/s", detail: "The screenshot and the text give different ratings. Check the shipped label and current data before sizing the driver and current limit.", source: p(8) },
    { module: "vacuum", part: "ESP32-S3-DevKitC-1 (servo bench-test board)", kind: "verify", subject: "Is the bench-test board separate from the main controller?", detail: "The first-purchase list has one ESP32-S3 board; the CT 15 test harness lists an ESP32-S3-DevKitC-1 and the YAML says spare board. They are entered as two parts. Merge them if it is one board.", source: `${p(2)}; ${p(4)}` },
    // missing
    { kind: "missing", subject: "No prices anywhere in the guide", detail: "Every unit price is empty, so the budget shows no cost yet. Enter prices as you shop.", source: PDF },
    { kind: "missing", subject: "Quantities owned are not known", detail: "All set to 0, so everything shows as still to buy.", source: PDF },
    { module: "cabinet", kind: "missing", subject: "Cabinet dimensions are blank in the guide", detail: "Overall size, base, panel sizes and the lift openings are not given. The three removable panels are in the cut list marked as needing a size.", source: p(2) },
    { module: "shaper", kind: "missing", subject: "Shaper measurements are not recorded", detail: "All six measurements are still to do. The stroke is not known; do not assume 12 in.", source: p(3) },
    { module: "sander", kind: "missing", subject: "Sander measurements are not recorded", detail: "All six measurements are still to do, and the sander model is not named.", source: p(3) },
    { module: "main", kind: "missing", subject: "Lift GPIO pins are not chosen", detail: "Travel limits, cover interlocks, driver controls and height sensors are listed as connections without pins. The guide only gives example pins for the CT 15 feedback and the hose selector.", source: p(8) },
    { module: "main", kind: "missing", subject: "Supply sizes and fuse ratings are not set", detail: "The guide says to size supply, fuses and wiring from documented motor currents and cable runs. No motor currents are recorded yet.", source: p(2) },
    { module: "dial", kind: "missing", subject: "Dial board pinout, UART pins and voltage levels are unknown", detail: "Get the IDEAQUX schematic, example firmware and recovery instructions before flashing.", source: p(1) },
    { module: "vacuum", kind: "missing", subject: "Final servo pin on the main controller is not chosen", detail: "The bench test used GPIO4 and GPIO5 on a separate spare board.", source: p(5) },
    { module: "vacuum", part: "Motor-state monitor (enclosed, plug-through)", kind: "missing", subject: "Motor-state monitor model is not chosen", detail: "Needs to be a listed enclosed plug-through unit rated for the extractor motor and inrush, with isolated RUN and HEALTHY status.", source: p(4) },
    { module: "saw", part: "Reversing motor driver (lift)", kind: "missing", subject: "Lift motor driver model is not chosen", detail: "Verify 3.3 V controls, startup and stall protection, continuous current and heat dissipation. The DRV8874 is for the hose selector only.", source: p(2) },
    { module: "dust", kind: "missing", subject: "Hose support, adapter link and guard are not designed", detail: "The guide says to add them to the print hardware for the selector.", source: p(8) },
    { module: "cabinet", kind: "missing", subject: "No tests are given for the cabinet", source: PDF },
    { kind: "missing", subject: "Phase completion criteria for phases 1, 6, 7, 8 and 9 are not in the guide", detail: "They are marked \"To be defined\". The other phases quote the guide's own checks.", source: PDF },
    // assumptions
    { module: "saw", kind: "assumption", subject: "36 in bench height and 3/4 in cover are assumed", detail: "The guide's saw example uses them. Replace them with your own measurements.", source: p(3) },
    { kind: "assumption", subject: "Phase dependencies are proposed from the build order", detail: "The guide does not list dependencies. Phases 2 and 3 follow in order, 4, 5 and 6 wait on phase 1, 7 on 6, 8 on 7, 9 on 6 to 8, and 10 on 3, 4, 5 and 9. Edit them on the Build sequence page.", source: PDF },
    { kind: "assumption", subject: "Shared parts are my reading of the guide", detail: "The main ESP32-S3 board, the power set and the safety set are marked shared (counted once). Everything else is counted per module. Change any part's sharing on the hardware page.", source: PDF },
    { kind: "assumption", subject: "All values are provisional until verified", detail: "Voltages, currents and candidates come from the guide and are marked provisional. Mark a spec verified when you have checked it against a label or datasheet.", source: PDF },
    // verify
    { module: "vacuum", part: "Positional servo (CT 15 button pusher)", kind: "verify", subject: "Verify the servo's actual voltage and pin order", detail: "Wire colors \"often\" red and orange are not a guarantee. Confirm 3.3 V logic works or add a buffer.", source: p(4) },
    { module: "vacuum", kind: "verify", subject: "Servo-Bench-Test.yaml here is rebuilt from the description, not your original file", detail: "Paste the original over it as a new version before flashing. The original had its own comments and may differ.", source: "Servo-Bench-Test.yaml" },
    { module: "saw", part: "12 V linear actuator (lift)", kind: "verify", subject: "Verify the actuator before relying on it", detail: "Vertical dynamic rating, holding behavior, stall current and pin-to-pin lengths.", source: p(3) },
    { module: "saw", kind: "verify", subject: "Measure the real saw; the 8.98 in and 11.65 in values are nominal", detail: "The saw's minimum drop and the room above the stored saw depend on them.", source: p(3) },
    { module: "main", kind: "verify", subject: "Safety design needs a qualified review before powered testing", detail: "The guide asks for a qualified machine builder to review supports, anti-drop devices and hardwired stops before energizing, and for the safety-control design to be reviewed. Nothing in BuildLab replaces that.", source: `${p(2)}; ${p(9)}` },
    // holds
    { module: "sander", kind: "hold", subject: "Do not order the sander lift yet", detail: "The guide holds the sander lift until the sander model, surface, vibration and hose routing are verified. Its actuator, driver, carriage, supports, switches and height sensor are listed but should wait.", source: p(3) },
  ],
};
