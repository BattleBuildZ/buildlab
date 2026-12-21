// Project modules: the fixed lists and labels shared by the pages, actions and the Smart Workbench template.
// Plain data, no database access. Nothing here is specific to one project; any project can have modules.

export const MODULE_STATUSES = ["not_started", "in_progress", "blocked", "done"] as const;
export type ModuleStatus = (typeof MODULE_STATUSES)[number];
export const MODULE_STATUS_LABEL: Record<ModuleStatus, string> = { not_started: "Not started", in_progress: "In progress", blocked: "Blocked", done: "Done" };
export const MODULE_STATUS_BADGE: Record<ModuleStatus, string> = { not_started: "badge-type", in_progress: "badge-warn", blocked: "badge-bad", done: "badge-ok" };

// The twelve sections every module has, in the order they are shown.
export const SECTIONS = ["overview", "hardware", "assembly", "wiring", "gpio", "firmware", "parts", "measurements", "testing", "troubleshooting", "files", "notes"] as const;
export type Section = (typeof SECTIONS)[number];
export const SECTION_LABEL: Record<Section, string> = {
  overview: "Overview & progress", hardware: "Hardware & shopping list", assembly: "Assembly steps", wiring: "Wiring diagram", gpio: "GPIO assignments", firmware: "Firmware & code",
  parts: "3D-printable parts", measurements: "Measurements & calibration", testing: "Testing checklist", troubleshooting: "Troubleshooting", files: "Photos & reference files", notes: "Notes & revisions",
};

export const ITEM_KINDS = ["test", "troubleshooting", "note", "revision", "reference"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const MEASURE_KINDS = ["measure", "calibration", "setting", "assumption"] as const;
export type MeasureKind = (typeof MEASURE_KINDS)[number];
export const MEASURE_KIND_LABEL: Record<MeasureKind, string> = { measure: "Measurement", calibration: "Calibration", setting: "Setting", assumption: "Assumption" };
export const MEASURE_STATUSES = ["to_measure", "assumed", "nominal", "recorded", "verified"] as const;
export type MeasureStatus = (typeof MEASURE_STATUSES)[number];
export const MEASURE_STATUS_LABEL: Record<MeasureStatus, string> = { to_measure: "To measure", assumed: "Assumed", nominal: "Nominal (from a spec)", recorded: "Recorded", verified: "Verified" };
export const MEASURE_STATUS_BADGE: Record<MeasureStatus, string> = { to_measure: "badge-bad", assumed: "badge-warn", nominal: "badge-warn", recorded: "badge-type", verified: "badge-ok" };

export const PART_STATUSES = ["planned", "in_cart", "ordered", "received", "installed", "tested"] as const;
export type PartStatus = (typeof PART_STATUSES)[number];
export const PART_STATUS_LABEL: Record<PartStatus, string> = { planned: "Planned", in_cart: "In cart (not confirmed)", ordered: "Ordered", received: "Received", installed: "Installed", tested: "Tested" };
export const COMPAT_STATUSES = ["unchecked", "compatible", "needs_adapter", "incompatible", "conflict"] as const;
export type CompatStatus = (typeof COMPAT_STATUSES)[number];
export const COMPAT_LABEL: Record<CompatStatus, string> = { unchecked: "Not checked", compatible: "Compatible", needs_adapter: "Needs an adapter", incompatible: "Not compatible", conflict: "Conflicting data" };
export const COMPAT_BADGE: Record<CompatStatus, string> = { unchecked: "badge-type", compatible: "badge-ok", needs_adapter: "badge-warn", incompatible: "badge-bad", conflict: "badge-bad" };
export const SHARING = ["per_module", "shared"] as const;
export type Sharing = (typeof SHARING)[number];
export const SHARING_LABEL: Record<Sharing, string> = { per_module: "Needed in each module that lists it", shared: "One part shared by several modules (counted once)" };
export const SPEC_STATUSES = ["verified", "provisional"] as const;
export type SpecStatus = (typeof SPEC_STATUSES)[number];

export const REVIEW_KINDS = ["missing", "conflict", "assumption", "verify", "hold"] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];
export const REVIEW_KIND_LABEL: Record<ReviewKind, string> = { missing: "Missing information", conflict: "Conflict", assumption: "Assumption to confirm", verify: "Verify before use", hold: "On hold" };
export const REVIEW_KIND_BADGE: Record<ReviewKind, string> = { missing: "badge-warn", conflict: "badge-bad", assumption: "badge-warn", verify: "badge-type", hold: "badge-type" };

export const FIRMWARE_KINDS = ["component_test", "module", "combined"] as const;
export type FirmwareKind = (typeof FIRMWARE_KINDS)[number];
export const FIRMWARE_KIND_LABEL: Record<FirmwareKind, string> = { component_test: "Single-component test", module: "Module", combined: "Combined system" };

// Where a requested module key is not one of ours: keys are lower-case words joined by dashes.
export const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

// Test checklist results. A test starts Pending; ticking it passes it.
export const TEST_RESULTS = ["pending", "pass", "fail", "blocked"] as const;
export type TestResult = (typeof TEST_RESULTS)[number];
export const TEST_RESULT_LABEL: Record<TestResult, string> = { pending: "Pending", pass: "Pass", fail: "Fail", blocked: "Blocked" };
export const TEST_RESULT_BADGE: Record<TestResult, string> = { pending: "badge-type", pass: "badge-ok", fail: "badge-bad", blocked: "badge-warn" };
