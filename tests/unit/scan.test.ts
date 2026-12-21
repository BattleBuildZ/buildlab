import { describe, expect, it } from "vitest";
import { pickProject, scanDestination } from "@/lib/v2/scan";

describe("QR scan destinations", () => {
  it("opens the item or location in the 2.0 Components tab when 2.0 is on and a project is known", () => {
    expect(scanDestination("item", "c1", "p1", true)).toBe("/v2/projects/p1/components/item/c1");
    expect(scanDestination("location", "l1", "p1", true)).toBe("/v2/projects/p1/components/location/l1");
  });
  it("keeps the Classic pages when 2.0 is off or there is no project", () => {
    expect(scanDestination("item", "c1", "p1", false)).toBe("/electronics/inventory/c1");
    expect(scanDestination("location", "l1", null, true)).toBe("/electronics/locations/l1");
  });
  it("prefers the project that used the part, then the most recent project", () => {
    expect(pickProject(["a", "b"], ["z"])).toBe("a");
    expect(pickProject([], ["z"])).toBe("z");
    expect(pickProject([], [])).toBeNull();
  });
});
