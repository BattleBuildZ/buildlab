import { allPins, boardGpios, chipOf, pinInfo, type BoardDef } from "./boards";
import { supports } from "./chips";
import { FN_INFO } from "./functions";
import { I2C_DEFAULTS, type ConnSpec } from "./parts";
import { validate, type Assign } from "./validate";

// Pin recommendations for the guided setup. Every pin is checked with the same rules the GPIO Manager uses to validate a
// saved connection, so a recommended pin never produces an error when it is saved. Warnings lower a pin's rank and are
// shown to the user in plain words as restrictions.

export type Pick = { gpio: number; label: string; header: string; score: number; reasons: string[]; cautions: string[] };
export type Ruled = { gpio: number; label: string; why: string };
export type ConnPlan = { conn: ConnSpec; chosen: number | null; picks: Pick[]; ruledOut: Ruled[] };

const WARN_COST: Record<string, number> = { pull_unavailable: 40, strapping: 25, onboard: 20, usb: 30, psram: 30, adc2_wifi: 10, bus_unverified: 10 };

const stripPrefix = (m: string) => m.replace(/^GPIO\d+: /, "");

function candidate(def: BoardDef, existing: Assign[], conn: ConnSpec, gpio: number, name: string, taken: Map<number, string>): Pick | Ruled {
  const info = pinInfo(def, gpio);
  const label = allPins(def).find((p) => p.gpio === gpio)?.label ?? `GPIO${gpio}`;
  const header = allPins(def).find((p) => p.gpio === gpio)?.header.name ?? "";
  const probe: Assign = { id: "__probe", gpio, fn: conn.fn, signal: name, componentName: name, logicVoltage: conn.volt, pull: conn.pull, bootState: conn.boot, bus: conn.bus ?? null, status: "assigned", isDraft: false, acknowledged: {} };
  const issues = validate(def, [...existing, probe]).get("__probe") ?? [];
  const errs = issues.filter((i) => i.severity === "error");
  if (errs.length) return { gpio, label, why: stripPrefix(errs[0].message) };
  const elsewhere = taken.get(gpio);
  if (elsewhere) return { gpio, label, why: `Already chosen for ${elsewhere} in this setup.` };

  const reasons: string[] = [];
  const cautions: string[] = [];
  let score = 100;
  for (const w of issues.filter((i) => i.severity === "warning")) {
    cautions.push(stripPrefix(w.message));
    score -= WARN_COST[w.code] ?? 20;
  }
  const dir = FN_INFO[conn.fn].dir;
  if (!cautions.length) reasons.push("No restrictions on this board.");
  reasons.push("Free: nothing else uses it.");
  if (conn.pull === "up" && info.pullUp) reasons.push("Has an internal pull-up, so no extra resistor is needed.");
  if (conn.pull === "up" && !info.pullUp) cautions.push("Has no internal pull-up: add a 10 kΩ resistor from this pin to 3V3.");
  if (dir === "input" && info.canIn && !info.canOut && conn.pull === "none") { reasons.push("An input-only pin: a good home for an input, which keeps the flexible pins for outputs."); score += 8; }
  if (conn.boot === "low" && !info.restricted.some((r) => r.code === "strapping")) reasons.push("Not a boot-setup pin, so it stays quiet while the board starts.");
  if (conn.fn === "motor_pwm" || conn.fn === "pwm_output") reasons.push("Supports hardware PWM.");
  if (info.adc || info.dac || info.touch !== undefined) { score -= 5; } else reasons.push("Keeps analog-capable pins free for sensors later.");
  // Leave the chip's default I2C pins free for a sensor later, unless this connection is the I2C bus itself.
  const i2cDef = I2C_DEFAULTS[def.mcu];
  if (i2cDef && conn.fn !== "i2c_sda" && conn.fn !== "i2c_scl" && (gpio === i2cDef.sda || gpio === i2cDef.scl)) score -= 12;
  if (conn.fn === "i2c_sda" || conn.fn === "i2c_scl") {
    const d = I2C_DEFAULTS[def.mcu];
    const want = d ? (conn.fn === "i2c_sda" ? d.sda : d.scl) : undefined;
    if (want === gpio) { score += 30; reasons.unshift("The pin ESPHome uses for I2C by default on this chip, so the YAML stays short."); }
    const same = existing.find((a) => a.gpio === gpio && a.fn === conn.fn && (a.bus ?? "") === (conn.bus ?? ""));
    if (same) { score += 60; reasons.unshift(`Already your I2C ${conn.fn === "i2c_sda" ? "data" : "clock"} pin (${same.signal}). I2C parts share these two pins.`); }
  }
  return { gpio, label, header, score, reasons, cautions };
}

// Existing assignments, minus any the setup is about to replace.
export function planPins(def: BoardDef, existing: Assign[], conns: ConnSpec[], name: string, overrides: Record<string, number | undefined> = {}): ConnPlan[] {
  const out: ConnPlan[] = [];
  const sel = new Map<string, number>();
  for (const c of conns) if (overrides[c.key] !== undefined) sel.set(c.key, overrides[c.key] as number);
  const all = boardGpios(def);
  for (const c of conns) {
    const taken = new Map<number, string>();
    for (const o of conns) if (o.key !== c.key && sel.has(o.key)) taken.set(sel.get(o.key) as number, o.label);
    const picks: Pick[] = [];
    const ruledOut: Ruled[] = [];
    // the pin the setup's own other choices use is "taken"; for shareable bus pins it is checked against existing assignments only
    for (const g of all) {
      const r = candidate(def, existing, c, g, `${name} ${c.label}`, taken);
      if ("score" in r) picks.push(r); else ruledOut.push(r);
    }
    picks.sort((a, b) => b.score - a.score || a.gpio - b.gpio);
    const chosen = sel.get(c.key) ?? picks[0]?.gpio ?? null;
    if (chosen !== null && !sel.has(c.key)) sel.set(c.key, chosen);
    out.push({ conn: c, chosen, picks, ruledOut });
  }
  return out;
}

export const chipVolt = (def: BoardDef) => chipOf(def).logicV;
export const supportsFn = (def: BoardDef, gpio: number, conn: ConnSpec) => supports(chipOf(def), pinInfo(def, gpio), conn.fn).ok;
