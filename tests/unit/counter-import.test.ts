import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../../src/lib/build/markdown";

describe("counters in pasted Markdown", () => {
  const doc = parseMarkdown("## Print the black grids\n- [ ] Black grids printed [x6]\n- [ ] Tiles printed [×12]\n- [ ] Plain check\n- [ ] Too many [x0]\n- [ ] Way too many [x99999]", { sourceKey: "t" });
  const c = doc.steps[0].checks;
  it("turns a trailing [xN] into a counter with that target", () => {
    expect(c[0]).toMatchObject({ text: "Black grids printed", kind: "count", min: 6, required: true });
    expect(c[1]).toMatchObject({ text: "Tiles printed", kind: "count", min: 12 });
  });
  it("leaves ordinary checks and out-of-range targets alone", () => {
    expect(c[2].kind).toBeUndefined();
    expect(c[3].kind).toBeUndefined();
    expect(c[3].text).toBe("Too many [x0]");
    expect(c[4].kind).toBeUndefined();
  });
});
