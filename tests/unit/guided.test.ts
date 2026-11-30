import { describe, expect, it } from "vitest";
import { BOARDS, pinInfo } from "@/lib/gpio/boards";
import { esphomeSupported, fmtOhms, nextResistor, slug, suggestTemplate, TEMPLATE_BY_ID, TEMPLATES, type Ctx, type Vals } from "@/lib/gpio/parts";
import { planPins } from "@/lib/gpio/recommend";
import { chipOf } from "@/lib/gpio/boards";
import { validate, type Assign } from "@/lib/gpio/validate";

const board = (k: string) => BOARDS.find((b) => b.key === k)!;
const A = (o: Partial<Assign> & { id: string }): Assign => ({ gpio: null, fn: null, signal: o.id, logicVoltage: 3.3, pull: "none", bootState: "unknown", bus: null, status: "assigned", isDraft: false, acknowledged: {}, ...o });

const SAMPLE: Record<string, Vals> = {
  "push-button": { contact: "no" },
  "limit-switch": { contact: "nc" },
  led: { led: "bare", ledV: "2", ledMa: "5" },
  "illuminated-button": { contact: "no", led: "bare", ledV: "2", ledMa: "5" },
  "hc-sr04": { variant: "classic" },
  i2c: { model: "TESTCHIP", address: "0x76", supply: "3v3", logic: "3v3", pullups: "yes" },
  "motor-driver": { model: "TESTDRIVER", style: "pwm_dir", inputV: "ok33", motorV: "12", motorA: "5", maxRun: "30" },
};

function ctxFor(t: string, def = board("esp32-s3-devkitc-1"), vals: Vals = SAMPLE[t], name = "Test part") {
  const tpl = TEMPLATE_BY_ID.get(t)!;
  const chipV = chipOf(def).logicV;
  const plan = planPins(def, [], tpl.conns(vals, chipV), name);
  const pins: Ctx["pins"] = {};
  for (const p of plan) pins[p.conn.key] = p.chosen ?? undefined;
  return { tpl, chipV, plan, ctx: { vals, def, pins, name } as Ctx };
}

describe("resistor sizing", () => {
  it("rounds up to the next standard value, never down", () => {
    expect(nextResistor(260)).toBe(270);
    expect(nextResistor(1300)).toBe(1300);
    expect(nextResistor(1301)).toBe(1500);
    expect(nextResistor(95)).toBe(100);
    expect(fmtOhms(270)).toBe("270 Ω");
    expect(fmtOhms(4700)).toBe("4.7 kΩ");
  });
  it("sizes an LED from the typed forward voltage and current", () => {
    const t = TEMPLATE_BY_ID.get("led")!;
    const d = t.derived!({ led: "bare", ledV: "2", ledMa: "5" }, 3.3);
    expect(d.find((x) => x.label === "Resistor to use")?.value).toBe("270 Ω");
  });
  it("stops and asks when the LED numbers are missing, and refuses an LED that is too close to the supply", () => {
    const t = TEMPLATE_BY_ID.get("led")!;
    expect(t.needs({ led: "bare" }, 3.3).ok).toBe(false);
    const r = t.needs({ led: "bare", ledV: "3.2", ledMa: "5" }, 3.3);
    expect(r.ok).toBe(false);
  });
});

describe("asks instead of guessing", () => {
  it("HC-SR04: variant unknown blocks, either known variant passes", () => {
    const t = TEMPLATE_BY_ID.get("hc-sr04")!;
    expect(t.needs({}, 3.3).ok).toBe(false);
    expect(t.needs({ variant: "unknown" }, 3.3).ok).toBe(false);
    expect(t.needs({ variant: "classic" }, 3.3).ok).toBe(true);
    expect(t.needs({ variant: "p" }, 3.3).ok).toBe(true);
  });
  it("I2C: needs model, a valid address, supply, line voltage and pull-up answer; 5 V lines on a 3.3 V board are refused", () => {
    const t = TEMPLATE_BY_ID.get("i2c")!;
    const ok = SAMPLE.i2c;
    expect(t.needs(ok, 3.3).ok).toBe(true);
    for (const k of ["model", "address", "supply", "logic", "pullups"]) expect(t.needs({ ...ok, [k]: "" }, 3.3).ok, k).toBe(false);
    expect(t.needs({ ...ok, address: "76" }, 3.3).ok).toBe(false);
    expect(t.needs({ ...ok, logic: "unknown" }, 3.3).ok).toBe(false);
    expect(t.needs({ ...ok, logic: "5v" }, 3.3).ok).toBe(false);
    expect(t.needs({ ...ok, logic: "5v" }, 5).ok).toBe(true);
  });
  it("motor driver: model, logic level, ratings and a maximum run time are all required; 5 V inputs on a 3.3 V board are refused", () => {
    const t = TEMPLATE_BY_ID.get("motor-driver")!;
    const ok = SAMPLE["motor-driver"];
    expect(t.needs(ok, 3.3).ok).toBe(true);
    for (const k of ["model", "style", "inputV", "motorV", "motorA", "maxRun"]) expect(t.needs({ ...ok, [k]: "" }, 3.3).ok, k).toBe(false);
    expect(t.needs({ ...ok, inputV: "unknown" }, 3.3).ok).toBe(false);
    expect(t.needs({ ...ok, inputV: "needs5" }, 3.3).ok).toBe(false);
  });
  it("a 12 V lamp cannot be driven from a pin", () => {
    expect(TEMPLATE_BY_ID.get("led")!.needs({ led: "built", ratedV: "12", ledMa: "20" }, 3.3).ok).toBe(false);
    expect(TEMPLATE_BY_ID.get("led")!.needs({ led: "built", ratedV: "3.3", ledMa: "5" }, 3.3).ok).toBe(true);
  });
});

describe("pin recommendations", () => {
  it("never recommends a pin the board cannot use, and ranks a restricted pin below a clean one", () => {
    for (const key of ["esp32-devkitc-v4", "esp32-s3-devkitc-1", "esp32-c3-devkitm-1", "esp32-c6-devkitc-1"]) {
      const { plan } = ctxFor("push-button", board(key));
      const p = plan[0];
      expect(p.chosen, key).not.toBeNull();
      const top = p.picks[0];
      expect(pinInfo(board(key), top.gpio).reserved, key).toBeUndefined();
      expect(top.cautions, key).toEqual([]);
    }
    // the classic ESP32's header exposes the flash pins 6 to 11: they must be ruled out, with a reason
    const classic = ctxFor("push-button", board("esp32-devkitc-v4")).plan[0];
    expect(classic.ruledOut.map((r) => r.gpio)).toEqual(expect.arrayContaining([6, 7, 8, 9, 10, 11]));
    expect(classic.ruledOut.every((r) => r.why.length > 5)).toBe(true);
  });
  it("ESP32 button: the recommended pin has an internal pull-up (not the input-only 34 to 39)", () => {
    const { plan } = ctxFor("push-button", board("esp32-devkitc-v4"));
    expect(pinInfo(board("esp32-devkitc-v4"), plan[0].chosen!).pullUp).toBe(true);
    const inputOnly = plan[0].picks.find((p) => p.gpio === 34);
    expect(inputOnly?.cautions.join(" ")).toMatch(/no internal pull-up/i);
    expect(inputOnly!.score).toBeLessThan(plan[0].picks[0].score);
  });
  it("outputs that must be low at boot avoid strapping pins", () => {
    const { plan } = ctxFor("led", board("esp32-devkitc-v4"), SAMPLE.led);
    const top = plan[0].picks[0];
    expect(pinInfo(board("esp32-devkitc-v4"), top.gpio).restricted.some((r) => r.code === "strapping")).toBe(false);
  });
  it("I2C on a classic ESP32 prefers GPIO21 and GPIO22 (ESPHome's defaults)", () => {
    const { plan } = ctxFor("i2c", board("esp32-devkitc-v4"));
    expect(plan.map((p) => p.chosen)).toEqual([21, 22]);
  });
  it("other parts leave the default I2C pins (GPIO21, GPIO22 on a classic ESP32) free while other pins are available", () => {
    for (const id of ["push-button", "led", "motor-driver", "hc-sr04", "illuminated-button"]) {
      const { plan } = ctxFor(id, board("esp32-devkitc-v4"));
      for (const p of plan) expect([21, 22], id).not.toContain(p.chosen);
    }
  });
  it("a second I2C part reuses the first part's SDA and SCL", () => {
    const def = board("esp32-s3-devkitc-1");
    const existing = [A({ id: "a", gpio: 8, fn: "i2c_sda", bus: "I2C bus A" }), A({ id: "b", gpio: 9, fn: "i2c_scl", bus: "I2C bus A" })];
    const t = TEMPLATE_BY_ID.get("i2c")!;
    const plan = planPins(def, existing, t.conns(SAMPLE.i2c, 3.3), "Second");
    expect(plan.map((p) => p.chosen)).toEqual([8, 9]);
  });
  it("pins already used are ruled out, with who is using them", () => {
    const def = board("esp32-s3-devkitc-1");
    const first = ctxFor("push-button", def).plan[0].chosen!;
    const plan = planPins(def, [A({ id: "x", gpio: first, fn: "digital_input", signal: "Other button" })], TEMPLATE_BY_ID.get("push-button")!.conns(SAMPLE["push-button"], 3.3), "Next");
    expect(plan[0].chosen).not.toBe(first);
    expect(plan[0].ruledOut.find((r) => r.gpio === first)?.why).toMatch(/Other button/);
  });
  it("the pins of one part never collide", () => {
    for (const id of ["hc-sr04", "illuminated-button", "motor-driver", "i2c"]) {
      const { plan } = ctxFor(id);
      const chosen = plan.map((p) => p.chosen);
      expect(new Set(chosen).size, id).toBe(chosen.length);
    }
  });
  it("motor PWM goes on a pin that supports PWM", () => {
    const { plan } = ctxFor("motor-driver");
    expect(plan[0].picks.every((p) => pinInfo(board("esp32-s3-devkitc-1"), p.gpio).pwm)).toBe(true);
  });
  it("every template gets a clean recommendation on every library board the chip can run it on, and saving those picks raises no errors", () => {
    for (const def of BOARDS) {
      for (const tpl of TEMPLATES) {
        const vals = SAMPLE[tpl.id];
        const chipV = chipOf(def).logicV;
        if (!tpl.needs(vals, chipV).ok) continue;
        const conns = tpl.conns(vals, chipV);
        const plan = planPins(def, [], conns, "T");
        const assigns = plan.map((p, i) => A({ id: `c${i}`, gpio: p.chosen, fn: p.conn.fn, logicVoltage: p.conn.volt, pull: p.conn.pull, bootState: p.conn.boot, bus: p.conn.bus ?? null, signal: p.conn.label, componentName: "T" }));
        if (plan.some((p) => p.chosen === null)) continue; // a chip without a pin that can do it: the wizard says so
        const res = validate(def, assigns);
        for (const a of assigns) expect((res.get(a.id) ?? []).filter((i) => i.severity === "error").map((i) => i.message), `${def.key} / ${tpl.id}`).toEqual([]);
      }
    }
  });
});

describe("wiring and ESPHome output", () => {
  it("a button wired normally open is inverted; normally closed is not", () => {
    const no = ctxFor("push-button", board("esp32-s3-devkitc-1"), { contact: "no" });
    const nc = ctxFor("push-button", board("esp32-s3-devkitc-1"), { contact: "nc" });
    expect(no.tpl.yaml(no.ctx)).toMatch(/inverted: true/);
    expect(nc.tpl.yaml(nc.ctx)).toMatch(/inverted: false/);
    expect(no.tpl.yaml(no.ctx)).toMatch(/pullup: true/);
    expect(no.tpl.yaml(no.ctx)).toMatch(new RegExp(`number: GPIO${no.ctx.pins.signal}\\b`));
  });
  it("the classic HC-SR04 on a 3.3 V board gets a 1 kΩ / 2 kΩ divider; the P version and a 5 V board do not", () => {
    const classic = ctxFor("hc-sr04", board("esp32-s3-devkitc-1"), { variant: "classic" });
    const w = classic.tpl.wires(classic.ctx);
    expect(w.some((x) => x.via?.includes("1 kΩ"))).toBe(true);
    expect(w.some((x) => x.via?.includes("2 kΩ"))).toBe(true);
    expect(w.find((x) => x.id === "vcc")!.from.label).toMatch(/5V/);
    const p = ctxFor("hc-sr04", board("esp32-s3-devkitc-1"), { variant: "p" });
    expect(p.tpl.wires(p.ctx).some((x) => x.via)).toBe(false);
    expect(p.tpl.wires(p.ctx).find((x) => x.id === "vcc")!.from.label).toMatch(/3V3/);
    const uno = ctxFor("hc-sr04", board("arduino-uno-r3"), { variant: "classic" });
    expect(uno.tpl.wires(uno.ctx).some((x) => x.via)).toBe(false);
  });
  it("the ultrasonic YAML uses the trigger and echo pins that were chosen", () => {
    const c = ctxFor("hc-sr04", board("esp32-s3-devkitc-1"), { variant: "classic" });
    const y = c.tpl.yaml(c.ctx);
    expect(y).toContain(`trigger_pin: GPIO${c.ctx.pins.trigger}`);
    expect(y).toContain(`echo_pin: GPIO${c.ctx.pins.echo}`);
  });
  it("two-input motor YAML has an interlock and a run-time limit on both directions, off at boot", () => {
    const c = ctxFor("motor-driver", board("esp32-s3-devkitc-1"), { ...SAMPLE["motor-driver"], style: "two_in", maxRun: "20" });
    const y = c.tpl.yaml(c.ctx);
    expect((y.match(/restore_mode: ALWAYS_OFF/g) ?? []).length).toBe(2);
    expect((y.match(/interlock:/g) ?? []).length).toBe(2);
    expect((y.match(/delay: 20s/g) ?? []).length).toBe(2);
  });
  it("motor wiring says the actuator and its supply never connect to the board, and always carries the safety warnings", () => {
    const c = ctxFor("motor-driver");
    const w = c.tpl.wires(c.ctx);
    expect(w.find((x) => x.id === "psu")!.note).toMatch(/Never to the board/);
    const warns = c.tpl.warnings(SAMPLE["motor-driver"], 3.3).join(" ");
    expect(warns).toMatch(/never power the actuator/i);
    expect(warns).toMatch(/does not depend on this software/i);
    expect(warns).toMatch(/not a safety-rated emergency stop/i);
    expect(c.tpl.confirm.length).toBeGreaterThan(0);
  });
  it("an I2C part with no built-in pull-ups gets two 4.7 kΩ resistors in the wiring", () => {
    const c = ctxFor("i2c", board("esp32-devkitc-v4"), { ...SAMPLE.i2c, pullups: "no" });
    expect(c.tpl.wires(c.ctx).filter((w) => w.via?.includes("4.7 kΩ")).length).toBe(2);
    expect(ctxFor("i2c").tpl.wires(ctxFor("i2c").ctx).some((w) => w.via)).toBe(false);
  });
  it("ESPHome does not run on an Arduino Uno or Nano; it does on ESP32, ESP8266 and Pico", () => {
    expect(esphomeSupported(board("arduino-uno-r3"))).toBe(false);
    expect(esphomeSupported(board("arduino-nano"))).toBe(false);
    expect(esphomeSupported(board("esp32-devkitc-v4"))).toBe(true);
  });
  it("names are made safe for ESPHome ids and quotes", () => {
    expect(slug("Router button #1!")).toBe("router_button_1");
    const c = ctxFor("push-button", board("esp32-s3-devkitc-1"), { contact: "no" }, 'Say "hi"');
    expect(c.tpl.yaml(c.ctx)).toContain('name: "Say \\"hi\\""');
  });
  it("suggests a template for the ELEC-001 rows", () => {
    expect(suggestTemplate("digital_input", "Router selection button")).toBe("push-button");
    expect(suggestTemplate("limit_switch", "Upper travel limit switch")).toBe("limit-switch");
    expect(suggestTemplate("digital_output", "Illuminated button outputs")).toBe("illuminated-button");
    expect(suggestTemplate(null, "Linear actuator motor driver")).toBe("motor-driver");
  });
});

describe("written steps", () => {
  it("every wire in the diagram has a matching step, starting and ending with the safety steps", async () => {
    const { wiringSteps } = await import("@/lib/gpio/parts");
    const c = ctxFor("hc-sr04", board("esp32-s3-devkitc-1"), { variant: "classic" });
    const wires = c.tpl.wires(c.ctx);
    const steps = wiringSteps(wires, c.tpl.after);
    expect(steps[0]).toMatch(/Unplug/);
    expect(steps.at(-1)).toMatch(/Mark wired/);
    for (const w of wires) expect(steps.some((s) => s.includes(w.to.label) && s.includes(w.color)), w.id).toBe(true);
    expect(steps.join(" ")).toMatch(/GPIO\d+/);
  });
});
