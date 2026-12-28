// Turning a first message ("I want to build a digital table tennis scoreboard using my Waveshare ESP32") into a project.
// Plain text rules, no AI, so a project can always be created. The Assistant and the person can rename it any time.
import type { Preset } from "@/lib/build/features";

const LEAD = /^(?:(?:hi|hey|hello)[,!.]?\s+)?(?:(?:i|we)(?:'d| would| want| wanna| need| plan| am going| will| 'm going)?(?:\s+like)?(?:\s+to)?\s+|(?:let'?s|help me|can you help me|could you help me|please)\s+)?(?:to\s+)?(?:build|make|design|create|print|assemble|construct|wire|program|set up|setup|fix|repair|upgrade|finish)?\s*/i;
const CUT = /\s+(?:using|with|that|which|so that|because|for my|for the|to hold|to fit|out of|from)\s+.*$/i;

export const stripUrls = (s: string) => s.replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim();

/** A short project name from the first sentence of the idea. Falls back to a file name, then to "New project". */
export function titleFromIdea(text: string, firstFile?: string | null): string {
  const clean = stripUrls(text);
  let t = (clean.split(/(?<=[.!?])\s|\n/)[0] ?? "").trim().replace(/[.!?]+$/, "");
  t = t.replace(LEAD, "").replace(/^(?:a|an|the|my|our|some)\s+/i, "");
  const cut = t.replace(CUT, "");
  if (cut.length >= 8) t = cut;
  t = t.replace(/[,;:]\s.*$/, "").trim();
  if (t.length < 3 && firstFile) t = firstFile.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_-]+/g, " ").trim();
  if (t.length < 3) return "New project";
  if (t.length > 60) { t = t.slice(0, 60); t = t.slice(0, Math.max(t.lastIndexOf(" "), 20)).trim(); }
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** The project description: the person's own words, trimmed. */
export const descriptionFromIdea = (text: string) => text.trim().replace(/\n{3,}/g, "\n\n").slice(0, 2000);

const RULES: [Preset, RegExp][] = [
  ["electronics", /\b(esp32|esp8266|esp-?32|arduino|raspberry pi|microcontroller|gpio|sensor|relay|led strip|neopixel|waveshare|esphome|home assistant|breadboard|solder|pcb|wiring|display)\b/i],
  ["programming", /\b(firmware|esphome|sketch|code|program(?:ming)?|micropython|arduino|script)\b/i],
  ["printing", /\b(3d[- ]?print\w*|stl|filament|bambu|prusa|ender|nozzle|print kit|print(?:ed)? (?:it|them|parts?))\b/i],
  ["woodworking", /\b(plywood|lumber|cabinet|bookshelf|shelf|shelves|workbench|furniture|dado|table saw|mdf|hardwood|stool|chair|drawer|desk|bench)\b/i],
  ["mechanical", /\b(actuator|stepper|servo|gear|bearing|linkage|bracket|motor|pulley|belt)\b/i],
  ["fabrication", /\b(laser|cnc|router|shaper|sheet metal|weld\w*|cut file|dxf)\b/i],
];
/** Project types hinted by the words used. Only switches workspaces on; the person can change them in project settings. */
export function presetsFromIdea(text: string): Preset[] {
  const t = stripUrls(text);
  return RULES.filter(([, re]) => re.test(t)).map(([p]) => p).slice(0, 4);
}

export type UploadKind = "piece_image" | "plan_pdf" | "other";
/** Which Files category an attached file goes under. 3D print files and archives are kept as "Other" until the importer exists. */
export function uploadKindFor(f: { name: string; type: string }): UploadKind {
  if (["image/jpeg", "image/png", "image/webp"].includes(f.type)) return "piece_image";
  if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) return "plan_pdf";
  return "other";
}
