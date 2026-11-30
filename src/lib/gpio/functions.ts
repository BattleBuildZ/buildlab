// What a pin can be used for, in the words of the GPIO Manager specification (section 8).

export const FUNCTIONS = [
  "digital_input", "digital_output", "analog_input", "analog_output", "pwm_output", "servo", "stepper_step", "stepper_dir",
  "motor_pwm", "motor_dir", "limit_switch", "encoder", "i2c_sda", "i2c_scl", "spi_mosi", "spi_miso", "spi_sck", "spi_cs",
  "uart_tx", "uart_rx", "interrupt_input", "touch_input", "addressable_led", "onewire", "custom",
] as const;
export type Fn = (typeof FUNCTIONS)[number];

export type Direction = "input" | "output" | "bidirectional";
export type SignalType = "digital" | "analog" | "pwm" | "bus" | "custom";

export const FN_INFO: Record<Fn, { label: string; dir: Direction; type: SignalType }> = {
  digital_input: { label: "Digital input", dir: "input", type: "digital" },
  digital_output: { label: "Digital output", dir: "output", type: "digital" },
  analog_input: { label: "Analog input", dir: "input", type: "analog" },
  analog_output: { label: "Analog output (DAC)", dir: "output", type: "analog" },
  pwm_output: { label: "PWM output", dir: "output", type: "pwm" },
  servo: { label: "Servo control", dir: "output", type: "pwm" },
  stepper_step: { label: "Stepper STEP", dir: "output", type: "digital" },
  stepper_dir: { label: "Stepper DIR", dir: "output", type: "digital" },
  motor_pwm: { label: "Motor driver PWM", dir: "output", type: "pwm" },
  motor_dir: { label: "Motor driver direction", dir: "output", type: "digital" },
  limit_switch: { label: "Limit switch", dir: "input", type: "digital" },
  encoder: { label: "Rotary encoder", dir: "input", type: "digital" },
  i2c_sda: { label: "I2C SDA", dir: "bidirectional", type: "bus" },
  i2c_scl: { label: "I2C SCL", dir: "output", type: "bus" },
  spi_mosi: { label: "SPI MOSI", dir: "output", type: "bus" },
  spi_miso: { label: "SPI MISO", dir: "input", type: "bus" },
  spi_sck: { label: "SPI SCK", dir: "output", type: "bus" },
  spi_cs: { label: "SPI CS", dir: "output", type: "bus" },
  uart_tx: { label: "UART TX", dir: "output", type: "bus" },
  uart_rx: { label: "UART RX", dir: "input", type: "bus" },
  interrupt_input: { label: "Interrupt input", dir: "input", type: "digital" },
  touch_input: { label: "Touch input", dir: "input", type: "analog" },
  addressable_led: { label: "Addressable LED data", dir: "output", type: "digital" },
  onewire: { label: "OneWire", dir: "bidirectional", type: "bus" },
  custom: { label: "Custom function", dir: "bidirectional", type: "custom" },
};

export const MOTOR_FNS: Fn[] = ["motor_pwm", "motor_dir", "stepper_step", "stepper_dir"];
export const BUS_FNS: Fn[] = ["i2c_sda", "i2c_scl", "spi_mosi", "spi_miso", "spi_sck", "spi_cs", "uart_tx", "uart_rx", "onewire"];
// Signals that several components may legitimately share on one bus.
export const SHAREABLE_FNS: Fn[] = ["i2c_sda", "i2c_scl"];

export const BOOT_STATES = ["unknown", "low", "high", "hi_z"] as const;
export const BOOT_LABEL: Record<(typeof BOOT_STATES)[number], string> = { unknown: "Not defined yet", low: "Low (inactive)", high: "High (inactive)", hi_z: "Floating / high impedance" };

export const STATUSES = ["not_assigned", "assigned", "wired", "ready_for_testing", "passed", "failed", "retest_required"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = { not_assigned: "Not assigned", assigned: "Assigned", wired: "Wired", ready_for_testing: "Ready for testing", passed: "Passed", failed: "Failed", retest_required: "Retest required" };
export const STATUS_BADGE: Record<Status, string> = { not_assigned: "badge-type", assigned: "badge-type", wired: "badge-type", ready_for_testing: "badge-warn", passed: "badge-ok", failed: "badge-bad", retest_required: "badge-warn" };
