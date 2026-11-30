import { allPins, chipOf, type BoardDef } from "./boards";
import type { Mcu } from "./chips";
import type { Fn } from "./functions";

// Part templates for the guided setup. Every number a template uses is either (a) typed by the user from their own part's
// datasheet, (b) ordinary circuit arithmetic, or (c) taken from a source listed on the template. When a fact is missing the
// template does not guess: `needs()` returns the question and the wizard stops until it is answered.

export type Pull = "none" | "up" | "down";
export type Boot = "unknown" | "low" | "high" | "hi_z";
export type Vals = Record<string, string>;
export type Param = {
  key: string; label: string; kind: "choice" | "number" | "text"; help: string;
  options?: { value: string; label: string }[]; unit?: string; placeholder?: string; min?: number; max?: number; step?: number;
};
export type ConnSpec = {
  key: string; label: string; fn: Fn; pull: Pull; boot: Boot; volt: number; why: string; terminal: string; wire: string;
  inverted?: boolean; bus?: string; reuseBus?: boolean;
};
export type Ctx = { vals: Vals; def: BoardDef; pins: Record<string, number | undefined>; name: string };
export type WireEnd = { label: string; gpio?: number; kind: "gpio" | "power" | "ground" | "external" | "part" | "node" };
export type Wire = { id: string; from: WireEnd; via?: string; to: WireEnd; color: string; note?: string };
export type Need = { ok: true } | { ok: false; title: string; body: string };
export type Source = { url: string; note: string };

export type Template = {
  id: string; name: string; group: string; blurb: string;
  params: Param[];
  needs(v: Vals, chipV: number): Need;
  conns(v: Vals, chipV: number): ConnSpec[];
  wires(c: Ctx): Wire[];
  warnings(v: Vals, chipV: number): string[];
  confirm: string[];              // things the user must confirm against their own part's datasheet before saving
  after: string[];                // extra physical steps, after the wires
  test: (c: Ctx) => string[];
  yaml: (c: Ctx) => string;
  derived?: (v: Vals, chipV: number) => { label: string; value: string }[];   // numbers the template worked out
  sources: Source[];
  signalName?: (name: string, conn: ConnSpec, n: number) => string;
};

export const slug = (s: string) => (s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "part").slice(0, 40);
const q = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const num = (v: string | undefined) => (v === undefined || v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));

// E24 resistor values, the common stock series.
const E24 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
export function nextResistor(ohms: number): number {
  const dec = Math.pow(10, Math.floor(Math.log10(ohms)));
  for (const d of [dec, dec * 10]) for (const m of E24) if (m * d >= ohms - 1e-9) return Math.round(m * d * 100) / 100;
  return ohms;
}
export const fmtOhms = (r: number) => (r >= 1_000_000 ? `${+(r / 1_000_000).toFixed(2)} MΩ` : r >= 1000 ? `${+(r / 1000).toFixed(2)} kΩ` : `${+r.toFixed(1)} Ω`);

// ESPHome's default I2C pins when none are given (ESPHome I2C documentation).
export const I2C_DEFAULTS: Partial<Record<Mcu, { sda: number; scl: number }>> = { esp32: { sda: 21, scl: 22 }, esp8266: { sda: 4, scl: 5 } };

/* ------------------------------------------------------------------ power pins on the chosen board */
export function powerEnd(def: BoardDef, want: "3v3" | "5v" | "gnd"): WireEnd {
  const ps = allPins(def);
  const find = (re: RegExp) => ps.find((p) => (want === "gnd" ? p.kind === "ground" : p.kind === "power") && re.test(p.label));
  const hit = want === "gnd" ? ps.find((p) => p.kind === "ground") : want === "3v3" ? find(/^3V3$/i) : find(/^(5V|VBUS|VIN)$/i);
  if (!hit) return { kind: want === "gnd" ? "ground" : "power", label: want === "gnd" ? "GND (find a GND pin on your board)" : `${want === "3v3" ? "3V3" : "5V"} (not shown on this board's drawing: find it on your board)` };
  return { kind: want === "gnd" ? "ground" : "power", label: want === "gnd" ? `GND pin (${hit.label}, header ${hit.header.name} pin ${hit.id})` : `${hit.label} pin (header ${hit.header.name} pin ${hit.id})` };
}
export const gpioEnd = (c: Ctx, key: string): WireEnd => {
  const g = c.pins[key];
  const pin = g === undefined ? undefined : allPins(c.def).find((p) => p.gpio === g);
  return { kind: "gpio", gpio: g, label: g === undefined ? "(pin not chosen)" : pin && pin.label !== `GPIO${g}` ? `${pin.label} (GPIO${g})` : `GPIO${g}` };
};
const pinNo = (c: Ctx, key: string) => (c.pins[key] === undefined ? "GPIOXX" : `GPIO${c.pins[key]}`);

/* ------------------------------------------------------------------ shared pieces */
const CONTACT: Param = {
  key: "contact", label: "Which contact do you wire?", kind: "choice",
  help: "Normally open (NO): the two contacts touch only while the switch is pressed. Normally closed (NC): they touch until it is pressed. A multimeter on continuity tells you: beep with the switch untouched = NC.",
  options: [{ value: "no", label: "Normally open (NO)" }, { value: "nc", label: "Normally closed (NC)" }],
};
const ESPHOME_GPIO_BS = { url: "https://esphome.io/components/binary_sensor/gpio/", note: "ESPHome GPIO binary sensor (pin mode, inverted)" };
const ESPHOME_BS = { url: "https://esphome.io/components/binary_sensor/", note: "ESPHome binary sensor filters (delayed_on)" };
const ESPHOME_SW = { url: "https://esphome.io/components/switch/gpio/", note: "ESPHome GPIO switch (interlock, interlock_wait_time)" };
const ESPHOME_LEDC = { url: "https://esphome.io/components/output/ledc/", note: "ESPHome LEDC output" };

function switchYaml(c: Ctx, inverted: boolean): string {
  const id = slug(c.name);
  return [
    "binary_sensor:",
    "  - platform: gpio",
    `    name: ${q(c.name)}`,
    `    id: ${id}`,
    "    pin:",
    `      number: ${pinNo(c, "signal")}`,
    "      mode:",
    "        input: true",
    "        pullup: true",
    `      inverted: ${inverted}`,
    "    filters:",
    "      - delayed_on: 50ms   # ignores contact bounce",
  ].join("\n");
}

/* ------------------------------------------------------------------ LED arithmetic (used by LED and illuminated button) */
type Led = { ok: true; direct: boolean; resistor: number | null; note: string; ma: number } | { ok: false; title: string; body: string };
function ledPlan(v: Vals, chipV: number): Led {
  const ma = num(v.ledMa);
  if (v.led === "bare") {
    const vf = num(v.ledV);
    if (vf === null || ma === null) return { ok: false, title: "I need the LED's numbers", body: "Enter the LED's forward voltage (V) and the current you want to run it at (mA). They are on its datasheet or product page. LEDs differ by colour and by maker, so I will not guess them." };
    if (ma <= 0) return { ok: false, title: "Current must be above zero", body: "Enter a current such as 5 or 10 mA." };
    if (vf >= chipV - 0.2) return { ok: false, title: "This LED cannot be driven straight from a pin", body: `Its forward voltage (${vf} V) is too close to the board's ${chipV} V for a resistor to set the current. It needs a transistor stage and its own supply. Tell me the part you chose and I will add it; I will not guess one.` };
    const r = nextResistor((chipV - vf) / (ma / 1000));
    const real = ((chipV - vf) / r) * 1000;
    return { ok: true, direct: false, resistor: r, ma: real, note: `(${chipV} V − ${vf} V) ÷ ${ma} mA = ${fmtOhms((chipV - vf) / (ma / 1000))}, rounded up to the next standard value ${fmtOhms(r)}, which gives about ${real.toFixed(1)} mA.` };
  }
  const rated = num(v.ratedV);
  if (rated === null || ma === null) return { ok: false, title: "I need the part's ratings", body: "Enter the voltage the lamp is rated for and the current it draws (mA). They are printed on the part or its listing." };
  if (rated > chipV + 0.3) return { ok: false, title: `A ${rated} V lamp cannot be driven from a ${chipV} V pin`, body: "A GPIO pin cannot power it. It needs a transistor or MOSFET stage and its own supply. Tell me the part you chose and I will add it; I will not guess one." };
  return { ok: true, direct: true, resistor: null, ma, note: `The lamp has its own resistor, so no extra resistor is needed. It draws about ${ma} mA from the pin.` };
}
const LED_PARAMS: Param[] = [
  { key: "led", label: "What kind of lamp?", kind: "choice", help: "A bare LED needs a resistor, which I will size. A lamp with a built-in resistor is usually sold as rated for a voltage (for example 3.3 V, 5 V, 12 V, 24 V).", options: [{ value: "bare", label: "Bare LED (I add a resistor)" }, { value: "built", label: "Lamp with its own resistor" }] },
  { key: "ledV", label: "LED forward voltage", kind: "number", unit: "V", min: 0.5, max: 12, step: 0.1, help: "From the LED's datasheet or listing, in volts.", placeholder: "e.g. from the datasheet" },
  { key: "ratedV", label: "Lamp rated voltage", kind: "number", unit: "V", min: 0.5, max: 60, step: 0.1, help: "Printed on the lamp or its listing.", placeholder: "rated volts" },
  { key: "ledMa", label: "Current", kind: "number", unit: "mA", min: 0.1, max: 200, step: 0.1, help: "For a bare LED: the current you want. For a lamp: the current it draws. A few mA is plenty for an indicator.", placeholder: "mA" },
];
// Only ask what this choice needs.
export const paramVisible = (p: Param, v: Vals) => (p.key === "ledV" ? v.led === "bare" : p.key === "ratedV" ? v.led === "built" : true);

/* ------------------------------------------------------------------ templates */
export const TEMPLATES: Template[] = [
  {
    id: "push-button", name: "Push button", group: "Inputs", blurb: "A momentary button or switch that your device reads.",
    params: [CONTACT],
    needs: (v) => (v.contact ? { ok: true } : { ok: false, title: "Which contact?", body: "Choose normally open or normally closed so I read the button the right way round." }),
    conns: (v, chipV) => [{ key: "signal", label: "Button signal", fn: "digital_input", pull: "up", boot: "unknown", volt: chipV, terminal: "A", wire: "yellow", inverted: v.contact === "no", why: "One wire from the button to this pin. The pin reads the button; the other side of the button goes to ground." }],
    wires: (c) => [
      { id: "signal", from: gpioEnd(c, "signal"), to: { kind: "part", label: "Button terminal A" }, color: "yellow", note: "Either button terminal can be A." },
      { id: "gnd", from: powerEnd(c.def, "gnd"), to: { kind: "part", label: "Button terminal B" }, color: "black" },
    ],
    warnings: () => ["Wire the button between the pin and GND only. Never connect it to 3V3 in this setup: the pin's internal pull-up supplies the high level."],
    confirm: [],
    after: ["Check that the two wires go to two different terminals of the button."],
    test: (c) => [
      "Add the YAML to your ESPHome file and install it on the board.",
      "Open the device log (Logs in the ESPHome Builder, or `esphome logs yourfile.yaml`).",
      `Leave the button alone. “${c.name}” should read OFF.`,
      "Press and hold it. It should read ON. Let go: OFF again.",
      "Press it 5 times. Each press should appear once in the log (no double counts).",
      "If it reads backwards, the contact type is the other one: change `inverted`.",
      "If it never changes, check the wire to GND and the pin number in the YAML.",
    ],
    yaml: (c) => switchYaml(c, c.vals.contact === "no"),
    sources: [ESPHOME_GPIO_BS, ESPHOME_BS],
  },
  {
    id: "limit-switch", name: "Limit switch", group: "Inputs", blurb: "An end-of-travel switch (microswitch, roller lever). Normally closed is the safer wiring.",
    params: [{ ...CONTACT, label: "Which contact do you wire to the board?", help: "Most limit switches have three terminals: COM, NO and NC. Normally closed (NC) is recommended: if a wire breaks, the input reads “limit reached” and your device stops instead of running on." }],
    needs: (v) => (v.contact ? { ok: true } : { ok: false, title: "Which contact?", body: "Choose NC or NO so I read the switch the right way round." }),
    conns: (v, chipV) => [{ key: "signal", label: "Limit switch signal", fn: "limit_switch", pull: "up", boot: "unknown", volt: chipV, terminal: v.contact === "nc" ? "NC" : "NO", wire: "yellow", inverted: v.contact === "no", why: "The pin reads whether the switch is pressed. COM goes to ground." }],
    wires: (c) => [
      { id: "signal", from: gpioEnd(c, "signal"), to: { kind: "part", label: c.vals.contact === "nc" ? "NC terminal" : "NO terminal" }, color: "yellow" },
      { id: "gnd", from: powerEnd(c.def, "gnd"), to: { kind: "part", label: "COM terminal" }, color: "black" },
    ],
    warnings: (v) => [
      "A limit switch read by software is not a safety device. Keep mechanical stops, and do not rely on this alone to stop a motor.",
      ...(v.contact === "no" ? ["With the normally open contact, a broken wire looks the same as “not at the limit”. Prefer NC where it matters."] : []),
    ],
    confirm: [],
    after: ["Mount the switch so the lever is pressed at the end of travel, before anything hits a hard stop."],
    test: (c) => [
      "Install the YAML and open the device log.",
      `With the switch free (not at the limit), “${c.name}” should read OFF.`,
      "Press the lever by hand: it should read ON.",
      c.vals.contact === "nc" ? "Unplug the signal wire while the switch is free: it should read ON (a broken wire counts as “limit reached”). Plug it back in." : "Check it reads OFF again when the lever is released.",
      "Move the real mechanism to the limit slowly, by hand, and watch the reading change at the right place.",
    ],
    yaml: (c) => switchYaml(c, c.vals.contact === "no"),
    sources: [ESPHOME_GPIO_BS, ESPHOME_BS],
  },
  {
    id: "led", name: "Indicator LED", group: "Outputs", blurb: "A lamp your device switches on and off.",
    params: LED_PARAMS,
    needs: (v, chipV) => (v.led ? ledPlan(v, chipV) : { ok: false, title: "What kind of lamp?", body: "Choose a bare LED or a lamp with its own resistor." }),
    conns: (v, chipV) => [{ key: "signal", label: "LED control", fn: "digital_output", pull: "none", boot: "low", volt: chipV, terminal: "anode (+)", wire: "green", why: "The pin switches the lamp on and off. It starts off while the board boots." }],
    wires: (c) => {
      const p = ledPlan(c.vals, chipOfDef(c));
      return [
        { id: "signal", from: gpioEnd(c, "signal"), via: p.ok && p.resistor ? `${fmtOhms(p.resistor)} resistor` : undefined, to: { kind: "part", label: "Lamp + (the longer leg of an LED)" }, color: "green" },
        { id: "gnd", from: powerEnd(c.def, "gnd"), to: { kind: "part", label: "Lamp − (the shorter leg / flat side)" }, color: "black" },
      ];
    },
    warnings: (v, chipV) => { const p = ledPlan(v, chipV); return p.ok && p.ma > 10 ? ["More than 10 mA through one pin is more than an indicator needs. I did not find a per-pin current limit for this chip in the documents I checked, so keep it low unless you have read it in the chip's datasheet."] : []; },
    confirm: [],
    after: ["An LED only works one way round. If it does not light in the test, turn it around."],
    derived: (v, chipV) => { const p = ledPlan(v, chipV); return p.ok ? [{ label: "How I worked this out", value: p.note }, ...(p.resistor ? [{ label: "Resistor to use", value: fmtOhms(p.resistor) }] : [])] : []; },
    test: (c) => ["Install the YAML. A switch named “" + c.name + "” appears in ESPHome / Home Assistant.", "Turn it ON: the lamp lights. Turn it OFF: it goes dark.", "Press the board's reset button: the lamp must stay off during boot.", "If it never lights, swap the LED's legs around."],
    yaml: (c) => ["switch:", "  - platform: gpio", `    name: ${q(c.name)}`, `    id: ${slug(c.name)}`, `    pin: ${pinNo(c, "signal")}`, "    restore_mode: ALWAYS_OFF"].join("\n"),
    sources: [ESPHOME_SW],
  },
  {
    id: "illuminated-button", name: "Illuminated button", group: "Inputs", blurb: "A button with a lamp inside: one input pin and one output pin.",
    params: [CONTACT, ...LED_PARAMS],
    needs: (v, chipV) => (!v.contact ? { ok: false, title: "Which contact?", body: "Choose normally open or normally closed." } : !v.led ? { ok: false, title: "What kind of lamp?", body: "Choose a bare LED or a lamp with its own resistor." } : ledPlan(v, chipV)),
    conns: (v, chipV) => [
      { key: "signal", label: "button", fn: "digital_input", pull: "up", boot: "unknown", volt: chipV, terminal: "switch A", wire: "yellow", inverted: v.contact === "no", why: "Reads the button. The other switch terminal goes to ground." },
      { key: "lamp", label: "lamp", fn: "digital_output", pull: "none", boot: "low", volt: chipV, terminal: "lamp +", wire: "green", why: "Switches the lamp. It stays off while the board boots." },
    ],
    wires: (c) => {
      const p = ledPlan(c.vals, chipOfDef(c));
      return [
        { id: "signal", from: gpioEnd(c, "signal"), to: { kind: "part", label: "Switch terminal A" }, color: "yellow" },
        { id: "gnd-sw", from: powerEnd(c.def, "gnd"), to: { kind: "part", label: "Switch terminal B" }, color: "black" },
        { id: "lamp", from: gpioEnd(c, "lamp"), via: p.ok && p.resistor ? `${fmtOhms(p.resistor)} resistor` : undefined, to: { kind: "part", label: "Lamp +" }, color: "green" },
        { id: "gnd-lamp", from: powerEnd(c.def, "gnd"), to: { kind: "part", label: "Lamp −" }, color: "black", note: "Both ground wires can share one GND pin." },
      ];
    },
    warnings: (v, chipV) => { const p = ledPlan(v, chipV); return [...(p.ok && p.ma > 10 ? ["The lamp draws more than 10 mA. Keep one pin's current low unless you have checked the chip's per-pin limit."] : []), "Many illuminated buttons have the switch and the lamp electrically separate. Check with a multimeter that the lamp terminals do not connect to the switch terminals."]; },
    confirm: [],
    after: ["Keep the switch wires and the lamp wires apart so they cannot be swapped by mistake."],
    derived: (v, chipV) => { const p = ledPlan(v, chipV); return p.ok ? [{ label: "How I worked this out", value: p.note }, ...(p.resistor ? [{ label: "Resistor to use", value: fmtOhms(p.resistor) }] : [])] : []; },
    test: (c) => ["Install the YAML and open the log.", "Button free: reads OFF. Pressed: reads ON.", `Turn the “${c.name} lamp” switch ON: the lamp lights. OFF: dark.`, "Press reset: the lamp stays off while the board boots.", "If the lamp lights when you press the button, the lamp and switch share a terminal: stop and check the part."],
    yaml: (c) => [switchYaml(c, c.vals.contact === "no"), "", "switch:", "  - platform: gpio", `    name: ${q(c.name + " lamp")}`, `    id: ${slug(c.name)}_lamp`, `    pin: ${pinNo(c, "lamp")}`, "    restore_mode: ALWAYS_OFF"].join("\n"),
    signalName: (name, conn) => `${name} ${conn.label}`,
    sources: [ESPHOME_GPIO_BS, ESPHOME_BS, ESPHOME_SW],
  },
  {
    id: "hc-sr04", name: "Ultrasonic distance sensor (HC-SR04)", group: "Sensors", blurb: "Measures distance with sound. The classic and the “P” version need different wiring.",
    params: [{
      key: "variant", label: "Which module do you have?", kind: "choice",
      help: "Read the name printed on the module's back or in the listing. The classic HC-SR04 is a 5 V part and its ECHO pin outputs 5 V. The HC-SR04P is listed as 3–5.5 V.",
      options: [{ value: "classic", label: "HC-SR04 (5 V)" }, { value: "p", label: "HC-SR04P (3–5.5 V)" }, { value: "unknown", label: "I do not know" }],
    }],
    needs: (v) => (!v.variant || v.variant === "unknown" ? { ok: false, title: "I need to know which module you have", body: "The classic HC-SR04 sends a 5 V signal back on ECHO, which would damage a 3.3 V board's pin. The HC-SR04P works at lower voltages. Check the printed name on the module or the seller's listing, then choose it above." } : { ok: true }),
    conns: (v, chipV) => [
      { key: "trigger", label: "trigger", fn: "digital_output", pull: "none", boot: "low", volt: chipV, terminal: "TRIG", wire: "green", why: "Sends a short pulse that starts a measurement." },
      { key: "echo", label: "echo", fn: "digital_input", pull: "none", boot: "unknown", volt: chipV, terminal: "ECHO", wire: "yellow", why: v.variant === "classic" && chipV < 5 ? "Receives the answer. The module sends 5 V here, so a two-resistor divider brings it down to the board's level." : "Receives the answer from the module." },
    ],
    wires: (c) => {
      const classic = c.vals.variant === "classic";
      const chipV = chipOfDef(c);
      const divider = classic && chipV < 5;
      return [
        { id: "vcc", from: powerEnd(c.def, classic ? "5v" : "3v3"), to: { kind: "part", label: "VCC" }, color: "red", note: classic ? "The classic module needs 5 V." : "Powered from 3V3 so that ECHO stays at 3.3 V." },
        { id: "gnd", from: powerEnd(c.def, "gnd"), to: { kind: "part", label: "GND" }, color: "black" },
        { id: "trigger", from: gpioEnd(c, "trigger"), to: { kind: "part", label: "TRIG" }, color: "green" },
        divider
          ? { id: "echo", from: gpioEnd(c, "echo"), via: "1 kΩ resistor (in series)", to: { kind: "part", label: "ECHO" }, color: "yellow", note: "The GPIO-side end of this 1 kΩ resistor is where the 2 kΩ resistor attaches." }
          : { id: "echo", from: gpioEnd(c, "echo"), to: { kind: "part", label: "ECHO" }, color: "yellow" },
        ...(divider ? [{ id: "divider", from: { kind: "node" as const, label: "the junction on the echo pin's side of the 1 kΩ" }, via: "2 kΩ resistor", to: powerEnd(c.def, "gnd"), color: "black", note: "5 V × 2 kΩ ÷ (1 kΩ + 2 kΩ) = 3.3 V at the GPIO." }] : []),
      ];
    },
    warnings: (v, chipV) => [
      ...(v.variant === "classic" && chipV < 5 ? ["Do not connect ECHO straight to the pin: it outputs 5 V. Use the two resistors shown."] : []),
      ...(v.variant === "p" ? ["I could not confirm the HC-SR04P's ECHO voltage from a datasheet. It is expected to follow the supply, which is why it is powered from 3V3 here. Check your module's datasheet before connecting it."] : []),
      "These sensors usually cannot measure further than about 2000 mm (79 in), according to the ESPHome documentation.",
    ],
    confirm: [],
    after: ["Point the two round “eyes” at the thing you want to measure with nothing blocking them."],
    derived: (v, chipV) => (v.variant === "classic" && chipV < 5 ? [{ label: "Voltage divider", value: "1 kΩ in series with ECHO, 2 kΩ from the GPIO side to GND: 5 V × 2 ÷ 3 = 3.3 V." }] : []),
    test: () => ["Install the YAML and open the log. ESPHome shows this sensor in metres: 0.200 m is 200 mm (7.9 in).", "Hold a flat object 200 mm (7.9 in) in front of it, measured with a ruler. The reading should be about 0.200 m.", "Move it to 500 mm (19.7 in): about 0.500 m.", "Cover the sensor completely: the reading should become unavailable or jump, not stick at a normal number.", "Nothing at all? Check VCC and GND first, then that trigger and echo are not swapped."],
    yaml: (c) => ["sensor:", "  - platform: ultrasonic", `    name: ${q(c.name)}`, `    id: ${slug(c.name)}`, `    trigger_pin: ${pinNo(c, "trigger")}`, `    echo_pin: ${pinNo(c, "echo")}`, "    update_interval: 1s"].join("\n"),
    signalName: (name, conn) => `${name} ${conn.label}`,
    sources: [
      { url: "https://esphome.io/components/sensor/ultrasonic/", note: "ESPHome ultrasonic sensor (trigger_pin, echo_pin, update_interval)" },
      { url: "https://mischianti.org/hc-sr04-ultrasonic-sensor-high-resolution-pinout-datasheet-pinout-and-specs/", note: "Classic HC-SR04: 5 V supply, about 15 mA, 10 µs TTL trigger, 5 V TTL echo" },
      { url: "https://abra-electronics.com/sensors/sensors-proximity-en/hc-sr04p.html", note: "HC-SR04P listing: 3–5.5 V supply (no echo level or current stated)" },
    ],
  },
  {
    id: "i2c", name: "I2C device (sensor or display)", group: "Sensors", blurb: "Any part that talks over the two-wire I2C bus. You give me its model and address; I do not guess either.",
    params: [
      { key: "model", label: "Part model", kind: "text", help: "As printed on the part or its listing, for example the chip name.", placeholder: "model" },
      { key: "address", label: "I2C address", kind: "text", help: "From the part's datasheet, written like 0x76. Many parts have two possible addresses, set by a pin or jumper.", placeholder: "0x00" },
      { key: "supply", label: "Supply voltage the part needs", kind: "choice", help: "Look at the datasheet or the module's VCC/VIN marking.", options: [{ value: "3v3", label: "3.3 V" }, { value: "5v", label: "5 V" }, { value: "unknown", label: "I do not know" }] },
      { key: "logic", label: "Voltage on its SDA / SCL lines", kind: "choice", help: "Most 3.3 V modules use 3.3 V lines. A 5 V module with its own pull-up resistors may put 5 V on them.", options: [{ value: "3v3", label: "3.3 V" }, { value: "5v", label: "5 V" }, { value: "unknown", label: "I do not know" }] },
      { key: "pullups", label: "Does the module already have pull-up resistors on SDA and SCL?", kind: "choice", help: "I2C needs them. Most breakout boards include them. A bare chip does not.", options: [{ value: "yes", label: "Yes, built in" }, { value: "no", label: "No" }, { value: "unknown", label: "I do not know" }] },
    ],
    needs: (v, chipV) => {
      if (!v.model?.trim()) return { ok: false, title: "What is the part?", body: "Enter the part's model so the connections are named after it." };
      if (!/^0x[0-9a-fA-F]{1,2}$/.test(v.address?.trim() ?? "")) return { ok: false, title: "I need the I2C address", body: "Look it up in the part's datasheet and enter it like 0x76. I will not guess it. (If you are unsure, install the YAML below without the device section and the log lists every address the board finds.)" };
      if (!v.supply || v.supply === "unknown") return { ok: false, title: "What supply voltage does it need?", body: "Check the datasheet or the VCC/VIN marking on the module." };
      if (!v.logic || v.logic === "unknown") return { ok: false, title: "What voltage is on its data lines?", body: "Check the datasheet. If it is a plain 3.3 V module, choose 3.3 V." };
      if (v.logic === "5v" && chipV < 5) return { ok: false, title: "5 V data lines need a level shifter", body: `This board works at ${chipV} V. 5 V on SDA or SCL can damage it. A level shifter between them is needed. Tell me the one you have and I will add it; I will not guess a part.` };
      if (!v.pullups || v.pullups === "unknown") return { ok: false, title: "Does it have pull-up resistors?", body: "Check the module's schematic or listing, or look for small resistors marked 472 (4.7 kΩ) near the SDA and SCL pins. I need a yes or a no." };
      return { ok: true };
    },
    conns: (v, chipV) => [
      { key: "sda", label: "SDA", fn: "i2c_sda", pull: "none", boot: "unknown", volt: chipV, terminal: "SDA", wire: "blue", bus: "I2C bus A", reuseBus: true, why: "The I2C data line. Several parts can share these two pins." },
      { key: "scl", label: "SCL", fn: "i2c_scl", pull: "none", boot: "unknown", volt: chipV, terminal: "SCL", wire: "orange", bus: "I2C bus A", reuseBus: true, why: "The I2C clock line. Shared like SDA." },
    ],
    wires: (c) => {
      const pull = c.vals.pullups === "no";
      return [
        { id: "vcc", from: powerEnd(c.def, c.vals.supply === "5v" ? "5v" : "3v3"), to: { kind: "part", label: "VCC / VIN" }, color: "red" },
        { id: "gnd", from: powerEnd(c.def, "gnd"), to: { kind: "part", label: "GND" }, color: "black" },
        { id: "sda", from: gpioEnd(c, "sda"), to: { kind: "part", label: "SDA" }, color: "blue" },
        { id: "scl", from: gpioEnd(c, "scl"), to: { kind: "part", label: "SCL" }, color: "orange" },
        ...(pull ? [
          { id: "pu-sda", from: powerEnd(c.def, "3v3"), via: "4.7 kΩ resistor", to: { kind: "node" as const, label: "the SDA wire" }, color: "red", note: "Pull-up. 4.7 kΩ is a common starting value." },
          { id: "pu-scl", from: powerEnd(c.def, "3v3"), via: "4.7 kΩ resistor", to: { kind: "node" as const, label: "the SCL wire" }, color: "red", note: "Pull-up." },
        ] : []),
      ];
    },
    warnings: (v) => [
      "Two parts on one bus must have different addresses. The log's scan list shows what the board found.",
      ...(v.supply === "5v" ? ["A 5 V supply with 3.3 V data lines only works if the part accepts 3.3 V signals: confirm that in its datasheet."] : []),
    ],
    confirm: ["I read my part's datasheet and confirmed the address, supply voltage and data-line voltage I entered."],
    after: ["Keep SDA and SCL wires short and away from motor or power wires."],
    derived: () => [],
    test: (c) => [
      "Install the YAML and open the log.",
      `Look for a line like “Found i2c device at address ${c.vals.address ?? "0x00"}”. That means the part answers on the bus.`,
      "Nothing found: check VCC and GND, then that SDA and SCL are not swapped, then the address.",
      "A different address found: use that one in the part's ESPHome entry.",
      "Then add the part's own entry from the ESPHome component list (search its model on esphome.io) using that address.",
    ],
    yaml: (c) => ["i2c:", `  sda: ${pinNo(c, "sda")}`, `  scl: ${pinNo(c, "scl")}`, "  scan: true", "  id: bus_a", "", `# Part: ${c.vals.model ?? ""}, address ${c.vals.address ?? ""}.`, "# Add this part's own ESPHome entry (find its model on esphome.io) with `i2c_id: bus_a` and the address above."].join("\n"),
    signalName: (name, conn) => `${name} ${conn.label}`,
    sources: [{ url: "https://esphome.io/components/i2c/", note: "ESPHome I2C bus (sda, scl, scan, id; default pins)" }],
  },
  {
    id: "motor-driver", name: "Motor driver and linear actuator", group: "Motors", blurb: "Two control pins for a motor driver. The actuator itself connects to the driver, never to the board.",
    params: [
      { key: "model", label: "Motor driver model", kind: "text", help: "As printed on the driver or its listing. I need the exact model: its input names and logic level come from its datasheet.", placeholder: "model" },
      { key: "style", label: "How does the driver take its commands?", kind: "choice", help: "Look at its input names. “PWM / EN” plus “DIR” is the first kind. “IN1” and “IN2” (or FWD and REV) is the second.", options: [{ value: "pwm_dir", label: "A speed (PWM) input and a direction input" }, { value: "two_in", label: "Two inputs: forward and reverse" }] },
      { key: "inputV", label: "Logic level its inputs accept", kind: "choice", help: "The driver datasheet lists the “input high” voltage. If it works from a 3.3 V signal it says so.", options: [{ value: "ok33", label: "Works with 3.3 V signals" }, { value: "needs5", label: "Needs 5 V signals" }, { value: "unknown", label: "I do not know" }] },
      { key: "motorV", label: "Actuator supply voltage", kind: "number", unit: "V", min: 1, max: 60, step: 0.1, help: "From the actuator's label or datasheet.", placeholder: "volts" },
      { key: "motorA", label: "Actuator current (stall or maximum)", kind: "number", unit: "A", min: 0.01, max: 100, step: 0.1, help: "From the actuator's datasheet. The driver and the supply must handle at least this.", placeholder: "amps" },
      { key: "maxRun", label: "Longest the actuator may ever run in one move", kind: "number", unit: "s", min: 1, max: 600, step: 1, help: "The software will switch it off after this time even if nothing tells it to stop.", placeholder: "seconds" },
    ],
    needs: (v, chipV) => {
      if (!v.model?.trim()) return { ok: false, title: "Which driver is it?", body: "Enter the driver's model. I cannot give you its wiring without it, and I will not guess one. If you have not chosen a driver yet, stop here: pick one first, with a rating above your actuator's voltage and current." };
      if (!v.style) return { ok: false, title: "How does it take commands?", body: "Check the driver's input names in its datasheet." };
      if (!v.inputV || v.inputV === "unknown") return { ok: false, title: "What logic level does it need?", body: "Find the “input high voltage” in the driver's datasheet." };
      if (v.inputV === "needs5" && chipV < 5) return { ok: false, title: "This driver needs 5 V signals", body: `Your board outputs ${chipV} V. A level shifter is needed between them. Tell me the one you have and I will add it; I will not guess a part.` };
      if (num(v.motorV) === null || num(v.motorA) === null) return { ok: false, title: "I need the actuator's ratings", body: "Enter its supply voltage and its stall (maximum) current from its datasheet." };
      if (num(v.maxRun) === null) return { ok: false, title: "How long may it run?", body: "Enter the longest a single move should ever take. The software stops it after that." };
      return { ok: true };
    },
    conns: (v, chipV) => v.style === "two_in"
      ? [
        { key: "fwd", label: "forward", fn: "motor_dir", pull: "none", boot: "low", volt: chipV, terminal: "forward input", wire: "green", why: "Tells the driver to run forward. Off at boot." },
        { key: "rev", label: "reverse", fn: "motor_dir", pull: "none", boot: "low", volt: chipV, terminal: "reverse input", wire: "blue", why: "Tells the driver to run in reverse. Never on at the same time as forward." },
      ]
      : [
        { key: "pwm", label: "speed", fn: "motor_pwm", pull: "none", boot: "low", volt: chipV, terminal: "PWM / enable input", wire: "green", why: "Sets how fast the actuator runs. Needs a pin that can do PWM." },
        { key: "dir", label: "direction", fn: "motor_dir", pull: "none", boot: "low", volt: chipV, terminal: "direction input", wire: "blue", why: "Chooses forward or reverse." },
      ],
    wires: (c) => {
      const two = c.vals.style === "two_in";
      const mv = c.vals.motorV ?? "?";
      return [
        { id: "s1", from: gpioEnd(c, two ? "fwd" : "pwm"), to: { kind: "part", label: two ? "Driver forward input" : "Driver PWM / enable input" }, color: "green", note: "Use the input name your driver's datasheet gives for this." },
        { id: "s2", from: gpioEnd(c, two ? "rev" : "dir"), to: { kind: "part", label: two ? "Driver reverse input" : "Driver direction input" }, color: "blue" },
        { id: "gnd", from: powerEnd(c.def, "gnd"), to: { kind: "part", label: "Driver logic GND" }, color: "black", note: "The driver, its supply and the board must share a ground." },
        { id: "psu", from: { kind: "external", label: `${mv} V supply, + terminal` }, to: { kind: "part", label: "Driver motor power +" }, color: "red", note: "Never to the board. Put a fuse sized for the actuator in this wire." },
        { id: "psu-gnd", from: { kind: "external", label: "Supply, − terminal" }, to: { kind: "part", label: "Driver motor power −" }, color: "black", note: "Also joins the board's GND (common ground)." },
        { id: "motor", from: { kind: "part", label: "Driver motor outputs" }, to: { kind: "part", label: "Actuator motor wires" }, color: "orange", note: "Swapping these two reverses the direction." },
      ];
    },
    warnings: (v) => [
      "A GPIO pin only sends a signal. It must never power the actuator.",
      "Both direction inputs must be off at power-up and reset. The pins I picked stay low at boot, but check your driver's “enable” behaviour in its datasheet.",
      "Add a way to cut the actuator's power that does not depend on this software (a switch, relay or contactor in the supply line), and a fuse.",
      `The software stops the actuator after ${v.maxRun || "?"} s, but that is a backup, not a safety system.`,
      "A software button is not a safety-rated emergency stop.",
    ],
    confirm: ["I read my driver's datasheet and confirmed the input names, the logic level and that its outputs stay off when both inputs are low.", "I know how to cut the actuator's power without using this software."],
    after: ["Test with the actuator unplugged from the driver first, then connect it.", "Keep your hand near the power switch for the first moves."],
    derived: (v) => (num(v.motorV) !== null && num(v.motorA) !== null ? [{ label: "Check the driver rating", value: `It must be rated above ${v.motorV} V and above ${v.motorA} A. Compare with its datasheet.` }] : []),
    test: (c) => [
      "Install the YAML with the actuator disconnected from the driver.",
      "Press reset. Measure or watch the driver's inputs: both must stay off while the board boots.",
      c.vals.style === "two_in" ? "Turn forward ON: only the forward input goes high. Turn reverse ON while forward is on: forward must switch off first." : "Set the speed to 0 and direction OFF: nothing happens.",
      "Connect the actuator. Run a short move with your hand on the power switch.",
      `Leave a move running: it must stop by itself after ${c.vals.maxRun ?? "?"} s.`,
      "Cut the supply with your independent switch: the actuator must stop.",
    ],
    yaml: (c) => {
      const id = slug(c.name);
      const t = num(c.vals.maxRun) ?? 30;
      if (c.vals.style === "two_in") {
        return [
          "switch:",
          "  - platform: gpio",
          `    name: ${q(c.name + " forward")}`,
          `    id: ${id}_fwd`,
          `    pin: ${pinNo(c, "fwd")}`,
          "    restore_mode: ALWAYS_OFF",
          `    interlock: [${id}_rev]`,
          "    interlock_wait_time: 500ms",
          "    on_turn_on:",
          `      - delay: ${t}s`,
          `      - switch.turn_off: ${id}_fwd`,
          "  - platform: gpio",
          `    name: ${q(c.name + " reverse")}`,
          `    id: ${id}_rev`,
          `    pin: ${pinNo(c, "rev")}`,
          "    restore_mode: ALWAYS_OFF",
          `    interlock: [${id}_fwd]`,
          "    interlock_wait_time: 500ms",
          "    on_turn_on:",
          `      - delay: ${t}s`,
          `      - switch.turn_off: ${id}_rev`,
        ].join("\n");
      }
      return [
        "output:",
        "  - platform: ledc",
        `    pin: ${pinNo(c, "pwm")}`,
        `    id: ${id}_pwm`,
        "",
        "switch:",
        "  - platform: gpio",
        `    name: ${q(c.name + " direction")}`,
        `    id: ${id}_dir`,
        `    pin: ${pinNo(c, "dir")}`,
        "    restore_mode: ALWAYS_OFF",
        "",
        "# The speed output stays at 0 until you set it. A move must always end by setting it back to 0, for example:",
        "# script:",
        `#   - id: ${id}_move`,
        "#     then:",
        `#       - output.set_level: { id: ${id}_pwm, level: 100% }`,
        `#       - delay: ${t}s`,
        `#       - output.set_level: { id: ${id}_pwm, level: 0% }`,
      ].join("\n");
    },
    signalName: (name, conn) => `${name} ${conn.label}`,
    sources: [ESPHOME_SW, ESPHOME_LEDC],
  },
];

// chip logic voltage for a context
function chipOfDef(c: Ctx): number { return chipOf(c.def).logicV; }

export const TEMPLATE_BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));

// Which template suits a connection that already exists without a pin.
export function suggestTemplate(fn: Fn | null, signal: string): string | null {
  const s = signal.toLowerCase();
  if (/motor|actuator/.test(s)) return "motor-driver";
  if (/illuminated/.test(s)) return "illuminated-button";
  if (fn === "limit_switch") return "limit-switch";
  if (fn === "digital_input") return "push-button";
  if (fn === "digital_output") return "led";
  return null;
}

// ESPHome runs on ESP32, ESP8266 and RP2040 boards. It does not run on an Arduino Uno or Nano.
export const esphomeSupported = (def: BoardDef) => def.mcu !== "avr";

// The physical steps, written out from the wires so the text and the diagram can never disagree.
export function wiringSteps(wires: Wire[], after: string[]): string[] {
  return [
    "Unplug the board's USB cable and any other power. Wire with the power off.",
    ...wires.map((w) => `Connect ${w.from.label} to ${w.to.label}${w.via ? ` through the ${w.via}` : ""} (${w.color} wire).${w.note ? ` ${w.note}` : ""}`),
    ...after,
    "Compare every wire with the diagram once more, then plug the board in.",
    "Back in BuildLab, press Mark wired on each connection.",
  ];
}
