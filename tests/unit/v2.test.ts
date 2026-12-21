import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import dust from "@/lib/v2/fixtures/dust-selector.json";
import dustUpdate from "@/lib/v2/fixtures/dust-selector-update.json";
import schemaFile from "@/lib/v2/fixtures/guide.schema.json";
import { DUST_PORTS_INO } from "@/lib/v2/fixtures/dust-ports";
import { featuresForPresets, tabsFor } from "@/lib/v2/features";
import { formatLocator, parseLocator, unsafePath, validateGuide, validateGuideText } from "@/lib/v2/guide";
import { linkInfo, parseMarkdown } from "@/lib/v2/markdown";
import { buildImportPlan, buildAppendPlan, NO_CHOICES, type Choices, type ExBlock, type ExCheck, type ExResource, type ExStep, type ImportState, type RpcPlan } from "@/lib/v2/merge";
import { between, keyAt, spread } from "@/lib/v2/sortkey";
import { TEMPLATES } from "@/lib/v2/templates";
import { v2Enabled, writeTarget } from "@/lib/v2/target";
import { digest } from "@/lib/v2/guide";

// ---------------------------------------------------------------- an in-memory stand-in for the database, applying an RpcPlan the way v2_apply_import does
let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const empty = (): ImportState => ({ steps: [], resources: [], groups: [], map: [], lastDigest: null });
type DocOut = { title?: string; instructions?: string | null; group_id?: string | null; optional?: boolean; blocks?: Record<string, unknown>[]; checks?: Record<string, unknown>[] };
function apply(state: ImportState, rpc: RpcPlan, sourceDigest: string): ImportState {
  const s: ImportState = JSON.parse(JSON.stringify(state));
  for (const g of rpc.groups) if (g.create) s.groups.push({ id: g.id, name: g.name });
  for (const r of rpc.resources) {
    if (r.create) s.resources.push({ id: r.id, kind: r.kind, title: r.title, url: r.url ?? null, path: r.path ?? null, currentRevision: 0, body: null, archived: false });
    if (r.body !== undefined) { const x = s.resources.find((q) => q.id === r.id)!; if (x.body !== r.body) { x.body = r.body; x.currentRevision++; } }
  }
  for (const st of rpc.steps) {
    let ex = s.steps.find((q) => q.id === st.id);
    const d = st.doc as DocOut;
    if (st.create) { ex = { id: st.id, revision: 1, title: String(d.title), group: null, groupId: null, instructions: null, optional: false, archived: false, sortKey: st.sort_key ?? null, blocks: [], checks: [], requires: [] }; s.steps.push(ex); }
    if (!ex) throw new Error("no step");
    if (st.expected_revision !== undefined && st.expected_revision !== ex.revision) throw new Error("conflict");
    if (d.title !== undefined) ex.title = d.title;
    if (d.instructions !== undefined) ex.instructions = d.instructions;
    if (d.optional !== undefined) ex.optional = d.optional;
    if ("group_id" in d) { ex.groupId = d.group_id ?? null; ex.group = s.groups.find((g) => g.id === d.group_id)?.name ?? null; }
    if (d.blocks) ex.blocks = d.blocks.map((b) => ({ id: String(b.id), type: String(b.type), text: String(b.text), resourceId: (b.resource_id as string | null) ?? null, locator: b.locator ? formatLocator(b.locator as never) : "", payload: (b.payload as Record<string, unknown>) ?? {} }) as ExBlock);
    if (d.checks) ex.checks = d.checks.map((c) => ({ id: String(c.id), text: String(c.text), required: Boolean(c.required), kind: (c.kind as "check") ?? "check", unit: null, min: null, max: null }) as ExCheck);
    ex.revision++;
  }
  for (const r of rpc.requires) s.steps.find((q) => q.id === r.step)!.requires = r.requires;
  // jsonb does not keep key order, so store snapshots the way Postgres would hand them back.
  const jsonb = (v: unknown): unknown => (Array.isArray(v) ? v.map(jsonb) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)).map(([k, x]) => [k, jsonb(x)])) : v);
  for (const m of rpc.map) { const i = s.map.findIndex((x) => x.type === m.type && x.externalId === m.external_id); const row = { type: m.type as never, externalId: m.external_id, internalId: m.internal_id, snapshot: jsonb(m.snapshot), digest: m.digest }; if (i >= 0) s.map[i] = row; else s.map.push(row); }
  s.lastDigest = sourceDigest;
  return s;
}
const files = { "references/DustPorts.ino": DUST_PORTS_INO };
function run(state: ImportState, doc: ReturnType<typeof parseMarkdown>, over: Partial<Choices> = {}, f: Record<string, string> = files, dest: Parameters<typeof buildImportPlan>[0]["dest"] = { mode: "sequence", after: "end" }) {
  return buildImportPlan({ state, doc, files: f, dest, choices: { ...NO_CHOICES, ...over }, sourceDigest: "d", newId: uid });
}
const docOf = (j: unknown) => { const v = validateGuide(j); if (!v.ok) throw new Error(JSON.stringify(v.errors)); return v.doc; };

describe("sort keys", () => {
  it("always finds a key between two others, however many times", () => {
    let keys = ["k0000010", "k0000020"];
    for (let i = 0; i < 300; i++) {
      const at = (i * 7) % (keys.length + 1);
      const k = keyAt(keys, at);
      keys = [...keys.slice(0, at), k, ...keys.slice(at)];
    }
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("places at the ends and spreads in order", () => {
    expect(between(null, "k0000010") < "k0000010").toBe(true);
    expect(between("k0000010", null) > "k0000010").toBe(true);
    const s = spread("a", "b", 5);
    expect([...s].sort()).toEqual(s);
    expect(() => between("b", "a")).toThrow();
  });
  it("keys that differ by a trailing zero still work", () => { const k = between("k0000010", "k0000020"); expect(k > "k0000010" && k < "k0000020").toBe(true); });
});

describe("locators", () => {
  it("reads and writes page, time, lines, section and pins", () => {
    expect(parseLocator("page=4")).toEqual({ page: 4 });
    expect(parseLocator("t=95-120")).toEqual({ from_s: 95, to_s: 120 });
    expect(parseLocator("lines=10-20; pins=D2,D3")).toEqual({ lines: [10, 20], pins: ["D2", "D3"] });
    expect(formatLocator(parseLocator("page=4; t=95"))).toBe("page=4; t=95");
    expect(parseLocator("page=0")).toBeNull();
    expect(parseLocator("t=50-10")).toBeNull();
    expect(parseLocator("nonsense")).toBeNull();
  });
  it("takes a time or page out of a pasted link", () => {
    expect(linkInfo("https://www.youtube.com/watch?v=abc&t=95")).toEqual({ kind: "video", locator: { from_s: 95 } });
    expect(linkInfo("https://youtu.be/abc?t=1m30s").locator).toEqual({ from_s: 90 });
    expect(linkInfo("https://example.com/manual.pdf#page=4")).toEqual({ kind: "pdf", locator: { page: 4 } });
    expect(linkInfo("https://example.com/guide#wiring").locator).toEqual({ section: "wiring" });
  });
});

describe("guide validation", () => {
  it("accepts the supplied fixtures and they match the supplied schema file", () => {
    expect(validateGuide(dust).ok).toBe(true);
    expect(validateGuide(dustUpdate).ok).toBe(true);
    expect(schemaFile.additionalProperties).toBe(false);
    expect(readFileSync("tests/fixtures/v2/references/DustPorts.ino", "utf8")).toBe(DUST_PORTS_INO);
  });
  it("reports specific errors by step and field", () => {
    const text = (r: ReturnType<typeof validateGuide>) => (r.ok ? "" : r.errors.map((e) => `${e.stepId}|${e.path}|${e.message}`).join("\n"));
    const shape = JSON.parse(JSON.stringify(dust));
    shape.steps[2].blocks[0].type = "text";
    expect(text(validateGuide(shape))).toContain("test|steps[2].blocks[0].resourceId|Only a resource block");
    const refs = JSON.parse(JSON.stringify(dust));
    refs.steps[1].requires = ["nope"];
    refs.steps[1].blocks[0].resourceId = "ghost";
    const msgs = text(validateGuide(refs));
    expect(msgs).toContain('wire|steps[1].requires[0]|Unknown step "nope"');
    expect(msgs).toContain('wire|steps[1].blocks[0].resourceId|Unknown resource "ghost"');
  });
  it("rejects duplicate ids, loops, bad locators, unknown fields, versions and unsafe content", () => {
    const base = () => JSON.parse(JSON.stringify(dust));
    const dupStep = base(); dupStep.steps[1].id = "prepare";
    expect(JSON.stringify((validateGuide(dupStep) as { errors: unknown }).errors)).toContain("Duplicate step id");
    const dupBlock = base(); dupBlock.steps[1].blocks[0].id = "prepare-power";
    expect(JSON.stringify((validateGuide(dupBlock) as { errors: unknown }).errors)).toContain("Duplicate block id");
    const loop = base(); loop.steps[0].requires = ["test"];
    expect(JSON.stringify((validateGuide(loop) as { errors: unknown }).errors)).toContain("loop");
    const self = base(); self.steps[0].requires = ["prepare"];
    expect(JSON.stringify((validateGuide(self) as { errors: unknown }).errors)).toContain("cannot require itself");
    const loc = base(); loc.steps[1].blocks[0].locator = "page=zero";
    expect(JSON.stringify((validateGuide(loc) as { errors: unknown }).errors)).toContain("Cannot read locator");
    const extra = base(); extra.steps[0].colour = "red";
    expect(JSON.stringify((validateGuide(extra) as { errors: unknown }).errors)).toContain("Unknown field");
    const path = base(); path.resources[2].path = "../../etc/passwd";
    expect(JSON.stringify((validateGuide(path) as { errors: unknown }).errors)).toContain("cannot climb out");
    const script = base(); script.steps[0].blocks[0].text = "<script>alert(1)</script>";
    expect(JSON.stringify((validateGuide(script) as { errors: unknown }).errors)).toContain("Active content");
    expect(JSON.stringify((validateGuideText(JSON.stringify({ ...base(), schemaVersion: 2 })) as { errors: unknown }).errors)).toContain("version 2");
    expect(validateGuideText("{nope").ok).toBe(false);
    expect(unsafePath("a/b.ino")).toBeNull();
    for (const p of ["/abs", "a\\b", "C:/x", "https://x", "a/../b", "./a"]) expect(unsafePath(p)).not.toBeNull();
  });
});

describe("markdown and pasted text", () => {
  const md = `# Stool\n\nIntro text before any step.\n\n## Cut\n\nWARNING: wear goggles.\n\n1. Cut the legs\n   to length.\n2. Cut the seat\n\n- [ ] Legs equal\n- [ ] Seat square\n\n### Notes\n\n- keep offcuts\n- label parts\n\n![photo](https://example.com/a.jpg)\n\nhttps://www.youtube.com/watch?v=abc&t=95\n\n## Sand\n\nSand it.\n`;
  it("splits on H2 by default and keeps text before the first heading", () => {
    const d = parseMarkdown(md, { sourceKey: "stool" });
    expect(d.projectTitle).toBe("Stool");
    expect(d.steps.map((s) => s.title)).toEqual(["Overview", "Cut", "Sand"]);
    expect(d.steps[0].blocks[0].text).toContain("Intro text");
    const cut = d.steps[1];
    expect(cut.blocks.map((b) => b.type)).toEqual(["warning", "action", "action", "text", "text", "media", "media"]);
    expect(cut.blocks[1].text).toBe("Cut the legs to length.");
    expect(cut.checks.map((c) => c.text)).toEqual(["Legs equal", "Seat square"]);
    expect(cut.blocks[3].payload).toEqual({ heading: 3 });
    expect(d.unstructured).toBe(true);
  });
  it("nothing is lost: images and links become linked resources with locators", () => {
    const d = parseMarkdown(md, { sourceKey: "stool" });
    expect(d.resources.map((r) => r.kind)).toEqual(["image", "video"]);
    const vid = d.steps[1].blocks[6];
    expect(vid.locator).toBe("t=95");
    expect(validateGuide({ schemaVersion: 1, sourceKey: "x", projectTitle: "x", resources: [], steps: [{ id: "a", title: "a", requires: [], blocks: [{ id: "b", type: "text", text: "t" }], checks: [] }] }).ok).toBe(true);
  });
  it("changes the split rule", () => {
    expect(parseMarkdown(md, { sourceKey: "s", split: "none" }).steps).toHaveLength(1);
    expect(parseMarkdown(md, { sourceKey: "s", split: "h3" }).steps.map((s) => s.title)).toContain("Notes");
    const num = parseMarkdown("1. Cut the legs\n2. Cut the seat\n3. Sand", { sourceKey: "s", split: "numbered" });
    expect(num.steps.map((s) => s.title)).toEqual(["Cut the legs", "Cut the seat", "Sand"]);
  });
  it("gives repeated headings distinct ids, and uses H1 groups", () => {
    const d = parseMarkdown("# Guide\n\n## Prepare\n\n### Cut\n\nx\n\n### Cut\n\ny", { sourceKey: "s", split: "h3" });
    expect(d.steps.map((s) => s.id)).toEqual(["cut", "cut-2"]);
    expect(d.steps[0].group).toBe("Prepare");
  });
  it("flags relative image paths and drops unsafe ones", () => {
    const d = parseMarkdown("## A\n\n![x](images/a.png)\n\n![y](../secret.png)", { sourceKey: "s" });
    expect(d.resources).toHaveLength(1);
    expect(d.warnings?.join(" ")).toContain("../secret.png");
    expect(d.warnings?.join(" ")).toContain("images/a.png");
  });
  it("shows script text as plain text only, with a warning", () => {
    const d = parseMarkdown("## A\n\n<script>alert(1)</script>", { sourceKey: "s" });
    expect(d.warnings?.join(" ")).toContain("script");
  });
  it("an empty paste yields a warning and no steps", () => { const d = parseMarkdown("   \n", { sourceKey: "s" }); expect(d.steps).toHaveLength(0); expect(d.warnings?.[0]).toContain("empty"); });
});

describe("import: first run, repeat, update with a local edit", () => {
  it("first import creates every step, block, check and resource once, with the sketch linked", () => {
    const plan = run(empty(), docOf(dust));
    expect(plan.view.canApply).toBe(true);
    expect(plan.view.counts.newSteps).toBe(3);
    expect(plan.rpc!.steps).toHaveLength(3);
    expect(plan.rpc!.resources.filter((r) => r.create)).toHaveLength(3);
    const sketch = plan.rpc!.resources.find((r) => r.title === "DustPorts.ino")!;
    expect(sketch.body).toBe(DUST_PORTS_INO);
    const test = plan.rpc!.steps.find((s) => (s.doc as DocOut).title === "Test the port switches")!;
    const blocks = (test.doc as DocOut).blocks!;
    expect(blocks[0].resource_id).toBe(sketch.id);
    expect(plan.rpc!.requires.every((r) => r.requires.length <= 1)).toBe(true);
  });
  it("a repeat import changes nothing and creates no duplicates", () => {
    const first = run(empty(), docOf(dust));
    const s1 = apply(empty(), first.rpc!, "d");
    const again = run(s1, docOf(dust));
    expect(again.view.canApply).toBe(false);
    expect(again.view.sourceUnchanged).toBe(true);
    expect(again.rpc!.steps).toHaveLength(0);
    expect(again.rpc!.resources).toHaveLength(0);
    expect(again.view.counts).toMatchObject({ newSteps: 0, updated: 0, conflicts: 0, newResources: 0, revisions: 0 });
    expect(again.view.steps.every((s) => s.status === "unchanged")).toBe(true);
  });
  it("a missing sketch blocks apply until the file is given or incomplete is allowed", () => {
    const p = run(empty(), docOf(dust), {}, {});
    expect(p.view.canApply).toBe(false);
    expect(p.view.blockers.join(" ")).toContain("DustPorts.ino");
    expect(p.view.steps.find((s) => s.ext === "test")!.incomplete).toEqual(["DustPorts.ino"]);
    const ok = run(empty(), docOf(dust), { allowIncomplete: true }, {});
    expect(ok.view.canApply).toBe(true);
    expect(ok.rpc!.resources.find((r) => r.title === "DustPorts.ino")!.body).toBeUndefined();
    // a file named by its base name is found
    const byBase = run(empty(), docOf(dust), {}, { "DustPorts.ino": "// mine" });
    expect(byBase.rpc!.resources.find((r) => r.title === "DustPorts.ino")!.body).toBe("// mine");
  });
  it("local edit, then the update: a conflict on the title, one new step, the sketch link kept, history untouched", () => {
    const s1 = apply(empty(), run(empty(), docOf(dust)).rpc!, "d1");
    // I rename the test step and edit one of its checks
    const mine = JSON.parse(JSON.stringify(s1)) as ImportState;
    const test = mine.steps.find((s) => s.title === "Test the port switches")!;
    test.title = "Test the three switches"; test.revision++;
    const sketchBefore = mine.resources.find((r) => r.title === "DustPorts.ino")!;
    const before = JSON.stringify(mine);
    const preview = run(mine, docOf(dustUpdate));
    expect(JSON.stringify(mine)).toBe(before); // planning writes nothing
    const tv = preview.view.steps.find((s) => s.ext === "test")!;
    expect(tv.status).toBe("conflict");
    expect(tv.conflicts).toEqual([{ field: "title", label: "Title", mine: "Test the three switches", incoming: "Verify the port switches in Serial Monitor" }]);
    expect(preview.view.steps.find((s) => s.ext === "log")!.status).toBe("new");
    expect(preview.view.counts.newSteps).toBe(1);
    expect(preview.view.resources.every((r) => r.status === "unchanged")).toBe(true);
    // default: keep mine
    const keep = apply(mine, preview.rpc!, "d2");
    expect(keep.steps.find((s) => s.id === test.id)!.title).toBe("Test the three switches");
    expect(keep.steps).toHaveLength(4);
    const log = keep.steps.find((s) => s.title === "Save the diagnostic record")!;
    expect(log.requires).toEqual([test.id]);
    expect(keep.resources.find((r) => r.title === "DustPorts.ino")!.id).toBe(sketchBefore.id);
    expect(keep.steps.find((s) => s.id === test.id)!.blocks.map((b) => b.id)).toEqual(test.blocks.map((b) => b.id));
    // use incoming
    const inc = run(mine, docOf(dustUpdate), { step: { test: "incoming" } });
    expect(apply(mine, inc.rpc!, "d2").steps.find((s) => s.id === test.id)!.title).toBe("Verify the port switches in Serial Monitor");
    // keep both: mine stays, the source's version is added beside it
    const both = apply(mine, run(mine, docOf(dustUpdate), { step: { test: "both" } }).rpc!, "d2");
    expect(both.steps.map((s) => s.title)).toContain("Test the three switches");
    expect(both.steps.map((s) => s.title)).toContain("Verify the port switches in Serial Monitor (from source)");
    // and the repeat of the applied update is quiet
    const quiet = run(keep, docOf(dustUpdate));
    expect(quiet.view.counts.newSteps).toBe(0);
    expect(quiet.rpc!.steps).toHaveLength(0);
  });
  it("incoming-only changes apply on their own; my block edits and additions are kept; removed-upstream items are kept and reported", () => {
    const s1 = apply(empty(), run(empty(), docOf(dust)).rpc!, "d1");
    const mine = JSON.parse(JSON.stringify(s1)) as ImportState;
    const wire = mine.steps.find((s) => s.title === "Connect the three port switches")!;
    wire.blocks.push({ id: "local-1", type: "text", text: "My own note", resourceId: null, locator: "", payload: {} });
    const changed = JSON.parse(JSON.stringify(dust));
    changed.steps[0].title = "Prepare a USB-only bench test";
    changed.steps[1].blocks = changed.steps[1].blocks.slice(0, 1); // source dropped the pin block
    const p = run(mine, docOf(changed));
    const prep = p.view.steps.find((s) => s.ext === "prepare")!;
    expect(prep.status).toBe("updated");
    expect(prep.changes[0]).toContain("Prepare a USB-only bench test");
    const w = p.view.steps.find((s) => s.ext === "wire")!;
    expect(w.kept.join(" ")).toContain("Not in the source any more, kept");
    const out = apply(mine, p.rpc!, "d2");
    expect(out.steps.find((s) => s.title === "Connect the three port switches")!.blocks.map((b) => b.text)).toContain("My own note");
    expect(out.steps.find((s) => s.id === wire.id)!.blocks).toHaveLength(wire.blocks.length);
  });
  it("never removes a step the source dropped, and stays out of an archived step", () => {
    const s1 = apply(empty(), run(empty(), docOf(dust)).rpc!, "d1");
    const fewer = JSON.parse(JSON.stringify(dust)); fewer.steps = fewer.steps.slice(0, 2);
    const p = run(s1, docOf(fewer));
    expect(p.view.missing).toEqual([{ kind: "step", title: "Test the port switches" }]);
    expect(p.rpc!.steps).toHaveLength(0);
    const arch = JSON.parse(JSON.stringify(s1)) as ImportState; arch.steps[0].archived = true;
    const q = run(arch, docOf(dust));
    expect(q.view.steps.find((s) => s.ext === "prepare")!.status).toBe("archived");
    expect(q.rpc!.steps.find((s) => s.id === arch.steps[0].id)).toBeUndefined();
  });
  it("a code file changed locally and in the source is a conflict you choose; unedited code just gets a new revision", () => {
    const s1 = apply(empty(), run(empty(), docOf(dust)).rpc!, "d1");
    const ino2 = DUST_PORTS_INO + "\n// v2";
    const upd = run(s1, docOf(dust), {}, { "references/DustPorts.ino": ino2 });
    expect(upd.view.resources.find((r) => r.ext === "sketch")!.status).toBe("updated");
    expect(upd.rpc!.resources.find((r) => r.body === ino2)!.expected_revision).toBe(1);
    const mine = JSON.parse(JSON.stringify(s1)) as ImportState;
    mine.resources.find((r) => r.title === "DustPorts.ino")!.body = DUST_PORTS_INO + "\n// my edit"; mine.resources.find((r) => r.title === "DustPorts.ino")!.currentRevision = 2;
    const c = run(mine, docOf(dust), {}, { "references/DustPorts.ino": ino2 });
    expect(c.view.resources.find((r) => r.ext === "sketch")!.status).toBe("conflict");
    expect(c.view.canApply).toBe(false);
    const keepMine = run(mine, docOf(dust), { resourceConflict: { sketch: "mine" } }, { "references/DustPorts.ino": ino2 });
    expect(keepMine.rpc!.resources.find((r) => r.body !== undefined)).toBeUndefined();
    const useIncoming = run(mine, docOf(dust), { resourceConflict: { sketch: "incoming" } }, { "references/DustPorts.ino": ino2 });
    expect(useIncoming.rpc!.resources.find((r) => r.body === ino2)!.expected_revision).toBe(2);
  });
  it("suggests matches by title and waits for a decision; ambiguous matches are never taken silently", () => {
    const st = (id: string, title: string): ExStep => ({ id, revision: 1, title, group: null, groupId: null, instructions: null, optional: false, archived: false, sortKey: "k" + id, blocks: [], checks: [], requires: [] });
    const state: ImportState = { ...empty(), steps: [st("s1", "Test the port switches"), st("s2", "Test the port switches")] };
    const p = run(state, docOf(dust));
    const tv = p.view.steps.find((s) => s.ext === "test")!;
    expect(tv.status).toBe("review");
    expect(tv.candidates).toHaveLength(2);
    expect(p.view.canApply).toBe(false);
    expect(p.rpc).toBeNull();
    const picked = run(state, docOf(dust), { match: { test: "s1", prepare: "new", wire: "new" } });
    expect(picked.view.canApply).toBe(true);
    expect(picked.rpc!.steps.find((s) => s.id === "s1")!.create).toBe(false);
    expect(picked.rpc!.steps.find((s) => s.id === "s1")!.expected_revision).toBe(1);
    // an existing resource with the same title is offered, not taken
    const res: ExResource = { id: "r1", kind: "board", title: "Arduino Uno R3", url: null, path: null, currentRevision: 0, body: null, archived: false };
    const r = run({ ...empty(), resources: [res] }, docOf(dust));
    expect(r.view.resources.find((x) => x.ext === "uno")!.status).toBe("review");
    const linked = run({ ...empty(), resources: [res] }, docOf(dust), { resource: { uno: "r1" } });
    expect(linked.rpc!.resources.find((x) => x.id === "r1")).toBeUndefined();
    expect(linked.rpc!.map.find((m) => m.type === "resource" && m.external_id === "uno")!.internal_id).toBe("r1");
  });
  it("puts new steps after the chosen step, in the same group, in order", () => {
    const st = (id: string, k: string, g: string | null): ExStep => ({ id, revision: 1, title: id, group: g, groupId: g, instructions: null, optional: false, archived: false, sortKey: k, blocks: [], checks: [], requires: [] });
    const state: ImportState = { ...empty(), steps: [st("a", "k1", null), st("b", "k2", null), st("c", "k3", null)] };
    const p = run(state, parseMarkdown("## One\n\nx\n\n## Two\n\ny", { sourceKey: "t" }), {}, {}, { mode: "sequence", after: "a" });
    const keys = p.rpc!.steps.map((s) => s.sort_key!);
    expect(keys[0] > "k1" && keys[0] < "k2" && keys[1] > keys[0] && keys[1] < "k2").toBe(true);
    const start = run(state, parseMarkdown("## Zero", { sourceKey: "t2" }), {}, {}, { mode: "sequence", after: "start" });
    expect(start.rpc!.steps[0].sort_key! < "k1").toBe(true);
    const end = run(state, parseMarkdown("## Last", { sourceKey: "t3" }), {}, {}, { mode: "sequence", after: "end" });
    expect(end.rpc!.steps[0].sort_key! > "k3").toBe(true);
  });
  it("a stale step revision is carried into the plan so a concurrent edit is caught on apply", () => {
    const s1 = apply(empty(), run(empty(), docOf(dust)).rpc!, "d1");
    const changed = JSON.parse(JSON.stringify(dust)); changed.steps[0].title = "New title";
    const p = run(s1, docOf(changed));
    const upd = p.rpc!.steps.find((s) => !s.create)!;
    expect(upd.expected_revision).toBe(s1.steps.find((s) => s.id === upd.id)!.revision);
  });
  it("add to current step appends with fresh ids and leaves the step's own content", () => {
    const s1 = apply(empty(), run(empty(), docOf(dust)).rpc!, "d1");
    const target = s1.steps[0];
    const a = buildAppendPlan({ step: target, doc: parseMarkdown("1. Extra action\n- [ ] Extra check", { sourceKey: "p", split: "none" }), files: {}, newId: uid, resources: s1.resources });
    expect(a.view).toMatchObject({ blocks: 1, checks: 1 });
    const out = apply(s1, a.rpc, "x").steps[0];
    expect(out.blocks).toHaveLength(target.blocks.length + 1);
    expect(out.blocks.slice(0, target.blocks.length).map((b) => b.id)).toEqual(target.blocks.map((b) => b.id));
  });
  it("the built-in templates are valid and never auto-created", () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(["plywood-stool", "dust-switch-check"]);
    const stool = run(empty(), TEMPLATES[0].doc, {}, {});
    expect(stool.view.canApply).toBe(true);
    expect(stool.view.counts.newSteps).toBe(6);
    expect(stool.view.groupsNew).toEqual(["Prepare", "Build", "Finish"]);
    expect(TEMPLATES[0].doc.steps.find((s) => s.id === "sand")!.optional).toBe(true);
    const d = run(empty(), TEMPLATES[1].doc, {}, TEMPLATES[1].files);
    expect(d.view.blockers).toEqual([]);
    expect(digest("a")).not.toBe(digest("b"));
  });
});

describe("features, presets and the write target", () => {
  it("a simple project opens with Overview, Design, Components, Build and Files; an electronics project adds wiring, code and testing", () => {
    expect(tabsFor(featuresForPresets([]))).toEqual(["overview", "design", "components", "build", "files"]);
    expect(tabsFor(featuresForPresets(["woodworking"]))).toEqual(["overview", "design", "components", "build", "files"]);
    expect(tabsFor(featuresForPresets(["electronics"]))).toEqual(["overview", "components", "wiring", "code", "build", "testing", "files"]);
    expect(tabsFor(featuresForPresets(["woodworking", "electronics"]))).toEqual(["overview", "design", "components", "wiring", "code", "build", "testing", "files"]);
    expect(tabsFor(featuresForPresets(["programming"]))).toEqual(["overview", "code", "build", "testing", "files"]);
  });
  it("V2 is off unless asked for, and writes only reach a local database or the one the owner named", () => {
    expect(v2Enabled({})).toBe(false);
    expect(v2Enabled({ BUILDLAB_V2: "on" })).toBe(true);
    expect(v2Enabled({ BUILDLAB_V2: "true" })).toBe(false);
    expect(writeTarget({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }).allowed).toBe(true);
    const live = writeTarget({ NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co" });
    expect(live.allowed).toBe(false);
    expect(live.reason).toContain("BUILDLAB_V2_WRITE_HOST");
    expect(writeTarget({ NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co", BUILDLAB_V2_WRITE_HOST: "ABC.supabase.co" }).allowed).toBe(true);
    expect(writeTarget({ NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co", BUILDLAB_V2_WRITE_HOST: "other.supabase.co" }).allowed).toBe(false);
    expect(writeTarget({}).allowed).toBe(false);
  });
});

import { diffLines } from "@/lib/v2/diff";
describe("line diff", () => {
  it("marks added, removed and unchanged lines", () => {
    const d = diffLines("a\nb\nc", "a\nB\nc\nd")!;
    expect(d.map((x) => `${x.type}:${x.text}`)).toEqual(["same:a", "del:b", "add:B", "same:c", "add:d"]);
    expect(d[0]).toMatchObject({ a: 1, b: 1 });
    expect(diffLines("same", "same")!.every((x) => x.type === "same")).toBe(true);
  });
  it("refuses very large files instead of hanging", () => { expect(diffLines("x\n".repeat(2000), "y")).toBeNull(); });
});
