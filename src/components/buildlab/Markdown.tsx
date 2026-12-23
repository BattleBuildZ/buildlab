import { Fragment } from "react";
import { parseBlocks, type Block, type Inline } from "@/lib/markdown-blocks";

function Inl({ nodes }: { nodes: Inline[] }) {
  return <>{nodes.map((n, i) => {
    switch (n.t) {
      case "text": return <Fragment key={i}>{n.v}</Fragment>;
      case "code": return <code key={i}>{n.v}</code>;
      case "b": return <strong key={i}><Inl nodes={n.c} /></strong>;
      case "i": return <em key={i}><Inl nodes={n.c} /></em>;
      case "a": return <a key={i} href={n.href} target="_blank" rel="noopener noreferrer"><Inl nodes={n.c} /></a>;
    }
  })}</>;
}
const Lines = ({ lines }: { lines: Inline[][] }) => <>{lines.map((l, i) => <Fragment key={i}>{i > 0 && <br />}<Inl nodes={l} /></Fragment>)}</>;

function B({ b }: { b: Block }) {
  switch (b.t) {
    case "p": return <p><Lines lines={b.lines} /></p>;
    case "h": return <p className={`md-h md-h${b.level}`}><Inl nodes={b.c} /></p>;
    case "ul": return <ul>{b.items.map((it, i) => <li key={i}><Inl nodes={it} /></li>)}</ul>;
    case "ol": return <ol>{b.items.map((it, i) => <li key={i}><Inl nodes={it} /></li>)}</ol>;
    case "quote": return <blockquote><Lines lines={b.lines} /></blockquote>;
    case "code": return <pre className="bl-src md-code" tabIndex={0} aria-label={b.lang ? `${b.lang} code` : "Code"}><code>{b.v}</code></pre>;
  }
}

// Assistant answers shown with formatting (headings, lists, bold, code). Never raw HTML.
export default function Markdown({ text }: { text: string }) {
  return <div className="md">{parseBlocks(text).map((b, i) => <B key={i} b={b} />)}</div>;
}
