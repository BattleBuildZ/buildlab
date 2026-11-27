"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renameDesign, saveDesign } from "@/app/(app)/tools/designs/actions";
import type { SaveState } from "@/components/workspace";
import { evaluateDoc, type BodyEval } from "@/lib/design/engine";
import { checkMesh } from "@/lib/model/geometry";
import { trisOf } from "@/lib/design/mesh";
import { setDim } from "@/lib/design/dims";
import {
  addBody, bodyById, canRedo, canUndo, combineBodies, commit, duplicateBody, makeBody, makeBoard, makeSketch, redo, releaseCombine, removeBody, rotateBy, setHeight, setMethod, setProfiles, startHistory, undo, updateBody,
  type History, type SketchPlane,
} from "@/lib/design/ops";
import { loadManifold } from "@/lib/design/wasm";
import type { Units } from "@/lib/design/units";
import { MAX_BODIES, round3, type Body, type BodyKind, type CombineOp, type DesignDoc, type Method, type Profile, type Vec } from "@/lib/design/types";

export type ViewMode = "perspective" | "top" | "front" | "right";
export type Tool = "select" | "move" | "resize";
export type { Units } from "@/lib/design/units";
export const SNAP_STEPS = [0.1, 0.5, 1, 5, 10] as const;
export type SolidInfo = { closed: boolean; volume: number };

// All state for the 3D design editor: the design with undo/redo, selection, the ticked bodies for union/subtract, the
// geometry engine results, and saving. The design saves itself a moment after each edit; "Saved" is only shown after the
// server confirmed the write.
export function useDesignEditor({ designId, initialName, initialDoc, initialRevision }: { designId: string; initialName: string; initialDoc: DesignDoc; initialRevision: number }) {
  const [h, setH] = useState<History>(() => startHistory(initialDoc));
  const [name, setName] = useState(initialName);
  // The selection is an ordered list. For one body it is that body; for two or more it is what Union, Subtract and
  // Intersect work on, and for Subtract the first one is kept and the rest are cut out of it.
  const [selection, setSelection] = useState<string[]>([]);
  const [pickNonce, setPickNonce] = useState(0);
  const [tool, setToolState] = useState<Tool>("select");
  const [units, setUnits] = useState<Units>("mm");
  const [keepProportions, setKeepProportions] = useState(false);
  const [multi, setMulti] = useState(false); // touch: every tap adds to the selection
  const [fitSelNonce, setFitSelNonce] = useState(0);
  const [preview, setPreview] = useState<{ sx: number; sy: number; sz: number } | null>(null); // a board being sized in the Add Part popover
  const [snapOn, setSnapOn] = useState(true);
  const [snapStep, setSnapStep] = useState<number>(1);
  const [view, setView] = useState<ViewMode>("perspective");
  const [fitNonce, setFitNonce] = useState(0);
  const [sketchId, setSketchId] = useState<string | null>(null);
  const [sketchPlane, setSketchPlane] = useState<SketchPlane>("top");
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

  const live = selection.filter((id) => doc.bodies.some((b) => b.id === id));
  const pick = (id: string | null, additive = false) => {
    if (!id) { if (!additive) setSelection([]); return; }
    setPickNonce((n) => n + 1);
    setSelection((cur) => {
      if (!additive && !multi) return [id];
      return cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    });
  };
  const selectedId = live.length === 1 ? live[0] : null;
  const selected: Body | null = doc.bodies.find((b) => b.id === selectedId) ?? null;
  // Only bodies that are not already inside a combine can be combined.
  const liveChecked = live.filter((id) => doc.bodies.some((b) => b.id === id && b.parent === null));
  const full = doc.bodies.length >= MAX_BODIES;
  const setTool = (t: Tool) => setToolState(t);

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

  // A combine can fail (the cutter removes everything, an intersection is empty). Check the result first, so a failed
  // operation never swallows its bodies: nothing is changed and the reason is shown.
  async function tryCombine(op: CombineOp) {
    const r = combineBodies(doc, liveChecked, op, centreOf(liveChecked));
    if (!r.id) { setNotice(r.error ?? "Those bodies could not be combined."); return; }
    try {
      const api = await loadManifold();
      const res = evaluateDoc(api, r.doc).get(r.id);
      if (!res || !res.ok) { setNotice(`${COMBINE_NAMES[op]} was not applied: ${res && !res.ok ? res.problem : "the result could not be built."} Your bodies are unchanged.`); return; }
    } catch { setNotice("The geometry engine is not ready yet. Try again in a moment."); return; }
    apply(() => r.doc);
    setSelection([r.id]);
  }

  return {
    doc, name, selected, selectedId, selectedIds: live, select: pick, pickNonce,
    setSelection: (ids: string[]) => setSelection(ids),
    checked: liveChecked,
    toggleChecked: (id: string) => setSelection((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])),
    clearChecked: () => setSelection([]),
    // Subtract keeps the first body of the selection. This moves one body to the front.
    makeKeep: (id: string) => setSelection((c) => (c.includes(id) ? [id, ...c.filter((x) => x !== id)] : c)),
    preview, setPreview,
    tool, setTool, units, setUnits, keepProportions, setKeepProportions, multi, setMulti,
    snapOn, setSnapOn, snapStep, setSnapStep,
    view, setView, fitNonce, fit: () => setFitNonce((n) => n + 1), fitSelNonce, fitSelection: () => setFitSelNonce((n) => n + 1),
    sketchId, sketchPlane, openSketch: (id: string | null) => setSketchId(id),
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
      setSelection([b.id]);
      setPickNonce((n) => n + 1);
      if (kind === "extrude") setSketchId(b.id);
    },
    addBoard(sx: number, sy: number, sz: number) {
      if (full) { setNotice(`A design can hold up to ${MAX_BODIES} bodies.`); return; }
      const b = makeBoard(doc, sx, sy, sz);
      apply((d) => addBody(d, b));
      setSelection([b.id]);
      setPickNonce((n) => n + 1);
      setToolState("select");
      setFitNonce((n) => n + 1);
    },
    // Starts a sketch on the chosen plane. The sketch opens in its own flat view, looking straight at that plane.
    addSketch(plane: SketchPlane) {
      if (full) { setNotice(`A design can hold up to ${MAX_BODIES} bodies.`); return; }
      const b = makeSketch(doc, plane);
      apply((d) => addBody(d, b));
      setSelection([b.id]);
      setSketchPlane(plane);
      setSketchId(b.id);
    },
    update: (id: string, patch: Partial<Body>) => apply((d) => updateBody(d, id, patch)),
    setMethod: (id: string, m: Method) => apply((d) => setMethod(d, id, m)),
    setHeight: (id: string, height: number) => apply((d) => setHeight(d, id, height)),
    setProfiles: (id: string, profiles: Profile[]) => apply((d) => setProfiles(d, id, profiles)),
    // One size of one body. Without "keep proportions" only that size changes.
    dim: (id: string, key: string, mm: number) => apply((d) => setDim(d, id, key, mm, keepProportions)),
    // A drag on the canvas ends as exactly one undo step.
    setPose: (id: string, pose: { pos?: Vec; rot?: Vec }) => apply((d) => updateBody(d, id, pose)),
    remove(id: string) {
      const r = removeBody(doc, id);
      apply(() => r.doc);
      if (r.notice) setNotice(r.notice);
      setSelection((c) => c.filter((x) => x !== id));
    },
    removeSelected() {
      let d = doc;
      let note: string | undefined;
      for (const id of live) { if (!bodyById(d, id)) continue; const r = removeBody(d, id); d = r.doc; note = r.notice ?? note; }
      apply(() => d);
      if (note) setNotice(note);
      setSelection([]);
    },
    duplicate(id: string) {
      const r = duplicateBody(doc, id);
      if (!r.id) { setNotice(`A design can hold up to ${MAX_BODIES} bodies.`); return; }
      apply(() => r.doc);
      setSelection([r.id]);
      setPickNonce((n) => n + 1);
    },
    rotate: (id: string, axis: "x" | "y" | "z", deg: number) => apply((d) => rotateBy(d, id, axis, deg)),
    move: (id: string, pos: Vec) => apply((d) => updateBody(d, id, { pos })),
    toggleHidden: (id: string) => apply((d) => updateBody(d, id, { hidden: !(bodyById(d, id)?.hidden ?? false) })),
    combine: (op: CombineOp) => tryCombine(op),
    release(id: string) { apply((d) => releaseCombine(d, id)); setSelection([]); },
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
const COMBINE_NAMES: Record<CombineOp, string> = { union: "Union", subtract: "Subtract", intersect: "Intersect" };
export type DesignEditor = ReturnType<typeof useDesignEditor>;
