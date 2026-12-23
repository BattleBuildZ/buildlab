import { describe, expect, it } from "vitest";
import { CATEGORIES, fmtQty, isLow, itemKey, splitKey, woodKey } from "@/lib/inventory";

const ID = "3f2c1a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
describe("inventory helpers", () => {
  it("has the chosen categories in order", () => {
    expect(CATEGORIES.map((c) => c.label)).toEqual(["Wood & sheet goods", "Hardware & fasteners", "Resin", "Filament", "Finishes & adhesives", "Abrasives & blades", "Electronics parts", "Other"]);
  });
  it("splits item and wood keys and rejects anything else", () => {
    expect(splitKey(itemKey(ID))).toEqual({ item: ID, stock: null });
    expect(splitKey(woodKey(ID))).toEqual({ item: null, stock: ID });
    expect(splitKey("x:" + ID)).toBeNull();
    expect(splitKey("i:not-a-uuid")).toBeNull();
    expect(splitKey("")).toBeNull();
  });
  it("formats quantities without trailing zeros", () => {
    expect(fmtQty(12)).toBe("12");
    expect(fmtQty(12.5)).toBe("12.5");
    expect(fmtQty(0.25)).toBe("0.25");
    expect(fmtQty(null)).toBe("–");
  });
  it("is low at or below the warning level, and when out", () => {
    expect(isLow({ quantity: 3, lowAt: 3 })).toBe(true);
    expect(isLow({ quantity: 4, lowAt: 3 })).toBe(false);
    expect(isLow({ quantity: 0, lowAt: null })).toBe(true);
    expect(isLow({ quantity: 5, lowAt: null })).toBe(false);
    expect(isLow({ quantity: null, lowAt: 3 })).toBe(false);
  });
});
