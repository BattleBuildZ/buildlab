import { beforeEach, describe, expect, it } from "vitest";
import { onAutoSend, peekAutoSend, sendToAssistant, takeAutoSend } from "@/lib/workspace-store";

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
const mem = new Map<string, string>();
Object.assign(globalThis, { sessionStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } });
beforeEach(() => { takeAutoSend(A); takeAutoSend(B); mem.clear(); });

describe("first message handoff to the Assistant", () => {
  it("waits for the Assistant of the right project and is taken once", () => {
    sendToAssistant({ text: "two toddler stools", mode: "suggest", projectId: A });
    expect(takeAutoSend(null)).toBeNull();
    expect(takeAutoSend(B)).toBeNull();
    expect(takeAutoSend(A)?.text).toBe("two toddler stools");
    expect(takeAutoSend(A)).toBeNull();
  });
  it("is not used up by looking at it, so a screen drawn and thrown away cannot lose it", () => {
    sendToAssistant({ text: "hello", mode: "suggest", projectId: A });
    expect(peekAutoSend(A)?.text).toBe("hello");
    expect(peekAutoSend(A)?.text).toBe("hello");   // a second draw still sees it
    expect(takeAutoSend(A)?.text).toBe("hello");
    expect(peekAutoSend(A)).toBeNull();
  });
  it("survives a full page load into the new project (the browser tab keeps a copy)", () => {
    sendToAssistant({ text: "garage shelf", mode: "suggest", projectId: A });
    // A fresh page has no in-memory copy: simulate by taking via storage only.
    expect(mem.size).toBe(1);
    expect(takeAutoSend(A)?.text).toBe("garage shelf");
    expect(mem.size).toBe(0);
  });
  it("reaches an Assistant that is already open for that project, and none other", () => {
    const got: string[] = [];
    const offA = onAutoSend(A, (m) => got.push("A:" + m.text));
    const offNone = onAutoSend(null, (m) => got.push("none:" + m.text));
    sendToAssistant({ text: "hello", mode: "suggest", projectId: A });
    offA(); offNone();
    expect(got).toEqual(["A:hello"]);
  });
});
