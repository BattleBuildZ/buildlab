/* eslint-disable @next/next/no-img-element -- board pictures come from private signed links and other sites, so next/image cannot be used */
"use client";

import { memo, useEffect, useRef, useState } from "react";
import { COLORS, KIND_LABEL, hostOf, newId, type Handle, type Item } from "@/lib/board-model";
import { extOf, fmtBytes } from "@/lib/files";
import { isModelFile } from "@/components/project/ModelOpen";

export type Patch = (id: string, data: Record<string, unknown>, history?: boolean) => void;
type Props = {
  item: Item;
  selected: boolean;
  single: boolean; // the only selected item: show resize handles
  editing: boolean;
  zoom: number;
  url?: string;
  patch: Patch;
  startEdit: (id: string) => void;
  stopEdit: () => void;
  fileAction: (item: Item, mode: "download" | "bambu") => void;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_POS: Record<Handle, { left: string; top: string; cursor: string }> = {
  nw: { left: "0%", top: "0%", cursor: "nwse-resize" }, n: { left: "50%", top: "0%", cursor: "ns-resize" }, ne: { left: "100%", top: "0%", cursor: "nesw-resize" },
  e: { left: "100%", top: "50%", cursor: "ew-resize" }, se: { left: "100%", top: "100%", cursor: "nwse-resize" }, s: { left: "50%", top: "100%", cursor: "ns-resize" },
  sw: { left: "0%", top: "100%", cursor: "nesw-resize" }, w: { left: "0%", top: "50%", cursor: "ew-resize" },
};

function describe(item: Item) {
  const d = item.data;
  const name = str(d.title) || str(d.name) || str(d.text).slice(0, 40) || hostOf(str(d.url));
  return `${KIND_LABEL[item.kind]}${name ? `: ${name}` : ""}`;
}

// A text box that keeps what you type to itself and hands it over when you click away. Keeps typing out of the undo list.
function Field({ value, onCommit, className, placeholder, label, multiline }: { value: string; onCommit: (v: string) => void; className?: string; placeholder?: string; label: string; multiline?: boolean }) {
  const [v, setV] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setV(value); }
  const done = () => { if (v !== value) onCommit(v); };
  return multiline
    ? <textarea data-nodrag className={className} value={v} placeholder={placeholder} aria-label={label} onChange={(e) => setV(e.target.value)} onBlur={done} />
    : <input data-nodrag className={className} value={v} placeholder={placeholder} aria-label={label} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />;
}

function NoteBody({ item, editing, patch, startEdit, stopEdit }: Pick<Props, "item" | "editing" | "patch" | "startEdit" | "stopEdit">) {
  const text = str(item.data.text);
  const [v, setV] = useState(text);
  const [seen, setSeen] = useState(text);
  if (seen !== text) { setSeen(text); setV(text); }
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (editing) { ref.current?.focus(); ref.current?.setSelectionRange(ref.current.value.length, ref.current.value.length); } }, [editing]);
  if (editing) {
    return <textarea ref={ref} data-nodrag className="bd-note-edit" value={v} aria-label="Note text" maxLength={5000} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== text) patch(item.id, { text: v }); stopEdit(); }} onKeyDown={(e) => { if (e.key === "Escape") (e.target as HTMLTextAreaElement).blur(); }} />;
  }
  return <div className="bd-note" onDoubleClick={() => startEdit(item.id)}>{text ? text : <span className="bd-empty">Double-click to write</span>}</div>;
}

function ChecklistBody({ item, patch }: Pick<Props, "item" | "patch">) {
  const rows = (Array.isArray(item.data.items) ? item.data.items : []) as { id: string; text: string; done: boolean }[];
  const done = rows.filter((r) => r.done).length;
  const set = (next: typeof rows) => patch(item.id, { items: next });
  return (
    <div className="bd-check">
      <Field className="bd-title" value={str(item.data.title)} placeholder="Checklist" label="Checklist title" onCommit={(t) => patch(item.id, { title: t })} />
      <div className="bd-hint">{rows.length ? `${done} of ${rows.length} done` : "No items yet"}</div>
      <ul>
        {rows.map((r) => (
          <li key={r.id} className={r.done ? "is-done" : ""}>
            <input data-nodrag type="checkbox" checked={r.done} aria-label={`Done: ${r.text || "item"}`} onChange={(e) => set(rows.map((x) => (x.id === r.id ? { ...x, done: e.target.checked } : x)))} />
            <Field className="bd-row-input" value={r.text} placeholder="Item" label="Checklist item" onCommit={(t) => set(rows.map((x) => (x.id === r.id ? { ...x, text: t } : x)))} />
            <button data-nodrag type="button" className="bd-x" aria-label={`Remove ${r.text || "item"}`} onClick={() => set(rows.filter((x) => x.id !== r.id))}>×</button>
          </li>
        ))}
      </ul>
      <button data-nodrag type="button" className="bd-add" disabled={rows.length >= 200} onClick={() => set([...rows, { id: newId().slice(0, 8), text: "", done: false }])}>+ Add item</button>
    </div>
  );
}

function LinkBody({ item }: { item: Item }) {
  const d = item.data, url = str(d.url), img = str(d.image);
  const [bad, setBad] = useState(false);
  return (
    <div className="bd-link">
      {img && !bad && <img src={img} alt="" draggable={false} referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} />}
      <div className="bd-link-text">
        <strong>{str(d.title) || hostOf(url)}</strong>
        {str(d.description) && <p>{str(d.description)}</p>}
        <a data-nodrag href={url} target="_blank" rel="noopener noreferrer">{str(d.site) || hostOf(url)} ↗</a>
      </div>
    </div>
  );
}

function VideoBody({ item }: { item: Item }) {
  const id = str(item.data.videoId);
  const [play, setPlay] = useState(false);
  return (
    <div className="bd-video">
      <div className="bd-video-bar">{str(item.data.title) || "YouTube video"}</div>
      {play
        ? <iframe data-nodrag src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`} title={str(item.data.title) || "YouTube video"} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        : (
          <button data-nodrag type="button" className="bd-play" onClick={() => setPlay(true)} aria-label={`Play ${str(item.data.title) || "video"}`}>
            <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" draggable={false} loading="lazy" referrerPolicy="no-referrer" />
            <span aria-hidden="true">▶</span>
          </button>
        )}
    </div>
  );
}

function ProductBody({ item }: { item: Item }) {
  const d = item.data, img = str(d.image), url = str(d.url);
  const [bad, setBad] = useState(false);
  return (
    <div className="bd-product">
      {img && !bad && <img src={img} alt="" draggable={false} referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} />}
      <div className="bd-link-text">
        <strong>{str(d.name) || "Product"}</strong>
        <div className="bd-price">{[str(d.price), str(d.store)].filter(Boolean).join(" · ")}</div>
        {str(d.notes) && <p>{str(d.notes)}</p>}
        {url && <a data-nodrag href={url} target="_blank" rel="noopener noreferrer">View product ↗</a>}
      </div>
    </div>
  );
}

function FileBody({ item, fileAction }: Pick<Props, "item" | "fileAction">) {
  const name = str(item.data.name) || "File";
  const size = typeof item.data.size === "number" ? fmtBytes(item.data.size) : "";
  return (
    <div className="bd-file">
      <div className="bd-file-ico" aria-hidden="true">{(extOf(name) || "file").slice(0, 4).toUpperCase()}</div>
      <div className="bd-link-text">
        <strong>{name}</strong>
        <div className="bd-hint">{size}</div>
        <div className="bd-file-actions">
          <button data-nodrag type="button" onClick={() => fileAction(item, "download")}>Download</button>
          {isModelFile(name) && <button data-nodrag type="button" onClick={() => fileAction(item, "bambu")} title={extOf(name) === "3mf" ? "Opens this file in Bambu Studio on this computer." : "Downloads this file so you can open it in Bambu Studio."}>Open in Bambu Studio</button>}
        </div>
      </div>
    </div>
  );
}

function ImageBody({ item, url }: { item: Item; url?: string }) {
  const [bad, setBad] = useState(false);
  const [seen, setSeen] = useState(url);
  if (seen !== url) { setSeen(url); setBad(false); }
  const name = str(item.data.name);
  if (!url || bad) return <div className="bd-img-missing">{url ? "Picture could not load. Reload the page." : "Loading picture…"}</div>;
  return <img className="bd-img" src={url} alt={name} draggable={false} onError={() => setBad(true)} />;
}

function ItemViewBase(p: Props) {
  const { item, selected, single, zoom } = p;
  const d = item.data;
  const bg = item.kind === "text" || item.kind === "checklist" || item.kind === "group" ? str(d.color) || undefined : undefined;
  const style: React.CSSProperties = { left: item.x, top: item.y, width: item.w, height: item.h, ...(item.kind === "group" ? {} : { background: bg }) };
  const isGroup = item.kind === "group";
  const handles = selected && single ? (item.kind === "image" ? HANDLES.filter((h) => h.length === 2) : HANDLES) : [];
  const hs = Math.max(8, 12 / zoom);
  return (
    <div
      className={`bd-item bd-${item.kind}${selected ? " is-sel" : ""}`}
      style={isGroup ? { ...style, background: bg ? `${bg}99` : undefined } : style}
      {...(isGroup ? {} : { "data-item": item.id })}
      role="group"
      aria-label={describe(item)}
      tabIndex={isGroup ? -1 : 0}
      data-id={item.id}
    >
      {isGroup && (
        <div className="bd-group-head" data-item={item.id} tabIndex={0} role="group" aria-label={describe(item)}>
          <Field className="bd-title" value={str(d.title)} placeholder="Group name" label="Group name" onCommit={(t) => p.patch(item.id, { title: t })} />
        </div>
      )}
      {item.kind === "text" && <NoteBody item={item} editing={p.editing} patch={p.patch} startEdit={p.startEdit} stopEdit={p.stopEdit} />}
      {item.kind === "image" && <ImageBody item={item} url={p.url} />}
      {item.kind === "link" && <LinkBody item={item} />}
      {item.kind === "video" && <VideoBody item={item} />}
      {item.kind === "product" && <ProductBody item={item} />}
      {item.kind === "file" && <FileBody item={item} fileAction={p.fileAction} />}
      {item.kind === "checklist" && <ChecklistBody item={item} patch={p.patch} />}
      {handles.map((h) => <span key={h} data-handle={h} className="bd-handle" style={{ left: HANDLE_POS[h].left, top: HANDLE_POS[h].top, width: hs, height: hs, marginLeft: -hs / 2, marginTop: -hs / 2, cursor: HANDLE_POS[h].cursor }} />)}
    </div>
  );
}
export const ItemView = memo(ItemViewBase);
export { COLORS };
