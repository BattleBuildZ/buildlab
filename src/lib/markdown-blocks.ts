// A small, safe Markdown reader for assistant answers. It only builds a tree of plain nodes; the screen turns that
// into elements, so nothing the assistant writes can ever become raw HTML, a script or a javascript: link.
export type Inline = { t: "text"; v: string } | { t: "code"; v: string } | { t: "b"; c: Inline[] } | { t: "i"; c: Inline[] } | { t: "a"; href: string; c: Inline[] };
export type Block =
  | { t: "p"; lines: Inline[][] }
  | { t: "h"; level: 1 | 2 | 3; c: Inline[] }
  | { t: "ul" | "ol"; items: Inline[][] }
  | { t: "quote"; lines: Inline[][] }
  | { t: "code"; lang: string; v: string };

const SAFE_URL = /^https?:\/\/[^\s<>"]+$/i;
const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\[[^\]\n]+\]\([^)\s]+\))|(\*[^*\s][^*\n]*\*)|(\b_[^_\s][^_\n]*_\b)/;

export function parseInline(s: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let rest = s;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { out.push({ t: "text", v: rest }); break; }
    if (m.index > 0) out.push({ t: "text", v: rest.slice(0, m.index) });
    const tok = m[0];
    if (tok.startsWith("`")) out.push({ t: "code", v: tok.slice(1, -1) });
    else if (tok.startsWith("**") || tok.startsWith("__")) out.push(depth < 3 ? { t: "b", c: parseInline(tok.slice(2, -2), depth + 1) } : { t: "text", v: tok });
    else if (tok.startsWith("[")) {
      const mm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok)!;
      out.push(SAFE_URL.test(mm[2]) && depth < 3 ? { t: "a", href: mm[2], c: parseInline(mm[1], depth + 1) } : { t: "text", v: mm[1] });
    } else out.push(depth < 3 ? { t: "i", c: parseInline(tok.slice(1, -1), depth + 1) } : { t: "text", v: tok });
    rest = rest.slice(m.index + tok.length);
  }
  return out;
}

export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  const startsBlock = (l: string) => /^(#{1,6}\s|```|>\s?|\s*[-*]\s+|\s*\d+[.)]\s+)/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const fence = /^```\s*([\w+-]*)\s*$/.exec(l);
    if (fence) {
      const buf: string[] = []; i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++; // closing fence (or end of text)
      out.push({ t: "code", lang: fence[1], v: buf.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) { out.push({ t: "h", level: Math.min(3, h[1].length) as 1 | 2 | 3, c: parseInline(h[2].trim()) }); i++; continue; }
    if (/^>\s?/.test(l)) {
      const buf: Inline[][] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(parseInline(lines[i++].replace(/^>\s?/, "")));
      out.push({ t: "quote", lines: buf }); continue;
    }
    const ul = /^\s*[-*]\s+/, ol = /^\s*\d+[.)]\s+/;
    if (ul.test(l) || ol.test(l)) {
      const re = ul.test(l) ? ul : ol; const items: Inline[][] = [];
      while (i < lines.length && re.test(lines[i])) items.push(parseInline(lines[i++].replace(re, "").trim()));
      out.push({ t: re === ul ? "ul" : "ol", items }); continue;
    }
    const buf: Inline[][] = [];
    while (i < lines.length && lines[i].trim() && !(buf.length && startsBlock(lines[i]))) buf.push(parseInline(lines[i++].trim()));
    out.push({ t: "p", lines: buf });
  }
  return out;
}
