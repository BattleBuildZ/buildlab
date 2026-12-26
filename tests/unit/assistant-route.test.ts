import { describe, expect, it } from "vitest";
import { assistantHref, backHref, isWorkMode } from "@/lib/ai/assistant-route";

const P = "11111111-1111-1111-1111-111111111111";
describe("assistant route", () => {
  it("goes back to a page in the same project", () => {
    expect(backHref(P, `/projects/${P}/build?step=abc`)).toBe(`/projects/${P}/build?step=abc`);
    expect(backHref(P, `/projects/${P}`)).toBe(`/projects/${P}`);
  });
  it("never goes anywhere else", () => {
    expect(backHref(P, "https://evil.example/x")).toBe(`/projects/${P}`);
    expect(backHref(P, "//evil.example")).toBe(`/projects/${P}`);
    expect(backHref(P, `/projects/${P}x/build`)).toBe(`/projects/${P}`);
    expect(backHref(P, "/projects/22222222-2222-2222-2222-222222222222/build")).toBe(`/projects/${P}`);
    expect(backHref(P, null)).toBe(`/projects/${P}`);
  });
  it("does not loop back into the assistant", () => {
    expect(backHref(P, `/projects/${P}/assistant?mode=code`)).toBe(`/projects/${P}`);
  });
  it("builds the address", () => {
    expect(assistantHref(P)).toBe(`/projects/${P}/assistant`);
    expect(assistantHref(P, { from: `/projects/${P}/build`, mode: "code" })).toBe(`/projects/${P}/assistant?from=%2Fprojects%2F${P}%2Fbuild&mode=code`);
  });
  it("knows the workspace modes", () => {
    expect(isWorkMode("wiring")).toBe(true);
    expect(isWorkMode("nope")).toBe(false);
    expect(isWorkMode(null)).toBe(false);
  });
});
