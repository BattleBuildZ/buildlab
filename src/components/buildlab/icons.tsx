// Simple outline icons (24 x 24, stroke only) and the automatic icon and colour a tile gets from its name.
// Nothing here is stored: the same name always gives the same icon.
import type { Preset, Tab } from "@/lib/build/features";

const PATHS = {
  plus: "M12 4v16M4 12h16",
  check: "M4 12l5 5L20 6",
  edit: "M4 20l5-1L21 7l-4-4L5 15Z M14 6l4 4",
  play: "M6 4l13 8-13 8Z",
  close: "M5 5l14 14M5 19L19 5",
  box: "M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M8 4l9 5",
  chip: "M5 5h14v14H5ZM9 9h6v6H9ZM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3",
  gear: "M3 5h13v14H3ZM6 5V3h7v2M16 9h6v6h-6M7 9v6m4-6v6",
  route: "M4 4h5v5H4Zm11 11h5v5h-5ZM9 6h8q5 5-5 6T6 18h9",
  button: "M3 13h18v7H3ZM6 13V8h12v5M9 4h6",
  screen: "M2 4h20v14H2Zm10 14v3m-5 0h10M5 12h3l2-5 4 8 2-4h3",
  list: "M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1",
  settings: "M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8Zm5 10h4v6h-4Z",
  folder: "M2 5h8l2 3h10v12H2Z",
  home: "M3 10l9-8 9 8v11h-7v-7h-4v7H3Z",
  tiles: "M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z",
  books: "M3 4h4v16H3Zm7 0h3v16h-3Zm6 1 3-1 3 15-3 1Z",
  tools: "M14 6a5 5 0 0 0-6-3l3 3-4 4-3-3a5 5 0 0 0 6 6l8 8 3-3-8-8Z",
  ruler: "M2 16L16 2l6 6L8 22ZM6 12l3 3m0-6 2 2m1-5 3 3",
  printer: "M6 8V3h12v5M6 17H2V8h20v9h-4M6 14h12v7H6ZM17 11h1",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  code: "M7 6l-6 6 6 6M17 6l6 6-6 6M14 3l-4 18",
  parts: "M3 3h7v7H3Zm11 11h7v7h-7ZM21 6a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M6 14l4 7H2Z",
  upload: "M3 15v6h18v-6M12 16V3M7 8l5-5 5 5",
  board: "M3 3h8v10H3ZM13 3h8v6h-8ZM13 11h8v10h-8ZM3 15h8v6H3Z",
  sparkle: "M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9ZM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9Z",
  history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  send: "M12 19V5M5 12l7-7 7 7",
  monitor: "M3 4h18v12H3ZM8 20h8M12 16v4",
  chevron: "M6 9l6 6 6-6",
  sliders: "M4 8h9m4 0h3M4 16h3m4 0h9M17 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 16a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  saw: "M2 5h6v8H2ZM8 6h13v7M8 13h1l2 3 2-3 2 3 2-3 2 3 2-3",
  cog: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM10 3h4l.6 2.5 1.9 1.1 2.4-.8 2 3.4-1.8 1.8v2l1.8 1.8-2 3.4-2.4-.8-1.9 1.1L14 21h-4l-.6-2.5-1.9-1.1-2.4.8-2-3.4L2.9 13v-2L1.1 9.2l2-3.4 2.4.8 1.9-1.1Z",
  hammer: "M10 6l4-4 8 8-4 4ZM13 11L4 20",
  cable: "M7 2v4m4-4v4M5 6h8v3a4 4 0 0 1-8 0ZM9 13v3a4 4 0 0 0 4 4h7",
  flask: "M9 3h6M10 3v6l-5.5 10a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3M7.5 15h9",
  bot: "M12 3v3M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM2 13v3m20-3v3M9 13v1.5m6-1.5v1.5",
  trash: "M4 7h16M10 3h4M6 7l1 13h10l1-13M10 11v6m4-6v6",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size }: { name: IconName; size?: number }) {
  return (
    <svg className="bl-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" width={size} height={size}>
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Logo() {
  return (
    <svg className="bl-logo-mark" viewBox="0 0 36 40" aria-hidden="true" focusable="false">
      <path fill="#167558" d="M2 10L18 1l16 9v19l-16 9-16-9z" />
      <path fill="#85d9aa" d="M2 10l16-9 16 9-16 9Z" />
      <path fill="#114a3d" d="M18 19l16-9v19l-16 9Z" />
      <path fill="#ffbc58" d="M18 19l8-4.5v9L18 28z" />
    </svg>
  );
}

export const NAV_ICON: Record<string, IconName> = { Home: "home", Projects: "folder", Boards: "board", Workshop: "tools", Inventory: "box", Library: "books", Settings: "settings" };
export const TAB_ICON: Record<Tab, IconName> = { overview: "tiles", design: "ruler", components: "parts", wiring: "chip", code: "code", build: "list", testing: "check", files: "folder" };

// Pastel backgrounds for icon tiles.
const TINTS = ["#ffdfa5", "#dcd6ff", "#c8e6ff", "#fbd3bc", "#f3d4ed", "#c9ecdd", "#fbe7ae"] as const;
const DEFAULT_ICONS: IconName[] = ["box", "chip", "gear", "route", "button", "screen", "list"];
const KEYWORDS: [RegExp, IconName][] = [
  [/drive|motor|gear|rail|stepper|mechan|lift|slide/i, "gear"],
  [/route|path|hose|wire|cable|pipe|duct/i, "route"],
  [/button|press|switch|trigger|handle/i, "button"],
  [/monitor|screen|display|touch|interface|ui\b|panel/i, "screen"],
  [/uno|input|electr|circuit|board|esp|sensor|arduino|chip|pcb|power/i, "chip"],
  [/code|firmware|software|program|script|sketch/i, "code"],
  [/print|3d|filament|resin/i, "printer"],
  [/cut|saw|measure|mark|layout|size|plan|design|draw/i, "ruler"],
  [/fit|frame|box|case|assembl|build|body|carcass|enclosure|fitting/i, "box"],
  [/test|check|verify|inspect|calibrat/i, "check"],
  [/buy|purchase|order|part|hardware|shop|supply|supplies|component/i, "parts"],
  [/finish|paint|stain|sand|clean|pack/i, "tools"],
  [/step|list|todo|task|integrat/i, "list"],
];
function hash(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }

// The icon and tint for a build group, chosen from its name.
export function groupLook(name: string): { icon: IconName; tint: string } {
  const h = hash(name.trim().toLowerCase());
  const hit = KEYWORDS.find(([re]) => re.test(name));
  return { icon: hit ? hit[1] : DEFAULT_ICONS[h % DEFAULT_ICONS.length], tint: TINTS[h % TINTS.length] };
}

const PRESET_ICON: Record<Preset, IconName> = { woodworking: "ruler", printing: "printer", electronics: "chip", programming: "code", mechanical: "gear", fabrication: "tools" };
// The icon and tint for a project: its first type if it has one, otherwise from its name.
export function projectLook(name: string, presets: readonly Preset[]): { icon: IconName; tint: string } {
  const h = hash(name.trim().toLowerCase());
  const icon = presets.length ? PRESET_ICON[presets[0]] : groupLook(name).icon;
  return { icon, tint: TINTS[h % TINTS.length] };
}
