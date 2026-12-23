import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Markdown from "@/components/buildlab/Markdown";
import { parseBlocks, parseInline } from "@/lib/markdown-blocks";

const html = (s: string) => renderToStaticMarkup(createElement(Markdown, { text: s }));

describe("markdown", () => {
  it("renders headings, bold, italics, inline code and lists", () => {
    const h = html("# Title\n\nSome **bold** and *slanted* and `code`.\n\n- one\n- two\n\n1. first\n2. second");
    expect(h).toContain("md-h1"); expect(h).toContain("<strong>bold</strong>"); expect(h).toContain("<em>slanted</em>"); expect(h).toContain("<code>code</code>");
    expect(h).toContain("<ul><li>one</li><li>two</li></ul>"); expect(h).toContain("<ol><li>first</li><li>second</li></ol>");
  });
  it("keeps code blocks as text and never as markup", () => {
    const h = html("```cpp\nint x = 1 < 2;\n<script>alert(1)</script>\n```");
    expect(h).toContain("&lt;script&gt;"); expect(h).not.toContain("<script>");
  });
  it("escapes raw HTML in normal text", () => {
    const h = html("hello <img src=x onerror=alert(1)> there");
    expect(h).not.toContain("<img"); expect(h).toContain("&lt;img");
  });
  it("only links to http and https", () => {
    expect(html("[ok](https://example.com/a)")).toContain('href="https://example.com/a"');
    expect(html("[bad](javascript:alert(1))")).not.toContain("href");
    expect(html("[bad](data:text/html;base64,AAAA)")).not.toContain("href");
  });
  it("keeps line breaks inside a paragraph and does not loop on odd input", () => {
    expect(html("a\nb")).toContain("a<br/>b");
    expect(parseInline("**unclosed and `tick")).toBeTruthy();
    expect(parseBlocks("```\nnever closed").length).toBe(1);
    expect(parseBlocks("").length).toBe(0);
  });
  it("reads nested emphasis inside links without breaking", () => {
    expect(html("[**x**](https://a.b)")).toContain("<a href=\"https://a.b\"");
  });
});
