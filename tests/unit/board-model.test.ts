import { describe, expect, it } from "vitest";
import {
  assignParents, bounds, commit, deleteItems, diffItems, duplicateItems, fitView, groupSelection, makeItem, moveItems, movingIds, normalizeUrl, paintOrder, parseYouTubeId,
  redo, reorder, replace, resizeBox, screenToWorld, snapshot, startHistory, undo, ungroup, zoomAt, type Item,
} from "@/lib/board-model";

const it1 = (id: string, x: number, y: number, w = 100, h = 80, over: Partial<Item> = {}): Item => ({ id, kind: "text", x, y, w, h, z: 1, parentId: null, data: { text: id }, ...over });
const grp = (id: string, x: number, y: number, w: number, h: number): Item => ({ id, kind: "group", x, y, w, h, z: -1, parentId: null, data: { title: id } });

describe("view", () => {
  it("zooms around the cursor so the point under it does not move", () => {
    const v = { x: 40, y: 20, zoom: 1 };
    const before = screenToWorld(v, 300, 200);
    const z = zoomAt(v, 2, 300, 200);
    const after = screenToWorld(z, 300, 200);
    expect(z.zoom).toBe(2);
    expect(after.x).toBeCloseTo(before.x); expect(after.y).toBeCloseTo(before.y);
  });
  it("keeps zoom between 10% and 300%", () => { expect(zoomAt({ x: 0, y: 0, zoom: 1 }, 100, 0, 0).zoom).toBe(3); expect(zoomAt({ x: 0, y: 0, zoom: 1 }, 0.0001, 0, 0).zoom).toBe(0.1); });
  it("fits everything in view and never zooms in past 100%", () => {
    const v = fitView([it1("a", 0, 0, 4000, 2000)], 800, 600);
    expect(v.zoom).toBeLessThan(0.25);
    const w = fitView([it1("a", 0, 0, 100, 100)], 800, 600);
    expect(w.zoom).toBe(1);
    expect(fitView([], 800, 600)).toEqual({ x: 400, y: 300, zoom: 1 });
  });
  it("bounds covers every item", () => { expect(bounds([it1("a", 0, 0), it1("b", 200, 100, 50, 50)])).toEqual({ x: 0, y: 0, w: 250, h: 150 }); expect(bounds([])).toBeNull(); });
});

describe("moving and resizing", () => {
  it("moves the chosen items and the members of a chosen group together", () => {
    const items = [grp("g", 0, 0, 400, 300), it1("in", 50, 50, 100, 80, { parentId: "g" }), it1("out", 900, 0)];
    const moved = moveItems(items, ["g"], 10, 20);
    expect(moved.find((i) => i.id === "g")).toMatchObject({ x: 10, y: 20 });
    expect(moved.find((i) => i.id === "in")).toMatchObject({ x: 60, y: 70 });
    expect(moved.find((i) => i.id === "out")).toMatchObject({ x: 900, y: 0 });
    expect(movingIds(items, ["g"])).toEqual(new Set(["g", "in"]));
  });
  it("resizes by a handle and keeps the opposite edge fixed", () => {
    const b = { x: 100, y: 100, w: 200, h: 100 };
    expect(resizeBox(b, "se", 50, 20)).toEqual({ x: 100, y: 100, w: 250, h: 120 });
    expect(resizeBox(b, "nw", 40, 10)).toEqual({ x: 140, y: 110, w: 160, h: 90 });
    expect(resizeBox(b, "e", -500, 0).w).toBe(60);
    expect(resizeBox(b, "s", 0, -500).h).toBe(40);
  });
  it("keeps a picture's shape when dragged by a corner", () => {
    const r = resizeBox({ x: 0, y: 0, w: 400, h: 200 }, "se", 100, 5, true);
    expect(r.w).toBe(500); expect(r.h).toBe(250);
    const nw = resizeBox({ x: 100, y: 100, w: 400, h: 200 }, "nw", 100, 0, true);
    expect(nw).toEqual({ x: 200, y: 150, w: 300, h: 150 });
  });
});

describe("groups", () => {
  it("an item dropped inside a frame joins the smallest frame holding its centre, and leaves when moved out", () => {
    const items = [grp("big", 0, 0, 1000, 800), grp("small", 100, 100, 300, 300), it1("a", 150, 150)];
    expect(assignParents(items, ["a"]).find((i) => i.id === "a")!.parentId).toBe("small");
    const out = assignParents([...items.slice(0, 2), it1("a", 700, 600, 100, 80, { parentId: "small" })], ["a"]);
    expect(out.find((i) => i.id === "a")!.parentId).toBe("big");
    const away = assignParents([...items.slice(0, 2), it1("a", 5000, 5000, 100, 80, { parentId: "small" })], ["a"]);
    expect(away.find((i) => i.id === "a")!.parentId).toBeNull();
  });
  it("groups never nest", () => { const items = [grp("g", 0, 0, 500, 500), grp("h", 10, 10, 100, 100)]; expect(assignParents(items, ["h"]).find((i) => i.id === "h")!.parentId).toBeNull(); });
  it("groups a selection in a new frame behind them", () => {
    const r = groupSelection([it1("a", 100, 100), it1("b", 300, 200)], ["a", "b"])!;
    const g = r.items.find((i) => i.id === r.groupId)!;
    expect(g.kind).toBe("group"); expect(g.x).toBeLessThan(100); expect(g.w).toBeGreaterThan(300); expect(g.z).toBeLessThan(1);
    expect(r.items.filter((i) => i.parentId === g.id).map((i) => i.id).sort()).toEqual(["a", "b"]);
    expect(groupSelection([grp("g", 0, 0, 10, 10)], ["g"])).toBeNull();
  });
  it("ungroup removes only the frame; deleting a frame keeps its members", () => {
    const items = [grp("g", 0, 0, 500, 500), it1("a", 10, 10, 100, 80, { parentId: "g" })];
    expect(ungroup(items, "g")).toEqual([{ ...items[1], parentId: null }]);
    expect(deleteItems(items, ["g"])).toEqual([{ ...items[1], parentId: null }]);
  });
});

describe("edits", () => {
  it("duplicate copies a frame with its members and re-points them", () => {
    const items = [grp("g", 0, 0, 500, 500), it1("a", 10, 10, 100, 80, { parentId: "g" })];
    const d = duplicateItems(items, ["g"]);
    expect(d.items).toHaveLength(4);
    const copyG = d.items.find((i) => i.kind === "group" && i.id !== "g")!;
    const copyA = d.items.find((i) => i.kind === "text" && i.id !== "a")!;
    expect(copyA.parentId).toBe(copyG.id);
    expect(copyA.x).toBe(42);
    expect(d.ids).toEqual([copyG.id]);
    copyA.data.text = "changed"; expect(items[1].data.text).toBe("a");
  });
  it("front and back change order but never move frames", () => {
    const items = [it1("a", 0, 0, 10, 10, { z: 1 }), it1("b", 0, 0, 10, 10, { z: 2 }), grp("g", 0, 0, 10, 10)];
    expect(reorder(items, ["a"], "front").find((i) => i.id === "a")!.z).toBeGreaterThan(2);
    expect(reorder(items, ["b"], "back").find((i) => i.id === "b")!.z).toBeLessThan(-1);
    expect(reorder(items, ["g"], "front").find((i) => i.id === "g")!.z).toBe(-1);
  });
  it("paints frames first, then items from back to front", () => { expect(paintOrder([it1("a", 0, 0, 1, 1, { z: 5 }), grp("g", 0, 0, 1, 1), it1("b", 0, 0, 1, 1, { z: 2 })]).map((i) => i.id)).toEqual(["g", "b", "a"]); });
  it("makes a new item centred where asked", () => { const i = makeItem("text", { x: 500, y: 300 }, 3); expect(i.x).toBe(380); expect(i.y).toBe(220); expect(i.z).toBe(3); expect(i.id).toMatch(/[0-9a-f-]{36}/); });
});

describe("undo and redo", () => {
  it("steps back and forward, and a new change clears redo", () => {
    const a = [it1("a", 0, 0)], b = [...a, it1("b", 10, 10)], c = [...b, it1("c", 20, 20)];
    let h = startHistory(a); h = commit(h, b); h = commit(h, c);
    h = undo(h); expect(h.present).toBe(b);
    h = undo(h); expect(h.present).toBe(a);
    expect(undo(h)).toBe(h);
    h = redo(h); expect(h.present).toBe(b);
    h = commit(h, [it1("z", 1, 1)]); expect(h.future).toEqual([]); expect(redo(h)).toBe(h);
  });
  it("replace changes what is shown without adding an undo step", () => { const h = startHistory([it1("a", 0, 0)]); const r = replace(h, [it1("a", 5, 5)]); expect(r.past).toHaveLength(0); expect(undo(r)).toBe(r); });
  it("keeps at most 100 steps", () => { let h = startHistory([]); for (let i = 0; i < 150; i++) h = commit(h, [it1("a", i, 0)]); expect(h.past).toHaveLength(100); });
});

describe("what needs saving", () => {
  it("finds changed, new and removed items only", () => {
    const a = it1("a", 0, 0), b = it1("b", 10, 10), c = it1("c", 20, 20);
    const saved = snapshot([a, b, c]);
    expect(diffItems(saved, [a, b, c])).toEqual({ upserts: [], deletes: [] });
    const d = diffItems(saved, [{ ...a, x: 5 }, b, it1("n", 1, 1)]);
    expect(d.upserts.map((i) => i.id).sort()).toEqual(["a", "n"]);
    expect(d.deletes.sort()).toEqual(["c"]);
  });
  it("ignores movement smaller than the two decimals the database keeps", () => { const a = it1("a", 10, 10); expect(diffItems(snapshot([a]), [{ ...a, x: 10.001 }]).upserts).toEqual([]); });
});

describe("links", () => {
  it("accepts http and https links and adds https to bare domains", () => {
    expect(normalizeUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(normalizeUrl("example.com/page")).toBe("https://example.com/page");
    expect(normalizeUrl("  http://example.com  ")).toBe("http://example.com/");
  });
  it("rejects other schemes, passwords in the address, spaces and nonsense", () => {
    for (const bad of ["javascript:alert(1)", "ftp://example.com", "data:text/html,hi", "https://user:pw@example.com", "two words.com", "", "hello", "file:///etc/passwd"]) expect(normalizeUrl(bad)).toBeNull();
  });
  it("finds the YouTube id in every common link shape", () => {
    const id = "dQw4w9WgXcQ";
    for (const u of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?t=5`, `https://m.youtube.com/watch?v=${id}&list=x`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`, `https://www.youtube-nocookie.com/embed/${id}`, `youtube.com/watch?v=${id}`]) expect(parseYouTubeId(u)).toBe(id);
    for (const u of ["https://vimeo.com/123456789", "https://example.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/watch?v=short", "https://www.youtube.com/"]) expect(parseYouTubeId(u)).toBeNull();
  });
});
