"use client";

import { useState } from "react";
import Modal from "@/components/Modal";
import { ErrorLine } from "@/components/project/ui";
import { linkPreview, youTubeInfo } from "@/lib/actions/board-canvas";
import { hostOf, normalizeUrl, type Item } from "@/lib/board-model";

export type DialogState = null | { kind: "link" | "video" | "product" | "file"; item?: Item };
const s = (v: unknown) => (typeof v === "string" ? v : "");

// One small form for adding or editing a link, YouTube video or product (and renaming a file).
// Looking up a page's title and picture is best effort: if the site cannot be read, the link is still added.
export default function ItemDialog({ state, onClose, onSubmit }: { state: DialogState; onClose: () => void; onSubmit: (kind: "link" | "video" | "product" | "file", data: Record<string, unknown>, existing?: Item) => void }) {
  const [f, setF] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const kind = state?.kind;
  const [seen, setSeen] = useState<DialogState>(null);
  if (seen !== state) {
    setSeen(state);
    if (state) {
      const d = state.item?.data ?? {};
      setF({ url: s(d.url), title: s(d.title), description: s(d.description), name: s(d.name), price: s(d.price), store: s(d.store), notes: s(d.notes), image: s(d.image), site: s(d.site) });
      setError(null); setNote(null); setBusy(false);
    }
  }
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function fillFromLink() {
    const url = normalizeUrl(f.url ?? "");
    if (!url) { setError("Enter a web address first."); return; }
    setBusy(true); setError(null); setNote(null);
    const r = await linkPreview(url);
    setBusy(false);
    if (!r.ok || !r.data) { setError(r.ok ? "Nothing found." : r.error); return; }
    const p = r.data;
    setF((x) => ({ ...x, url: p.url, name: x.name || p.title || "", title: x.title || p.title || "", description: x.description || p.description || "", image: p.image || x.image, site: p.site || x.site }));
    setNote(p.title ? "Filled in from the page." : "The page has no title to copy.");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!kind) return;
    setError(null); setBusy(true);
    try {
      if (kind === "file") {
        if (!(f.name ?? "").trim()) { setError("Give the file a name."); return; }
        onSubmit("file", { name: f.name.trim().slice(0, 200) }, state?.item); return;
      }
      const url = normalizeUrl(f.url ?? "");
      if (kind === "video") {
        const r = await youTubeInfo(f.url ?? "");
        if (!r.ok || !r.data) { setError(r.ok ? "That is not a YouTube link." : r.error); return; }
        onSubmit("video", { url: r.data.url, videoId: r.data.videoId, title: (f.title ?? "").trim() || r.data.title || "" }, state?.item); return;
      }
      if (kind === "link") {
        if (!url) { setError("Enter a web address, like example.com/page."); return; }
        let data: Record<string, unknown> = { url, title: (f.title ?? "").trim(), description: (f.description ?? "").trim(), image: f.image || undefined, site: f.site || undefined };
        if (!data.title || (!data.image && !state?.item)) {
          const r = await linkPreview(url);
          if (r.ok && r.data) data = { url, title: data.title || r.data.title || hostOf(url), description: data.description || r.data.description || "", image: data.image || r.data.image || undefined, site: data.site || r.data.site || undefined };
          else data = { ...data, title: data.title || hostOf(url) };
        }
        onSubmit("link", data, state?.item); return;
      }
      // product
      if ((f.url ?? "").trim() && !url) { setError("The product link is not a web address."); return; }
      if (!(f.name ?? "").trim() && !url) { setError("Give the product a name, or paste its link."); return; }
      let data: Record<string, unknown> = { name: (f.name ?? "").trim(), url: url ?? undefined, price: (f.price ?? "").trim(), store: (f.store ?? "").trim(), notes: (f.notes ?? "").trim(), image: f.image || undefined };
      if (url && (!data.name || !data.image)) {
        const r = await linkPreview(url);
        if (r.ok && r.data) data = { ...data, name: data.name || r.data.title || hostOf(url), image: data.image || r.data.image || undefined, store: data.store || r.data.site || "" };
        else data = { ...data, name: data.name || hostOf(url) };
      }
      onSubmit("product", data, state?.item);
    } finally { setBusy(false); }
  }

  const title = kind ? `${state?.item ? "Edit" : "Add"} ${{ link: "link", video: "YouTube video", product: "product", file: "file name" }[kind]}` : "";
  return (
    <Modal open={!!state} onClose={onClose} title={title}>
      <form className="stack" onSubmit={submit}>
        {kind === "file" && <div className="field"><label htmlFor="bdd-name">Name</label><input id="bdd-name" className="input" value={f.name ?? ""} maxLength={200} onChange={set("name")} required /></div>}
        {(kind === "link" || kind === "video" || kind === "product") && (
          <div className="field"><label htmlFor="bdd-url">{kind === "video" ? "YouTube address" : kind === "product" ? "Product link (optional)" : "Web address"}</label>
            <input id="bdd-url" className="input" value={f.url ?? ""} maxLength={2000} onChange={set("url")} placeholder={kind === "video" ? "https://www.youtube.com/watch?v=…" : "https://"} required={kind !== "product"} autoComplete="off" /></div>
        )}
        {kind === "link" && <>
          <div className="field"><label htmlFor="bdd-title">Title (filled in from the page if you leave it blank)</label><input id="bdd-title" className="input" value={f.title ?? ""} maxLength={300} onChange={set("title")} /></div>
          <div className="field"><label htmlFor="bdd-desc">Note (optional)</label><textarea id="bdd-desc" className="textarea" rows={2} value={f.description ?? ""} maxLength={600} onChange={set("description")} /></div>
        </>}
        {kind === "video" && <div className="field"><label htmlFor="bdd-vt">Title (optional)</label><input id="bdd-vt" className="input" value={f.title ?? ""} maxLength={300} onChange={set("title")} /></div>}
        {kind === "product" && <>
          <div className="row"><button type="button" className="btn btn-sm" disabled={busy || !(f.url ?? "").trim()} onClick={fillFromLink}>Fill in from the link</button>{note && <span className="hint" role="status">{note}</span>}</div>
          <div className="field"><label htmlFor="bdd-pn">Name</label><input id="bdd-pn" className="input" value={f.name ?? ""} maxLength={200} onChange={set("name")} /></div>
          <div className="row" style={{ gap: 12 }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="bdd-pp">Price</label><input id="bdd-pp" className="input" value={f.price ?? ""} maxLength={40} onChange={set("price")} placeholder="$24.99" /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="bdd-ps">Store</label><input id="bdd-ps" className="input" value={f.store ?? ""} maxLength={100} onChange={set("store")} /></div>
          </div>
          <div className="field"><label htmlFor="bdd-pt">Notes</label><textarea id="bdd-pt" className="textarea" rows={2} value={f.notes ?? ""} maxLength={1000} onChange={set("notes")} /></div>
        </>}
        <ErrorLine error={error} />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Working…" : state?.item ? "Save" : "Add to board"}</button>
        </div>
      </form>
    </Modal>
  );
}
