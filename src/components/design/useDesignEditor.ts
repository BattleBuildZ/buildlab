"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renameDesign, saveDesign } from "@/app/(app)/tools/designs/actions";
import type { SaveState } from "@/components/workspace";
import { evaluateDoc, type BodyEval } from "@/lib/design/engine";
import { checkMesh } from "@/lib/model/geometry";
import { trisOf } from "@/lib/design/mesh";
import {
  addBody, bodyById, canRedo, canUndo, combineBodies, commit, duplicateBody, makeBody, redo, releaseCombine, removeBody, rotateBy, setHeight, setProfiles, startHistory, undo, updateBody,
  type History,
} from "@/lib/design/ops";
import { loadManifold } from "@/lib/design/wasm";
import { MAX_BODIES, round3, type Body, type BodyKind, type CombineOp, type DesignDoc, type Profile, type Vec } from "@/lib/design/types";

export type ViewMode = "perspective" | "top" | "front" | "right";
export const SNAP_STEPS = [0.1, 0.5, 1, 5, 10] as const;
export type SolidInfo = { closed: boolean; volume: number };

// All state for the 3D design editor: the design with undo/redo, selection, the ticked bodies for union/subtract, the
// geometry engine results, and saving. The design saves itself a moment after each edit; "Saved" is only shown after the
// server confirmed the write.
export function useDesignEditor({ designId, initialName, initialDoc, initialRevision }: { designId: string; initialName: string; initialDoc: DesignDoc; initialRevision: number }) {
  const [h, setH] = useState<History>(() => startHistory(initialDoc));
  const [name, setName] = useState(initialName);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickNonce, setPickNonce] = useState(0);
  const [checked, setChecked] = useState<string[]>([]);
  const [snapOn, setSnapOn] = useState(true);
  const [snapStep, setSnapStep] = useState<number>(1);
  const [view, setView] = useState<ViewMode>("perspective");
  const [fitNonce, setFitNonce] = useState(0);
  const [sketchId, setSketchId] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedDoc, setSavedDoc] = useState<DesignDoc>(initialDoc);
  const [notice, setNotice] = useState<string | null>(null);
  const [evals, setEvals] = useState<Map<string, BodyEval>>(new Map());
  const [evalsDoc, setEvalsDoc] = useState<DesignDoc | null>(null); // the design the current geometry belongs to
  const [engine, setEngine] = useState<"loading" | "ready" | "failed">("loading");
  const revision = useRef(initialRevision);
  const [revisionState, setRevisionState] = useState(initialRevision);
  const savedRef = useRef<DesignDoc>(initialDoc);
  const latest = useRef<DesignDoc>(initialDoc);
  const inflight = useRef(false);

  const doc = h.present;
  useEffect(() => { latest.current = doc; }, [doc]);

  /* ---- geometry: re-evaluated a moment after each edit ------------------------------------------------------------- */
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const api = await loadManifold();
        if (cancelled) return;
        const r = evaluateDoc(api, doc);
        if (cancelled) return;
        setEvals(r);
        setEvalsDoc(doc);
        setEngine("ready");
      } catch {
        if (!cancelled) setEngine("failed");
      }
    }, 60);
    return () => { cancelled = true; clearTimeout(t); };
  }, [doc]);

  // Whether each finished body is a closed solid that can be printed. Computed once per geometry result.
  const solids = useMemo(() => {
    const m = new Map<string, SolidInfo>();
    for (const b of doc.bodies) {
      const e = evals.get(b.id);
      if (!e || !e.ok || b.parent) continue;
      m.set(b.id, { closed: checkMesh(trisOf(e.mesh)).closed, volume: e.volume });
    }
    return m;
  }, [evals, doc.bodies]);

  /* ---- saving ------------------------------------------------------------------------------------------------------ */
  const flush = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    while (latest.current !== savedRef.current) {
      const next = latest.current;
      setSave("saving");
      let r: Awaited<ReturnType<typeof saveDesign>>;
      try {
        r = await saveDesign(designId, next, revision.current);
      } catch {
        setSave("error");
        setSaveError("Could not reach the server. Your changes are still on this screen. Check your connection, then press Retry.");
        inflight.current = false;
        return;
      }
      if (!r.ok || !r.data) {
        setSave("error");
        setSaveError(r.ok ? "The design was not saved." : r.error);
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
  }, [designId]);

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

  /* ---- editing ----------------------------------------------------------------------------------------------------- */
  const apply = useCallback((fn: (d: DesignDoc) => DesignDoc) => {
    setNotice(null);
    setH((cur) => commit(cur, fn(cur.present)));
  }, []);

  const pick = (id: string | null) => { setSelectedId(id); if (id) setPickNonce((n) => n + 1); };
  const selected: Body | null = doc.bodies.find((b) => b.id === selectedId) ?? null;
  const liveChecked = checked.filter((id) => doc.bodies.some((b) => b.id === id && b.parent === null));
  const full = doc.bodies.length >= MAX_BODIES;

  // The point a new combine turns and scales about: the middle of the bodies' overall box.
  function centreOf(ids: string[]): Vec {
    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const id of ids) {
      const e = evals.get(id);
      if (!e || !e.ok) continue;
      min = min.map((v, i) => Math.min(v, e.min[i])); max = max.map((v, i) => Math.max(v, e.max[i]));
    }
    return min[0] === Infinity ? { x: 0, y: 0, z: 0 } : { x: round3((min[0] + max[0]) / 2), y: round3((min[1] + max[1]) / 2), z: round3((min[2] + max[2]) / 2) };
  }

  return {
    doc, name, selected, selectedId: selected ? selectedId : null, select: pick, pickNonce,
    checked: liveChecked,
    toggleChecked: (id: string) => setChecked((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])),
    clearChecked: () => setChecked([]),
    snapOn, setSnapOn, snapStep, setSnapStep,
    view, setView, fitNonce, fit: () => setFitNonce((n) => n + 1),
    sketchId, openSketch: (id: string | null) => setSketchId(id),
    save, saveError, dirty, notice, setNotice, retrySave: () => { setSaveError(null); void flush(); },
    revision: revisionState,
    evals, engine, solids,
    current: evalsDoc === doc, // false for a moment after each edit, while the geometry catches up
    canUndo: canUndo(h), canRedo: canRedo(h),
    undo: () => setH(undo),
    redo: () => setH(redo),
    async rename(next: string): Promise<string | null> {
      const r = await renameDesign(designId, next);
      if (!r.ok) return r.error;
      setName(next.trim());
      return null;
    },
    add(kind: Exclude<BodyKind, "combine">) {
      if (full) { setNotice(`A design can hold up to ${MAX_BODIES} bodies.`); return; }
      const b = makeBody(doc, kind);
      apply((d) => addBody(d, b));
      pick(b.id);
      if (kind === "extrude") setSketchId(b.id);
    },
    update: (id: string, patch: Partial<Body>) => apply((d) => updateBody(d, id, patch)),
    setHeight: (id: string, height: number) => apply((d) => setHeight(d, id, height)),
    setProfiles: (id: string, profiles: Profile[]) => apply((d) => setProfiles(d, id, profiles)),
    remove(id: string) {
      const r = removeBody(doc, id);
      apply(() => r.doc);
      if (r.notice) setNotice(r.notice);
      setSelectedId(null);
      setChecked((c) => c.filter((x) => x !== id));
    },
    duplicate(id: string) {
      const r = duplicateBody(doc, id);
      if (!r.id) { setNotice(`A design can hold up to ${MAX_BODIES} bodies.`); return; }
      apply(() => r.doc);
      pick(r.id);
    },
    rotate: (id: string, axis: "x" | "y" | "z", deg: number) => apply((d) => rotateBy(d, id, axis, deg)),
    move: (id: string, pos: Vec) => apply((d) => updateBody(d, id, { pos })),
    toggleHidden: (id: string) => apply((d) => updateBody(d, id, { hidden: !(bodyById(d, id)?.hidden ?? false) })),
    combine(op: CombineOp) {
      const r = combineBodies(doc, liveChecked, op, centreOf(liveChecked));
      if (!r.id) { setNotice(r.error ?? "Those bodies could not be combined."); return; }
      apply(() => r.doc);
      setChecked([]);
      pick(r.id);
    },
    release(id: string) { apply((d) => releaseCombine(d, id)); setSelectedId(null); },
    // Lowers or raises a body so its lowest point rests exactly on the bed (Z = 0).
    dropToBed(id: string) {
      const e = evals.get(id);
      if (!e || !e.ok) return;
      apply((d) => {
        const b = bodyById(d, id);
        return b ? updateBody(d, id, { pos: { ...b.pos, z: round3(b.pos.z - e.min[2]) } }) : d;
      });
    },
  };
}
export type DesignEditor = ReturnType<typeof useDesignEditor>;
