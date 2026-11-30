import { CHIPS, SOURCES, type ChipRules, type Mcu, type PinInfo, type Source } from "./chips";

export type PinKind = "gpio" | "power" | "ground" | "reset" | "nc";
export type HeaderPin = { id: string; label: string; kind: PinKind; gpio?: number };
export type Side = "left" | "right" | "top" | "bottom";
export type Header = { id: string; name: string; side: Side; pins: HeaderPin[] };
export type Restriction = { code: string; text: string };

export type BoardDef = {
  key: string;
  name: string;
  maker: string;
  mcu: Mcu;
  headers: Header[];
  usb: Side | "none";
  verified: boolean;          // pin names and order were read from the manufacturer's own document
  verifyNote: string;         // what is and is not confirmed about this layout
  sources: Source[];
  onboard: { gpio: number; text: string }[];
  reserved?: Record<number, string>;
  warn?: Record<number, Restriction[]>;
  clear?: string[];           // chip restriction codes that do not apply to this variant
  custom?: boolean;
};

// "3V3 EN VP:36 GND" -> pins. A token is a label, optionally followed by :gpio. Labels decide power / ground / reset / nc.
export function parseHeader(id: string, name: string, side: Side, spec: string, number?: (i: number) => string): Header {
  const pins = spec.trim().split(/\s+/).map((tok, i): HeaderPin => {
    const [label, g] = tok.split(":");
    const pid = number ? number(i) : `${id}-${i + 1}`;
    if (g !== undefined) return { id: pid, label, kind: "gpio", gpio: Number(g) };
    if (/^(G|GND|AGND)$/i.test(label)) return { id: pid, label, kind: "ground" };
    if (/^(EN|RST|RESET|RUN|3V3_EN)$/i.test(label)) return { id: pid, label, kind: "reset" };
    if (/^(NC|RSV)$/i.test(label)) return { id: pid, label, kind: "nc" };
    return { id: pid, label, kind: "power" };
  });
  return { id, name, side, pins };
}

const T = "Schematic only, not to scale. Pin names and their order come from the manufacturer's pin table; the document does not say which header is on which side of the board, so check the printed labels on your board.";
const DEVKITC = {
  j2: "3V3 EN VP:36 VN:39 IO34:34 IO35:35 IO32:32 IO33:33 IO25:25 IO26:26 IO27:27 IO14:14 IO12:12 GND IO13:13 D2:9 D3:10 CMD:11 5V",
  j3: "GND IO23:23 IO22:22 TX:1 RX:3 IO21:21 GND IO19:19 IO18:18 IO5:5 IO17:17 IO16:16 IO4:4 IO0:0 IO2:2 IO15:15 D1:8 D0:7 CLK:6",
};
const S3 = {
  j1: "3V3 3V3 RST GPIO4:4 GPIO5:5 GPIO6:6 GPIO7:7 GPIO15:15 GPIO16:16 GPIO17:17 GPIO18:18 GPIO8:8 GPIO3:3 GPIO46:46 GPIO9:9 GPIO10:10 GPIO11:11 GPIO12:12 GPIO13:13 GPIO14:14 5V G",
  j3: "G TX:43 RX:44 GPIO1:1 GPIO2:2 GPIO42:42 GPIO41:41 GPIO40:40 GPIO39:39 GPIO38:38 GPIO37:37 GPIO36:36 GPIO35:35 GPIO0:0 GPIO45:45 GPIO48:48 GPIO47:47 GPIO21:21 GPIO20:20 GPIO19:19 G G",
};
const S3_WARN: Record<number, Restriction[]> = {
  38: [{ code: "onboard", text: "Drives the addressable RGB LED on v1.1 boards (GPIO48 on v1.0)." }],
  48: [{ code: "onboard", text: "Drives the addressable RGB LED on v1.0 boards. Free on v1.1." }],
};
const OCTAL = "Used internally by the octal flash or PSRAM on this variant. Not available.";

export const BOARDS: BoardDef[] = [
  {
    key: "esp32-devkitc-v4", name: "ESP32-DevKitC V4 (WROOM-32 / SOLO-1)", maker: "Espressif", mcu: "esp32", usb: "bottom", verified: true,
    verifyNote: T,
    headers: [parseHeader("J2", "J2", "left", DEVKITC.j2), parseHeader("J3", "J3", "right", DEVKITC.j3)],
    sources: [SOURCES.devkitc], onboard: [{ gpio: 0, text: "BOOT button." }],
  },
  {
    key: "esp32-devkitc-v4-wrover", name: "ESP32-DevKitC V4 (WROVER, PSRAM)", maker: "Espressif", mcu: "esp32", usb: "bottom", verified: true,
    verifyNote: T + " GPIO16 and GPIO17 are used by PSRAM on WROVER modules (stated by Espressif).",
    headers: [parseHeader("J2", "J2", "left", DEVKITC.j2), parseHeader("J3", "J3", "right", DEVKITC.j3)],
    sources: [SOURCES.devkitc], onboard: [{ gpio: 0, text: "BOOT button." }],
    reserved: { 16: "Used by PSRAM on WROVER modules.", 17: "Used by PSRAM on WROVER modules." },
  },
  {
    key: "esp32-devkit-38", name: "ESP32 DevKit 38-pin (generic)", maker: "Various", mcu: "esp32", usb: "bottom", verified: false,
    verifyNote: "Not verified. There is no single manufacturer document for generic 38-pin boards and their pin order varies. This drawing reuses Espressif's DevKitC V4 order. Compare every label with the silkscreen on your board before wiring.",
    headers: [parseHeader("L", "Left", "left", DEVKITC.j2), parseHeader("R", "Right", "right", DEVKITC.j3)],
    sources: [SOURCES.devkitc], onboard: [{ gpio: 0, text: "BOOT button (usual)." }],
  },
  {
    key: "esp32-devkit-30", name: "ESP32 DevKit 30-pin (generic)", maker: "Various", mcu: "esp32", usb: "bottom", verified: false,
    verifyNote: "Not verified. There is no manufacturer document for generic 30-pin boards and their pin order varies. This is the widely seen layout; compare every label with the silkscreen on your board before wiring.",
    headers: [
      parseHeader("L", "Left", "left", "EN VP:36 VN:39 D34:34 D35:35 D32:32 D33:33 D25:25 D26:26 D27:27 D14:14 D12:12 D13:13 GND VIN"),
      parseHeader("R", "Right", "right", "D23:23 D22:22 TX0:1 RX0:3 D21:21 D19:19 D18:18 D5:5 TX2:17 RX2:16 D4:4 D2:2 D15:15 GND 3V3"),
    ],
    sources: [SOURCES.esp32Datasheet], onboard: [{ gpio: 2, text: "Blue LED on many boards (not confirmed)." }, { gpio: 0, text: "BOOT button (usual)." }],
  },
  {
    key: "esp32-s3-devkitc-1", name: "ESP32-S3-DevKitC-1 v1.1 (N8 / N8R2, quad memory)", maker: "Espressif", mcu: "esp32s3", usb: "bottom", verified: true,
    verifyNote: T, headers: [parseHeader("J1", "J1", "left", S3.j1), parseHeader("J3", "J3", "right", S3.j3)],
    sources: [SOURCES.s3Kit, SOURCES.s3Hw], onboard: [{ gpio: 38, text: "Addressable RGB LED (v1.1)." }, { gpio: 0, text: "BOOT button." }], warn: S3_WARN, clear: ["octal_memory"],
  },
  {
    key: "esp32-s3-devkitc-1-octal", name: "ESP32-S3-DevKitC-1 v1.1 (N8R8 / N16R8V / N32R8V, octal memory)", maker: "Espressif", mcu: "esp32s3", usb: "bottom", verified: true,
    verifyNote: T + " GPIO35, GPIO36 and GPIO37 are used internally on octal-memory variants (stated by Espressif).",
    headers: [parseHeader("J1", "J1", "left", S3.j1), parseHeader("J3", "J3", "right", S3.j3)],
    sources: [SOURCES.s3Kit, SOURCES.s3Hw], onboard: [{ gpio: 38, text: "Addressable RGB LED (v1.1)." }, { gpio: 0, text: "BOOT button." }], warn: S3_WARN, clear: ["octal_memory"],
    reserved: { 35: OCTAL, 36: OCTAL, 37: OCTAL },
  },
  {
    key: "esp32-c3-devkitm-1", name: "ESP32-C3-DevKitM-1", maker: "Espressif", mcu: "esp32c3", usb: "bottom", verified: true, verifyNote: T,
    headers: [
      parseHeader("J1", "J1", "left", "GND 3V3 3V3 IO2:2 IO3:3 GND RST GND IO0:0 IO1:1 IO10:10 GND 5V 5V GND"),
      parseHeader("J3", "J3", "right", "GND TX:21 RX:20 GND IO9:9 IO8:8 GND IO7:7 IO6:6 IO5:5 IO4:4 GND IO18:18 IO19:19 GND"),
    ],
    sources: [SOURCES.c3Kit, SOURCES.c3Hw], onboard: [{ gpio: 8, text: "Addressable RGB LED." }],
  },
  {
    key: "esp32-c6-devkitc-1", name: "ESP32-C6-DevKitC-1 v1.2", maker: "Espressif", mcu: "esp32c6", usb: "bottom", verified: true, verifyNote: T,
    headers: [
      parseHeader("J1", "J1", "left", "3V3 RST IO4:4 IO5:5 IO6:6 IO7:7 IO0:0 IO1:1 IO8:8 IO10:10 IO11:11 IO2:2 IO3:3 5V G NC"),
      parseHeader("J3", "J3", "right", "G TX:16 RX:17 IO15:15 IO23:23 IO22:22 IO21:21 IO20:20 IO19:19 IO18:18 IO9:9 G IO13:13 IO12:12 G NC"),
    ],
    sources: [SOURCES.c6Kit, SOURCES.c6Hw], onboard: [{ gpio: 8, text: "Addressable RGB LED." }],
  },
  {
    key: "esp8266-nodemcu", name: "ESP8266 NodeMCU-style (30-pin, generic)", maker: "Various", mcu: "esp8266", usb: "bottom", verified: false,
    verifyNote: "Not verified. Board pin labels (D0 to D8) are not in the Espressif or ESP8266 Arduino core pages checked. The usual NodeMCU layout is drawn; compare every label with the silkscreen on your board.",
    headers: [
      parseHeader("L", "Left", "left", "A0:17 RSV RSV SD3:10 SD2:9 SD1:8 CMD:11 SD0:7 CLK:6 GND 3V3 EN RST GND VIN"),
      parseHeader("R", "Right", "right", "D0:16 D1:5 D2:4 D3:0 D4:2 3V3 GND D5:14 D6:12 D7:13 D8:15 RX:3 TX:1 GND 3V3"),
    ],
    sources: [SOURCES.esp8266, SOURCES.esp8266Boards], onboard: [{ gpio: 2, text: "Blue LED on many boards (not confirmed)." }],
  },
  {
    key: "arduino-uno-r3", name: "Arduino Uno Rev3", maker: "Arduino", mcu: "avr", usb: "left", verified: false,
    verifyNote: "Pin labels, PWM pins and the 20 mA limit come from Arduino's pinout. The physical order of the headers is the standard Uno layout and was not confirmed from the PDF text, so compare with your board. SPI, I2C and interrupt roles are read from labels in the pinout.",
    headers: [
      parseHeader("DA", "Digital (SCL to D8)", "top", "SCL:19 SDA:18 AREF GND D13:13 D12:12 D11:11 D10:10 D9:9 D8:8"),
      parseHeader("DB", "Digital (D7 to D0)", "top", "D7:7 D6:6 D5:5 D4:4 D3:3 D2:2 D1:1 D0:0"),
      parseHeader("PW", "Power", "bottom", "NC IOREF RESET 3V3 5V GND GND VIN"),
      parseHeader("AN", "Analog", "bottom", "A0:14 A1:15 A2:16 A3:17 A4:18 A5:19"),
    ],
    sources: [SOURCES.uno], onboard: [{ gpio: 13, text: "Onboard LED (LED_BUILTIN)." }],
  },
  {
    key: "arduino-nano", name: "Arduino Nano (ATmega328)", maker: "Arduino", mcu: "avr", usb: "top", verified: false,
    verifyNote: "Pin labels, PWM pins and the 20 mA limit come from Arduino's pinout. The order along each header follows the text of the pinout, which does not preserve physical positions. Compare with your board.",
    headers: [
      parseHeader("A", "Left", "left", "D13:13 3V3 AREF A0:14 A1:15 A2:16 A3:17 A4:18 A5:19 A6:20 A7:21 5V RESET GND VIN"),
      parseHeader("B", "Right", "right", "D12:12 D11:11 D10:10 D9:9 D8:8 D7:7 D6:6 D5:5 D4:4 D3:3 D2:2 GND RESET D0:0 D1:1"),
    ],
    sources: [SOURCES.nano], onboard: [{ gpio: 13, text: "Onboard LED (LED_BUILTIN)." }],
  },
  {
    key: "raspberry-pi-pico", name: "Raspberry Pi Pico (RP2040)", maker: "Raspberry Pi", mcu: "rp2040", usb: "top", verified: false,
    verifyNote: "The GPIO list, power pins and ADC pins are from the Pico datasheet text. The datasheet's 40-pin diagram is an image and could not be read, so the pin order is the standard Pico layout and was not confirmed. Compare with your board.",
    headers: [
      parseHeader("L", "Left (pins 1 to 20)", "left", "GP0:0 GP1:1 GND GP2:2 GP3:3 GP4:4 GP5:5 GND GP6:6 GP7:7 GP8:8 GP9:9 GND GP10:10 GP11:11 GP12:12 GP13:13 GND GP14:14 GP15:15", (i) => `${i + 1}`),
      parseHeader("R", "Right (pins 40 to 21)", "right", "VBUS VSYS GND 3V3_EN 3V3 ADC_VREF GP28:28 AGND GP27:27 GP26:26 RUN GP22:22 GND GP21:21 GP20:20 GP19:19 GP18:18 GND GP17:17 GP16:16", (i) => `${40 - i}`),
    ],
    sources: [SOURCES.pico], onboard: [{ gpio: 25, text: "User LED on a Pico (not on the header)." }],
  },
];

export const BOARD_BY_KEY = new Map(BOARDS.map((b) => [b.key, b]));

// A board you describe yourself: one line per header pin, "label" or "label=gpio". Always shown as unverified.
export function buildCustomBoard(input: { name: string; mcu: string; pins: string }): { ok: true; board: BoardDef } | { ok: false; error: string } {
  const chip = CHIPS[input.mcu as Mcu];
  if (!chip) return { ok: false, error: "Choose the chip family." };
  const lines = input.pins.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return { ok: false, error: "List at least two header pins, one per line." };
  if (lines.length > 120) return { ok: false, error: "That is more than 120 pins." };
  const toks: string[] = [];
  const seen = new Set<number>();
  for (const l of lines) {
    const m = /^([^=:\s]{1,20})\s*(?:[=:]\s*(\d{1,3}))?$/.exec(l);
    if (!m) return { ok: false, error: `Could not read "${l}". Use "label" or "label=gpio", for example IO4=4.` };
    if (m[2] !== undefined) {
      const g = Number(m[2]);
      if (!chip.pins(g).exists) return { ok: false, error: `GPIO${g} does not exist on the ${chip.label}.` };
      if (seen.has(g)) return { ok: false, error: `GPIO${g} is listed twice.` };
      seen.add(g);
      toks.push(`${m[1]}:${g}`);
    } else if (/^(G|GND|AGND|EN|RST|RESET|RUN|3V3_EN|NC|RSV|3V3|5V|VIN|VSYS|VBUS|IOREF|ADC_VREF|AREF)$/i.test(m[1])) toks.push(m[1]);
    else return { ok: false, error: `"${m[1]}" needs a GPIO number, for example ${m[1]}=4. Power and ground pins are GND, 3V3, 5V, VIN, EN and similar.` };
  }
  const half = Math.ceil(toks.length / 2);
  const board: BoardDef = {
    key: "custom", name: input.name, maker: "You", mcu: chip.mcu, usb: "none", verified: false, custom: true,
    verifyNote: "Custom board: everything here is what you typed. Pin capabilities come from the chip family, not from your board's documentation.",
    headers: [parseHeader("L", "Left", "left", toks.slice(0, half).join(" ")), parseHeader("R", "Right", "right", toks.slice(half).join(" "))],
    sources: chip.sources, onboard: [],
  };
  return { ok: true, board };
}

// A saved board: a library board, or the custom definition stored with the project's board.
export function resolveBoard(key: string, custom: unknown): BoardDef | null {
  if (key === "custom") {
    const c = custom as { name?: string; mcu?: string; headers?: { id: string; name: string; side: Side; pins: HeaderPin[] }[] } | null;
    if (!c || !CHIPS[c.mcu as Mcu] || !Array.isArray(c.headers)) return null;
    return { key: "custom", name: c.name ?? "Custom board", maker: "You", mcu: c.mcu as Mcu, usb: "none", verified: false, custom: true, headers: c.headers, verifyNote: "Custom board: everything here is what you typed.", sources: CHIPS[c.mcu as Mcu].sources, onboard: [] };
  }
  return BOARD_BY_KEY.get(key) ?? null;
}

export const chipOf = (b: BoardDef): ChipRules => CHIPS[b.mcu];

// Everything a board header exposes, with board-specific changes applied to the chip's facts.
export function pinInfo(b: BoardDef, gpio: number): PinInfo {
  const p = { ...CHIPS[b.mcu].pins(gpio) };
  p.restricted = p.restricted.filter((r) => !b.clear?.includes(r.code));
  if (b.reserved?.[gpio]) p.reserved = b.reserved[gpio];
  const extra = b.warn?.[gpio] ?? [];
  const onboard = b.onboard.find((o) => o.gpio === gpio);
  p.restricted = [...p.restricted, ...extra.filter((e) => !p.restricted.some((r) => r.code === e.code && r.text === e.text))];
  if (onboard && !extra.some((e) => e.code === "onboard") && !p.restricted.some((r) => r.code === "onboard")) p.restricted.push({ code: "onboard", text: `Shared with an onboard part: ${onboard.text}` });
  return p;
}

export const boardGpios = (b: BoardDef) => [...new Set(b.headers.flatMap((h) => h.pins).filter((p) => p.kind === "gpio" && p.gpio !== undefined).map((p) => p.gpio as number))];
export const allPins = (b: BoardDef) => b.headers.flatMap((h) => h.pins.map((p) => ({ ...p, header: h })));
export const pinLabelFor = (b: BoardDef, gpio: number) => allPins(b).find((p) => p.gpio === gpio)?.label ?? `GPIO${gpio}`;
