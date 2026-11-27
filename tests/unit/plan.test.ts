import { describe, expect, it } from "vitest";
import { cutListCsv } from "@/lib/model/cutcsv";
import { dimsRecord, groupPieces, planCutSync, planPrintSync, type CutRow, type PrintRow } from "@/lib/model/plan";
import { draftSteps } from "@/lib/model/steps";
import type { Piece } from "@/lib/model/types";
import { makePiece } from "@/lib/model/ops";

let n = 0;
const board = (over: Partial<Piece> = {}): Piece => ({ ...makePiece([], { shape: "box", method: "wood", name: "Shelf board" }), id: `b${++n}`, length: 450, width: 200, thickness: 18, ...over });
const bracket = (over: Partial<Piece> = {}): Piece => ({ ...makePiece([], { shape: "box", method: "print", name: "Bracket" }), id: `k${++n}`, length: 30, width: 20, thickness: 10, ...over });

// What the server would store after applying a plan.
function applyCut(plan: ReturnType<typeof planCutSync>, rows: CutRow[], done = 0): CutRow[] {
  const out = [...rows];
  for (const it of plan.items) {
    const synced = { name: it.modelName, material: it.modelMaterial, group: it.group, quantity: it.quantity, dims: dimsRecord(it.dims) };
    const dims = it.dims.map((d, i) => ({ id: `d${i}`, label: d.label, mm: d.mm, inch: null as number | null }));
    const existing = out.find((r) => r.id === it.rowId);
    if (existing) {
      existing.name = it.name; existing.quantity = it.quantity; existing.model_piece_ids = it.pieceIds; existing.model_synced = synced;
      for (const d of it.dims) { const e = existing.dims.find((x) => x.label === d.label); if (e) e.mm = d.mm; else existing.dims.push({ id: "n", label: d.label, mm: d.mm, inch: null }); }
    } else out.push({ id: `row${out.length + 1}`, model_key: it.modelKey, model_piece_ids: it.pieceIds, name: it.name, material: it.material, quantity: it.quantity, assembly_id: "a", needs_review: false, review_note: null, dims, doneUnits: done, model_synced: synced });
  }
  return out;
}

describe("cut list sync", () => {
  it("three matching boards become one row of quantity three, unchanged by rotating one", () => {
    const pieces = [board(), board(), board()];
    pieces[1] = { ...pieces[1], rot: { x: 0, y: 90, z: 0 } };
    const plan = planCutSync(pieces, []);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]).toMatchObject({ kind: "add", quantity: 3, name: "Shelf board" });
    expect(plan.items[0].dims.map((d) => [d.label, d.mm])).toEqual([["length", 450], ["width", 200], ["thickness", 18]]);
  });
  it("keeps distinct rows when name, material, group or size differ", () => {
    const g = groupPieces([board(), board({ material: "Birch ply" }), board({ group: "Frame" }), board({ name: "Top" }), board({ length: 451 }), board()], "wood");
    expect(g.map((x) => x.pieceIds.length)).toEqual([2, 1, 1, 1, 1]);
  });
  it("is idempotent: running it again on the result changes nothing", () => {
    const pieces = [board(), board(), board(), board({ name: "Top", length: 600 })];
    const rows = applyCut(planCutSync(pieces, []), []);
    expect(rows).toHaveLength(2);
    const again = planCutSync(pieces, rows);
    expect(again.items.every((i) => i.kind === "same")).toBe(true);
    expect(again.counts).toMatchObject({ add: 0, change: 0, same: 2, orphan: 0 });
  });
  it("never touches manual rows", () => {
    const manual: CutRow = { id: "m", model_key: null, model_piece_ids: [], name: "Shelf board", material: null, quantity: 9, assembly_id: "a", needs_review: false, review_note: null, dims: [], doneUnits: 0, model_synced: null };
    const plan = planCutSync([board()], [manual]);
    expect(plan.items[0].kind).toBe("add");
    expect(plan.orphans).toHaveLength(0);
  });
  it("updates quantity and size when the model changes, keeping inch entries and flagging checked-off pieces", () => {
    const pieces = [board(), board(), board()];
    const rows = applyCut(planCutSync(pieces, []), [], 2);
    rows[0].dims[0].inch = 17.7165; // user typed inches
    const changed = pieces.map((p, i) => (i === 0 ? { ...p, length: 460 } : p)).map((p) => ({ ...p, length: 460 }));
    const plan = planCutSync(changed, rows);
    expect(plan.items[0].kind).toBe("change");
    expect(plan.items[0].changes.join(" ")).toMatch(/Length 450 mm → 460 mm/);
    expect(plan.items[0].review).toMatch(/2 of 3 pieces were already checked off/);
    expect(plan.items[0].review).toMatch(/inch value you entered was left/);
  });
  it("keeps one row and trims the quantity when a piece is deleted, remembering completed tiles", () => {
    const pieces = [board(), board(), board()];
    const rows = applyCut(planCutSync(pieces, []), [], 3);
    const plan = planCutSync(pieces.slice(0, 2), rows);
    expect(plan.items[0]).toMatchObject({ kind: "change", quantity: 2, moveCompleted: 2 });
    expect(plan.items[0].review).toMatch(/now needs only 2/);
  });
  it("lets you review a row whose pieces were all deleted instead of removing it", () => {
    const rows = applyCut(planCutSync([board({ name: "Top" })], []), []);
    const plan = planCutSync([], rows);
    expect(plan.items).toHaveLength(0);
    expect(plan.orphans).toEqual([expect.objectContaining({ rowId: rows[0].id, name: "Top" })]);
  });
  it("a name and material you edited stay put, and a second run is then a no-op", () => {
    const pieces = [board({ material: "Birch ply" })];
    let rows = applyCut(planCutSync(pieces, []), []);
    rows[0].name = "My shelf"; rows[0].material = "Oak";
    const plan = planCutSync(pieces, rows);
    expect(plan.items[0]).toMatchObject({ kind: "same", name: "My shelf", material: "Oak" });
    rows = applyCut(plan, rows);
    expect(planCutSync(pieces, rows).items.every((i) => i.kind === "same")).toBe(true);
    // a real model change still goes through, and the edits are still kept
    const grown = [{ ...pieces[0], length: 460 }];
    const next = planCutSync(grown, rows);
    expect(next.items[0]).toMatchObject({ kind: "change", name: "My shelf", material: "Oak" });
    rows = applyCut(next, rows);
    expect(planCutSync(grown, rows).items.every((i) => i.kind === "same")).toBe(true);
  });
  it("keeps a name you edited in the cut list, and follows the model when you did not", () => {
    const pieces = [board()];
    const rows = applyCut(planCutSync(pieces, []), []);
    const renamedInModel = [{ ...pieces[0], name: "Shelf plank" }];
    expect(planCutSync(renamedInModel, rows).items[0]).toMatchObject({ name: "Shelf plank", kind: "change" });
    rows[0].name = "My own name";
    expect(planCutSync(renamedInModel, rows).items[0].name).toBe("My own name");
  });
  it("quietly relinks when a piece is swapped for an identical one (no visible change, no new row)", () => {
    const [a, b] = [board(), board()];
    const rows = applyCut(planCutSync([a, b], []), []);
    const c = board();
    const plan = planCutSync([a, c], rows); // b deleted, identical c added: still quantity 2
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]).toMatchObject({ kind: "same", relink: true, rowId: rows[0].id });
    expect(plan.items[0].pieceIds.sort()).toEqual([a.id, c.id].sort());
    rows[0].model_piece_ids = plan.items[0].pieceIds;
    expect(planCutSync([a, c], rows).items[0].relink).toBe(false);
  });
  it("splitting a group never collides on the stable key", () => {
    const [a, b, c] = [board(), board(), board()];
    const rows = applyCut(planCutSync([a, b, c], []), []);
    const plan = planCutSync([{ ...a, length: 500 }, b, c], rows);
    const keys = plan.items.map((i) => i.modelKey);
    expect(new Set(keys).size).toBe(2);
    expect(plan.items.filter((i) => i.kind === "add")).toHaveLength(1);
    expect(plan.items.find((i) => i.kind === "add")!.modelKey).not.toBe(rows[0].model_key);
  });
});

describe("print sync", () => {
  const hash = (p: Piece) => `h-${p.length}x${p.width}x${p.thickness}`;
  it("groups identical brackets, attaches an STL once and is a no-op the second time", () => {
    const pieces = [bracket(), bracket()];
    const first = planPrintSync(pieces, [], hash);
    expect(first.items[0]).toMatchObject({ kind: "add", quantity: 2, file: "attach", hash: "h-30x20x10" });
    const row: PrintRow = { id: "p1", model_key: first.items[0].modelKey, model_piece_ids: first.items[0].pieceIds, name: "Bracket", quantity: 2, material: null, completed: false, generatedHash: "h-30x20x10", model_synced: { name: "Bracket", quantity: 2, dims: dimsRecord(first.items[0].dims) } };
    const second = planPrintSync(pieces, [row], hash);
    expect(second.items[0]).toMatchObject({ kind: "same", file: "current" });
    const resized = planPrintSync(pieces.map((p) => ({ ...p, length: 35 })), [row], hash);
    expect(resized.items[0]).toMatchObject({ kind: "change", file: "replace" });
  });
  it("a print part name you edited is kept and a second run is a no-op", () => {
    const pieces = [bracket()];
    const first = planPrintSync(pieces, [], hash);
    const it0 = first.items[0];
    const row: PrintRow = { id: "p1", model_key: it0.modelKey, model_piece_ids: it0.pieceIds, name: "My bracket", quantity: 1, material: null, completed: false, generatedHash: it0.hash, model_synced: { name: it0.modelName, quantity: 1, dims: dimsRecord(it0.dims) } };
    expect(planPrintSync(pieces, [row], hash).items[0]).toMatchObject({ kind: "same", name: "My bracket" });
  });
  it("warns when a part already marked printed changes size", () => {
    const p = bracket();
    const base = planPrintSync([p], [], hash).items[0];
    const row: PrintRow = { id: "p1", model_key: base.modelKey, model_piece_ids: base.pieceIds, name: "Bracket", quantity: 1, material: null, completed: true, generatedHash: "h-30x20x10", model_synced: { name: "Bracket", quantity: 1, dims: dimsRecord(base.dims) } };
    expect(planPrintSync([{ ...p, thickness: 12 }], [row], hash).items[0].note).toMatch(/marked printed/);
  });
});

describe("draft steps and CSV", () => {
  it("drafts a mixed build from what the project has, leaving missing specs blank", () => {
    const phases = draftSteps({
      hardware: [{ id: "h1", name: "M4 x 20 bolts", quantity_required: 8, notes: null }, { id: "h2", name: "Wood glue", quantity_required: null, notes: null }],
      cut: [{ id: "c1", name: "Shelf board", material: "Birch ply", quantity: 3, dims: [{ label: "length", mm: 450, inch: null }], fabrication_note: null }],
      print: [{ id: "p1", name: "Bracket", quantity: 2, material: null, infill: null, supports: null, orientation: null }],
    });
    expect(phases.map((p) => p.name)).toEqual(["Prepare", "Cut", "Print", "Dry fit", "Assemble"]);
    expect(phases[1].steps[0].title).toBe("Cut 3 × Shelf board");
    expect(phases[2].steps[0].instructions).toContain("Material: ________");
    expect(phases[4].steps[0].instructions).toContain("8 × M4 x 20 bolts");
    expect(phases[4].steps[0].instructions).toContain("Adhesive: Wood glue");
  });
  it("drafts nothing for an empty project", () => {
    expect(draftSteps({ hardware: [], cut: [], print: [] })).toEqual([]);
  });
  it("exports labelled mm and in columns and leaves a blank inch cell blank", () => {
    const csv = cutListCsv([{ name: "Shelf board", material: "Birch", group: "Shelf", quantity: 3, done: 1, fabrication_note: null, needs_review: false, review_note: null, dims: [{ label: "length", mm: 450, inch: null }, { label: "width", mm: 200, inch: 7.875 }, { label: "thickness", mm: 18, inch: null }] }]);
    const [head, row] = csv.split("\r\n");
    expect(head).toContain("Length (mm),Width (mm),Thickness (mm)");
    expect(head).toContain("Length (in)");
    expect(row).toBe("Shelf board,Birch,Shelf,3,1 of 3,450,200,18,,,7.875,,,,,");
  });
});
