import { describe, expect, it, vi } from "vitest";
import { anthropicProvider, openaiProvider, mockProvider, getProvider, providerAvailable, availableProviders, costMicros, priceFor, checkBudget, worstCaseMicros, modelFor, aiFlag } from "@/lib/ai/providers";
import { AiError } from "@/lib/ai/types";
import { buildContext, both, type ContextData } from "@/lib/ai/context";
import { systemPrompt } from "@/lib/ai/prompt";
import { parseReply, stepContentDoc, proposedText, newStepsGuide, isStale, type CurrentStep, type StepContentProposal, type NewStepsProposal } from "@/lib/ai/proposal";
import { validateGuideText } from "@/lib/build/guide";
import type { ExBlock, ExCheck } from "@/lib/build/merge";
import type { BuildStep } from "@/lib/build/types";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const req = { model: "m", system: "SYS", messages: [{ role: "user" as const, content: "hi" }], maxTokens: 100 };

describe("providers", () => {
  it("anthropic: sends the key in a header, never the body, and reads text and usage", async () => {
    const f = vi.fn(async () => json({ content: [{ type: "text", text: "Hello " }, { type: "text", text: "there" }], usage: { input_tokens: 12, output_tokens: 3 }, model: "claude-x" }));
    const r = await anthropicProvider({ ANTHROPIC_API_KEY: "sk-ant-secret" }, f as unknown as typeof fetch).complete(req);
    expect(r).toEqual({ text: "Hello there", inputTokens: 12, outputTokens: 3, model: "claude-x" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("sk-ant-secret");
    expect(String(init.body)).not.toContain("sk-ant-secret");
    const sent = JSON.parse(String(init.body));
    expect(sent.system).toBe("SYS"); expect(sent.max_tokens).toBe(100); expect(sent.messages).toEqual([{ role: "user", content: "hi" }]);
  });
  it("openai: system message first, bearer key, reads usage", async () => {
    const f = vi.fn(async () => json({ choices: [{ message: { content: "Hi" } }], usage: { prompt_tokens: 7, completion_tokens: 2 }, model: "gpt-x" }));
    const r = await openaiProvider({ OPENAI_API_KEY: "sk-oa-secret" }, f as unknown as typeof fetch).complete(req);
    expect(r).toEqual({ text: "Hi", inputTokens: 7, outputTokens: 2, model: "gpt-x" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk-oa-secret");
    expect(JSON.parse(String(init.body)).messages[0]).toEqual({ role: "system", content: "SYS" });
  });
  it("maps provider failures to plain messages that never echo the key", async () => {
    const mk = (status: number) => anthropicProvider({ ANTHROPIC_API_KEY: "sk-ant-secret" }, (async () => json({ error: { message: "bad key sk-ant-secret" } }, status)) as unknown as typeof fetch);
    await expect(mk(401).complete(req)).rejects.toMatchObject({ kind: "auth" });
    await expect(mk(429).complete(req)).rejects.toMatchObject({ kind: "rate" });
    const e = (await mk(500).complete(req).catch((x) => x)) as AiError;
    expect(e).toBeInstanceOf(AiError); expect(e.kind).toBe("server");
    const net = anthropicProvider({ ANTHROPIC_API_KEY: "k" }, (async () => { throw new Error("socket sk-ant-secret"); }) as unknown as typeof fetch);
    const ne = (await net.complete(req).catch((x) => x)) as AiError;
    expect(ne.kind).toBe("network"); expect(ne.message).not.toContain("sk-ant-secret");
  });
  it("an empty answer and a missing key are errors, not blank messages", async () => {
    await expect(anthropicProvider({ ANTHROPIC_API_KEY: "k" }, (async () => json({ content: [], usage: {} })) as unknown as typeof fetch).complete(req)).rejects.toMatchObject({ kind: "bad_response" });
    await expect(openaiProvider({}, vi.fn() as unknown as typeof fetch).complete(req)).rejects.toMatchObject({ kind: "auth" });
  });
  it("availability: keys are needed, and the mock is off unless switched on", () => {
    expect(providerAvailable("anthropic", {})).toBe(false);
    expect(providerAvailable("anthropic", { ANTHROPIC_API_KEY: " " })).toBe(false);
    expect(providerAvailable("openai", { OPENAI_API_KEY: "k" })).toBe(true);
    expect(providerAvailable("mock", {})).toBe(false);
    expect(availableProviders({ BUILDLAB_AI_MOCK: "on", OPENAI_API_KEY: "k" })).toEqual(["openai", "mock"]);
    expect(() => getProvider("mock", {})).toThrow(/not switched on/);
    expect(() => getProvider("anthropic", {})).toThrow(/No API key/);
    expect(aiFlag({ BUILDLAB_AI: "on" })).toBe(true); expect(aiFlag({})).toBe(false); expect(aiFlag({ BUILDLAB_AI: "true" })).toBe(false);
    expect(modelFor("openai", "  ", {})).toBe("gpt-4o"); expect(modelFor("openai", null, { BUILDLAB_AI_MODEL_OPENAI: "gpt-z" })).toBe("gpt-z"); expect(modelFor("openai", "mine", {})).toBe("mine");
  });
});

describe("cost and spending limits", () => {
  it("prices tokens per million, rounds up, and prices unknown models high", () => {
    expect(costMicros("claude-sonnet-4-5", 1_000_000, 0, {})).toBe(3_000_000);
    expect(costMicros("claude-sonnet-4-5", 1000, 500, {})).toBe(3000 + 7500);
    expect(costMicros("mock-1", 5000, 5000, {})).toBe(0);
    expect(priceFor("some-new-model", {}).outPerM).toBeGreaterThan(priceFor("claude-sonnet-4-5", {}).outPerM);
    expect(costMicros("x", 1, 1, {})).toBeGreaterThan(0);
  });
  it("prices can be overridden from the environment, and bad JSON is ignored", () => {
    expect(priceFor("acme-1", { BUILDLAB_AI_PRICES: '{"acme":{"in":1,"out":2}}' })).toEqual({ inPerM: 1, outPerM: 2 });
    expect(priceFor("claude-sonnet-4-5", { BUILDLAB_AI_PRICES: "not json" }).inPerM).toBe(3);
  });
  it("blocks when the month's limit is reached or a request could cross it", () => {
    const w = worstCaseMicros("claude-sonnet-4-5", 35_000, 1000, {});
    expect(w).toBeGreaterThan(0);
    expect(checkBudget({ spentMicros: 0, limitCents: 500, worstCaseMicros: w }).ok).toBe(true);
    const full = checkBudget({ spentMicros: 5_000_000, limitCents: 500, worstCaseMicros: 1 });
    expect(full.ok).toBe(false); expect((full as { reason: string }).reason).toMatch(/limit is reached/);
    const near = checkBudget({ spentMicros: 4_999_000, limitCents: 500, worstCaseMicros: 5000 });
    expect(near.ok).toBe(false); expect((near as { reason: string }).reason).toMatch(/could pass/);
    expect(checkBudget({ spentMicros: 0, limitCents: 0, worstCaseMicros: 0 }).ok).toBe(false);
    const ok = checkBudget({ spentMicros: 1_000_000, limitCents: 500, worstCaseMicros: 10 });
    expect(ok).toEqual({ ok: true, remainingMicros: 4_000_000 });
  });
});

const blk = (id: string, type: string, text: string, extra: Partial<ExBlock> = {}): ExBlock => ({ id, type, text, resourceId: null, locator: "", payload: {}, ...extra });
const chk = (id: string, text: string, extra: Partial<ExCheck> = {}): ExCheck => ({ id, text, required: true, kind: "check", unit: null, min: null, max: null, ...extra });
const step = (id: string, title: string, extra: Partial<BuildStep> = {}): BuildStep => ({ id, title, instructions: null, notes: null, estMinutes: null, optional: false, groupId: null, sortKey: "k", revision: 1, archived: false, blocks: [], checks: [], requires: [], completedInV1: false, ...extra });
const S1 = "11111111-1111-4111-8111-111111111111", S2 = "22222222-2222-4222-8222-222222222222";
const data = (over: Partial<ContextData> = {}): ContextData => ({
  project: { id: "p", name: "Stool", description: "A small stool", status: "active", features: ["build", "design"] },
  steps: [step(S1, "Cut the legs", { blocks: [blk("b1", "action", "Cut four legs to length.")], checks: [chk("c1", "Legs are equal")] }), step(S2, "Assemble")],
  selectedStepId: S1, results: { [S1]: { status: "in_progress", checks: { c1: true }, readings: {}, stepRevision: 1, source: "v2", skipReason: null, blockedReason: null, completedAt: null } },
  resourceTitles: [], codeExcerpts: [], hardware: [], cut: [], inventory: [], gpio: [], documents: [], ...over,
});

describe("context builder", () => {
  it("shows both units, calculating the missing one exactly for display only", () => {
    expect(both(450, 17.717)).toBe("450 mm (17.717 in)");
    expect(both(25.4, null)).toBe("25.4 mm (1 in)");
    expect(both(null, 1)).toBe("25.4 mm (1 in)");
    expect(both(null, null)).toBe("(no size)");
  });
  it("includes the project, selected step with progress, cut list in mm and in, and says what it left out", () => {
    const c = buildContext(data({
      cut: [{ name: "Leg", material: "Pine", quantity: 4, note: null, dims: [{ label: "length", mm: 450, inch: 17.717 }, { label: "width", mm: 38, inch: null }] }],
      hardware: [{ name: "M6 bolt", required: 8, acquired: 2, ready: false, notes: null, unitPrice: 0.4, url: null }],
      gpio: [{ signal: "RELAY1", gpio: 4, fn: "output", terminal: "J2-1", status: "assigned", logicVoltage: 3.3 }],
      inventory: [{ name: "ESP32-S3", partNumber: "N16R8", onHand: 3, logicVoltage: 3.3 }], documents: ["Plan.pdf"],
    }));
    expect(c.text).toContain("PROJECT: Stool");
    expect(c.text).toContain("SELECTED STEP");
    expect(c.text).toContain("1 of 1 checks ticked");
    expect(c.text).toContain("Leg x4, Pine: length 450 mm (17.717 in); width 38 mm (1.496 in)");
    expect(c.text).toContain("GPIO4: RELAY1");
    expect(c.text).toContain("ESP32-S3 (N16R8): 3 on hand");
    expect(c.text).toContain("Plan.pdf");
    const names = c.manifest.map((m) => m.section);
    expect(names).toEqual(expect.arrayContaining(["Project", "Selected step", "Steps", "Cut list", "GPIO assignments", "Reference documents"]));
    expect(c.truncated).toBe(false);
  });
  it("stays inside the size budget, shortens lists, and reports it in the manifest", () => {
    const many = Array.from({ length: 400 }, (_, i) => ({ name: `Part number ${i} with a long description to use space`, material: "Birch plywood", quantity: 2, note: "x".repeat(100), dims: [{ label: "l", mm: 100 + i, inch: null }] }));
    const c = buildContext(data({ cut: many }), 12_000);
    expect(c.chars).toBeLessThanOrEqual(12_500);
    const cut = c.manifest.find((m) => m.section === "Cut list")!;
    expect(cut.total).toBe(400); expect(cut.included).toBeLessThan(400); expect(cut.note).toMatch(/shortened|left out/);
    expect(c.truncated).toBe(true);
  });
  it("shortens one oversized code file rather than dropping it", () => {
    const c = buildContext(data({ codeExcerpts: [{ title: "Big.ino", revision: 2, text: "int x;\n".repeat(5000) }] }));
    expect(c.text).toContain("Big.ino (version 2)");
    expect(c.manifest.find((m) => m.section === "Code")!.included).toBe(1);
  });
  it("notes when no step is selected and marks steps needing review", () => {
    const c = buildContext(data({ selectedStepId: null, results: { [S1]: { status: "done", checks: {}, readings: {}, stepRevision: 0, source: "v2", skipReason: null, blockedReason: null, completedAt: "x" } } }));
    expect(c.manifest.find((m) => m.section === "Selected step")!.note).toBe("no step selected");
    expect(c.text).toContain("done, review needed");
  });
});

describe("system prompt", () => {
  const p = (mode: "ask" | "suggest" | "apply", level: "beginner" | "intermediate" | "advanced", stepId: string | null = S1) => systemPrompt({ mode, level, projectContext: "CTX", stepId, stepRevision: 3 });
  it("states the safety rules, both units, and the level", () => {
    const s = p("ask", "beginner");
    expect(s).toMatch(/never turn on equipment, upload firmware, buy anything, tick checks, finish steps or mark a test as passed/);
    expect(s).toMatch(/millimetres and inches/);
    expect(s).toContain("LEVEL: beginner"); expect(p("ask", "advanced")).toContain("LEVEL: advanced"); expect(p("ask", "intermediate")).toContain("LEVEL: intermediate");
    expect(s).toContain("CTX"); expect(s).toContain(`SELECTED STEP ID: ${S1} (revision 3)`);
    expect(p("ask", "beginner", null)).toContain("NO STEP IS SELECTED");
  });
  it("only describes the proposal format when proposals are allowed", () => {
    expect(p("ask", "beginner")).toContain("PROPOSALS ARE NOT ALLOWED"); expect(p("ask", "beginner")).not.toContain("buildlab-proposal");
    expect(p("suggest", "beginner")).toContain("PROPOSALS ARE ALLOWED"); expect(p("suggest", "beginner")).toContain("buildlab-proposal");
    expect(p("apply", "beginner")).toContain("PROPOSALS ARE ALLOWED");
  });
});

const wrap = (o: unknown) => "Here you go.\n\n```buildlab-proposal\n" + JSON.stringify(o) + "\n```\n";
const good: StepContentProposal = { kind: "step_content", title: "Clearer", summary: "s", step: { blocks: [{ type: "action", text: "Cut the legs." }], checks: [{ text: "Legs equal", required: true }] } };

describe("proposal parsing and validation", () => {
  it("separates the words from one proposal", () => {
    const r = parseReply(wrap(good));
    expect(r.proposal?.kind).toBe("step_content"); expect(r.prose).toBe("Here you go."); expect(r.error).toBeNull();
  });
  it("a reply without a proposal is just words", () => { const r = parseReply("Use a sharp saw."); expect(r).toMatchObject({ proposal: null, error: null, prose: "Use a sharp saw." }); });
  it("unreadable JSON saves nothing but keeps the words", () => {
    const r = parseReply("Words\n```buildlab-proposal\n{nope\n```");
    expect(r.proposal).toBeNull(); expect(r.error).toMatch(/could not be read/); expect(r.prose).toBe("Words");
  });
  it.each([
    ["completion fields", { ...good, completed: true }],
    ["a result inside the step", { ...good, step: { ...good.step, passed: true } }],
    ["a test result", { ...good, result: "pass" }],
    ["an unknown kind", { kind: "run_equipment", title: "x" }],
    ["a resource block authored by the model", { ...good, step: { blocks: [{ type: "resource", text: "x" }], checks: [] } }],
    ["an empty step", { ...good, step: { blocks: [], checks: [] } }],
    ["a script", { ...good, step: { blocks: [{ type: "text", text: "<script>alert(1)</script>" }], checks: [] } }],
    ["an event handler", { ...good, step: { blocks: [{ type: "text", text: '<img src=x onerror="x()">' }], checks: [] } }],
    ["a block with extra fields", { ...good, step: { blocks: [{ type: "text", text: "a", resource_id: "r" }], checks: [] } }],
    ["a check carrying a value", { ...good, step: { blocks: [{ type: "text", text: "a" }], checks: [{ text: "a", required: true, checked: true }] } }],
    ["too many steps", { kind: "new_steps", title: "t", steps: Array.from({ length: 13 }, () => ({ title: "s", blocks: [{ type: "text", text: "a" }], checks: [] })) }],
  ])("rejects %s", (_n, o) => {
    const r = parseReply(wrap(o));
    expect(r.proposal).toBeNull(); expect(r.error).toMatch(/not accepted/); expect(r.prose).toBe("Here you go.");
  });
  it("names the forbidden field", () => { expect(parseReply(wrap({ ...good, completed: true })).error).toMatch(/not allowed to use \(completed\)/); });
  it("only the first of several proposals is used", () => { const r = parseReply(wrap(good) + wrap({ ...good, title: "Second" })); expect(r.proposal?.title).toBe("Clearer"); expect(r.extra).toBe(1); });
});

describe("applying a step_content proposal", () => {
  let n = 0; const newId = () => `new-${++n}`;
  const cur: CurrentStep = {
    title: "Cut", revision: 4,
    blocks: [blk("b-res", "resource", "Sketch v2", { resourceId: "r1", locator: "lines 1-4", payload: { x: 1 } }), blk("b1", "action", "Cut the legs."), blk("b2", "text", "Old text that will go."), blk("b-media", "media", "photo")],
    checks: [chk("c1", "Legs equal"), chk("c2", "Old check"), chk("c-read", "Seat height", { kind: "reading", unit: "mm", min: 440, max: 460 })],
  };
  it("keeps linked resources, media and readings in place, and reuses ids for unchanged wording", () => {
    const p: StepContentProposal = { kind: "step_content", title: "t", summary: "", step: { blocks: [{ type: "warning", text: "Wear eye protection." }, { type: "action", text: "  Cut the legs. " }], checks: [{ text: "Legs equal", required: true }, { text: "Edges sanded", required: false }] } };
    const d = stepContentDoc(cur, p, newId);
    expect(d.blocks.map((b) => b.id)).toEqual(["b-res", d.blocks[1].id, "b1", "b-media"]);
    expect(d.blocks[1]).toMatchObject({ type: "warning", text: "Wear eye protection." });
    expect(d.blocks[1].id).not.toMatch(/^b/);
    expect(d.blocks.find((b) => b.id === "b-res")).toMatchObject({ type: "resource", resource_id: "r1", locator: "lines 1-4", payload: { x: 1 } });
    expect(d.blocks.some((b) => b.text === "Old text that will go.")).toBe(false);
    expect(d.blocks.find((b) => b.id === "b1")?.text).toBe("Cut the legs.");
    expect(d.checks.map((c) => c.id)).toEqual(["c1", d.checks[1].id, "c-read"]);
    expect(d.checks[0].id).toBe("c1"); expect(d.checks[2].id).toBe("c-read"); expect(d.checks[1].text).toBe("Edges sanded");
    expect(d.checks.find((c) => c.id === "c-read")).toMatchObject({ kind: "reading", unit: "mm", min_value: 440, max_value: 460 });
    expect(d.checks.find((c) => c.text === "Edges sanded")).toMatchObject({ kind: "check", required: false });
    expect(d.checks.some((c) => c.id === "c2")).toBe(false);
    expect(new Set([...d.blocks.map((b) => b.id), ...d.checks.map((c) => c.id)]).size).toBe(d.blocks.length + d.checks.length);
  });
  it("only sets the title when the proposal gives one, and never touches completion data", () => {
    expect(stepContentDoc(cur, good, newId)).not.toHaveProperty("title");
    expect(stepContentDoc(cur, { ...good, step: { ...good.step, title: "New title" } }, newId).title).toBe("New title");
    expect(Object.keys(stepContentDoc(cur, good, newId)).sort()).toEqual(["blocks", "checks"]);
  });
  it("the preview text shows what would be added and removed", () => {
    const t = proposedText(cur, good);
    expect(t).toContain("[action] Cut the legs."); expect(t).not.toContain("Old text"); expect(t).toContain("Sketch v2"); expect(t).toContain("[reading] Seat height");
  });
  it("stale detection: the step must still be at the revision the proposal was written for", () => {
    expect(isStale(4, 4)).toBe(false); expect(isStale(4, 5)).toBe(true); expect(isStale(null, 5)).toBe(true); expect(isStale(4, null)).toBe(true);
  });
});

describe("applying a new_steps proposal", () => {
  const p: NewStepsProposal = { kind: "new_steps", title: "Finish", summary: "", steps: [
    { title: "Sand", blocks: [{ type: "warning", text: "Wear a dust mask." }, { type: "action", text: "Sand to 120 grit." }, { type: "troubleshooting", text: "Rough spots: sand again." }, { type: "note", text: "Work with the grain." }], checks: [{ text: "Smooth to touch", required: true }] },
    { title: "Oil", blocks: [{ type: "text", text: "Wipe on oil." }], checks: [] }] };
  it("becomes a guide the existing import engine accepts, with stable ids and no resources", () => {
    const g = newStepsGuide(p, "abcdef01-2345-4678-9abc-def012345678", "Stool");
    expect(g.ok).toBe(true); if (!g.ok) return;
    expect(g.sourceKey).toBe("ai-abcdef012345");
    const v = validateGuideText(g.text); expect(v.ok).toBe(true);
    if (v.ok) { expect(v.doc.steps.map((s) => s.title)).toEqual(["Sand", "Oil"]); expect(v.doc.steps[0].blocks.map((b) => b.type)).toEqual(["warning", "action", "text", "text"]); expect(v.doc.steps[0].blocks[2].text).toMatch(/^If something goes wrong: /); expect(v.doc.resources).toEqual([]); }
  });
  it("the same proposal always gives the same text, so a repeat apply is recognised", () => {
    expect(newStepsGuide(p, "abcdef01-2345-4678-9abc-def012345678", "Stool")).toEqual(newStepsGuide(p, "abcdef01-2345-4678-9abc-def012345678", "Stool"));
  });
});

describe("mock provider", () => {
  const sys = (mode: string, step = true) => `PROPOSALS ${mode === "ask" ? "ARE NOT ALLOWED" : "ARE ALLOWED"}\nLEVEL: beginner\n${step ? `SELECTED STEP ID: ${S1}` : "NO STEP IS SELECTED."}`;
  const ask = (m: string, system: string) => mockProvider().complete({ model: "mock-1", system, messages: [{ role: "user", content: m }], maxTokens: 500 });
  it("answers in words in Ask mode and refuses to act", async () => {
    const r = await ask("improve this step", sys("ask")); expect(r.text).not.toContain("buildlab-proposal");
    expect((await ask("turn on the saw", sys("ask"))).text).toMatch(/cannot start equipment/);
  });
  it("writes proposals the real validator accepts, in Suggest mode", async () => {
    const a = parseReply((await ask("rewrite this step", sys("suggest"))).text); expect(a.proposal?.kind).toBe("step_content");
    const b = parseReply((await ask("add steps for finishing", sys("suggest"))).text); expect(b.proposal?.kind).toBe("new_steps");
    const c = parseReply((await ask("rewrite this", sys("suggest", false))).text); expect(c.proposal?.kind).toBe("new_steps");
  });
});
