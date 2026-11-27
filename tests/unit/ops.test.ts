import { describe, expect, it } from "vitest";
import { addPiece, canRedo, canUndo, commit, duplicatePiece, makePiece, redo, rotateBy, snap, startHistory, undo, updatePiece } from "@/lib/model/ops";
import { emptyModel, modelSchema, pieceDims } from "@/lib/model/types";

describe("model edits", () => {
  it("undoes and redoes, and a new edit clears redo", () => {
    let h = startHistory(emptyModel());
    const p = makePiece([], { shape: "box" });
    h = commit(h, addPiece(h.present, p));
    h = commit(h, updatePiece(h.present, p.id, { name: "Shelf" }));
    expect(h.present.pieces[0].name).toBe("Shelf");
    h = undo(h);
    expect(h.present.pieces[0].name).toBe(p.name);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present.pieces[0].name).toBe("Shelf");
    h = undo(h);
    h = commit(h, updatePiece(h.present, p.id, { name: "Other" }));
    expect(canRedo(h)).toBe(false);
    h = undo(undo(h));
    expect(h.present.pieces).toHaveLength(0);
    expect(canUndo(h)).toBe(false);
  });
  it("keeps cut dimensions when a piece is turned in the scene", () => {
    let doc = addPiece(emptyModel(), makePiece([], { shape: "box", name: "Board" }));
    const id = doc.pieces[0].id;
    const before = pieceDims(doc.pieces[0]);
    doc = rotateBy(doc, id, "y", 90);
    doc = rotateBy(doc, id, "x", 90);
    expect(doc.pieces[0].rot).toEqual({ x: 90, y: 90, z: 0 });
    expect(pieceDims(doc.pieces[0])).toEqual(before);
    expect(rotateBy(doc, id, "y", 280).pieces[0].rot.y).toBe(10);
  });
  it("duplicates with the same name and size so identical pieces count together", () => {
    let doc = addPiece(emptyModel(), makePiece([], { shape: "box", name: "Board" }));
    const r = duplicatePiece(doc, doc.pieces[0].id);
    doc = r.doc;
    expect(doc.pieces).toHaveLength(2);
    expect(doc.pieces[1].name).toBe(doc.pieces[0].name);
    expect(doc.pieces[1].id).not.toBe(doc.pieces[0].id);
    expect(doc.pieces[1].pos.x).toBeGreaterThan(doc.pieces[0].pos.x);
  });
  it("snaps to the chosen step and validates documents", () => {
    expect(snap(12.4, 5)).toBe(10);
    expect(snap(12.6, 5)).toBe(15);
    expect(snap(12.34567, 0)).toBe(12.346);
    const doc = addPiece(emptyModel(), makePiece([], { shape: "box" }));
    expect(modelSchema.safeParse(doc).success).toBe(true);
    expect(modelSchema.safeParse({ ...doc, pieces: [{ ...doc.pieces[0], length: -5 }] }).success).toBe(false);
    expect(modelSchema.safeParse({ ...doc, pieces: [doc.pieces[0], doc.pieces[0]] }).success).toBe(false);
  });
});
