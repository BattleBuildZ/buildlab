import { describe, expect, it } from "vitest";
import { descriptionFromIdea, presetsFromIdea, titleFromIdea, uploadKindFor } from "@/lib/idea";

describe("titleFromIdea", () => {
  it("makes a short name from the first sentence", () => {
    expect(titleFromIdea("I want to build a digital table tennis scoreboard using my Waveshare ESP32.")).toBe("Digital table tennis scoreboard");
    expect(titleFromIdea("Build a 24-inch-wide cabinet with two shelves using three-quarter-inch plywood")).toBe("24-inch-wide cabinet");
    expect(titleFromIdea("Let's make a plywood stool. It should be 18 in tall.")).toBe("Plywood stool");
    expect(titleFromIdea("Family pixel portrait print kit")).toBe("Family pixel portrait print kit");
  });
  it("ignores links and falls back to a file name, then to New project", () => {
    expect(titleFromIdea("https://example.com/thing")).toBe("New project");
    expect(titleFromIdea("", "Family-Portrait_prints.zip")).toBe("Family Portrait prints");
    expect(titleFromIdea("   ")).toBe("New project");
  });
  it("never runs longer than 60 characters and starts with a capital", () => {
    const t = titleFromIdea("wall mounted organizer for every single screwdriver wrench pliers hammer and clamp in the whole garage workshop");
    expect(t.length).toBeLessThanOrEqual(60);
    expect(t[0]).toBe(t[0].toUpperCase());
  });
});

describe("descriptionFromIdea", () => {
  it("keeps the person's words, trimmed and capped", () => {
    expect(descriptionFromIdea("  hello\n\n\n\nworld  ")).toBe("hello\n\nworld");
    expect(descriptionFromIdea("x".repeat(5000))).toHaveLength(2000);
  });
});

describe("presetsFromIdea", () => {
  it("hints project types from the words used", () => {
    expect(presetsFromIdea("digital table tennis scoreboard using my Waveshare ESP32")).toContain("electronics");
    expect(presetsFromIdea("a cabinet from 3/4 plywood")).toEqual(["woodworking"]);
    expect(presetsFromIdea("print kit with STL files")).toContain("printing");
  });
  it("suggests nothing when there is nothing to go on", () => {
    expect(presetsFromIdea("something nice for the garden")).toEqual([]);
    expect(presetsFromIdea("https://example.com/esp32-sensor")).toEqual([]);
  });
});

describe("uploadKindFor", () => {
  it("sorts attachments into Files categories", () => {
    expect(uploadKindFor({ name: "a.png", type: "image/png" })).toBe("piece_image");
    expect(uploadKindFor({ name: "guide.pdf", type: "" })).toBe("plan_pdf");
    expect(uploadKindFor({ name: "kit.zip", type: "application/zip" })).toBe("other");
    expect(uploadKindFor({ name: "A1.stl", type: "" })).toBe("other");
  });
});
