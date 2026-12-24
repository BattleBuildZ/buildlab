// Code changes proposed by the assistant. A change is a short list of exact "find this text, put that text instead" edits to ONE existing file.
// Each "find" must match exactly one place in the file as it is right now, so a change can never land in the wrong spot, and an old
// proposal cannot be applied to a file that has moved on. The text is only ever stored and shown as text: nothing here runs it.
import { diffLines } from "@/lib/build/diff";
import { PREVIEW_DIR } from "@/lib/ai/preview";

export const CODE_MAX_CHARS = 600_000;           // the same limit the code editor saves with
export const CODE_MAX_EDITS = 20;
export const CODE_FIND_MAX = 4_000;
export const CODE_REPLACE_MAX = 20_000;
export const CODE_NEW_MAX = 150_000;             // a brand new file; kept under the proposal size limit in the database

export type CodeEdit = { find: string; replace: string };
export type EditResult = { ok: true; text: string } | { ok: false; error: string; index: number };

const countAt = (hay: string, needle: string): number => { let n = 0, i = 0; for (;;) { const k = hay.indexOf(needle, i); if (k < 0) return n; n++; i = k + needle.length; } };

// Applies the edits in order. A Windows-style file (CRLF) still matches text written with plain line ends.
export function applyCodeEdits(body: string, edits: CodeEdit[]): EditResult {
  const crlf = body.includes("\r\n");
  const fix = (s: string) => (crlf && !s.includes("\r\n") ? s.replace(/\n/g, "\r\n") : s);
  let text = body;
  for (let i = 0; i < edits.length; i++) {
    const find = fix(edits[i].find), rep = fix(edits[i].replace);
    if (!find) return { ok: false, error: `Change ${i + 1} has nothing to find.`, index: i };
    const n = countAt(text, find);
    if (n === 0) return { ok: false, error: `Change ${i + 1} does not match the file as it is now.`, index: i };
    if (n > 1) return { ok: false, error: `Change ${i + 1} matches ${n} places, so it is not clear where it goes.`, index: i };
    text = text.replace(find, () => rep);   // a function, so "$" in code is never treated as a pattern
    if (text.length > CODE_MAX_CHARS) return { ok: false, error: "The changed file would be too large (limit 600 KB).", index: i };
  }
  if (text === body) return { ok: false, error: "The change would not alter the file.", index: 0 };
  return { ok: true, text };
}

export type CodeFileRef = { id: string; title: string; path: string | null; currentRevision: number };
// Finds the file the assistant named, by its name or path. Previews are changed only through preview proposals.
export function resolveCodeFile(files: CodeFileRef[], name: string): { ok: true; file: CodeFileRef } | { ok: false; error: string } {
  const q = name.trim().toLowerCase();
  if (!q) return { ok: false, error: "The assistant did not say which file to change." };
  const hit = files.filter((f) => f.title.toLowerCase() === q || (f.path ?? "").toLowerCase() === q);
  if (hit.length === 0) return { ok: false, error: `The assistant named a file that is not in this project (${name.slice(0, 80)}), so nothing was saved.` };
  if (hit.length > 1) return { ok: false, error: `More than one file is called ${name.slice(0, 80)}, so nothing was saved. Rename one of them.` };
  const f = hit[0];
  if ((f.path ?? "").startsWith(PREVIEW_DIR)) return { ok: false, error: "That file is a screen preview. Screen previews are changed with a preview proposal, so nothing was saved." };
  if (f.currentRevision < 1) return { ok: false, error: "That file is empty, so there is nothing to change." };
  return { ok: true, file: f };
}

export type Hunk = { lines: { type: "same" | "add" | "del"; text: string; a: number | null; b: number | null }[]; gapBefore: number };
export type HunkSummary = { hunks: Hunk[]; added: number; removed: number; tooBig: boolean };
// The changed lines with a little text around each, so a long file shows only what moves.
export function diffHunks(before: string, after: string, context = 3): HunkSummary {
  const d = diffLines(before, after, 4000);
  if (!d) return { hunks: [], added: 0, removed: 0, tooBig: true };
  const keep = new Array<boolean>(d.length).fill(false);
  let added = 0, removed = 0;
  d.forEach((l, i) => { if (l.type !== "same") { if (l.type === "add") added++; else removed++; for (let k = Math.max(0, i - context); k <= Math.min(d.length - 1, i + context); k++) keep[k] = true; } });
  const hunks: Hunk[] = []; let cur: Hunk | null = null; let skipped = 0;
  d.forEach((l, i) => {
    if (!keep[i]) { skipped++; cur = null; return; }
    if (!cur) { cur = { lines: [], gapBefore: skipped }; hunks.push(cur); skipped = 0; }
    cur.lines.push(l);
  });
  return { hunks, added, removed, tooBig: false };
}

// A safe name for a brand new code file: letters, digits, dot, dash, underscore. No folders, nothing hidden.
export function newFileName(raw: string): string | null {
  const n = raw.trim().replace(/^.*[\\/]/, "").replace(/\s+/g, "-");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(n)) return null;
  return n;
}
export const nameTaken = (files: { title: string; path: string | null }[], name: string) => files.some((f) => f.title.toLowerCase() === name.toLowerCase() || (f.path ?? "").toLowerCase() === name.toLowerCase());
// What a new file looks like as a "change": every line is an addition, capped so a long file does not flood the page.
export function newFileHunks(body: string, cap = 600): HunkSummary & { total: number } {
  const all = body.split("\n"); if (all.length > 1 && all[all.length - 1] === "") all.pop();
  const lines = all.slice(0, cap).map((text, i) => ({ type: "add" as const, text, a: null, b: i + 1 }));
  return { hunks: [{ lines, gapBefore: 0 }], added: all.length, removed: 0, tooBig: false, total: all.length };
}
