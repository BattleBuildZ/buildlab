// Project presets and the workspaces they switch on. Overview, Build and Files are always there.
export const PRESETS = ["woodworking", "printing", "electronics", "programming", "mechanical", "fabrication"] as const;
export type Preset = (typeof PRESETS)[number];
export const PRESET_LABEL: Record<Preset, string> = { woodworking: "Woodworking", printing: "3D Printing", electronics: "Electronics", programming: "Programming", mechanical: "Mechanical", fabrication: "Fabrication" };

export const OPTIONAL_FEATURES = ["design", "components", "wiring", "code", "testing"] as const;
export type Feature = (typeof OPTIONAL_FEATURES)[number];
export const FEATURE_LABEL: Record<Feature, string> = { design: "Design", components: "Components", wiring: "Wiring", code: "Code", testing: "Testing" };

export const ALWAYS = ["overview", "build", "files"] as const;
export type Tab = (typeof ALWAYS)[number] | Feature;
export const TAB_ORDER: Tab[] = ["overview", "design", "components", "wiring", "code", "build", "testing", "files"];
export const TAB_LABEL: Record<Tab, string> = { overview: "Overview", design: "Design", components: "Components", wiring: "Wiring", code: "Code", build: "Build", testing: "Testing", files: "Files" };

// A simple project opens with Overview, Design, Components, Build and Files.
export const SIMPLE_DEFAULT: Feature[] = ["design", "components"];
const BY_PRESET: Record<Preset, Feature[]> = {
  woodworking: ["design", "components"],
  printing: ["design", "components"],
  mechanical: ["design", "components"],
  fabrication: ["design", "components"],
  electronics: ["components", "wiring", "code", "testing"],
  programming: ["code", "testing"],
};

export function featuresForPresets(presets: readonly Preset[]): Feature[] {
  const on = new Set<Feature>();
  if (presets.length === 0) SIMPLE_DEFAULT.forEach((f) => on.add(f));
  for (const p of presets) BY_PRESET[p].forEach((f) => on.add(f));
  return OPTIONAL_FEATURES.filter((f) => on.has(f));
}

// The project's main tabs. Wiring and Code now open from the Assistant and Testing lives inside Build, so none of the three is a tab.
export const PRIMARY_TABS: Tab[] = ["overview", "design", "components", "build", "files"];
export function tabsFor(features: readonly Feature[]): Tab[] {
  return TAB_ORDER.filter((t) => PRIMARY_TABS.includes(t) && ((ALWAYS as readonly string[]).includes(t) || features.includes(t as Feature)));
}

export const isFeature = (v: string): v is Feature => (OPTIONAL_FEATURES as readonly string[]).includes(v);
export const isPreset = (v: string): v is Preset => (PRESETS as readonly string[]).includes(v);
