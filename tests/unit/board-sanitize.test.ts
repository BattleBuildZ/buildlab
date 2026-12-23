import { describe, expect, it } from "vitest";
import { cleanItem } from "@/lib/board-sanitize";

const uid = "11111111-1111-1111-1111-111111111111";
const base = { id: "22222222-2222-4222-8222-222222222222", x: 0, y: 0, w: 200, h: 100, z: 0, parentId: null };

describe("cleanItem", () => {
  it("accepts a note and drops keys it does not know", () => {
    const r = cleanItem({ ...base, kind: "text", data: { text: "hi", color: "#fff3c4", script: "<script>" } }, uid);
    expect(r.ok && r.item.data).toEqual({ text: "hi", color: "#fff3c4" });
  });
  it("only accepts http and https links", () => {
    expect(cleanItem({ ...base, kind: "link", data: { url: "javascript:alert(1)" } }, uid).ok).toBe(false);
    expect(cleanItem({ ...base, kind: "link", data: { url: "https://example.com", image: "javascript:x" } }, uid).ok).toBe(false);
    expect(cleanItem({ ...base, kind: "link", data: { url: "https://example.com", title: "T", image: "https://example.com/a.png" } }, uid).ok).toBe(true);
    expect(cleanItem({ ...base, kind: "product", data: { name: "Bolt", url: "" } }, uid).ok).toBe(true);
  });
  it("only accepts a file stored in this person's own boards folder", () => {
    expect(cleanItem({ ...base, kind: "image", data: { path: `${uid}/boards/b1/abc-a.png` } }, uid).ok).toBe(true);
    for (const p of [`22222222-0000-0000-0000-000000000000/boards/b1/a.png`, `${uid}/projects/p1/a.png`, `${uid}/boards/../projects/a.png`, ""]) expect(cleanItem({ ...base, kind: "file", data: { path: p } }, uid).ok).toBe(false);
  });
  it("checks the video id, sizes, kinds and group parents", () => {
    expect(cleanItem({ ...base, kind: "video", data: { url: "https://youtu.be/dQw4w9WgXcQ", videoId: "dQw4w9WgXcQ" } }, uid).ok).toBe(true);
    expect(cleanItem({ ...base, kind: "video", data: { url: "https://youtu.be/dQw4w9WgXcQ", videoId: "bad" } }, uid).ok).toBe(false);
    expect(cleanItem({ ...base, kind: "nope", data: {} }, uid).ok).toBe(false);
    expect(cleanItem({ ...base, w: 5, kind: "text", data: {} }, uid).ok).toBe(false);
    expect(cleanItem({ ...base, kind: "text", data: { text: "x".repeat(5001) } }, uid).ok).toBe(false);
    expect(cleanItem({ ...base, x: NaN, kind: "text", data: {} }, uid).ok).toBe(false);
    expect(cleanItem({ ...base, parentId: "not-a-uuid", kind: "text", data: {} }, uid).ok).toBe(false);
  });
  it("accepts a checklist and limits its rows", () => {
    const row = (i: number) => ({ id: `r${i}`, text: "x", done: i % 2 === 0 });
    expect(cleanItem({ ...base, kind: "checklist", data: { title: "To do", items: [row(1), row(2)] } }, uid).ok).toBe(true);
    expect(cleanItem({ ...base, kind: "checklist", data: { items: Array.from({ length: 201 }, (_, i) => row(i)) } }, uid).ok).toBe(false);
  });
});
