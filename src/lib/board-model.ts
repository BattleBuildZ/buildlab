// The pure part of the board canvas: what an item is, where it is, how it moves, groups, undo and what gets saved.
// No React and no browser in here, so every rule can be tested on its own.

export const KINDS = ["text", "image", "link", "video", "product", "file", "checklist", "group"] as const;
export type Kind = (typeof KINDS)[number];
export type Item = { id: string; kind: Kind; x: number; y: number; w: number; h: number; z: number; parentId: string | null; data: Record<string, unknown> };
export type View = { x: number; y: number; zoom: number };
export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 3;
export const MIN_W = 60;
export const MIN_H = 40;
export const KIND_LABEL: Record<Kind, string> = { text: "Note", image: "Picture", link: "Link", video: "Video", product: "Product", file: "File", checklist: "Checklist", group: "Group" };
export const DEFAULT_SIZE: Record<Kind, { w: number; h: number }> = {
  text: { w: 240, h: 160 }, image: { w: 320, h: 240 }, link: { w: 300, h: 230 }, video: { w: 360, h: 250 },
  product: { w: 280, h: 270 }, file: { w: 260, h: 100 }, checklist: { w: 260, h: 200 }, group: { w: 460, h: 340 },
};
// Soft note colours. Names are read out by screen readers.
export const COLORS = [
  { name: "Yellow", value: "#fff3c4" }, { name: "Orange", value: "#ffdcc7" }, { name: "Blue", value: "#d9ecff" },
  { name: "Green", value: "#dcf3dc" }, { name: "Purple", value: "#eddcf7" }, { name: "White", value: "#ffffff" },
];

const r2 = (n: number) => Math.round(n * 100) / 100; // the database keeps two decimals, so keep two here: no endless "changed" flicker
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "00000000-0000-4000-8000-" + Math.random().toString(16).slice(2).padEnd(12, "0").slice(0, 12));

/* ------------------------------------------------------------------ making and normalising items */

export function makeItem(kind: Kind, at: { x: number; y: number }, z: number, data: Record<string, unknown> = {}, size?: { w: number; h: number }): Item {
  const s = size ?? DEFAULT_SIZE[kind];
  return { id: newId(), kind, x: r2(at.x - s.w / 2), y: r2(at.y - s.h / 2), w: s.w, h: s.h, z, parentId: null, data };
}
export const topZ = (items: Item[]) => items.reduce((m, i) => Math.max(m, i.z), 0);
export const bottomZ = (items: Item[]) => items.reduce((m, i) => Math.min(m, i.z), 0);
const round = (i: Item): Item => ({ ...i, x: r2(i.x), y: r2(i.y), w: r2(i.w), h: r2(i.h) });

/* ------------------------------------------------------------------ view (zoom and pan) */

export const screenToWorld = (v: View, sx: number, sy: number) => ({ x: (sx - v.x) / v.zoom, y: (sy - v.y) / v.zoom });
/** Zoom by a factor while keeping the point under the cursor where it is. */
export function zoomAt(v: View, factor: number, sx: number, sy: number): View {
  const zoom = clamp(v.zoom * factor, ZOOM_MIN, ZOOM_MAX);
  const k = zoom / v.zoom;
  return { zoom, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k };
}
export function bounds(items: Pick<Item, "x" | "y" | "w" | "h">[]) {
  if (!items.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const i of items) { x1 = Math.min(x1, i.x); y1 = Math.min(y1, i.y); x2 = Math.max(x2, i.x + i.w); y2 = Math.max(y2, i.y + i.h); }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
/** A view that shows everything (never zoomed in past 100%). An empty board is centred at 100%. */
export function fitView(items: Item[], width: number, height: number, pad = 48): View {
  const b = bounds(items);
  if (!b || width <= 0 || height <= 0) return { x: width / 2, y: height / 2, zoom: 1 };
  const zoom = clamp(Math.min((width - pad * 2) / Math.max(b.w, 1), (height - pad * 2) / Math.max(b.h, 1), 1), ZOOM_MIN, ZOOM_MAX);
  return { zoom, x: (width - b.w * zoom) / 2 - b.x * zoom, y: (height - b.h * zoom) / 2 - b.y * zoom };
}

/* ------------------------------------------------------------------ moving, resizing */

/** Everything that moves when these move: the items themselves plus the members of any group among them. */
export function movingIds(items: Item[], ids: Iterable<string>): Set<string> {
  const out = new Set(ids);
  for (const i of items) if (i.parentId && out.has(i.parentId)) out.add(i.id);
  return out;
}
export function moveItems(items: Item[], ids: Iterable<string>, dx: number, dy: number): Item[] {
  const m = movingIds(items, ids);
  return items.map((i) => (m.has(i.id) ? round({ ...i, x: i.x + dx, y: i.y + dy }) : i));
}
/** New box for an item dragged by a handle. Pictures keep their shape when dragged by a corner. */
export function resizeBox(box: { x: number; y: number; w: number; h: number }, handle: Handle, dx: number, dy: number, keepAspect = false) {
  let { x, y, w, h } = box;
  const west = handle.includes("w"), east = handle.includes("e"), north = handle.includes("n"), south = handle.includes("s");
  if (keepAspect && handle.length === 2) {
    const ratio = box.w / box.h;
    const nw = Math.max(MIN_W, box.w + (east ? dx : west ? -dx : 0));
    const nh = nw / ratio;
    w = nw; h = nh;
    if (west) x = box.x + box.w - w;
    if (north) y = box.y + box.h - h;
    return { x: r2(x), y: r2(y), w: r2(w), h: r2(h) };
  }
  if (east) w = Math.max(MIN_W, box.w + dx);
  if (west) { w = Math.max(MIN_W, box.w - dx); x = box.x + box.w - w; }
  if (south) h = Math.max(MIN_H, box.h + dy);
  if (north) { h = Math.max(MIN_H, box.h - dy); y = box.y + box.h - h; }
  return { x: r2(x), y: r2(y), w: r2(w), h: r2(h) };
}

/* ------------------------------------------------------------------ groups */

/** After a drop: each moved item joins the smallest group whose frame holds its centre, or leaves its group. Groups never nest. */
export function assignParents(items: Item[], ids: Iterable<string>): Item[] {
  const set = new Set(ids);
  const groups = items.filter((g) => g.kind === "group");
  return items.map((i) => {
    if (!set.has(i.id) || i.kind === "group") return i;
    const cx = i.x + i.w / 2, cy = i.y + i.h / 2;
    const host = groups.filter((g) => cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    const parentId = host ? host.id : null;
    return parentId === i.parentId ? i : { ...i, parentId };
  });
}
/** Put a new frame around the chosen items (groups cannot be put inside groups, so those are left out). */
export function groupSelection(items: Item[], ids: Iterable<string>, title = "Group", pad = 28): { items: Item[]; groupId: string } | null {
  const set = new Set(ids);
  const members = items.filter((i) => set.has(i.id) && i.kind !== "group");
  const b = bounds(members);
  if (!b) return null;
  const g: Item = { id: newId(), kind: "group", x: r2(b.x - pad), y: r2(b.y - pad - 18), w: r2(b.w + pad * 2), h: r2(b.h + pad * 2 + 18), z: bottomZ(items) - 1, parentId: null, data: { title, color: "#eef3ef" } };
  const memberIds = new Set(members.map((m) => m.id));
  return { items: [...items.map((i) => (memberIds.has(i.id) ? { ...i, parentId: g.id } : i)), g], groupId: g.id };
}
/** Remove the frame, keep what was inside it. */
export function ungroup(items: Item[], groupId: string): Item[] {
  return items.filter((i) => i.id !== groupId).map((i) => (i.parentId === groupId ? { ...i, parentId: null } : i));
}

/* ------------------------------------------------------------------ edits that go on the undo list */

export function deleteItems(items: Item[], ids: Iterable<string>): Item[] {
  const gone = new Set(ids);
  return items.filter((i) => !gone.has(i.id)).map((i) => (i.parentId && gone.has(i.parentId) ? { ...i, parentId: null } : i));
}
export function duplicateItems(items: Item[], ids: Iterable<string>, offset = 32): { items: Item[]; ids: string[] } {
  const src = items.filter((i) => movingIds(items, ids).has(i.id));
  const map = new Map(src.map((i) => [i.id, newId()]));
  let z = topZ(items);
  const copies = src.map((i): Item => ({ ...round({ ...i, x: i.x + offset, y: i.y + offset }), id: map.get(i.id)!, z: i.kind === "group" ? i.z : ++z, parentId: i.parentId && map.has(i.parentId) ? map.get(i.parentId)! : null, data: JSON.parse(JSON.stringify(i.data)) }));
  return { items: [...items, ...copies], ids: copies.filter((c) => !c.parentId || c.kind === "group").map((c) => c.id) };
}
export function reorder(items: Item[], ids: Iterable<string>, where: "front" | "back"): Item[] {
  const set = new Set(ids);
  const hi = topZ(items), lo = bottomZ(items);
  let n = 0;
  return items.map((i) => (set.has(i.id) && i.kind !== "group" ? { ...i, z: where === "front" ? hi + 1 + n++ : lo - 1 - n++ } : i));
}
/** Painting order: frames first (behind), then everything else from back to front. */
export const paintOrder = (items: Item[]) => [...items].sort((a, b) => (a.kind === "group" ? 0 : 1) - (b.kind === "group" ? 0 : 1) || a.z - b.z);

/* ------------------------------------------------------------------ undo and redo */

export type History = { past: Item[][]; present: Item[]; future: Item[][] };
export const HISTORY_LIMIT = 100;
export const startHistory = (items: Item[]): History => ({ past: [], present: items, future: [] });
/** A change that can be undone. */
export function commit(h: History, next: Item[]): History {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [] };
}
/** A change that is saved but not put on the undo list (a drag in progress, a link preview arriving). */
export const replace = (h: History, next: Item[]): History => ({ ...h, present: next });
export function undo(h: History): History { return h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h; }
export function redo(h: History): History { return h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h; }

/* ------------------------------------------------------------------ what needs saving */

export const serialize = (i: Item) => JSON.stringify([i.kind, r2(i.x), r2(i.y), r2(i.w), r2(i.h), i.z, i.parentId, i.data]);
export const snapshot = (items: Item[]) => new Map(items.map((i) => [i.id, serialize(i)]));
/** Items that are new or changed since the last save, and ids that are gone. */
export function diffItems(saved: Map<string, string>, items: Item[]) {
  const upserts = items.filter((i) => saved.get(i.id) !== serialize(i));
  const live = new Set(items.map((i) => i.id));
  const deletes = [...saved.keys()].filter((id) => !live.has(id));
  return { upserts, deletes };
}

/* ------------------------------------------------------------------ links and videos */

/** "example.com/page" becomes "https://example.com/page". Only http and https are accepted. */
export function normalizeUrl(input: string): string | null {
  const s = input.trim();
  if (!s || /\s/.test(s)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : /^[^/]+\.[^/]+/.test(s) ? `https://${s}` : "";
  if (!withScheme) return null;
  try {
    const u = new URL(withScheme);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname.includes(".") && u.hostname !== "localhost" || u.username || u.password) return null;
    return u.toString().length <= 2000 ? u.toString() : null;
  } catch { return null; }
}
export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
/** The 11-character YouTube id from a watch, short, shorts, live or embed link. */
export function parseYouTubeId(input: string): string | null {
  const u = normalizeUrl(input);
  if (!u) return null;
  const url = new URL(u);
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  const ok = (s: string | null | undefined) => (s && /^[\w-]{11}$/.test(s) ? s : null);
  if (host === "youtu.be") return ok(url.pathname.slice(1).split("/")[0]);
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") return ok(url.searchParams.get("v"));
    const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/);
    return m ? ok(m[1]) : null;
  }
  return null;
}
