"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { boardFileLink, boardFileUrls, linkPreview, saveBoard, youTubeInfo } from "@/lib/actions/board-canvas";
import {
  COLORS, HISTORY_LIMIT, ZOOM_MAX, ZOOM_MIN, assignParents, bottomZ, clamp, commit, deleteItems, diffItems, duplicateItems, fitView, groupSelection, hostOf, makeItem, moveItems, normalizeUrl,
  paintOrder, parseYouTubeId, redo, reorder, replace, resizeBox, screenToWorld, snapshot, startHistory, topZ, undo, ungroup, zoomAt, type Handle, type History, type Item, type Kind, type View,
} from "@/lib/board-model";
import { isBoardImage, uploadToBoard } from "@/lib/board-upload";
import type { CanvasData } from "@/lib/server/boards-data";
import { Icon } from "../icons";
import ItemDialog, { type DialogState } from "./ItemDialog";
import { ItemView } from "./ItemView";

type G =
  | { t: "pan"; sx: number; sy: number; v: View; moved: boolean; shift: boolean }
  | { t: "drag"; sx: number; sy: number; start: Item[]; ids: string[]; moved: boolean }
  | { t: "resize"; sx: number; sy: number; start: Item[]; id: string; handle: Handle; box: { x: number; y: number; w: number; h: number }; aspect: boolean; moved: boolean }
  | { t: "pinch"; d0: number; v0: View; c0: { x: number; y: number } };

type SaveState = "saved" | "saving" | "dirty" | "error";
const viewKey = (v: View) => JSON.stringify({ x: Math.round(v.x), y: Math.round(v.y), zoom: Math.round(v.zoom * 100) / 100 });
const typing = (el: EventTarget | null) => !!(el as HTMLElement | null)?.closest?.("input,textarea,select,[contenteditable='true']");
const ADD: { kind: Kind | "group"; label: string; hint: string }[] = [
  { kind: "text", label: "Note", hint: "Add a text note" }, { kind: "image", label: "Picture", hint: "Add a picture (or paste or drop one)" }, { kind: "link", label: "Link", hint: "Add a web link with a preview" },
  { kind: "video", label: "Video", hint: "Add a YouTube video" }, { kind: "product", label: "Product", hint: "Add a product reference" }, { kind: "file", label: "File", hint: "Attach a file" },
  { kind: "checklist", label: "Checklist", hint: "Add a checklist" }, { kind: "group", label: "Group", hint: "Add a group frame, or put the selected items in one" },
];

export default function BoardEditor({ boardId, initial }: { boardId: string; initial: CanvasData }) {
  const [hist, setHist] = useState<History>(() => startHistory(initial.items));
  const histRef = useRef(hist); histRef.current = hist;
  const items = hist.present;
  const [view, setView] = useState<View>(initial.view ?? { x: 0, y: 0, zoom: 1 });
  const viewRef = useRef(view); viewRef.current = view;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const selRef = useRef(selected); selRef.current = selected;
  const [editing, setEditing] = useState<string | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>(initial.urls);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [busy, setBusy] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const picRef = useRef<HTMLInputElement>(null);
  const gRef = useRef<G | null>(null);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const interacting = useRef(false);
  const savedRef = useRef(snapshot(initial.items));
  const savedView = useRef<string | null>(initial.view ? viewKey(initial.view) : null);
  const inflight = useRef(false);
  const again = useRef(false);
  const requested = useRef(new Set<string>(Object.keys(initial.urls)));

  /* ---------------------------------------------------------------- size and first view */
  useLayoutEffect(() => {
    const el = boxRef.current; if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (!initial.view) { const v = fitView(initial.items, el.clientWidth, el.clientHeight); setView(v); savedView.current = viewKey(v); }
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------------------------------------------------------- changing items */
  const commitItems = useCallback((fn: (list: Item[]) => Item[] | null) => setHist((h) => { const n = fn(h.present); return n ? commit(h, n) : h; }), []);
  const select = useCallback((ids: Iterable<string>) => { const s = new Set(ids); selRef.current = s; setSelected(s); }, []);
  const patch = useCallback((id: string, data: Record<string, unknown>, history = true) => setHist((h) => {
    const next = h.present.map((i) => (i.id === id ? { ...i, data: { ...i.data, ...data } } : i));
    return history ? commit(h, next) : replace(h, next);
  }), []);
  const startEdit = useCallback((id: string) => { setEditing(id); }, []);
  const stopEdit = useCallback(() => setEditing(null), []);

  const centre = useCallback(() => screenToWorld(viewRef.current, (boxRef.current?.clientWidth ?? 800) / 2, (boxRef.current?.clientHeight ?? 600) / 2), []);
  const addItem = useCallback((kind: Kind, data: Record<string, unknown> = {}, sz?: { w: number; h: number }, at?: { x: number; y: number }): Item => {
    const list = histRef.current.present;
    const c = at ?? centre();
    const jitter = at ? 0 : (list.length % 6) * 18;
    const z = kind === "group" ? bottomZ(list) - 1 : topZ(list) + 1;
    const it = makeItem(kind, { x: c.x + jitter, y: c.y + jitter }, z, data, sz);
    commitItems((l) => [...l, it]);
    select([it.id]);
    return it;
  }, [centre, commitItems, select]);

  const removeSelected = useCallback(() => { const ids = [...selRef.current]; if (!ids.length) return; commitItems((l) => deleteItems(l, ids)); select([]); setEditing(null); boxRef.current?.focus({ preventScroll: true }); }, [commitItems, select]);
  const duplicateSelected = useCallback(() => { const ids = [...selRef.current]; if (!ids.length) return; let out: string[] = []; commitItems((l) => { const r = duplicateItems(l, ids); out = r.ids; return r.items; }); queueMicrotask(() => select(out)); }, [commitItems, select]);
  const doUndo = useCallback(() => { setHist((h) => undo(h)); setEditing(null); }, []);
  const doRedo = useCallback(() => { setHist((h) => redo(h)); setEditing(null); }, []);
  const groupHere = useCallback(() => {
    const ids = [...selRef.current];
    const r = ids.length ? groupSelection(histRef.current.present, ids) : null;
    if (r) { commitItems(() => r.items); select([r.groupId]); } else addItem("group", { title: "Group", color: "#eef3ef" });
  }, [addItem, commitItems, select]);

  /* ---------------------------------------------------------------- pictures, files, links */
  const addFiles = useCallback(async (files: File[], at?: { x: number; y: number }) => {
    setBusy((n) => n + 1);
    try {
      let k = 0;
      for (const file of files.slice(0, 20)) {
        const asImage = isBoardImage(file);
        const r = await uploadToBoard(boardId, file, asImage ? "image" : "file");
        if (!r.ok) { setNotice(r.error); continue; }
        const u = r.upload;
        const where = at ? { x: at.x + k * 24, y: at.y + k * 24 } : undefined;
        k++;
        if (asImage) {
          setUrls((m) => ({ ...m, [u.path]: URL.createObjectURL(file) }));
          const ratio = u.nw && u.nh ? u.nw / u.nh : 4 / 3;
          const w = Math.min(340, u.nw ?? 340), h = Math.min(480, Math.max(40, w / ratio));
          addItem("image", { path: u.path, name: u.name, mime: u.mime, nw: u.nw ?? undefined, nh: u.nh ?? undefined }, { w: Math.round(h * ratio), h: Math.round(h) }, where);
        } else addItem("file", { path: u.path, name: u.name, mime: u.mime, size: u.size }, undefined, where);
      }
    } finally { setBusy((n) => n - 1); }
  }, [addItem, boardId]);

  const addUrl = useCallback(async (raw: string) => {
    const yt = parseYouTubeId(raw);
    const url = normalizeUrl(raw);
    if (!url) return;
    if (yt) {
      const it = addItem("video", { url, videoId: yt, title: "" });
      const r = await youTubeInfo(url);
      if (r.ok && r.data?.title) patch(it.id, { title: r.data.title }, false);
      return;
    }
    const it = addItem("link", { url, title: hostOf(url) });
    const r = await linkPreview(url);
    if (r.ok && r.data) patch(it.id, { title: r.data.title || hostOf(url), description: r.data.description ?? undefined, image: r.data.image ?? undefined, site: r.data.site ?? undefined }, false);
    else setNotice("Added the link. A preview could not be loaded for that site.");
  }, [addItem, patch]);

  const fileAction = useCallback(async (item: Item, mode: "download" | "bambu") => {
    const path = String(item.data.path ?? ""), name = String(item.data.name ?? "file");
    const r = await boardFileLink(boardId, path, name);
    if (!r.ok || !r.data) { setNotice(r.ok ? "Could not open that file." : r.error); return; }
    const threeMf = name.toLowerCase().endsWith(".3mf");
    if (mode === "bambu") {
      window.location.assign(threeMf ? `bambustudio://open?file=${encodeURIComponent(r.data.url)}` : r.data.url);
      setNotice(threeMf ? "Sent to Bambu Studio. If a box asks to allow it, choose Open. If nothing opened, use Download." : "Downloaded. Double-click it in your Downloads folder, or drag it into Bambu Studio. (Bambu Studio can only open 3MF files straight from a link.)");
    } else window.location.assign(r.data.url);
  }, [boardId]);

  function submitDialog(kind: "link" | "video" | "product" | "file", data: Record<string, unknown>, existing?: Item) {
    if (existing) patch(existing.id, data);
    else addItem(kind as Kind, data);
    setDialog(null);
  }

  /* ---------------------------------------------------------------- autosave */
  const flush = useCallback(async () => {
    if (inflight.current) { again.current = true; return; }
    if (interacting.current) { setTimeout(() => void flush(), 400); return; }
    const list = histRef.current.present;
    const { upserts, deletes } = diffItems(savedRef.current, list);
    const vk = viewKey(viewRef.current);
    const viewChanged = savedView.current !== vk;
    if (!upserts.length && !deletes.length && !viewChanged) { setSave("saved"); return; }
    inflight.current = true; setSave("saving"); setSaveError(null);
    // frames first, so a group exists before the items that sit in it
    const ordered = [...upserts].sort((a, b) => (a.kind === "group" ? 0 : 1) - (b.kind === "group" ? 0 : 1));
    const chunks: Item[][] = [];
    for (let i = 0; i < ordered.length; i += 200) chunks.push(ordered.slice(i, i + 200));
    if (!chunks.length) chunks.push([]);
    let failed: string | null = null;
    try {
      for (let c = 0; c < chunks.length; c++) {
        const last = c === chunks.length - 1;
        const res = await saveBoard(boardId, { items: chunks[c], deleted: c === 0 ? deletes : [], view: last ? viewRef.current : null });
        if (!res.ok) { failed = res.error; break; }
        for (const it of chunks[c]) savedRef.current.set(it.id, snapshot([it]).get(it.id)!);
        if (c === 0) for (const id of deletes) savedRef.current.delete(id);
        if (last) savedView.current = vk;
      }
    } catch { failed = "Could not reach the server. Your changes are still here and will be saved when the connection is back."; }
    inflight.current = false;
    if (failed) { setSave("error"); setSaveError(failed); return; }
    const more = again.current; again.current = false;
    const still = diffItems(savedRef.current, histRef.current.present);
    if (more || still.upserts.length || still.deletes.length) { setSave("dirty"); setTimeout(() => void flush(), 300); } else setSave("saved");
  }, [boardId]);

  useEffect(() => {
    const same = diffItems(savedRef.current, hist.present);
    if (!same.upserts.length && !same.deletes.length && savedView.current === viewKey(view)) return;
    setSave((s) => (s === "saving" ? s : "dirty"));
    const t = setTimeout(() => void flush(), 700);
    return () => clearTimeout(t);
  }, [hist.present, view, flush]);

  useEffect(() => {
    if (save !== "error") return;
    const t = setTimeout(() => void flush(), 6000);
    return () => clearTimeout(t);
  }, [save, flush]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (save !== "saved") { e.preventDefault(); e.returnValue = ""; } };
    const hide = () => { if (document.visibilityState === "hidden") void flush(); };
    window.addEventListener("beforeunload", warn); document.addEventListener("visibilitychange", hide);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("visibilitychange", hide); };
  }, [save, flush]);

  /* ---------------------------------------------------------------- private picture addresses */
  const wanted = useMemo(() => [...new Set(items.filter((i) => i.kind === "image").map((i) => String(i.data.path ?? "")).filter(Boolean))], [items]);
  useEffect(() => {
    const missing = wanted.filter((p) => !requested.current.has(p));
    if (!missing.length) return;
    missing.forEach((p) => requested.current.add(p));
    void boardFileUrls(boardId, missing).then((r) => { if (r.ok && r.data) setUrls((m) => ({ ...m, ...r.data })); });
  }, [wanted, boardId]);
  useEffect(() => {
    const t = setInterval(() => { void boardFileUrls(boardId, wanted).then((r) => { if (r.ok && r.data) setUrls((m) => ({ ...m, ...r.data })); }); }, 50 * 60 * 1000);
    return () => clearInterval(t);
  }, [wanted, boardId]);

  /* ---------------------------------------------------------------- wheel, paste, drop */
  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (typing(e.target)) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) setView((v) => zoomAt(v, Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top));
      else setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (typing(e.target) || !boxRef.current) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) { e.preventDefault(); void addFiles(files); return; }
      const text = (e.clipboardData?.getData("text/plain") ?? "").trim();
      if (!text) return;
      e.preventDefault();
      if (!/\s/.test(text) && normalizeUrl(text)) void addUrl(text);
      else addItem("text", { text: text.slice(0, 5000), color: COLORS[0].value });
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [addFiles, addUrl, addItem]);

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    const r = boxRef.current!.getBoundingClientRect();
    const at = screenToWorld(viewRef.current, e.clientX - r.left, e.clientY - r.top);
    const files = [...e.dataTransfer.files];
    if (files.length) { void addFiles(files, at); return; }
    const uri = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    if (uri && normalizeUrl(uri.trim())) void addUrl(uri.trim());
  }

  /* ---------------------------------------------------------------- pointer: pan, move, resize, pinch */
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button > 1) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-ui]")) return;
    const el = boxRef.current!;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()]; const r = el.getBoundingClientRect();
      gRef.current = { t: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, v0: viewRef.current, c0: { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top } };
      interacting.current = true; return;
    }
    const noDrag = target.closest("[data-nodrag]");
    const handleEl = target.closest<HTMLElement>("[data-handle]");
    const itemEl = target.closest<HTMLElement>("[data-item]");
    if (!noDrag && !typing(target)) el.focus({ preventScroll: true });
    if (handleEl) {
      const id = handleEl.closest<HTMLElement>("[data-id]")?.dataset.id; const it = items.find((i) => i.id === id);
      if (!it) return;
      gRef.current = { t: "resize", sx: e.clientX, sy: e.clientY, start: items, id: it.id, handle: handleEl.dataset.handle as Handle, box: { x: it.x, y: it.y, w: it.w, h: it.h }, aspect: it.kind === "image", moved: false };
      interacting.current = true; el.setPointerCapture(e.pointerId); return;
    }
    if (itemEl) {
      const id = itemEl.dataset.item!;
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      let sel = new Set(selRef.current);
      if (additive) { if (sel.has(id)) { sel.delete(id); select(sel); return; } sel.add(id); } else if (!sel.has(id)) sel = new Set([id]);
      select(sel);
      if (noDrag) return;
      gRef.current = { t: "drag", sx: e.clientX, sy: e.clientY, start: items, ids: [...sel], moved: false };
      interacting.current = true; el.setPointerCapture(e.pointerId); return;
    }
    if (noDrag) return;
    gRef.current = { t: "pan", sx: e.clientX, sy: e.clientY, v: viewRef.current, moved: false, shift: e.shiftKey || e.metaKey || e.ctrlKey };
    interacting.current = true; el.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gRef.current; if (!g) return;
    if (g.t === "pinch") {
      if (ptrs.current.size < 2) return;
      const [a, b] = [...ptrs.current.values()]; const r = boxRef.current!.getBoundingClientRect();
      const zoom = clamp(g.v0.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / g.d0), ZOOM_MIN, ZOOM_MAX);
      const w = screenToWorld(g.v0, g.c0.x, g.c0.y); const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
      setView({ zoom, x: cx - w.x * zoom, y: cy - w.y * zoom }); return;
    }
    const dxs = e.clientX - g.sx, dys = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dxs, dys) > 3) g.moved = true;
    if (!g.moved) return;
    const z = viewRef.current.zoom;
    if (g.t === "pan") setView({ ...g.v, x: g.v.x + dxs, y: g.v.y + dys });
    else if (g.t === "drag") { const next = moveItems(g.start, g.ids, dxs / z, dys / z); setHist((h) => replace(h, next)); }
    else if (g.t === "resize") { const b = resizeBox(g.box, g.handle, dxs / z, dys / z, g.aspect); const next = g.start.map((i) => (i.id === g.id ? { ...i, ...b } : i)); setHist((h) => replace(h, next)); }
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    ptrs.current.delete(e.pointerId);
    const g = gRef.current; if (!g) return;
    if (g.t === "pinch") { if (ptrs.current.size < 2) { gRef.current = null; interacting.current = false; } return; }
    gRef.current = null; interacting.current = false;
    try { boxRef.current?.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    if (g.t === "drag" && g.moved) setHist((h) => ({ past: [...h.past, g.start].slice(-HISTORY_LIMIT), present: assignParents(h.present, g.ids), future: [] }));
    else if (g.t === "resize" && g.moved) setHist((h) => ({ past: [...h.past, g.start].slice(-HISTORY_LIMIT), present: h.present, future: [] }));
    else if (g.t === "pan" && !g.moved && !g.shift) select([]);
  }

  /* ---------------------------------------------------------------- keyboard */
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (typing(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if (mod && k === "y") { e.preventDefault(); doRedo(); return; }
    if (mod && k === "d") { e.preventDefault(); duplicateSelected(); return; }
    if (mod && k === "a") { e.preventDefault(); select(histRef.current.present.map((i) => i.id)); return; }
    if (e.key === "Escape") { if (full && !selRef.current.size) setFull(false); select([]); setEditing(null); return; }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeSelected(); return; }
    if (e.key === "Enter" && selRef.current.size === 1) { const id = [...selRef.current][0]; const it = histRef.current.present.find((i) => i.id === id); if (it?.kind === "text") { e.preventDefault(); setEditing(id); } return; }
    if (k === "+" || k === "=") { zoomBy(1.25); return; }
    if (k === "-") { zoomBy(0.8); return; }
    const step = e.shiftKey ? 1 : 8;
    const dir = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[k];
    if (dir && selRef.current.size) { e.preventDefault(); const ids = [...selRef.current]; commitItems((l) => assignParents(moveItems(l, ids, dir[0], dir[1]), ids)); }
  }
  function onFocus(e: React.FocusEvent<HTMLDivElement>) {
    const t = e.target as HTMLElement; const id = t.closest<HTMLElement>("[data-id]")?.dataset.id;
    // Tabbing through the board selects the item that got focus. Mouse clicks already select, so leave those alone.
    if (id && t.matches(":focus-visible") && t.hasAttribute("data-id") && !selRef.current.has(id)) select([id]);
  }

  /* ---------------------------------------------------------------- zoom buttons */
  function zoomBy(f: number) { setView((v) => zoomAt(v, f, size.w / 2, size.h / 2)); }
  const fit = () => setView(fitView(histRef.current.present, size.w, size.h));
  const actual = () => setView((v) => zoomAt(v, 1 / v.zoom, size.w / 2, size.h / 2));

  /* ---------------------------------------------------------------- toolbar actions */
  function addClick(kind: Kind) {
    if (kind === "text") { const it = addItem("text", { text: "", color: COLORS[0].value }); setEditing(it.id); }
    else if (kind === "image") picRef.current?.click();
    else if (kind === "file") fileRef.current?.click();
    else if (kind === "link" || kind === "video" || kind === "product") setDialog({ kind });
    else if (kind === "checklist") addItem("checklist", { title: "Checklist", color: "#ffffff", items: [{ id: "a1", text: "", done: false }] });
    else groupHere();
  }

  const sel = items.filter((i) => selected.has(i.id));
  const one = sel.length === 1 ? sel[0] : null;
  const order = useMemo(() => paintOrder(items), [items]);
  const ctx = one && size.w ? { left: clamp(view.x + one.x * view.zoom, 8, Math.max(8, size.w - 330)), top: clamp(view.y + one.y * view.zoom - 48, 8, Math.max(8, size.h - 50)) } : null;
  const canUndo = hist.past.length > 0, canRedo = hist.future.length > 0;
  const saveText = save === "saved" ? "Saved" : save === "saving" ? "Saving…" : save === "dirty" ? "Saving soon…" : "Not saved";

  return (
    <div className={`bd-wrap${full ? " bd-full" : ""}`}>
      <div className="bd-bar" data-ui role="toolbar" aria-label="Board tools">
        <div className="bd-add">
          {ADD.map((a) => <button key={a.kind} type="button" className="bd-btn" title={a.hint} aria-label={a.hint} onClick={() => addClick(a.kind as Kind)}><span>{a.label}</span></button>)}
        </div>
        <div className="bd-bar-right">
          <button type="button" className="bd-btn" onClick={doUndo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">Undo</button>
          <button type="button" className="bd-btn" onClick={doRedo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">Redo</button>
          <span className={`bd-save bd-save-${save}`} role="status" aria-live="polite" data-testid="save-state">{saveText}{busy ? ` · uploading ${busy}` : ""}</span>
          {save === "error" && <button type="button" className="bd-btn" onClick={() => void flush()}>Retry</button>}
        </div>
      </div>
      {save === "error" && saveError && <div className="error" role="alert">{saveError}</div>}

      <div
        ref={boxRef}
        className="bd-canvas"
        data-testid="board-canvas"
        tabIndex={0}
        role="application"
        aria-label="Board canvas. Use the arrow keys to move the selected item, Delete to remove it, plus and minus to zoom."
        style={{ backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown} onFocus={onFocus}
        onDragOver={(e) => e.preventDefault()} onDrop={onDrop}
      >
        <div className="bd-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          {order.map((it) => {
            const isSel = selected.has(it.id);
            return (
              <ItemView key={it.id} item={it} selected={isSel} single={isSel && selected.size === 1} editing={editing === it.id} zoom={isSel && selected.size === 1 ? view.zoom : 1}
                url={it.kind === "image" ? urls[String(it.data.path ?? "")] : undefined} patch={patch} startEdit={startEdit} stopEdit={stopEdit} fileAction={fileAction} />
            );
          })}
        </div>

        {items.length === 0 && <div className="bd-empty-hint" aria-hidden="true"><b>An empty board</b><span>Add a note, link, video or checklist from the bar above. Paste or drop pictures and files straight onto the board.</span></div>}

        {ctx && one && (
          <div className="bd-ctx" data-ui role="toolbar" aria-label={`Actions for the selected ${one.kind}`} style={{ left: ctx.left, top: ctx.top }}>
            {(one.kind === "text" || one.kind === "checklist" || one.kind === "group") && (
              <span className="bd-swatches" role="group" aria-label="Colour">{COLORS.map((c) => <button key={c.value} type="button" className={`bd-sw${one.data.color === c.value ? " on" : ""}`} style={{ background: c.value }} aria-label={c.name} title={c.name} onClick={() => patch(one.id, { color: c.value })} />)}</span>
            )}
            {one.kind === "text" && <button type="button" className="bd-btn" onClick={() => setEditing(one.id)}>Edit</button>}
            {(one.kind === "link" || one.kind === "video" || one.kind === "product" || one.kind === "file") && <button type="button" className="bd-btn" onClick={() => setDialog({ kind: one.kind as "link", item: one })}>Edit</button>}
            {(one.kind === "link" || one.kind === "video" || one.kind === "product") && typeof one.data.url === "string" && one.data.url && <a className="bd-btn" href={String(one.data.url)} target="_blank" rel="noopener noreferrer">Open ↗</a>}
            {one.kind === "file" && <button type="button" className="bd-btn" onClick={() => void fileAction(one, "download")}>Download</button>}
            {one.kind === "group" && <button type="button" className="bd-btn" onClick={() => commitItems((l) => ungroup(l, one.id))}>Ungroup</button>}
            <button type="button" className="bd-btn" onClick={duplicateSelected}>Duplicate</button>
            {one.kind !== "group" && <><button type="button" className="bd-btn" onClick={() => commitItems((l) => reorder(l, [one.id], "front"))}>Front</button><button type="button" className="bd-btn" onClick={() => commitItems((l) => reorder(l, [one.id], "back"))}>Back</button></>}
            <button type="button" className="bd-btn bd-danger" onClick={removeSelected}>Delete</button>
          </div>
        )}
        {sel.length > 1 && (
          <div className="bd-ctx bd-ctx-top" data-ui role="toolbar" aria-label="Actions for the selected items">
            <span className="bd-count">{sel.length} selected</span>
            <button type="button" className="bd-btn" onClick={groupHere}>Group</button>
            <button type="button" className="bd-btn" onClick={duplicateSelected}>Duplicate</button>
            <button type="button" className="bd-btn bd-danger" onClick={removeSelected}>Delete</button>
          </div>
        )}

        <div className="bd-zoom" data-ui role="group" aria-label="Zoom">
          <button type="button" className="bd-btn" onClick={() => zoomBy(0.8)} aria-label="Zoom out">−</button>
          <button type="button" className="bd-btn" onClick={actual} aria-label="Zoom to 100 percent" data-testid="zoom-level">{Math.round(view.zoom * 100)}%</button>
          <button type="button" className="bd-btn" onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</button>
          <button type="button" className="bd-btn" onClick={fit} aria-label="Fit everything on screen">Fit</button>
          <button type="button" className="bd-btn" onClick={() => setFull((f) => !f)} aria-pressed={full} aria-label={full ? "Leave full screen" : "Full screen"}><Icon name={full ? "close" : "board"} size={16} /></button>
        </div>

        {notice && <div className="bd-notice" data-ui role="status"><span>{notice}</span><button type="button" className="bd-btn" onClick={() => setNotice(null)} aria-label="Dismiss">×</button></div>}
      </div>

      <input ref={picRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-testid="board-picture-input" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void addFiles(f); }} />
      <input ref={fileRef} type="file" multiple hidden data-testid="board-file-input" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void addFiles(f); }} />
      <ItemDialog state={dialog} onClose={() => setDialog(null)} onSubmit={submitDialog} />
    </div>
  );
}
