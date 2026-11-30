import { FN_INFO, type Fn } from "./functions";

// Chip-level pin facts. Every entry below was read from the manufacturer documents listed in SOURCES on 2026-11-30.
// Anything that could not be confirmed from those pages is listed in `unverified` and shown to the user as such.

export type Mcu = "esp32" | "esp32s3" | "esp32c3" | "esp32c6" | "esp8266" | "avr" | "rp2040";

export type Source = { url: string; note: string; checked: string };
export const CHECKED = "2026-11-30";

export type PinInfo = {
  gpio: number;
  exists: boolean;
  canIn: boolean;
  canOut: boolean;
  pullUp: boolean;
  pullDown: boolean;
  reserved?: string;          // never usable: connected to flash or memory
  restricted: { code: string; text: string }[];
  adc?: { unit: number; ch: number; wifiConflict: boolean };
  dac?: boolean;
  touch?: number;
  pwm: boolean;
  noInterrupt?: boolean;
  noInterruptWhy?: string;
  muxUnverified?: boolean;
};

export type ChipRules = {
  mcu: Mcu;
  label: string;
  logicV: number;
  sources: Source[];
  unverified: string[];
  pins(gpio: number): PinInfo;
  all: number[];              // every GPIO number the chip defines
  defaults?: Partial<Record<Fn, number>>;
  fixed?: Partial<Record<Fn, number[]>>;   // functions that only work on certain pins
};

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const inSet = (n: number, ...s: (number | [number, number])[]) => s.some((x) => (Array.isArray(x) ? n >= x[0] && n <= x[1] : n === x));
const base = (gpio: number, exists: boolean): PinInfo => ({ gpio, exists, canIn: exists, canOut: exists, pullUp: exists, pullDown: exists, restricted: [], pwm: exists });

/* ------------------------------------------------------------------ ESP32 */
const ESP32_STRAP: Record<number, string> = {
  0: "Strapping pin. Pulled up by default; held low at reset it selects download boot.",
  2: "Strapping pin. Pulled down by default; download boot needs GPIO0 and GPIO2 both low.",
  5: "Strapping pin. Pulled up by default; sets SDIO slave timing at reset.",
  12: "Strapping pin (MTDI). Pulled down by default; a high level at reset selects a 1.8 V flash supply, which can stop some modules booting.",
  15: "Strapping pin (MTDO). Pulled up by default; low at reset silences boot messages on UART0.",
};
const ESP32_ADC1: Record<number, number> = { 36: 0, 37: 1, 38: 2, 39: 3, 32: 4, 33: 5, 34: 6, 35: 7 };
const ESP32_ADC2: Record<number, number> = { 4: 0, 0: 1, 2: 2, 15: 3, 13: 4, 12: 5, 14: 6, 27: 7, 25: 8, 26: 9 };
const ESP32_TOUCH: Record<number, number> = { 4: 0, 0: 1, 2: 2, 15: 3, 13: 4, 12: 5, 14: 6, 27: 7, 33: 8, 32: 9 };
const ESP32_ALL = [...range(0, 19), 21, 22, 23, 25, 26, 27, ...range(32, 39)];

function esp32(gpio: number): PinInfo {
  const p = base(gpio, ESP32_ALL.includes(gpio));
  if (!p.exists) return p;
  if (inSet(gpio, [34, 39])) { p.canOut = false; p.pullUp = false; p.pullDown = false; p.pwm = false; }
  if (inSet(gpio, [6, 11])) p.reserved = "Connected to the module's SPI flash. Not usable.";
  if (inSet(gpio, 16, 17)) p.restricted.push({ code: "psram", text: "Used by PSRAM or flash on WROVER and some other modules. Only free on WROOM and SOLO-1 modules." });
  if (ESP32_STRAP[gpio]) p.restricted.push({ code: "strapping", text: ESP32_STRAP[gpio] });
  if (gpio === 1 || gpio === 3) p.restricted.push({ code: "usb_serial", text: "UART0 TX/RX. Used for flashing and the serial log." });
  if (ESP32_ADC1[gpio] !== undefined) p.adc = { unit: 1, ch: ESP32_ADC1[gpio], wifiConflict: false };
  if (ESP32_ADC2[gpio] !== undefined) p.adc = { unit: 2, ch: ESP32_ADC2[gpio], wifiConflict: true };
  if (ESP32_TOUCH[gpio] !== undefined) p.touch = ESP32_TOUCH[gpio];
  if (gpio === 25 || gpio === 26) p.dac = true;
  return p;
}

/* ------------------------------------------------------------------ ESP32-S3 */
const S3_ALL = [...range(0, 21), ...range(26, 48)];
function esp32s3(gpio: number): PinInfo {
  const p = base(gpio, S3_ALL.includes(gpio));
  if (!p.exists) return p;
  if (inSet(gpio, [26, 32])) p.reserved = "Usually used for SPI flash and PSRAM. Not recommended for other uses.";
  if (inSet(gpio, [33, 37])) p.restricted.push({ code: "octal_memory", text: "Used by octal flash or PSRAM (R8 variants). Check your module." });
  if (gpio === 0) p.restricted.push({ code: "strapping", text: "Strapping pin. Pulled up by default; low at reset with GPIO46 low selects download boot." });
  if (gpio === 3) p.restricted.push({ code: "strapping", text: "Strapping pin. Its function is not detailed in the pages checked." });
  if (gpio === 45) p.restricted.push({ code: "strapping", text: "Strapping pin. Sets the VDD_SPI voltage at reset: low gives 3.3 V, high gives 1.8 V." });
  if (gpio === 46) p.restricted.push({ code: "strapping", text: "Strapping pin. Pulled down by default; takes part in boot mode selection with GPIO0." });
  if (gpio === 19 || gpio === 20) p.restricted.push({ code: "usb", text: `Native USB ${gpio === 19 ? "D-" : "D+"}. Used by USB-Serial-JTAG by default; repurposing it disables USB JTAG.` });
  if (gpio === 43 || gpio === 44) p.restricted.push({ code: "usb_serial", text: "UART0 TX/RX through the USB-to-UART bridge on the dev kit." });
  if (inSet(gpio, [1, 10])) p.adc = { unit: 1, ch: gpio - 1, wifiConflict: false };
  if (inSet(gpio, [11, 20])) p.adc = { unit: 2, ch: gpio - 11, wifiConflict: false };
  if (inSet(gpio, [1, 14])) p.touch = gpio;
  return p;
}

/* ------------------------------------------------------------------ ESP32-C3 */
function esp32c3(gpio: number): PinInfo {
  const p = base(gpio, gpio >= 0 && gpio <= 21);
  if (!p.exists) return p;
  if (inSet(gpio, [12, 17])) p.reserved = "Usually used for SPI flash. Not recommended for other uses.";
  if (gpio === 2) p.restricted.push({ code: "strapping", text: "Strapping pin. A pull-up is recommended; it does not decide the boot mode." });
  if (gpio === 8) p.restricted.push({ code: "strapping", text: "Strapping pin. Takes part in selecting download boot." });
  if (gpio === 9) p.restricted.push({ code: "strapping", text: "Strapping pin. Pulled up by default; low at reset selects download boot." });
  if (gpio === 18 || gpio === 19) p.restricted.push({ code: "usb", text: `Native USB ${gpio === 18 ? "D-" : "D+"}. Used by USB-Serial-JTAG by default; repurposing it disables USB JTAG.` });
  if (inSet(gpio, [0, 4])) p.adc = { unit: 1, ch: gpio, wifiConflict: false };
  if (gpio === 5) p.adc = { unit: 2, ch: 0, wifiConflict: false };
  return p;
}

/* ------------------------------------------------------------------ ESP32-C6 */
function esp32c6(gpio: number): PinInfo {
  const p = base(gpio, gpio >= 0 && gpio <= 30);
  if (!p.exists) return p;
  if (inSet(gpio, [24, 30])) p.reserved = "Usually used for SPI flash. Not recommended for other uses.";
  if (inSet(gpio, 4, 5, 8, 9, 15)) p.restricted.push({ code: "strapping", text: gpio === 9 ? "Strapping pin. Pulled up by default; low at reset selects download boot." : gpio === 8 ? "Strapping pin. Takes part in boot mode selection with GPIO9." : "Strapping pin. Read the ESP32-C6 datasheet before using it for an output." });
  if (gpio === 12 || gpio === 13) p.restricted.push({ code: "usb", text: `Native USB ${gpio === 12 ? "D-" : "D+"}. Used by USB-Serial-JTAG by default; repurposing it disables USB JTAG.` });
  if (inSet(gpio, [0, 6])) p.adc = { unit: 1, ch: gpio, wifiConflict: false };
  return p;
}

/* ------------------------------------------------------------------ ESP8266 */
const ESP8266_ALL = [0, 1, 2, 3, 4, 5, ...range(6, 11), ...range(12, 16), 17]; // 6-11 are the flash pins; 17 stands for the single analog input A0
function esp8266(gpio: number): PinInfo {
  const p = base(gpio, ESP8266_ALL.includes(gpio));
  if (!p.exists) return p;
  if (gpio === 17) { p.canOut = false; p.pullUp = false; p.pullDown = false; p.pwm = false; p.adc = { unit: 1, ch: 0, wifiConflict: false }; p.restricted.push({ code: "adc_range", text: "A0 reads 0 to 1.0 V on the bare chip. Many boards add a divider for 3.3 V; check yours." }); return p; }
  if (inSet(gpio, [6, 11])) { p.reserved = "Connected to the flash chip on most modules. Using it will likely crash the program."; p.pullUp = false; p.pullDown = false; return p; }
  p.pullUp = gpio <= 15; p.pullDown = gpio === 16;
  if (gpio === 16) { p.noInterrupt = true; p.noInterruptWhy = "GPIO16 does not support interrupts (stated by the ESP8266 Arduino core)."; }
  if (gpio === 0) p.restricted.push({ code: "strapping", text: "Strapping pin. Low at boot starts the serial bootloader; it must be high to run your sketch." });
  if (gpio === 2) p.restricted.push({ code: "strapping", text: "Strapping pin. Must be high at boot, and it is the debug TX output while booting." });
  if (gpio === 15) p.restricted.push({ code: "strapping", text: "Strapping pin. Must be low at boot; high at boot selects SDIO mode." });
  if (gpio === 1 || gpio === 3) p.restricted.push({ code: "usb_serial", text: "Serial TX/RX used for flashing and the log." });
  return p;
}

/* ------------------------------------------------------------------ AVR (Uno, Nano). 14-19 are A0-A5, 20-21 are A6-A7 (Nano) */
const AVR_ALL = range(0, 21);
function avr(gpio: number): PinInfo {
  const p = base(gpio, AVR_ALL.includes(gpio));
  if (!p.exists) return p;
  p.pwm = [3, 5, 6, 9, 10, 11].includes(gpio);
  p.pullDown = false;
  if (gpio >= 20) { p.canIn = false; p.canOut = false; p.pullUp = false; p.pwm = false; p.adc = { unit: 1, ch: gpio - 14, wifiConflict: false }; p.restricted.push({ code: "analog_only", text: "A6 and A7 are analog inputs only on the Nano. They have no digital function." }); return p; }
  if (gpio >= 14) p.adc = { unit: 1, ch: gpio - 14, wifiConflict: false };
  if (gpio === 0 || gpio === 1) p.restricted.push({ code: "usb_serial", text: "Serial RX/TX shared with the USB connection. Disconnect it while uploading." });
  if (gpio === 13) p.restricted.push({ code: "onboard", text: "Also drives the onboard LED." });
  if (gpio !== 2 && gpio !== 3) { p.noInterrupt = true; p.noInterruptWhy = "Only D2 and D3 have external interrupts on this chip."; }
  return p;
}

/* ------------------------------------------------------------------ RP2040 (Raspberry Pi Pico). 23, 24, 25 and 29 are internal */
const RP_ALL = [...range(0, 22), ...range(26, 28)];
function rp2040(gpio: number): PinInfo {
  const internal = [23, 24, 25, 29].includes(gpio);
  const p = base(gpio, RP_ALL.includes(gpio) || internal);
  if (!p.exists) return p;
  p.muxUnverified = true;
  if (internal) { p.reserved = gpio === 25 ? "Drives the onboard LED on a Pico. Not on the header." : "Used inside the board. Not on the header."; return p; }
  if (inSet(gpio, [26, 28])) { p.adc = { unit: 0, ch: gpio - 26, wifiConflict: false }; p.restricted.push({ code: "adc_voltage", text: "Must not exceed the board's 3.3 V supply by more than about 0.3 V." }); }
  return p;
}

export const SOURCES = {
  espIdfGpio: { url: "https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/peripherals/gpio.html", note: "ESP-IDF GPIO & RTC GPIO, ESP32", checked: CHECKED },
  esp32Datasheet: { url: "https://documentation.espressif.com/esp32_datasheet_en.pdf", note: "ESP32 datasheet v5.3: strapping pins, input-only pins, touch and DAC pins", checked: CHECKED },
  espFaq: { url: "https://docs.espressif.com/projects/esp-faq/en/latest/software-framework/peripherals/gpio.html", note: "ESP-FAQ GPIO", checked: CHECKED },
  s3Gpio: { url: "https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/gpio.html", note: "ESP-IDF GPIO, ESP32-S3", checked: CHECKED },
  s3Hw: { url: "https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32s3/schematic-checklist.html", note: "ESP32-S3 hardware design guidelines: strapping, USB, ADC, touch", checked: CHECKED },
  c3Gpio: { url: "https://docs.espressif.com/projects/esp-idf/en/latest/esp32c3/api-reference/peripherals/gpio.html", note: "ESP-IDF GPIO, ESP32-C3", checked: CHECKED },
  c3Hw: { url: "https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32c3/schematic-checklist.html", note: "ESP32-C3 hardware design guidelines", checked: CHECKED },
  c6Gpio: { url: "https://docs.espressif.com/projects/esp-idf/en/v5.5.2/esp32c6/api-reference/peripherals/gpio.html", note: "ESP-IDF GPIO, ESP32-C6 (v5.5.2)", checked: CHECKED },
  c6Hw: { url: "https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32c6/schematic-checklist.html", note: "ESP32-C6 hardware design guidelines", checked: CHECKED },
  devkitc: { url: "https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html", note: "ESP32-DevKitC V4 user guide: J2 and J3 pin tables", checked: CHECKED },
  s3Kit: { url: "https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide.html", note: "ESP32-S3-DevKitC-1 v1.1 user guide: J1 and J3 pin tables", checked: CHECKED },
  c3Kit: { url: "https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkitm-1/user_guide.html", note: "ESP32-C3-DevKitM-1 user guide: J1 and J3 pin tables", checked: CHECKED },
  c6Kit: { url: "https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c6/esp32-c6-devkitc-1/user_guide.html", note: "ESP32-C6-DevKitC-1 v1.2 user guide: J1 and J3 pin tables", checked: CHECKED },
  esp8266: { url: "https://arduino-esp8266.readthedocs.io/en/latest/reference.html", note: "ESP8266 Arduino core: digital IO, GPIO6-11 flash, GPIO16, A0 range", checked: CHECKED },
  esp8266Boards: { url: "https://arduino-esp8266.readthedocs.io/en/latest/boards.html", note: "ESP8266 Arduino core: boot pins and boot modes", checked: CHECKED },
  uno: { url: "https://docs.arduino.cc/resources/pinouts/A000066-full-pinout.pdf", note: "Arduino Uno Rev3 pinout (labels, PWM pins, 20 mA per I/O pin)", checked: CHECKED },
  nano: { url: "https://docs.arduino.cc/resources/pinouts/A000005-full-pinout.pdf", note: "Arduino Nano pinout (labels, PWM pins, 20 mA per I/O pin)", checked: CHECKED },
  pico: { url: "https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf", note: "Raspberry Pi Pico datasheet: header GPIOs, internal GPIOs, ADC pins, 3.3 V", checked: CHECKED },
} satisfies Record<string, Source>;

const NOT_STATED_CURRENT = "Maximum current per pin and whether a pin tolerates 5 V were not stated in the pages checked. Treat pins as 3.3 V only.";

export const CHIPS: Record<Mcu, ChipRules> = {
  esp32: { mcu: "esp32", label: "ESP32", logicV: 3.3, pins: esp32, all: ESP32_ALL, defaults: { uart_tx: 1, uart_rx: 3 }, sources: [SOURCES.espIdfGpio, SOURCES.esp32Datasheet, SOURCES.espFaq], unverified: [NOT_STATED_CURRENT, "ADC2 pins stop working while Wi-Fi is active (stated by Espressif)."] },
  esp32s3: { mcu: "esp32s3", label: "ESP32-S3", logicV: 3.3, pins: esp32s3, all: S3_ALL, defaults: { uart_tx: 43, uart_rx: 44 }, sources: [SOURCES.s3Gpio, SOURCES.s3Hw], unverified: [NOT_STATED_CURRENT, "Whether ADC2 is limited while Wi-Fi is active was not stated in the pages checked."] },
  esp32c3: { mcu: "esp32c3", label: "ESP32-C3", logicV: 3.3, pins: esp32c3, all: range(0, 21), defaults: { uart_tx: 21, uart_rx: 20 }, sources: [SOURCES.c3Gpio, SOURCES.c3Hw], unverified: [NOT_STATED_CURRENT, "ADC2 is not factory-calibrated and may not work on some chip revisions (stated by Espressif)."] },
  esp32c6: { mcu: "esp32c6", label: "ESP32-C6", logicV: 3.3, pins: esp32c6, all: range(0, 30), defaults: { uart_tx: 16, uart_rx: 17 }, sources: [SOURCES.c6Gpio, SOURCES.c6Hw], unverified: [NOT_STATED_CURRENT, "The ESP-IDF and hardware guide strapping lists differ slightly; both are shown as restricted."] },
  esp8266: { mcu: "esp8266", label: "ESP8266", logicV: 3.3, pins: esp8266, all: ESP8266_ALL, defaults: { uart_tx: 1, uart_rx: 3 }, sources: [SOURCES.esp8266, SOURCES.esp8266Boards], unverified: ["Whether GPIO16 supports I2C was not stated.", "5 V tolerance was not stated. Treat pins as 3.3 V only."] },
  avr: { mcu: "avr", fixed: { uart_rx: [0], uart_tx: [1], spi_cs: [10], spi_mosi: [11], spi_miso: [12], spi_sck: [13], i2c_sda: [18], i2c_scl: [19] }, label: "ATmega328P (Arduino Uno / Nano)", logicV: 5, pins: avr, all: AVR_ALL, defaults: { uart_tx: 1, uart_rx: 0, i2c_sda: 18, i2c_scl: 19 }, sources: [SOURCES.uno, SOURCES.nano], unverified: ["Operating voltage and ADC resolution were not stated in the pinouts checked; the boards are 5 V logic.", "Fixed pin roles for SPI, I2C and the two interrupt pins are read from labels in the pinout, not stated in words.", "20 mA is the stated maximum per I/O pin."] },
  rp2040: { mcu: "rp2040", label: "RP2040 (Raspberry Pi Pico)", logicV: 3.3, pins: rp2040, all: RP_ALL, sources: [SOURCES.pico], unverified: ["Which pins can carry I2C, SPI and UART was not in the text checked. Bus functions are allowed on any header GPIO with a warning: check the RP2040 pin table.", "Internal pull-up and pull-down support, and PWM on every pin, were not stated in the text checked.", "The Pico W's LED pin was not stated."] },
};

// Can this pin carry this function? Returns a reason when it cannot, and a note when it works but is not fully confirmed.
export function supports(chip: ChipRules, info: PinInfo, fn: Fn): { ok: boolean; why?: string; note?: string } {
  if (!info.exists) return { ok: false, why: "This GPIO does not exist on the chip." };
  if (fn === "custom") return { ok: true };
  const fixed = chip.fixed?.[fn];
  if (fixed && !fixed.includes(info.gpio)) return { ok: false, why: "On this chip that function only works on its fixed pin." };
  const bus = FN_INFO[fn].type === "bus";
  const note = bus && info.muxUnverified ? "mux" : undefined;
  switch (fn) {
    case "analog_input": return info.adc ? { ok: true } : { ok: false, why: "This pin has no analog input." };
    case "analog_output": return info.dac ? { ok: true } : { ok: false, why: "This pin has no DAC." };
    case "touch_input": return info.touch !== undefined ? { ok: true } : { ok: false, why: "This pin has no touch sensor." };
    case "pwm_output": case "motor_pwm": return info.canOut && info.pwm ? { ok: true } : { ok: false, why: info.canOut ? "This pin has no hardware PWM." : "This pin cannot be an output." };
    case "interrupt_input": return info.canIn && !info.noInterrupt ? { ok: true } : { ok: false, why: info.noInterruptWhy ?? "This pin cannot take interrupts." };
    case "i2c_sda": case "onewire": return info.canIn && info.canOut ? { ok: true, note } : { ok: false, why: "This pin needs to be both input and output." };
  }
  const dir = FN_INFO[fn].dir;
  if (dir === "input") return info.canIn ? { ok: true } : { ok: false, why: "This pin cannot be an input." };
  if (dir === "output") return info.canOut ? { ok: true, note } : { ok: false, why: "This pin cannot be an output." };
  return info.canIn && info.canOut ? { ok: true } : { ok: false, why: "This pin needs to be both input and output." };
}
