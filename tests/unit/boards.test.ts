import { describe, expect, it } from "vitest";
import { affectedText, filterBoards } from "@/lib/boards";

const b = (name: string, projects: string[] = [], extra: Partial<{ description: string | null; archived: boolean }> = {}) => ({ name, description: extra.description ?? null, archived: extra.archived ?? false, projects: projects.map((n, i) => ({ id: String(i), name: n, status: "planning" })) });
const rows = [b("Workbench ideas"), b("Family portrait colours", ["Family Portrait"], { description: "Pixel palette" }), b("Vacuum pusher refs", ["Vacuum pusher"]), b("Old moodboard", [], { archived: true })];
const all = { q: "", show: "all" as const, archived: false };

describe("filterBoards", () => {
  it("hides archived boards unless asked", () => {
    expect(filterBoards(rows, all).map((r) => r.name)).toEqual(["Workbench ideas", "Family portrait colours", "Vacuum pusher refs"]);
    expect(filterBoards(rows, { ...all, archived: true }).map((r) => r.name)).toEqual(["Old moodboard"]);
  });
  it("filters unassigned and linked boards", () => {
    expect(filterBoards(rows, { ...all, show: "unassigned" }).map((r) => r.name)).toEqual(["Workbench ideas"]);
    expect(filterBoards(rows, { ...all, show: "linked" })).toHaveLength(2);
  });
  it("searches name, description and linked project, ignoring case and spacing", () => {
    expect(filterBoards(rows, { ...all, q: "  WORKBENCH  " })).toHaveLength(1);
    expect(filterBoards(rows, { ...all, q: "palette" }).map((r) => r.name)).toEqual(["Family portrait colours"]);
    expect(filterBoards(rows, { ...all, q: "vacuum" }).map((r) => r.name)).toEqual(["Vacuum pusher refs"]);
    expect(filterBoards(rows, { ...all, q: "zzz" })).toEqual([]);
  });
  it("combines search with the unassigned filter", () => { expect(filterBoards(rows, { q: "family", show: "unassigned", archived: false })).toEqual([]); });
});

describe("affectedText", () => {
  it("says when nothing is linked", () => { expect(affectedText([])).toBe("It is not linked to any project."); });
  it("names one or many projects and says they stay", () => {
    expect(affectedText([{ name: "A" }])).toMatch(/1 project: A\. The project will stay/);
    expect(affectedText([{ name: "A" }, { name: "B" }])).toMatch(/2 projects: A, B\. The projects will stay/);
  });
});
