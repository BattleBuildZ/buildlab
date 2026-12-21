import { describe, expect, it } from "vitest";
import { pickProject, scanDestination } from "@/lib/build/scan";

describe("QR scan destinations", () => {
  it("opens the item or location in the Components tab of a project", () => {
    expect(scanDestination("item", "c1", "p1")).toBe("/projects/p1/components/item/c1");
    expect(scanDestination("location", "l1", "p1")).toBe("/projects/p1/components/location/l1");
  });
  it("opens the project list when there is no project", () => {
    expect(scanDestination("item", "c1", null)).toBe("/projects");
  });
  it("prefers the project that used the part, then the most recent project", () => {
    expect(pickProject(["a", "b"], ["z"])).toBe("a");
    expect(pickProject([], ["z"])).toBe("z");
    expect(pickProject([], [])).toBeNull();
  });
});
