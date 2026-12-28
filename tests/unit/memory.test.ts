import { describe, expect, it } from "vitest";
import { buildContext, type ContextData } from "@/lib/ai/context";
import { MEMORY_MAX, memoryItemSchema, memoryItemsSchema, memoryKey, memoryMm, memoryRow } from "@/lib/ai/memory";
import { parseReply } from "@/lib/ai/proposal";
import { systemPrompt } from "@/lib/ai/prompt";

const ok = (v: unknown) => memoryItemSchema.safeParse(v);

describe("project memory items", () => {
  it("accepts a decision, a note and a measurement given in mm or in inches", () => {
    expect(ok({ kind: "decision", title: "Use 18 mm birch ply", detail: "strong enough" }).success).toBe(true);
    expect(ok({ kind: "note", title: "Must be safe for a toddler" }).success).toBe(true);
    expect(ok({ kind: "measurement", title: "Seat height", mm: 300 }).success).toBe(true);
    expect(ok({ kind: "measurement", title: "Leg width", inch: 1.5 }).success).toBe(true);
  });
  it("a measurement needs exactly one size, and only a measurement has one", () => {
    expect(ok({ kind: "measurement", title: "No size" }).success).toBe(false);
    expect(ok({ kind: "measurement", title: "Both", mm: 10, inch: 1 }).success).toBe(false);
    expect(ok({ kind: "decision", title: "Has size", mm: 10 }).success).toBe(false);
    expect(ok({ kind: "measurement", title: "Zero", mm: 0 }).success).toBe(false);
    expect(ok({ kind: "measurement", title: "Negative", inch: -2 }).success).toBe(false);
    expect(ok({ kind: "measurement", title: "Huge", mm: 1e9 }).success).toBe(false);
  });
  it("refuses blank titles, unknown kinds, extra fields and active content", () => {
    expect(ok({ kind: "note", title: "   " }).success).toBe(false);
    expect(ok({ kind: "idea", title: "x" }).success).toBe(false);
    expect(ok({ kind: "note", title: "x", complete: true }).success).toBe(false);
    expect(ok({ kind: "note", title: "<script>alert(1)</script>" }).success).toBe(false);
  });
  it("converts inches to millimetres exactly, to three decimals", () => {
    expect(memoryMm({ inch: 1.5 })).toBe(38.1);
    expect(memoryMm({ inch: 11.811 })).toBe(299.999);
    expect(memoryMm({ mm: 300 })).toBe(300);
    expect(memoryMm({})).toBeNull();
    expect(memoryRow({ kind: "measurement", title: "Leg", inch: 1.5 })).toEqual({ kind: "measurement", title: "Leg", detail: null, value_mm: 38.1 });
    expect(memoryRow({ kind: "decision", title: "Ply" }).value_mm).toBeNull();
  });
  it("treats the same kind and title as the same item, ignoring case and spacing", () => {
    expect(memoryKey({ kind: "decision", title: " Use  birch PLY " })).toBe(memoryKey({ kind: "decision", title: "use birch ply" }));
    expect(memoryKey({ kind: "decision", title: "x" })).not.toBe(memoryKey({ kind: "note", title: "x" }));
    expect(MEMORY_MAX).toBe(100);
  });
});

describe("memory proposals from the Assistant", () => {
  const fence = (o: unknown) => "Here you go.\n```buildlab-proposal\n" + JSON.stringify(o) + "\n```";
  const good = { kind: "memory_items", title: "Seat", summary: "Two things you said", items: [{ kind: "decision", title: "Birch ply" }, { kind: "measurement", title: "Seat height", mm: 300 }] };
  it("is read from a reply and kept as a proposal", () => {
    const p = parseReply(fence(good));
    expect(p.error).toBeNull();
    expect(p.proposal?.kind).toBe("memory_items");
  });
  it("is refused when empty, too long, or when an item is not allowed", () => {
    expect(memoryItemsSchema.safeParse({ ...good, items: [] }).success).toBe(false);
    expect(memoryItemsSchema.safeParse({ ...good, items: Array.from({ length: 9 }, (_, i) => ({ kind: "note", title: "n" + i })) }).success).toBe(false);
    const bad = parseReply(fence({ ...good, items: [{ kind: "measurement", title: "No size" }] }));
    expect(bad.proposal).toBeNull();
    expect(bad.error).toMatch(/not accepted/);
  });
});

const base: ContextData = {
  project: { id: "p", name: "Stool", description: null, status: "planning", features: [] }, steps: [], selectedStepId: null, results: {},
  resourceTitles: [], codeExcerpts: [], hardware: [], cut: [], inventory: [], gpio: [], documents: [],
};
describe("memory in what the Assistant is shown", () => {
  it("lists memory with every size in mm and in, and says so in the manifest", () => {
    const c = buildContext({ ...base, memory: [{ kind: "decision", title: "Birch ply", detail: "18 mm", mm: null }, { kind: "measurement", title: "Seat height", detail: null, mm: 300 }] });
    expect(c.text).toContain("PROJECT MEMORY");
    expect(c.text).toContain("- decision: Birch ply. 18 mm");
    expect(c.text).toContain("- measurement: Seat height = 300 mm (11.811 in)");
    expect(c.manifest.find((m) => m.section === "Project memory")).toMatchObject({ included: 2, total: 2 });
  });
  it("works without any memory, as before", () => {
    const c = buildContext(base);
    expect(c.text).not.toContain("PROJECT MEMORY");
  });
  it("tells the Assistant how to propose memory only when proposals are allowed", () => {
    const sp = (mode: "ask" | "suggest") => systemPrompt({ mode, level: "beginner", projectContext: "x", stepId: null, stepRevision: null });
    expect(sp("suggest")).toContain('"memory_items"');
    expect(sp("ask")).not.toContain('"memory_items"');
    expect(sp("ask")).toContain("PROJECT MEMORY (below");
  });
});
