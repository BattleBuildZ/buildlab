"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { saveModel } from "@/app/(app)/projects/[id]/model-actions";
import type { SaveState } from "@/components/workspace";
import { addPiece, canRedo, canUndo, commit, duplicatePiece, makePiece, redo, removePiece, rotateBy, startHistory, undo, updatePiece, type History } from "@/lib/model/ops";
import { MAX_PIECES, type Method, type ModelDoc, type Piece, type Shape, type Vec } from "@/lib/model/types";

export type ViewMode = "perspective" | "top" | "front";
export const SNAP_STEPS = [1, 5, 10, 25] as const;

// All state for the 3D editor: the model with undo/redo, selection, snapping, and saving to the server. The model is
// saved by itself a moment after each edit. "Saved" is only shown after the server confirmed the write.
export function useModelEditor({ projectId, initialDoc, initialRevision }: { projectId: string; initialDoc: ModelDoc; initialRevision: number }) {
  const [h, setH] = useState<History>(() => startHistory(initialDoc));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickNonce, setPickNonce] = useState(0); // bumps on every pick, even of the piece that is already selected
  const [snapOn, setSnapOn] = useState(true);
  const [snapStep, setSnapStep] = useState<number>(1);
  const [view, setView] = useState<ViewMode>("perspective");
  const [fitNonce, setFitNonce] = useState(0);
  const [save, setSave] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedDoc, setSavedDoc] = useState<ModelDoc>(initialDoc);
  const [notice, setNotice] = useState<string | null>(null);
  const revision = useRef(initialRevision);
  const [revisionState, setRevisionState] = useState(initialRevision);
  const savedRef = useRef<ModelDoc>(initialDoc);
  const latest = useRef<ModelDoc>(initialDoc);
  const inflight = useRef(false);

  const doc = h.present;
  useEffect(() => { latest.current = doc; }, [doc]);

  const flush = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    while (latest.current !== savedRef.current) {
      const next = latest.current;
      setSave("saving");
      let r: Awaited<ReturnType<typeof saveModel>>;
      try {
        r = await saveModel(projectId, next, revision.current);
      } catch {
        // The request itself failed (offline, dropped connection). Keep the edit on screen and offer Retry.
        setSave("error");
        setSaveError("Could not reach the server. Your changes are still on this screen. Check your connection, then press Retry.");
        inflight.current = false;
        return;
      }
      if (!r.ok || !r.data) {
        setSave("error");
        setSaveError(r.ok ? "The model was not saved." : r.error);
        inflight.current = false;
        return;
      }
      revision.current = r.data.revision;
      savedRef.current = next;
      setRevisionState(r.data.revision);
      setSavedDoc(next);
    }
    setSave("saved");
    setSaveError(null);
    inflight.current = false;
  }, [projectId]);

  useEffect(() => {
    if (doc === savedRef.current) return;
    const t = setTimeout(() => { void flush(); }, 700);
    return () => clearTimeout(t);
  }, [doc, flush]);

  const dirty = doc !== savedDoc;
  useEffect(() => {
    if (!dirty && save !== "saving") return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, save]);

  const apply = useCallback((fn: (d: ModelDoc) => ModelDoc) => {
    setNotice(null);
    setH((cur) => commit(cur, fn(cur.present)));
  }, []);

  const pick = (id: string | null) => { setSelectedId(id); if (id) setPickNonce((n) => n + 1); };
  const selected: Piece | null = doc.pieces.find((p) => p.id === selectedId) ?? null;

  return {
    doc,
    selected,
    selectedId: selected ? selectedId : null,
    select: pick,
    pickNonce,
    snapOn, setSnapOn, snapStep, setSnapStep,
    view, setView, fitNonce, fit: () => setFitNonce((n) => n + 1),
    save, saveError, dirty, notice, retrySave: () => { setSaveError(null); void flush(); },
    revision: revisionState,
    canUndo: canUndo(h), canRedo: canRedo(h),
    undo: () => setH(undo),
    redo: () => setH(redo),
    add(shape: Shape, method: Method) {
      if (doc.pieces.length >= MAX_PIECES) { setNotice(`A model can hold up to ${MAX_PIECES} pieces.`); return; }
      const p = makePiece(doc.pieces, { shape, method });
      apply((d) => addPiece(d, p));
      pick(p.id);
    },
    update: (id: string, patch: Partial<Omit<Piece, "id">>) => apply((d) => updatePiece(d, id, patch)),
    remove(id: string) { apply((d) => removePiece(d, id)); setSelectedId(null); },
    duplicate(id: string) {
      if (doc.pieces.length >= MAX_PIECES) { setNotice(`A model can hold up to ${MAX_PIECES} pieces.`); return; }
      const r = duplicatePiece(doc, id);
      if (r.id) { apply(() => r.doc); pick(r.id); }
    },
    rotate: (id: string, axis: "x" | "y" | "z", deg: number) => apply((d) => rotateBy(d, id, axis, deg)),
    move: (id: string, pos: Vec) => apply((d) => updatePiece(d, id, { pos })),
    toggleHidden: (id: string) => apply((d) => updatePiece(d, id, { hidden: !(d.pieces.find((p) => p.id === id)?.hidden ?? false) })),
  };
}
export type ModelEditor = ReturnType<typeof useModelEditor>;
