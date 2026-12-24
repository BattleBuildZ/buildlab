// Screen previews: a small self-contained web page that imitates what a device's display would show.
// It is a picture of an idea, never firmware. It runs in a locked-down frame (see PreviewFrame): scripts are allowed, but
// the page has no network, no storage, no cookies, no access to BuildLab and no way to reach any hardware.

export const PREVIEW_MAX_CHARS = 120_000;
export const PREVIEW_MIN_PX = 16;
export const PREVIEW_MAX_PX = 2000;
export const PREVIEW_DIR = "preview/";

export type Display = { width: number; height: number; label: string };
export type SimControl = { id: string; label: string };

// What the page may not contain. The frame's security policy already blocks all of it; this gives a clear message and keeps
// such a page from ever being saved.
const FORBIDDEN: [RegExp, string][] = [
  [/<\s*(iframe|frame|frameset|object|embed|applet|base|portal)\b/i, "embedded pages and plug-ins"],
  [/<\s*meta\b[^>]*http-equiv/i, "meta refresh or policy tags"],
  [/<\s*link\b/i, "linked files"],
  [/<\s*script\b[^>]*\bsrc\s*=/i, "scripts loaded from a link"],
  [/<\s*(img|image|source|video|audio|track|input)\b[^>]*\b(src|href|xlink:href)\s*=\s*["']?\s*(https?:|\/\/|ftp:|file:|javascript:)/i, "pictures or media from the internet"],
  [/@import\b/i, "imported style sheets"],
  [/url\(\s*["']?\s*(https?:|\/\/|ftp:|file:|javascript:)/i, "files loaded from the internet"],
  [/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|SharedWorker|Worker|ServiceWorker)\b/, "network or background workers"],
  [/\b(localStorage|sessionStorage|indexedDB|document\.cookie|navigator\.(serial|usb|bluetooth|hid))\b/, "storage or hardware access"],
  [/\b(window\.(top|parent|opener)|top\.location|parent\.)/, "reaching outside the preview"],
  [/\beval\s*\(|\bnew\s+Function\b|\bdocument\.write\b/, "code built from text"],
];

export function checkPreviewHtml(html: string): { ok: true } | { ok: false; error: string } {
  if (!html.trim()) return { ok: false, error: "The preview was empty." };
  if (html.length > PREVIEW_MAX_CHARS) return { ok: false, error: `The preview is too large (limit ${PREVIEW_MAX_CHARS / 1000} KB).` };
  for (const [re, what] of FORBIDDEN) if (re.test(html)) return { ok: false, error: `The preview used something that is not allowed (${what}). Previews must be one self-contained page.` };
  return { ok: true };
}

export function checkDisplay(d: { width: unknown; height: unknown; label: unknown }): { ok: true; display: Display } | { ok: false; error: string } {
  const w = Number(d.width), h = Number(d.height);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < PREVIEW_MIN_PX || h < PREVIEW_MIN_PX || w > PREVIEW_MAX_PX || h > PREVIEW_MAX_PX) return { ok: false, error: `The screen size must be whole pixels between ${PREVIEW_MIN_PX} and ${PREVIEW_MAX_PX}.` };
  const label = String(d.label ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  return { ok: true, display: { width: w, height: h, label } };
}

// The path a preview file is saved under in the project's code files.
export function previewPath(file: string): string | null {
  const name = file.trim().replace(/^.*[\\/]/, "").replace(/[^\w.-]+/g, "-").replace(/^[.-]+/, "").slice(0, 60);
  if (!name) return null;
  return PREVIEW_DIR + (/\.html?$/i.test(name) ? name : name + ".html");
}
export const isPreviewPath = (p: string | null | undefined) => !!p && p.startsWith(PREVIEW_DIR);

// Simulated buttons the page asks for, written as <script type="application/json" id="buildlab-controls">[{"id":"a","label":"+ Oliver"}]</script>.
// They are read here as text (never run) and drawn under the screen by BuildLab.
export function extractControls(html: string): SimControl[] {
  const m = /<script\b[^>]*\bid\s*=\s*["']buildlab-controls["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!m) return [];
  try {
    const raw = JSON.parse(m[1]);
    if (!Array.isArray(raw)) return [];
    const out: SimControl[] = [];
    for (const c of raw.slice(0, 8)) {
      if (c && typeof c.id === "string" && typeof c.label === "string" && /^[\w-]{1,32}$/.test(c.id)) out.push({ id: c.id, label: c.label.slice(0, 24) });
    }
    return out;
  } catch { return []; }
}

// The page the locked frame actually loads: a security policy first (nothing but inline scripts, styles and data: pictures), then the page.
const POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";
export function frameDocument(html: string, d: Pick<Display, "width" | "height">): string {
  const base = `<style>html,body{margin:0;padding:0;width:${d.width}px;height:${d.height}px;overflow:hidden;background:#000}</style>`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">${base}${html}`;
}

// The message the page receives when a simulated button is pressed: window.addEventListener("message", e => e.data.control).
export const controlMessage = (id: string) => ({ buildlab: "control", control: id });
