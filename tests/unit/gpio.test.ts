import { describe, expect, it } from "vitest";
import { allPins, BOARDS, boardGpios, buildCustomBoard, pinInfo, resolveBoard } from "@/lib/gpio/boards";
import { CHIPS, supports } from "@/lib/gpio/chips";
import { type Assign, invalidatesTests, pinState, summarize, validate } from "@/lib/gpio/validate";

const board = (k: string) => BOARDS.find((b) => b.key === k)!;
const A = (o: Partial<Assign> & { id: string }): Assign => ({ gpio: null, fn: null, signal: o.id, logicVoltage: 3.3, pull: "none", bootState: "unknown", bus: null, status: "assigned", isDraft: false, acknowledged: {}, ...o });
const codes = (m: Map<string, { code: string; severity: string }[]>, id: string, sev?: string) => (m.get(id) ?? []).filter((i) => !sev || i.severity === sev).map((i) => i.code);

describe("board library", () => {
  it("has the pin counts the manufacturer tables give", () => {
    const counts = (k: string) => board(k).headers.map((h) => h.pins.length);
    expect(counts("esp32-devkitc-v4")).toEqual([19, 19]);
    expect(counts("esp32-s3-devkitc-1")).toEqual([22, 22]);
    expect(counts("esp32-c3-devkitm-1")).toEqual([15, 15]);
    expect(counts("esp32-c6-devkitc-1")).toEqual([16, 16]);
    expect(counts("raspberry-pi-pico")).toEqual([20, 20]);
  });
  it("every GPIO pin on every board exists on its chip, and no GPIO is listed twice on a verified board", () => {
    for (const b of BOARDS) {
      const gp = allPins(b).filter((p) => p.kind === "gpio");
      for (const p of gp) expect(CHIPS[b.mcu].pins(p.gpio!).exists, `${b.key} GPIO${p.gpio}`).toBe(true);
      if (b.verified) expect(new Set(gp.map((p) => p.gpio)).size, b.key).toBe(gp.length);
    }
  });
  it("only boards read from a manufacturer pin table are marked verified", () => {
    expect(BOARDS.filter((b) => b.verified).map((b) => b.key).sort()).toEqual(["esp32-c3-devkitm-1", "esp32-c6-devkitc-1", "esp32-devkitc-v4", "esp32-devkitc-v4-wrover", "esp32-s3-devkitc-1", "esp32-s3-devkitc-1-octal"]);
    for (const b of BOARDS) expect(b.sources.length).toBeGreaterThan(0);
  });
  it("pin ids are unique within a board", () => {
    for (const b of BOARDS) { const ids = allPins(b).map((p) => p.id); expect(new Set(ids).size, b.key).toBe(ids.length); }
  });
  it("a custom board is parsed and refuses a GPIO the chip does not have", () => {
    const ok = buildCustomBoard({ name: "Mine", mcu: "esp32", pins: "3V3\nGND\nIO4=4\nIO5=5" });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(boardGpios(ok.board)).toEqual([4, 5]);
    expect(buildCustomBoard({ name: "x", mcu: "esp32", pins: "3V3\nGND\nIO20=20" }).ok).toBe(false);
    expect(buildCustomBoard({ name: "x", mcu: "esp32", pins: "3V3\nFOO" }).ok).toBe(false);
    if (ok.ok) expect(resolveBoard("custom", { name: ok.board.name, mcu: ok.board.mcu, headers: ok.board.headers })?.headers.length).toBe(2);
  });
});

describe("chip facts from the manufacturer documents", () => {
  it("ESP32: GPIO34-39 are input only with no pulls, 6-11 are flash, strapping pins are flagged", () => {
    const b = board("esp32-devkitc-v4");
    for (const g of [34, 35, 36, 39]) { const i = pinInfo(b, g); expect(i.canIn && !i.canOut && !i.pullUp, `GPIO${g}`).toBe(true); }
    for (const g of [9, 10, 11, 6, 7, 8]) expect(pinInfo(b, g).reserved).toBeTruthy();
    for (const g of [0, 2, 5, 12, 15]) expect(pinInfo(b, g).restricted.some((r) => r.code === "strapping"), `GPIO${g}`).toBe(true);
    expect(pinInfo(b, 32).adc).toMatchObject({ unit: 1, ch: 4, wifiConflict: false });
    expect(pinInfo(b, 25).adc).toMatchObject({ unit: 2, ch: 8, wifiConflict: true });
    expect(pinInfo(b, 25).dac).toBe(true);
    expect(pinInfo(b, 32).touch).toBe(9);
  });
  it("WROVER reserves GPIO16 and 17; WROOM only warns", () => {
    expect(pinInfo(board("esp32-devkitc-v4-wrover"), 16).reserved).toBeTruthy();
    expect(pinInfo(board("esp32-devkitc-v4"), 16).reserved).toBeUndefined();
  });
  it("S3: octal variants reserve GPIO35-37, quad variants do not", () => {
    expect(pinInfo(board("esp32-s3-devkitc-1-octal"), 36).reserved).toBeTruthy();
    expect(pinInfo(board("esp32-s3-devkitc-1"), 36).reserved).toBeUndefined();
    expect(pinInfo(board("esp32-s3-devkitc-1"), 36).restricted.some((r) => r.code === "octal_memory")).toBe(false);
    expect(pinInfo(board("esp32-s3-devkitc-1"), 19).restricted.some((r) => r.code === "usb")).toBe(true);
  });
  it("ESP8266: GPIO6-11 are flash, GPIO16 has no interrupt and no pull-up", () => {
    const b = board("esp8266-nodemcu");
    expect(pinInfo(b, 9).reserved).toBeTruthy();
    const i16 = pinInfo(b, 16);
    expect(i16.noInterrupt).toBe(true);
    expect(i16.pullUp).toBe(false);
    expect(i16.pullDown).toBe(true);
  });
  it("AVR: PWM only on 3 5 6 9 10 11, interrupts only on 2 and 3, A6/A7 have no digital use", () => {
    const b = board("arduino-nano");
    const pwm = [...Array(14).keys()].filter((g) => pinInfo(b, g).pwm);
    expect(pwm).toEqual([3, 5, 6, 9, 10, 11]);
    expect(supports(CHIPS.avr, pinInfo(b, 4), "interrupt_input").ok).toBe(false);
    expect(supports(CHIPS.avr, pinInfo(b, 2), "interrupt_input").ok).toBe(true);
    expect(supports(CHIPS.avr, pinInfo(b, 20), "digital_input").ok).toBe(false);
    expect(supports(CHIPS.avr, pinInfo(b, 20), "analog_input").ok).toBe(true);
    expect(supports(CHIPS.avr, pinInfo(b, 5), "i2c_sda").ok).toBe(false);
    expect(supports(CHIPS.avr, pinInfo(b, 18), "i2c_sda").ok).toBe(true);
  });
});

describe("validation", () => {
  const b = board("esp32-devkitc-v4");
  it("refuses an output on an input-only pin and a function the pin does not have", () => {
    const m = validate(b, [A({ id: "a", gpio: 34, fn: "digital_output" }), A({ id: "b", gpio: 4, fn: "analog_output" })]);
    expect(codes(m, "a", "error")).toContain("input_only_output");
    expect(codes(m, "b", "error")).toContain("unsupported_function");
  });
  it("refuses flash pins and duplicate pins, but lets two parts share one I2C bus", () => {
    const m = validate(b, [A({ id: "f", gpio: 9, fn: "digital_input" }), A({ id: "x", gpio: 4, fn: "digital_input" }), A({ id: "y", gpio: 4, fn: "digital_output" }),
      A({ id: "s1", gpio: 21, fn: "i2c_sda", bus: "main" }), A({ id: "s2", gpio: 21, fn: "i2c_sda", bus: "main" }), A({ id: "s3", gpio: 22, fn: "i2c_sda" }), A({ id: "s4", gpio: 22, fn: "digital_input" })]);
    expect(codes(m, "f", "error")).toContain("reserved");
    expect(codes(m, "x", "error")).toContain("duplicate_gpio");
    expect(codes(m, "y", "error")).toContain("duplicate_gpio");
    expect(codes(m, "s1", "error")).not.toContain("duplicate_gpio");
    expect(codes(m, "s4", "error")).toContain("duplicate_gpio");
  });
  it("warns about strapping pins and ADC2 with Wi-Fi, and an acknowledged warning keeps its reason", () => {
    const m = validate(b, [A({ id: "s", gpio: 12, fn: "digital_input", acknowledged: { strapping: "Button is open at boot" } }), A({ id: "a", gpio: 25, fn: "analog_input" })]);
    expect(m.get("s")!.find((i) => i.code === "strapping")?.acknowledged).toBe("Button is open at boot");
    expect(codes(m, "a", "warning")).toContain("adc2_wifi");
    expect(codes(m, "a", "error")).toEqual([]);
  });
  it("a 5 V signal on a 3.3 V board is blocked; an unknown voltage only warns", () => {
    const m = validate(b, [A({ id: "v", gpio: 4, fn: "digital_input", logicVoltage: 5 }), A({ id: "u", gpio: 5, fn: "digital_input", logicVoltage: null, componentName: "Sensor" })]);
    expect(codes(m, "v", "error")).toContain("voltage");
    expect(codes(m, "u", "warning")).toContain("unknown_electrical");
  });
  it("motor signals need a defined boot state and always carry the driver warning", () => {
    const m = validate(b, [A({ id: "m", gpio: 18, fn: "motor_dir" }), A({ id: "n", gpio: 19, fn: "motor_dir", bootState: "low" })]);
    expect(codes(m, "m", "error")).toContain("boot_state_required");
    expect(codes(m, "n", "error")).not.toContain("boot_state_required");
    expect(codes(m, "n", "warning")).toContain("motor_driver");
  });
  it("a connection without a pin yet is not checked and counts as planned", () => {
    const list = [A({ id: "p", gpio: null, status: "not_assigned" }), A({ id: "q", gpio: 4, fn: "digital_input", status: "passed" })];
    const m = validate(b, list);
    expect(m.get("p")).toEqual([]);
    const s = summarize(b, list, m);
    expect(s).toMatchObject({ assigned: 1, planned: 1, tested: 1, conflicts: 0 });
  });
  it("pin colours keep capability separate from assignment", () => {
    const list = [A({ id: "q", gpio: 34, fn: "digital_input", status: "passed" })];
    const st = pinState(b, 34, list, validate(b, list));
    expect(st).toMatchObject({ state: "assigned", inputOnly: true, tested: true });
    expect(pinState(b, 9, list, validate(b, list)).state).toBe("reserved");
    expect(pinState(b, 4, list, validate(b, list)).state).toBe("available");
  });
  it("changing electrical details invalidates earlier tests, notes do not", () => {
    expect(invalidatesTests({ gpio: 4, notes: "a" }, { gpio: 5, notes: "a" })).toBe(true);
    expect(invalidatesTests({ gpio: 4, pull: "up" }, { gpio: 4, pull: "up" })).toBe(false);
    expect(invalidatesTests({ gpio: 4, wire_color: "red" }, { gpio: 4, wire_color: "blue" })).toBe(false);
  });
});
