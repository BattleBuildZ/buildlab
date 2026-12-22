import { type Doc, type DocBlock, type DocCheck, type DocResource, type DocStep, type Locator, type ResourceKind, formatLocator, slug, unsafePath, hasActiveContent } from "./guide";

export type SplitRule = "h1" | "h2" | "h3" | "numbered" | "none";
export const SPLIT_LABEL: Record<SplitRule, string> = { h1: "Each # heading is a step", h2: "Each ## heading is a step", h3: "Each ### heading is a step", numbered: "Each top-level numbered line is a step", none: "Everything is one step" };

const WARN = /^(?:\[!(?:warning|caution|danger|important)\]|\**\s*(?:warning|caution|danger)\s*\**\s*[:!-])\s*/i;
const NOTE = /^(?:\[!note\]|\**\s*note\s*\**\s*:)\s*/i;
// "- [ ] Black grids printed [x6]" is a counter with a target of 6.
const COUNT_TAIL = /\s*\[\s*[x×]\s*(\d{1,4})\s*\]\s*$/i;
const URL_LINE = /^<?(https?:\/\/[^\s>]+)>?$/i;

// Reads a time or page out of a pasted link: ?t=95 or &t=1m35s, #page=4, #section.
export function linkInfo(url: string): { kind: ResourceKind; locator?: Locator } {
  let u: URL;
  try { u = new URL(url); } catch { return { kind: "link" }; }
  const host = u.hostname.replace(/^www\./, "");
  const loc: Locator = {};
  const t = u.searchParams.get("t") ?? u.searchParams.get("start");
  if (t) {
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t);
    if (m && (m[1] || m[2] || m[3])) loc.from_s = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  }
  const pg = /(?:^#|&)page=(\d{1,5})/.exec(u.hash);
  if (pg) loc.page = Number(pg[1]);
  else if (u.hash.length > 1 && !/=/.test(u.hash)) loc.section = decodeURIComponent(u.hash.slice(1)).slice(0, 120);
  const locator = Object.keys(loc).length ? loc : undefined;
  if (host === "youtu.be" || host.endsWith("youtube.com") || host === "vimeo.com") return { kind: "video", locator };
  if (/\.pdf$/i.test(u.pathname)) return { kind: "pdf", locator };
  if (/\.(png|jpe?g|webp|gif)$/i.test(u.pathname)) return { kind: "image", locator };
  return { kind: "link", locator };
}

type Raw = { title: string; level: number; group?: string; lines: string[]; start: number };

// Splits pasted text or Markdown into steps. Nothing is dropped: text before the first heading becomes an "Overview" step,
// deeper headings become sections inside a step, and the original is kept by the caller.
export function parseMarkdown(src: string, opts: { sourceKey: string; split?: SplitRule; projectTitle?: string }): Doc {
  const split = opts.split ?? "h2";
  const lines = src.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "").split("\n");
  const warnings: string[] = [];
  let title = opts.projectTitle?.trim() || "";
  const raws: Raw[] = [];
  let cur: Raw | null = null;
  let group: string | undefined;
  const level = split === "h1" ? 1 : split === "h2" ? 2 : split === "h3" ? 3 : 0;
  let inFence = false;
  const lead: string[] = [];
  const headingCount = lines.filter((l) => /^#{1}\s+\S/.test(l)).length;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const h = !inFence ? /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line) : null;
    if (h && level > 0) {
      const lv = h[1].length, text = h[2].trim();
      if (lv < level) {
        if (lv === 1 && headingCount === 1 && !title) { title = text; return; }
        if (lv === 1 && !title && raws.length === 0 && !cur) { title = text; return; }
        group = text; cur = null; return;
      }
      if (lv === level) { cur = { title: text, level: lv, group, lines: [], start: i + 1 }; raws.push(cur); return; }
    }
    if (split === "numbered" && !inFence) {
      const n = /^(\d+)[.)]\s+(.*)$/.exec(line);
      if (n) { cur = { title: n[2].trim().slice(0, 80), level: 0, group, lines: [n[2].trim()], start: i + 1 }; raws.push(cur); return; }
    }
    if (cur) cur.lines.push(line); else lead.push(line);
  });
  if (split === "none") { raws.length = 0; raws.push({ title: title || "Instructions", level: 0, lines: [...lead], start: 1 }); lead.length = 0; }
  if (lead.some((l) => l.trim())) raws.unshift({ title: "Overview", level: 0, lines: lead, start: 1 });
  if (raws.length === 0 && src.trim()) raws.push({ title: title || "Instructions", level: 0, lines: lines, start: 1 });

  const resources: DocResource[] = [];
  const usedStep = new Set<string>();
  const steps: DocStep[] = raws.map((r) => {
    let sid = slug(r.title);
    for (let n = 2; usedStep.has(sid); n++) sid = `${slug(r.title)}-${n}`;
    usedStep.add(sid);
    const step: DocStep = { id: sid, title: r.title.slice(0, 190) || "Step", ...(r.group ? { group: r.group.slice(0, 120) } : {}), requires: [], blocks: [], checks: [] };
    parseBody(r.lines, step, resources, warnings);
    return step;
  });
  if (!steps.length) warnings.push("Nothing to import: the text is empty.");
  return { sourceKey: opts.sourceKey, projectTitle: title || "Imported guide", resources, steps, unstructured: true, warnings };
}

function parseBody(lines: string[], step: DocStep, resources: DocResource[], warnings: string[]) {
  let para: string[] = [];
  let list: string[] = [];
  let action: string[] | null = null;
  let quote: string[] = [];
  let code: string[] | null = null;
  let bn = 0, cn = 0;
  const bid = () => `${step.id}-b${++bn}`;
  const push = (b: Omit<DocBlock, "id">) => step.blocks.push({ id: bid(), ...b });
  const flushPara = () => { if (para.length) { push({ type: "text", text: para.join("\n").trim() }); para = []; } };
  const flushList = () => { if (list.length) { push({ type: "text", text: list.join("\n") }); list = []; } };
  const flushAction = () => { if (action) { push({ type: "action", text: action.join(" ").replace(/\s+/g, " ").trim() }); action = null; } };
  const flushQuote = () => {
    if (!quote.length) return;
    const t = quote.join("\n").trim();
    if (WARN.test(t)) push({ type: "warning", text: t.replace(WARN, "").trim() || t });
    else if (NOTE.test(t)) push({ type: "note", text: t.replace(NOTE, "").trim() || t });
    else push({ type: "text", text: t });
    quote = [];
  };
  const flushAll = () => { flushPara(); flushList(); flushAction(); flushQuote(); };
  const media = (kind: ResourceKind, title: string, ref: { url?: string; path?: string }, locator?: Locator, alt?: string) => {
    let rid = resources.find((r) => (ref.url && r.url === ref.url) || (ref.path && r.path === ref.path))?.id;
    if (!rid) {
      rid = `media-${resources.length + 1}`;
      resources.push({ id: rid, kind, title: title.slice(0, 190) || (ref.url ?? ref.path ?? "Media"), ...(ref.url ? { url: ref.url } : {}), ...(ref.path ? { path: ref.path } : {}) });
    }
    push({ type: "media", text: alt || title, resourceId: rid, payload: { kind }, ...(locator ? { locator: formatLocator(locator) } : {}) });
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (code) { if (/^\s*```/.test(line)) { push({ type: "text", text: code.join("\n"), payload: { code: true } }); code = null; } else code.push(raw); continue; }
    if (/^\s*```/.test(line)) { flushAll(); code = []; continue; }
    if (!line.trim()) { flushPara(); flushList(); flushQuote(); if (action) { flushAction(); } continue; }
    const hd = /^(#{1,6})\s+(.*)$/.exec(line);
    if (hd) { flushAll(); push({ type: "text", text: hd[2].trim(), payload: { heading: hd[1].length } }); continue; }
    const q = /^\s*>\s?(.*)$/.exec(line);
    if (q) { flushPara(); flushList(); flushAction(); quote.push(q[1]); continue; }
    flushQuote();
    const num = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (num) { flushPara(); flushList(); flushAction(); action = [num[2].trim()]; continue; }
    const chk = /^\s*[-*+]\s+\[( |x|X)\]\s+(.*)$/.exec(line);
    if (chk) { flushPara(); flushList(); flushAction(); { const raw = chk[2].trim(); const ct = COUNT_TAIL.exec(raw); const n = ct ? Number(ct[1]) : 0;
      if (ct && n >= 1 && n <= 9999) step.checks.push({ id: `${step.id}-c${++cn}`, text: raw.slice(0, ct.index).trim().slice(0, 480) || raw.slice(0, 480), required: true, kind: "count", min: n } as DocCheck);
      else step.checks.push({ id: `${step.id}-c${++cn}`, text: raw.slice(0, 480), required: true } as DocCheck); }
      continue; }
    const bul = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bul) { flushPara(); flushAction(); list.push(`• ${bul[1].trim()}`); continue; }
    const img = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/.exec(line.trim());
    if (img) {
      flushAll();
      const src = img[2];
      if (/^https?:\/\//i.test(src)) media("image", img[1], { url: src }, undefined, img[1]);
      else { const bad = unsafePath(src); if (bad) warnings.push(`Image "${src}" skipped: ${bad}`); else { media("image", img[1] || src, { path: src }, undefined, img[1]); warnings.push(`Image "${src}" is a file path. Add the file when you review the import.`); } }
      continue;
    }
    const url = URL_LINE.exec(line.trim());
    if (url) { flushAll(); const info = linkInfo(url[1]); media(info.kind, url[1], { url: url[1] }, info.locator); continue; }
    if (action) { action.push(line.trim()); continue; }
    if (WARN.test(line.trim()) && !para.length) { flushList(); push({ type: "warning", text: line.trim().replace(WARN, "").trim() || line.trim() }); continue; }
    flushList();
    para.push(line.trim());
  }
  if (code) push({ type: "text", text: code.join("\n"), payload: { code: true } });
  flushAll();
  if (step.blocks.length === 0 && step.checks.length === 0) { /* a heading with nothing under it is still a step */ }
  for (const b of step.blocks) if (hasActiveContent(b.text)) warnings.push(`Step "${step.title}" contains text that looks like a script. It will be shown as plain text only.`);
}
