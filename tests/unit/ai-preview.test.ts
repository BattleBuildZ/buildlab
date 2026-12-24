import { describe, expect, it } from "vitest";
import { checkDisplay, checkPreviewHtml, extractControls, frameDocument, isPreviewPath, previewPath } from "@/lib/ai/preview";

const OK = `<div id="s">0</div><script>let n=0;window.addEventListener("message",e=>{if(e.data.control==="p"){n++;document.getElementById("s").textContent=n}})</script>`;

describe("preview html checks", () => {
  it("accepts a plain self-contained page", () => { expect(checkPreviewHtml(OK).ok).toBe(true); });
  it("refuses network, storage, embeds and escapes", () => {
    for (const bad of [
      `<script>fetch("https://x.test")</script>`, `<script src="a.js"></script>`, `<iframe src="x"></iframe>`, `<img src="https://x.test/a.png">`, `<link rel=stylesheet href=a.css>`,
      `<style>@import url(a.css)</style>`, `<div style="background:url(https://x.test/a.png)"></div>`, `<script>localStorage.setItem("a","b")</script>`, `<script>window.parent.postMessage(1,"*")</script>`,
      `<script>eval("1")</script>`, `<meta http-equiv="refresh" content="0;url=https://x.test">`, `<script>new WebSocket("wss://x")</script>`, `<base href="https://x.test/">`,
    ]) expect(checkPreviewHtml(bad).ok, bad).toBe(false);
  });
  it("allows data: pictures and inline styles", () => { expect(checkPreviewHtml(`<img src="data:image/png;base64,AAAA"><div style="color:red"></div>`).ok).toBe(true); });
  it("refuses empty and oversized pages", () => { expect(checkPreviewHtml("  ").ok).toBe(false); expect(checkPreviewHtml("a".repeat(130_000)).ok).toBe(false); });
});

describe("display size", () => {
  it("keeps whole pixel sizes only", () => {
    expect(checkDisplay({ width: 240, height: 240, label: "Waveshare ESP32-S3 1.54 in" })).toEqual({ ok: true, display: { width: 240, height: 240, label: "Waveshare ESP32-S3 1.54 in" } });
    expect(checkDisplay({ width: 240.5, height: 240, label: "" }).ok).toBe(false);
    expect(checkDisplay({ width: 0, height: 240, label: "" }).ok).toBe(false);
    expect(checkDisplay({ width: 240, height: 99999, label: "" }).ok).toBe(false);
    expect(checkDisplay({ width: "abc", height: 240, label: "" }).ok).toBe(false);
  });
});

describe("preview files and controls", () => {
  it("builds a safe path under preview/", () => {
    expect(previewPath("scoreboard")).toBe("preview/scoreboard.html");
    expect(previewPath("../../etc/passwd")).toBe("preview/passwd.html");
    expect(previewPath("my score board.html")).toBe("preview/my-score-board.html");
    expect(previewPath("///")).toBeNull();
    expect(isPreviewPath("preview/a.html")).toBe(true); expect(isPreviewPath("main.ino")).toBe(false);
  });
  it("reads simulated buttons without running anything", () => {
    const h = `<script type="application/json" id="buildlab-controls">[{"id":"oliver","label":"+ Oliver"},{"id":"bad id","label":"x"},{"id":"undo","label":"Undo point"}]</script>`;
    expect(extractControls(h)).toEqual([{ id: "oliver", label: "+ Oliver" }, { id: "undo", label: "Undo point" }]);
    expect(extractControls("<p>none</p>")).toEqual([]);
    expect(extractControls(`<script id="buildlab-controls">not json</script>`)).toEqual([]);
  });
  it("puts the security policy before the page", () => {
    const d = frameDocument("<b>x</b>", { width: 240, height: 240 });
    expect(d.indexOf("Content-Security-Policy")).toBeLessThan(d.indexOf("<b>x</b>"));
    expect(d).toContain("default-src 'none'"); expect(d).toContain("width:240px");
  });
});

import { parseReply, proposalSchema } from "@/lib/ai/proposal";
import { MOCK_SCOREBOARD, MOCK_SCOREBOARD_HTML } from "@/lib/ai/mock-preview";
import { mockProvider } from "@/lib/ai/providers";

describe("preview proposals", () => {
  it("the built-in scoreboard passes every check", () => {
    expect(checkPreviewHtml(MOCK_SCOREBOARD_HTML)).toEqual({ ok: true });
    expect(proposalSchema.safeParse(MOCK_SCOREBOARD).success).toBe(true);
    expect(extractControls(MOCK_SCOREBOARD_HTML).map((c) => c.label)).toEqual(["+ Oliver", "+ Dara", "Undo point"]);
  });
  it("rejects a preview with a bad size, name or page", () => {
    const base = { ...MOCK_SCOREBOARD };
    expect(proposalSchema.safeParse({ ...base, display: { width: 240.5, height: 240, label: "" } }).success).toBe(false);
    expect(proposalSchema.safeParse({ ...base, file: "///" }).success).toBe(false);
    expect(proposalSchema.safeParse({ ...base, html: "<script>fetch('x')</script>" }).success).toBe(false);
    expect(proposalSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(proposalSchema.safeParse({ ...base, display: { width: 240, height: 240, label: "", pins: [1] } }).success).toBe(false);
  });
  it("is read out of an answer and the words are kept", () => {
    const reply = "Here you go.\n\n```buildlab-proposal\n" + JSON.stringify(MOCK_SCOREBOARD) + "\n```";
    const p = parseReply(reply);
    expect(p.error).toBeNull(); expect(p.proposal?.kind).toBe("preview"); expect(p.prose).toBe("Here you go.");
  });
  it("the test provider only offers it when proposals are allowed", async () => {
    const mk = (sys: string) => mockProvider().complete({ model: "mock-1", system: sys, messages: [{ role: "user", content: "Make a scoreboard" }], maxTokens: 100 });
    expect((await mk("PROPOSALS ARE ALLOWED. LEVEL: beginner")).text).toContain("buildlab-proposal");
    expect((await mk("LEVEL: beginner")).text).not.toContain("buildlab-proposal");
  });
});
