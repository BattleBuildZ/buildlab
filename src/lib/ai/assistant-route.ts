// Addresses for the full-screen Assistant. Pure text helpers so they can be tested and shared.
export const WORK_MODES = ["plan", "wiring", "code", "preview", "design", "components", "build", "testing"] as const;
export type WorkMode = (typeof WORK_MODES)[number];
export const isWorkMode = (v: string | null | undefined): v is WorkMode => !!v && (WORK_MODES as readonly string[]).includes(v);

// Where "Back to Project" goes. Only an address inside the same project is accepted, so the link can never send anyone elsewhere.
export function backHref(projectId: string, from: string | null | undefined): string {
  const home = `/projects/${projectId}`;
  if (!from || !from.startsWith(home) || from.startsWith("//")) return home;
  const rest = from.slice(home.length);
  if (rest !== "" && !/^[/?#]/.test(rest)) return home;
  if (/^\/assistant(?:[/?#]|$)/.test(rest)) return home;
  return from;
}

export function assistantHref(projectId: string, opts: { from?: string; step?: string | null; mode?: WorkMode | null } = {}): string {
  const q = new URLSearchParams();
  if (opts.from) q.set("from", opts.from);
  if (opts.step) q.set("step", opts.step);
  if (opts.mode) q.set("mode", opts.mode);
  const s = q.toString();
  return `/projects/${projectId}/assistant${s ? `?${s}` : ""}`;
}

// Which Assistant mode matches the project page you are on, so "Assistant" opens with that item ready.
export function modeForPath(projectId: string, pathname: string | null | undefined): WorkMode | null {
  const home = `/projects/${projectId}`;
  if (!pathname || !pathname.startsWith(home)) return null;
  const rest = pathname.slice(home.length);
  if (/^\/wiring(?:[/?#]|$)/.test(rest)) return "wiring";
  if (/^\/code(?:[/?#]|$)/.test(rest)) return "code";
  if (/^\/design(?:[/?#]|$)/.test(rest)) return "design";
  if (/^\/components(?:[/?#]|$)/.test(rest)) return "components";
  if (/^\/build\/testing(?:[/?#]|$)/.test(rest)) return "testing";
  if (/^\/build(?:[/?#]|$)/.test(rest)) return "build";
  return null;
}
