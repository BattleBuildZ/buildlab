import { describe, expect, it } from "vitest";
import { budget, packsToBuy, partLine } from "@/lib/modules/budget";
import { wouldLoop, type Dep } from "@/lib/modules/phases";
import * as D from "@/lib/updates/dust-selector-v2";
import { fingerprint, norm, reconcile, tally, type Existing, type Spec } from "@/lib/updates/reconcile";

const F = ["name", "notes", "sharing"];
const spec = (over: Partial<Spec> = {}): Spec => ({ key: "r:a", label: "A", content: { name: "Uno", notes: "n1", sharing: "shared" }, initial: { qty_owned: 1 }, ...over });
const row = (over: Partial<Existing> = {}): Existing => ({ id: "1", importKey: null, importHash: null, vals: { name: "Uno", notes: null, sharing: "per_module", qty_owned: 0 }, ...over });

describe("fingerprint and norm", () => {
  it("treats 1.50, '1.5' and 1.5 as the same and blank as null", () => {
    expect(norm("1.50")).toBe(1.5);
    expect(norm(1.5)).toBe(1.5);
    expect(norm("  ")).toBeNull();
    expect(norm(undefined)).toBeNull();
    expect(fingerprint({ a: "1.50" }, ["a"])).toBe(fingerprint({ a: 1.5 }, ["a"]));
    expect(fingerprint({ a: "x" }, ["a"])).not.toBe(fingerprint({ a: "y" }, ["a"]));
  });
});

describe("reconcile", () => {
  it("creates what is missing, with the initial values", () => {
    const r = reconcile([], [spec()], F);
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0]).toMatchObject({ op: "create", values: { name: "Uno", qty_owned: 1 } });
  });
  it("a repeat run changes nothing", () => {
    const first = reconcile([], [spec()], F).actions[0];
    if (first.op !== "create") throw new Error("expected create");
    const again = reconcile([{ id: "1", importKey: "r:a", importHash: first.hash, vals: { ...first.values } }], [spec()], F);
    expect(again.actions.map((a) => a.op)).toEqual(["same"]);
  });
  it("updates a row you never touched when the revision changes", () => {
    const first = reconcile([], [spec()], F).actions[0];
    if (first.op !== "create") throw new Error();
    const next = spec({ content: { name: "Uno", notes: "n2", sharing: "shared" } });
    const r = reconcile([{ id: "1", importKey: "r:a", importHash: first.hash, vals: { ...first.values } }], [next], F);
    expect(r.actions[0]).toMatchObject({ op: "update", fields: ["notes"], patch: { notes: "n2" } });
  });
  it("keeps your edit when the row no longer matches what the last update wrote", () => {
    const first = reconcile([], [spec()], F).actions[0];
    if (first.op !== "create") throw new Error();
    const next = spec({ content: { name: "Uno", notes: "n2", sharing: "shared" } });
    const r = reconcile([{ id: "1", importKey: "r:a", importHash: first.hash, vals: { ...first.values, notes: "mine" } }], [next], F);
    expect(r.actions[0]).toMatchObject({ op: "keep", edited: ["notes"] });
  });
  it("never touches initial fields on a tracked row (prices, owned counts, results are yours)", () => {
    const first = reconcile([], [spec()], F).actions[0];
    if (first.op !== "create") throw new Error();
    const next = spec({ content: { name: "Uno", notes: "n2", sharing: "shared" }, initial: { qty_owned: 9 } });
    const r = reconcile([{ id: "1", importKey: "r:a", importHash: first.hash, vals: { ...first.values, qty_owned: 3 } }], [next], F);
    expect(r.actions[0]).toMatchObject({ op: "update" });
    expect((r.actions[0] as { patch: Record<string, unknown> }).patch).not.toHaveProperty("qty_owned");
  });
  it("adopts a matching row: fills blanks, keeps what you typed, forces the listed fields", () => {
    const r = reconcile([row({ vals: { name: "Arduino Uno", notes: null, sharing: "per_module", qty_owned: 0 } })], [spec({ force: ["sharing"], match: (e) => /uno/i.test(String(e.vals.name)) })], F);
    const a = r.actions[0];
    expect(a.op).toBe("adopt");
    if (a.op !== "adopt") return;
    expect(a.patch).toMatchObject({ notes: "n1", sharing: "shared", qty_owned: 1 });
    expect(a.patch).not.toHaveProperty("name");
    expect(a.kept).toEqual(["name"]);
  });
  it("does not overwrite a purchase you already recorded", () => {
    const r = reconcile([row({ vals: { name: "Uno", notes: null, sharing: "shared", qty_owned: 4 } })], [spec({ match: () => true })], F);
    const a = r.actions[0];
    if (a.op !== "adopt") throw new Error("expected adopt");
    expect(a.patch).not.toHaveProperty("qty_owned");
  });
  it("one existing row can satisfy only one spec, and a tracked row is never stolen by a name match", () => {
    const rows = [row({ id: "1" }), row({ id: "2", importKey: "r:b", importHash: "x" })];
    const r = reconcile(rows, [spec({ key: "r:a", match: () => true }), spec({ key: "r:c", match: () => true })], F);
    expect(r.actions.map((a) => a.op)).toEqual(["adopt", "create"]);
    expect((r.actions[0] as { id: string }).id).toBe("1");
  });
  it("refuses duplicate keys and reports unmatched rows", () => {
    expect(() => reconcile([], [spec(), spec()], F)).toThrow(/Duplicate/);
    expect(reconcile([row()], [spec()], F).unclaimed).toHaveLength(1);
  });
  it("tallies", () => {
    expect(tally(reconcile([], [spec()], F).actions)).toEqual({ create: 1, update: 0, adopt: 0, keep: 0, same: 0 });
  });
});

describe("dust-selector-uno-v2 data", () => {
  const keys = (xs: { key: string }[]) => xs.map((x) => x.key);
  const unique = (xs: string[]) => new Set(xs).size === xs.length;
  it("has unique keys in every list", () => {
    for (const l of [D.PARTS, D.MEASURES, D.TESTS, D.NOTES, D.PRINTS, D.CUTS, D.PINS, D.REVIEWS, D.PHASES]) expect(unique(keys(l))).toBe(true);
    expect(unique([...D.TESTS, ...D.NOTES].map((i) => i.key))).toBe(true);
    expect(unique(D.PHASES.flatMap((p) => p.steps.map((s) => `${p.key}:${s.key}`)))).toBe(true);
  });
  it("marks only the Uno, NEMA 17 and 28BYJ-48 as owned, prices nothing and verifies nothing", () => {
    expect(D.PARTS.filter((p) => p.owned).map((p) => p.key).sort()).toEqual(["28byj", "nema17", "uno"]);
    expect(D.PARTS.every((p) => p.spec === "provisional")).toBe(true);
    expect(D.PARTS.every((p) => !("unitPrice" in p))).toBe(true);
  });
  it("keeps the MG90S as a held optional fallback, and the roller switches as a ten-pack", () => {
    const mg = D.PARTS.find((p) => p.key === "mg90s")!;
    expect(mg.hold).toBe(true);
    expect(mg.match.test("towerpro mg90s micro servo")).toBe(true);
    const sw = D.PARTS.find((p) => p.key === "rollers")!;
    expect([sw.qty, sw.packSize]).toEqual([6, 10]);
  });
  it("keeps examples apart from measurements: no measured field has a value", () => {
    expect(D.MEASURES.filter((m) => m.kind === "measure").every((m) => m.mm === undefined && m.text === undefined && m.status === "to_measure")).toBe(true);
    expect(D.MEASURES.filter((m) => m.kind === "assumption").every((m) => m.status === "assumed")).toBe(true);
  });
  it("has the six ordered routes and every acceptance stage", () => {
    expect(D.TESTS.filter((t) => t.group === "Six routes" && t.key.startsWith("rt-") && t.key !== "rt-both")).toHaveLength(6);
    for (const stage of D.STAGES) expect(D.TESTS.some((t) => t.group === stage)).toBe(true);
    expect(D.PHASES.map((p) => p.name)).toEqual([...D.STAGES]);
  });
  it("worked-out numbers agree: 200 pulses/mm and 16,000 pulses per 80 mm", () => {
    expect((200 * 8) / 8).toBe(200);
    expect(200 * 80).toBe(16000);
    expect(D.MEASURES.find((m) => m.key === "c-ppm")!.text).toBe("200");
    expect(D.MEASURES.find((m) => m.key === "c-80")!.text).toBe("16000");
    expect(D.MEASURES.find((m) => m.key === "a-travel")!.mm).toBe(200);
  });
  it("phase dependencies point at real phases and never loop", () => {
    const ids = new Set(D.PHASES.map((p) => p.key));
    const deps: Dep[] = [];
    for (const p of D.PHASES) for (const d of p.dependsOn) { expect(ids.has(d)).toBe(true); expect(wouldLoop(deps, p.key, d)).toBe(false); deps.push({ phaseId: p.key, dependsOn: d }); }
  });
  it("uses each Uno pin once, inside the board's range, and leaves D0/D1 and A4/A5 alone", () => {
    const g = D.PINS.map((p) => p.gpio);
    expect(unique(g.map(String))).toBe(true);
    expect(g.every((n) => n >= 2 && n <= 17)).toBe(true);
    expect(g).not.toContain(0); expect(g).not.toContain(1); expect(g).not.toContain(18); expect(g).not.toContain(19);
    expect(D.PINS.find((p) => p.key === "d9")!.activeLow).toBe(true);
  });
  it("review items name only parts that exist", () => {
    const parts = new Set(D.PARTS.map((p) => p.key));
    for (const r of D.REVIEWS) if (r.part) expect(parts.has(r.part)).toBe(true);
  });
  it("archives the earlier plans by name but never an active part", () => {
    const hit = (name: string) => D.SUPERSEDED.some((s) => s.match.test(name.toLowerCase().replace(/[^a-z0-9]+/g, " ")));
    for (const old of ["Rotary dial encoder", "Arduino Mega 2560", "ESPHome ESP32-S3 controller", "Linear actuator ZVKV", "BTS7960 H-bridge", "10k potentiometer", "Hall magnet sensor", "Rod kit 8 mm", "Printed stage base", "42CH board", "SG90 servo"]) expect(hit(old)).toBe(true);
    for (const active of D.PARTS.filter((p) => p.key !== "mg90s")) expect(hit(active.name)).toBe(false);
  });
  it("adopts by name without crossing parts over", () => {
    const names = ["Arduino Uno R3", "XH-32S ESP32 2.8-inch capacitive IPS touchscreen", "NEMA 17 bipolar stepper", "DRV8825 stepper driver carrier with cooling", "5 V 28BYJ-48 stepper motor", "ULN2003 driver board", "MGN9 linear rail, 300 mm", "MGN9H linear block", "Flexible shaft coupler, 5 × 8 mm"];
    for (const n of names) {
      const hay = n.toLowerCase().replace(/[^a-z0-9]+/g, " ");
      const hits = D.PARTS.filter((p) => p.match.test(hay)).map((p) => p.name);
      expect(hits, n).toContain(D.PARTS.find((p) => p.name === n)!.name);
      expect(hits.length, `${n} matched ${hits.join(" | ")}`).toBe(1);
    }
  });
  it("the local-only rule is on the record", () => {
    const text = D.NOTES.map((n) => n.detail).join(" ");
    expect(text).toMatch(/runs locally and offline/);
    expect(text).toMatch(/Never start a woodworking tool/);
  });
});

describe("budget with archived, held and packed parts", () => {
  const p = (over: Record<string, unknown> = {}) => ({ id: "p", sharing: "per_module" as const, unitPrice: 10, owned: 0, allocations: [{ moduleId: "m", qty: 4 }], ...over });
  it("leaves archived parts out of every total", () => {
    const b = budget([p(), p({ id: "q", archived: true })]);
    expect([b.parts, b.archived, b.totalCost]).toEqual([1, 1, 40]);
  });
  it("counts a held part in the cost but not in the cash still needed", () => {
    const b = budget([p({ hold: true })]);
    expect([b.totalCost, b.cashNeeded, b.held]).toEqual([40, 0, 1]);
    expect(partLine(p({ hold: true })).cashNeeded).toBe(0);
  });
  it("shows whole packs to buy and never invents a pack price", () => {
    expect(packsToBuy({ packSize: 10, toBuy: 6 })).toBe(1);
    expect(packsToBuy({ packSize: 4, toBuy: 9 })).toBe(3);
    expect(packsToBuy({ packSize: null, toBuy: 6 })).toBeNull();
    expect(partLine(p({ packSize: 10 })).cashNeeded).toBe(40);
  });
});
