import { describe, expect, it } from "vitest";
import { findDuplicates, hardwareTotals, type HwLine, type PartLineIn } from "@/lib/hardware/unified";

const line = (o: Partial<HwLine> & { id: string; name: string }): HwLine => ({ required: null, acquired: null, unitPrice: null, productUrl: null, ...o });
const part = (o: Partial<PartLineIn> & { id: string; name: string }): PartLineIn => ({ sharing: "per_module", unitPrice: null, owned: 0, allocations: [], productUrl: null, ...o });

describe("unified hardware: possible duplicates", () => {
  it("matches by product link, inventory part and name (strong), and similar names (weak)", () => {
    const d = findDuplicates(
      [line({ id: "h1", name: "Bolt", productUrl: "https://x.com/a/" }), line({ id: "h2", name: "NEMA 17 Motor", componentId: "c1" }), line({ id: "h3", name: "M6 hex bolt" }), line({ id: "h4", name: "Stepper motor driver board" })],
      [part({ id: "p1", name: "Different", productUrl: "HTTPS://x.com/a" }), part({ id: "p2", name: "Drive unit", inventoryComponentId: "c1" }), part({ id: "p3", name: "M6 Hex-Bolt" }), part({ id: "p4", name: "Stepper motor" })],
    );
    expect(d.get("h1")).toMatchObject({ partId: "p1", why: "same product link", strong: true });
    expect(d.get("h2")).toMatchObject({ partId: "p2", why: "same inventory part", strong: true });
    expect(d.get("h3")).toMatchObject({ partId: "p3", why: "same name", strong: true });
    expect(d.get("h4")).toMatchObject({ partId: "p4", why: "similar name", strong: false });
  });
  it("ignores archived parts and unrelated lines", () => {
    expect(findDuplicates([line({ id: "h", name: "Washer" })], [part({ id: "p", name: "Washer", archived: true })]).size).toBe(0);
    expect(findDuplicates([line({ id: "h", name: "Washer" })], [part({ id: "p", name: "Motor" })]).size).toBe(0);
  });
});

describe("unified hardware: money is counted once", () => {
  it("counts a strong duplicate once (the part) and names the line that was not counted", () => {
    const t = hardwareTotals(
      [line({ id: "h", name: "Limit switch", required: 2, acquired: 0, unitPrice: 3 })],
      [part({ id: "p", name: "Limit switch", unitPrice: 3, owned: 0, allocations: [{ moduleId: "m", qty: 2 }] })],
    );
    expect(t.totalCost).toBe(6);
    expect(t.cashNeeded).toBe(6);
    expect(t.notCounted).toEqual(["Limit switch"]);
  });
  it("counts both when they only look similar, and says how many to review", () => {
    const t = hardwareTotals(
      [line({ id: "h", name: "Stepper motor driver board", required: 1, acquired: 0, unitPrice: 10 })],
      [part({ id: "p", name: "Stepper motor", unitPrice: 5, allocations: [{ moduleId: "m", qty: 1 }] })],
    );
    expect(t.totalCost).toBe(15);
    expect(t.toReview).toBe(1);
    expect(t.notCounted).toEqual([]);
  });
  it("uses each source's own rules: hold costs nothing to buy yet, owned stock is not cash, archived is left out", () => {
    const t = hardwareTotals(
      [line({ id: "h", name: "Nut", required: 10, acquired: 4, unitPrice: 0.5 })],
      [part({ id: "p1", name: "Fan", unitPrice: 8, hold: true, allocations: [{ moduleId: "m", qty: 1 }] }), part({ id: "p2", name: "Old fan", unitPrice: 9, archived: true, allocations: [{ moduleId: "m", qty: 1 }] }), part({ id: "p3", name: "Relay", unitPrice: 2, owned: 2, allocations: [{ moduleId: "m", qty: 2 }] })],
    );
    expect(t.cashNeeded).toBe(3); // nuts: 6 x 0.5; fan on hold; relays owned
    expect(t.totalCost).toBe(5 + 8 + 4);
  });
  it("lists what has no price instead of guessing", () => {
    const t = hardwareTotals([line({ id: "h", name: "Clip", required: 3, acquired: 0 })], [part({ id: "p", name: "Cable", allocations: [{ moduleId: "m", qty: 1 }] })]);
    expect(t.unpriced).toEqual(["Clip", "Cable"]);
  });
});
