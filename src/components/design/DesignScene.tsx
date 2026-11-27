"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { dimsOf } from "@/lib/design/dims";
import type { BodyEval } from "@/lib/design/engine";
import { axisWorld, bodyMatrix, poseAfter, type Axis } from "@/lib/design/frame";
import { snap } from "@/lib/design/ops";
import { MAX_DIM, MIN_DIM, methodOf, round3, type Body, type Vec } from "@/lib/design/types";
import { lenLabel, lenText, parseLen, type Units } from "@/lib/design/units";
import type { Tool, ViewMode } from "./useDesignEditor";

const COLORS = { wood: 0xc9a46b, print: 0x3f9d86, reference: 0xb4ae9c } as const;
const GHOST = 0x8a8f98, LIME = 0xc8ef3c, SEL = 0x4f81c7, KEEP = 0x3b6fb6, CUT = 0xd2693f;
const ROT_SNAP = (15 * Math.PI) / 180;

type Props = {
  bodies: Body[];
  evals: Map<string, BodyEval>;
  selectedIds: string[];
  tool: Tool;
  view: ViewMode;
  fitNonce: number;
  fitSelNonce: number;
  snapOn: boolean;
  snapStep: number;
  units: Units;
  keepProportions: boolean;
  multi: boolean;
  preview: { pos: Vec; size: [number, number, number] } | null; // a board being sized in the Add Part popover
  onSelect: (id: string | null, additive: boolean) => void;
  onPose: (id: string, pose: { pos?: Vec; rot?: Vec }) => void;
  onDim: (id: string, key: string, mm: number) => void;
  onNudge: (id: string, delta: Vec) => void;
  onCancelTool: () => void;
};

type Entry = { mesh: THREE.Mesh; edges: THREE.LineSegments; sig: string; ghost: boolean };
type Handle = { mesh: THREE.Mesh; id: string; key: string; label: string; dir: THREE.Vector3; value: number };
type LabelDef = { el: HTMLElement; point: THREE.Vector3 };

const sigOf = (e: Extract<BodyEval, { ok: true }>) => `${e.mesh.positions.length}|${e.mesh.indices.length}|${e.volume.toFixed(5)}|${e.min.map((v) => v.toFixed(4))}|${e.max.map((v) => v.toFixed(4))}`;

function build(e: Extract<BodyEval, { ok: true }>) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(e.mesh.positions, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(e.mesh.normals, 3));
  g.setIndex(new THREE.BufferAttribute(e.mesh.indices, 1));
  g.computeBoundingBox();
  return g;
}

export default function DesignScene(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ sync: (p: Props) => void; fit: (v: ViewMode, selection: boolean) => void; dispose: () => void } | null>(null);
  const latest = useRef(props);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => { latest.current = props; });

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      // WebGL is an external system that can be missing; reporting that is a legitimate state change here.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed("This browser could not start 3D graphics (WebGL). The Items list and Properties still work.");
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    el.appendChild(renderer.domElement);
    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.touchAction = "none";
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "application");
    canvas.setAttribute("aria-label", "3D design view. Drag to orbit, right-drag or two fingers to pan, wheel or pinch to zoom. Arrow keys move the selected body in X and Y, Page Up and Page Down move it in Z. Escape cancels a drag. Use the Items list to choose bodies.");

    // Overlays made by hand (not React) because they follow the camera on every frame: dimension labels and the live readout.
    const labelsEl = document.createElement("div");
    labelsEl.className = "dx-labels";
    el.appendChild(labelsEl);
    const liveEl = document.createElement("div");
    liveEl.className = "dx-live";
    liveEl.setAttribute("role", "status");
    liveEl.hidden = true;
    el.appendChild(liveEl);
    const setLive = (t: string | null) => { liveEl.hidden = !t; if (t) liveEl.textContent = t; };

    const scene = new THREE.Scene();
    const group = new THREE.Group();
    scene.add(group);
    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const sun = new THREE.DirectionalLight(0xffffff, 0.95);
    sun.position.set(500, -800, 1200);
    scene.add(sun);
    const back = new THREE.DirectionalLight(0xffffff, 0.35);
    back.position.set(-600, 700, 400);
    scene.add(back);
    // Z is up and the XY plane is the bed. A light grid: lines every 10 mm, stronger every 100 mm.
    const fine = new THREE.GridHelper(2000, 200, 0xb9b4a0, 0xdcd8c8);
    fine.rotation.x = Math.PI / 2;
    (fine.material as THREE.Material).transparent = true;
    (fine.material as THREE.Material).opacity = 0.35;
    const coarse = new THREE.GridHelper(2000, 20, 0xa09b8a, 0xbdb8a6);
    coarse.rotation.x = Math.PI / 2;
    coarse.position.z = 0.01;
    (coarse.material as THREE.Material).transparent = true;
    (coarse.material as THREE.Material).opacity = 0.7;
    scene.add(fine, coarse);
    const axisLine = (to: THREE.Vector3, color: number) => {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.05), to]);
      scene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color })));
    };
    axisLine(new THREE.Vector3(100, 0, 0.05), 0xd33f3f); // +X
    axisLine(new THREE.Vector3(0, 100, 0.05), 0x3fa34d); // +Y
    axisLine(new THREE.Vector3(0, 0, 100), 0x3f6fd3); // +Z (up)

    const persp = new THREE.PerspectiveCamera(40, 1, 1, 60000);
    const ortho = new THREE.OrthographicCamera(-500, 500, 500, -500, -60000, 60000);
    persp.up.set(0, 0, 1);
    let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = persp;
    persp.position.set(300, -300, 240);
    let controls = new OrbitControls(camera, canvas);

    const entries = new Map<string, Entry>();
    const handles: Handle[] = [];
    const handleGroup = new THREE.Group();
    scene.add(handleGroup);
    const labels: LabelDef[] = [];
    let previewMesh: THREE.Group | null = null;
    function syncPreview(p: Props) {
      if (previewMesh) {
        previewMesh.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); const mt = m.material as THREE.Material | undefined; if (mt) mt.dispose(); });
        scene.remove(previewMesh);
        previewMesh = null;
      }
      if (!p.preview) return;
      const g = new THREE.BoxGeometry(...p.preview.size);
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.35, depthWrite: false })));
      grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0x4a5a00 })));
      grp.position.set(p.preview.pos.x, p.preview.pos.y, p.preview.pos.z);
      previewMesh = grp;
      scene.add(grp);
    }
    const ray = new THREE.Raycaster();
    let raf = 0;

    /* ---- drawing -------------------------------------------------------------------------------------------------- */
    const wpp = (at: THREE.Vector3) => {
      const h = Math.max(1, el!.clientHeight);
      return camera instanceof THREE.PerspectiveCamera ? (2 * camera.position.distanceTo(at) * Math.tan((camera.fov * Math.PI) / 360)) / h : (camera.top - camera.bottom) / camera.zoom / h;
    };
    const placeLabels = () => {
      const w = el!.clientWidth, h = el!.clientHeight;
      for (const l of labels) {
        const p = l.point.clone().project(camera);
        const behind = p.z > 1 || p.z < -1;
        l.el.style.display = behind ? "none" : "";
        l.el.style.transform = `translate(${Math.round((p.x * 0.5 + 0.5) * w)}px, ${Math.round((-p.y * 0.5 + 0.5) * h)}px) translate(-50%, -50%)`;
      }
    };
    const draw = () => {
      for (const hd of handles) hd.mesh.scale.setScalar(wpp(hd.mesh.position) * (coarsePointer ? 13 : 9));
      renderer.render(scene, camera);
      placeLabels();
    };
    const render = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    const css = () => {
      const bg = getComputedStyle(el).getPropertyValue("--ws-recess").trim() || "#ece9dc";
      scene.background = new THREE.Color(bg);
    };
    css();

    function setupControls(view: ViewMode) {
      const target = controls.target.clone();
      controls.dispose();
      camera = view === "perspective" ? persp : ortho;
      controls = new OrbitControls(camera, canvas);
      controls.target.copy(target);
      controls.enableDamping = false;
      controls.enableRotate = view === "perspective";
      controls.screenSpacePanning = true;
      controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
      controls.addEventListener("change", render);
      tcMove.camera = camera;
      tcTurn.camera = camera;
      controls.update();
    }
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.addEventListener("change", render);

    function resize() {
      const w = Math.max(1, el!.clientWidth), h = Math.max(1, el!.clientHeight);
      renderer.setSize(w, h, false);
      persp.aspect = w / h;
      persp.updateProjectionMatrix();
      const half = (ortho.top - ortho.bottom) / 2 || 500;
      ortho.left = -half * (w / h); ortho.right = half * (w / h); ortho.top = half; ortho.bottom = -half;
      ortho.updateProjectionMatrix();
      render();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    function fit(view: ViewMode, selectionOnly: boolean) {
      const box = new THREE.Box3();
      const sel = new Set(latest.current.selectedIds);
      for (const [id, e] of entries) if (e.mesh.visible && !e.ghost && (!selectionOnly || sel.has(id))) box.expandByObject(e.mesh);
      if (box.isEmpty()) box.set(new THREE.Vector3(-60, -60, 0), new THREE.Vector3(60, 60, 40));
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const radius = Math.max(size.length() / 2, 20);
      setupControls(view);
      controls.target.copy(center);
      if (view === "perspective") {
        // The narrower of the vertical and horizontal view angles decides how far back to stand, so a tall phone screen still fits the part.
        const vHalf = (persp.fov * Math.PI) / 360;
        const half = Math.min(vHalf, Math.atan(Math.tan(vHalf) * (persp.aspect || 1)));
        const dist = (radius / Math.sin(half)) * 1.15;
        const dir = new THREE.Vector3(1, -1, 0.8);
        persp.position.copy(center).add(dir.normalize().multiplyScalar(dist));
        persp.up.set(0, 0, 1);
        persp.near = Math.max(0.5, dist / 400); persp.far = dist * 60;
        persp.updateProjectionMatrix();
      } else {
        const w = el!.clientWidth || 1, h = el!.clientHeight || 1;
        const across = view === "top" ? size.x : view === "front" ? size.x : size.y;
        const down = view === "top" ? size.y : size.z;
        const half = Math.max(down / 2, across / 2 / (w / h), 10) * 1.25;
        ortho.left = -half * (w / h); ortho.right = half * (w / h); ortho.top = half; ortho.bottom = -half;
        ortho.near = -60000; ortho.far = 60000;
        const far = 5000;
        if (view === "top") { ortho.position.copy(center).add(new THREE.Vector3(0, 0, far)); ortho.up.set(0, 1, 0); }
        else if (view === "front") { ortho.position.copy(center).add(new THREE.Vector3(0, -far, 0)); ortho.up.set(0, 0, 1); }
        else { ortho.position.copy(center).add(new THREE.Vector3(far, 0, 0)); ortho.up.set(0, 0, 1); }
        ortho.zoom = 1;
        ortho.updateProjectionMatrix();
      }
      controls.update();
      render();
    }

    const dropEntry = (e: Entry) => { e.mesh.geometry.dispose(); e.edges.geometry.dispose(); (e.mesh.material as THREE.Material).dispose(); (e.edges.material as THREE.Material).dispose(); group.remove(e.mesh); };

    /* ---- move and turn gizmo --------------------------------------------------------------------------------------- */
    const proxy = new THREE.Object3D();
    scene.add(proxy);
    const tcMove = new TransformControls(camera, canvas);
    const tcTurn = new TransformControls(camera, canvas);
    tcMove.setMode("translate"); tcTurn.setMode("rotate");
    tcMove.setSpace("world"); tcTurn.setSpace("world");
    tcMove.size = 0.85; tcTurn.size = 0.7;
    const helpers = [tcMove.getHelper(), tcTurn.getHelper()];
    helpers.forEach((hp) => { hp.visible = false; scene.add(hp); });
    let gizmoBody: string | null = null;
    let gizmoDown = false; // a gizmo drag began in this gesture, so the click is not a selection
    type Pose = { id: string; pos: THREE.Vector3; mode: "translate" | "rotate" | null; cancelled: boolean };
    let pose: Pose | null = null;

    // After a drag is committed the old mesh stays where the drag left it until the new geometry arrives, so nothing jumps back.
    const held = new Map<string, THREE.Matrix4>();
    let heldEvals: Map<string, BodyEval> | null = null;
    const hold = (id: string, m: THREE.Matrix4) => { held.set(id, m.clone()); heldEvals = latest.current.evals; };
    const resetMesh = (id: string) => { const en = entries.get(id); if (en) { en.mesh.matrixAutoUpdate = true; en.mesh.position.set(0, 0, 0); en.mesh.quaternion.identity(); en.mesh.updateMatrix(); } };

    const fmtMove = (mm: number) => lenLabel(mm, latest.current.units);
    function deltaMatrix(base: THREE.Vector3): THREE.Matrix4 {
      const q = proxy.quaternion;
      const t = new THREE.Matrix4().makeTranslation(proxy.position.x, proxy.position.y, proxy.position.z);
      const r = new THREE.Matrix4().makeRotationFromQuaternion(q);
      const back = new THREE.Matrix4().makeTranslation(-base.x, -base.y, -base.z);
      return t.multiply(r).multiply(back);
    }
    function showPreview(d: THREE.Matrix4) {
      if (!pose) return;
      const en = entries.get(pose.id);
      if (!en) return;
      en.mesh.matrixAutoUpdate = false; en.mesh.matrix.copy(d); en.mesh.matrixWorldNeedsUpdate = true;
    }
    function liveText(mode: "translate" | "rotate", axis: string | null) {
      if (mode === "translate") {
        const d = proxy.position.clone().sub(pose!.pos);
        const part = (n: number, a: string) => (Math.abs(n) > 0.0005 ? `${a} ${fmtMove(round3(n))}` : "");
        return `Move ${[part(d.x, "X"), part(d.y, "Y"), part(d.z, "Z")].filter(Boolean).join("  ") || "0"}`;
      }
      const q = proxy.quaternion;
      const v = new THREE.Vector3(q.x, q.y, q.z);
      let deg = (2 * Math.atan2(v.length(), q.w) * 180) / Math.PI;
      const ax = axis && "XYZ".includes(axis[0]) ? axis[0] : "";
      const unitAxis = new THREE.Vector3(ax === "X" ? 1 : 0, ax === "Y" ? 1 : 0, ax === "Z" ? 1 : 0);
      if (ax && v.dot(unitAxis) < 0) deg = -deg;
      if (deg > 180) deg -= 360;
      return `Turn ${deg >= 0 ? "+" : ""}${parseFloat(deg.toFixed(2))}° ${ax ? `about ${ax}` : ""}`;
    }
    function bindGizmo(tc: TransformControls, mode: "translate" | "rotate") {
      tc.addEventListener("dragging-changed", (ev) => {
        const on = Boolean((ev as unknown as { value: boolean }).value);
        controls.enabled = !on;
        // The arrows and the turning arcs share one body. While one of them is held the other is switched off, so a drag can
        // never move and turn at once (the arrows win where they overlap an arc, because they are checked first).
        const other = tc === tcMove ? tcTurn : tcMove;
        other.enabled = on ? false : Boolean(gizmoBody);
        if (on) {
          gizmoDown = true;
          if (gizmoBody) pose = { id: gizmoBody, pos: proxy.position.clone(), mode, cancelled: false };
          labelsEl.style.visibility = "hidden";
        } else {
          labelsEl.style.visibility = "";
          const p = pose;
          pose = null;
          setLive(null);
          if (!p) return;
          const body = latest.current.bodies.find((b) => b.id === p.id);
          const moved = proxy.position.distanceTo(p.pos) > 0.0005 || proxy.quaternion.angleTo(new THREE.Quaternion()) > 1e-6;
          if (!p.cancelled && body && moved) {
            const d = deltaMatrix(p.pos);
            hold(p.id, d);
            const next = poseAfter(body, d);
            latest.current.onPose(body.id, mode === "translate" ? { pos: next.pos } : { rot: next.rot, pos: next.pos });
          } else resetMesh(p.id);
          proxy.position.set(body?.pos.x ?? 0, body?.pos.y ?? 0, body?.pos.z ?? 0);
          proxy.quaternion.identity();
          render();
        }
      });
      tc.addEventListener("objectChange", () => {
        if (!pose) return;
        showPreview(deltaMatrix(pose.pos));
        setLive(liveText(mode, tc.axis));
        render();
      });
      tc.addEventListener("change", render);
    }
    bindGizmo(tcMove, "translate");
    bindGizmo(tcTurn, "rotate");
    tcMove.attach(proxy);
    tcTurn.attach(proxy);
    // No free tumble: only the three arcs turn a part, so every pose stays a clean angle about X, Y or Z.
    try {
      const g = (tcTurn as unknown as { _gizmo: { gizmo: { rotate: THREE.Object3D }; picker: { rotate: THREE.Object3D } } })._gizmo;
      for (const grp of [g.gizmo.rotate, g.picker.rotate]) for (const c of [...grp.children]) if (c.name === "XYZE" || c.name === "E") grp.remove(c);
    } catch { /* keep the default handles if the library layout ever changes */ }

    /* ---- dimension labels and resize handles ----------------------------------------------------------------------- */
    function clearOverlays() {
      for (const l of labels) l.el.remove();
      labels.length = 0;
      for (const h of handles) { h.mesh.geometry.dispose(); (h.mesh.material as THREE.Material).dispose(); handleGroup.remove(h.mesh); }
      handles.length = 0;
    }
    function addLabel(point: THREE.Vector3, name: string, valueMm: number, edit: { id: string; key: string; min: number; max: number } | null) {
      const units = latest.current.units;
      const wrap = document.createElement(edit ? "button" : "span");
      wrap.className = edit ? "dx-label" : "dx-label dx-label-ro";
      const nm = document.createElement("span");
      nm.className = "dx-label-name";
      nm.textContent = name;
      const val = document.createElement("b");
      val.textContent = lenLabel(valueMm, units);
      wrap.append(nm, val);
      if (edit) {
        const btn = wrap as HTMLButtonElement;
        btn.type = "button";
        btn.setAttribute("aria-label", `${name} ${lenLabel(valueMm, units)}. Click to type an exact value.`);
        btn.addEventListener("pointerdown", (e) => e.stopPropagation());
        btn.addEventListener("click", () => {
          const input = document.createElement("input");
          input.className = "dx-label-input";
          input.inputMode = "decimal";
          input.value = lenText(valueMm, units);
          input.setAttribute("aria-label", `${name} in ${units === "in" ? "inches" : "millimetres"}`);
          const msg = document.createElement("span");
          msg.className = "dx-label-msg";
          msg.setAttribute("role", "alert");
          let done = false;
          const restore = () => { if (done) return; done = true; wrap.replaceChildren(nm, val); wrap.hidden = false; };
          const commit = () => {
            if (done) return;
            const mm = parseLen(input.value, units);
            if (mm === null) { msg.textContent = "Enter a number."; input.setAttribute("aria-invalid", "true"); return; }
            if (mm < edit.min || mm > edit.max) { msg.textContent = `Use ${lenText(edit.min, units)} to ${lenText(edit.max, units)} ${units}.`; input.setAttribute("aria-invalid", "true"); return; }
            done = true;
            if (Math.abs(mm - valueMm) > 0.0005) latest.current.onDim(edit.id, edit.key, mm);
            else { done = false; restore(); }
          };
          input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") { e.preventDefault(); commit(); }
            if (e.key === "Escape") { e.preventDefault(); restore(); canvas.focus(); }
          });
          input.addEventListener("blur", () => { if (!done) { if (parseLen(input.value, units) === null || input.getAttribute("aria-invalid")) restore(); else commit(); } });
          input.addEventListener("pointerdown", (e) => e.stopPropagation());
          wrap.replaceChildren(nm, input, msg);
          input.focus();
          input.select();
        });
      }
      labelsEl.appendChild(wrap);
      labels.push({ el: wrap, point });
    }
    function buildOverlays(p: Props) {
      clearOverlays();
      const single = p.selectedIds.length === 1 ? p.bodies.find((b) => b.id === p.selectedIds[0]) : undefined;
      const ev = single ? p.evals.get(single.id) : undefined;
      if (!single || !ev || !ev.ok || single.parent || single.hidden) return;
      if (p.tool === "move") return;
      const m = bodyMatrix(single);
      const lmin = ev.localMin, ls = ev.localSize;
      const at = (fx: number, fy: number, fz: number) => new THREE.Vector3(lmin[0] + ls[0] * fx, lmin[1] + ls[1] * fy, lmin[2] + ls[2] * fz).applyMatrix4(m);
      const dims = dimsOf(single);
      const byAxis = (a: Axis) => dims.find((d) => d.axis === a);
      // Labels sit on the lower front, right and vertical edges of the body's own box, so they follow it when it is turned.
      const placeFor: Record<Axis, THREE.Vector3> = { 0: at(0.5, 0, 0), 1: at(1, 0.5, 0), 2: at(1, 0, 0.5) };
      for (const a of [0, 1, 2] as Axis[]) {
        const d = byAxis(a);
        if (d) addLabel(placeFor[a], d.label, d.value, { id: single.id, key: d.key, min: d.min, max: d.max });
        else if (a === 0 && (single.kind === "cylinder" || single.kind === "sphere")) {
          const dd = dims.find((x) => x.axis === null);
          if (dd) addLabel(placeFor[0], dd.label, dd.value, { id: single.id, key: dd.key, min: dd.min, max: dd.max });
        } else if ((single.kind === "extrude" || single.kind === "combine") && a < 2) {
          addLabel(placeFor[a], a === 0 ? "Overall X" : "Overall Y", ls[a] * single.scale[a === 0 ? "x" : "y"], null);
        } else if (single.kind === "combine") {
          addLabel(placeFor[a], "Overall Z", ls[2] * single.scale.z, null);
        }
      }
      if (single.kind === "combine") addLabel(placeFor[2], "Overall Z", ls[2] * single.scale.z, null);
      // Resize handles: one on the plus face of each size that runs along an axis.
      if (p.tool === "resize" || single.kind === "extrude") {
        for (const d of dims) {
          if (d.axis === null) continue;
          const a = d.axis;
          const f: [number, number, number] = [0.5, 0.5, 0.5];
          f[a] = 1;
          const pos = at(f[0], f[1], f[2]);
          const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: LIME, depthTest: false }));
          mesh.renderOrder = 10;
          mesh.position.copy(pos);
          mesh.userData.handle = true;
          handleGroup.add(mesh);
          handles.push({ mesh, id: single.id, key: d.key, label: d.label, dir: axisWorld(single, a), value: d.value });
        }
      }
    }

    function sync(p: Props) {
      if (heldEvals !== p.evals) held.clear();
      const byId = new Map(p.bodies.map((b) => [b.id, b]));
      const selSet = new Set(p.selectedIds);
      const sel = p.selectedIds.length === 1 ? byId.get(p.selectedIds[0]) : undefined;
      // Pieces taken into a combine are hidden, except as faint ghosts while you are looking at that combine or at the piece itself.
      const ghosts = new Set<string>();
      const walk = (b: Body) => { if (b.kind === "combine") for (const c of b.children) { ghosts.add(c); const cb = byId.get(c); if (cb) walk(cb); } };
      if (sel) { if (sel.parent) ghosts.add(sel.id); walk(sel); }
      const seen = new Set<string>();
      for (const b of p.bodies) {
        const ev = p.evals.get(b.id);
        const isGhost = b.parent !== null;
        const show = ev && ev.ok && !b.hidden && (!isGhost || ghosts.has(b.id));
        if (!ev || !ev.ok || !show) continue;
        seen.add(b.id);
        const sig = sigOf(ev) + (isGhost ? "g" : "");
        let e = entries.get(b.id);
        if (!e || e.sig !== sig) {
          if (e) dropEntry(e);
          const geometry = build(ev);
          const mat = new THREE.MeshStandardMaterial({ color: COLORS.reference, roughness: 0.78, metalness: 0.04, side: THREE.FrontSide });
          const mesh = new THREE.Mesh(geometry, mat);
          mesh.userData.id = b.id;
          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 30), new THREE.LineBasicMaterial({ color: 0x2b2b25 }));
          mesh.add(edges);
          group.add(mesh);
          e = { mesh, edges, sig, ghost: isGhost };
          entries.set(b.id, e);
        }
        const mat = e.mesh.material as THREE.MeshStandardMaterial;
        const order = p.selectedIds.indexOf(b.id);
        const multiSel = p.selectedIds.length >= 2 && order >= 0;
        mat.color.setHex(isGhost ? GHOST : COLORS[methodOf(b)]);
        mat.transparent = isGhost;
        mat.opacity = isGhost ? 0.3 : 1;
        mat.depthWrite = !isGhost;
        // One selected body glows lime. With several, the first (the one Subtract keeps) is blue and the rest (cut out) are orange.
        const glow = !selSet.has(b.id) ? 0x000000 : multiSel ? (order === 0 ? KEEP : CUT) : SEL;
        mat.emissive.setHex(glow);
        mat.emissiveIntensity = !selSet.has(b.id) ? 0 : multiSel ? 0.5 : 0.3;
        (e.edges.material as THREE.LineBasicMaterial).color.setHex(!selSet.has(b.id) ? 0x2b2b25 : multiSel ? (order === 0 ? 0x1f3f7a : 0x7a3315) : 0x1f3f7a);
        if (!pose) {
          const hm = held.get(b.id);
          if (hm) { e.mesh.matrixAutoUpdate = false; e.mesh.matrix.copy(hm); e.mesh.matrixWorldNeedsUpdate = true; }
          else { e.mesh.matrixAutoUpdate = true; e.mesh.position.set(0, 0, 0); e.mesh.quaternion.identity(); }
        }
      }
      for (const [id, e] of entries) if (!seen.has(id)) { dropEntry(e); entries.delete(id); }
      if (!pose) controls.enabled = true;

      // The move / turn gizmo sits on the pivot of the single selected body.
      const gb = p.tool === "move" && sel && !sel.parent && !sel.hidden && p.evals.get(sel.id)?.ok ? sel : null;
      gizmoBody = gb ? gb.id : null;
      helpers.forEach((hp) => { hp.visible = Boolean(gb); });
      tcMove.enabled = Boolean(gb); tcTurn.enabled = Boolean(gb);
      if (gb && !pose) { proxy.position.set(gb.pos.x, gb.pos.y, gb.pos.z); proxy.quaternion.identity(); }
      tcMove.setTranslationSnap(p.snapOn ? p.snapStep : null);
      tcTurn.setRotationSnap(p.snapOn ? ROT_SNAP : null);
      if (!pose) buildOverlays(p);
      syncPreview(p);
      render();
    }

    /* ---- picking, dragging bodies and handles ---------------------------------------------------------------------- */
    const ndc = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    };
    const pickBody = (e: PointerEvent) => {
      ray.setFromCamera(ndc(e), camera);
      const solid = [...entries.values()].filter((x) => !x.ghost).map((x) => x.mesh);
      const hit = ray.intersectObjects(solid, false)[0];
      return hit ? { id: hit.object.userData.id as string, point: hit.point.clone() } : null;
    };
    const pickHandle = (e: PointerEvent) => {
      if (!handles.length) return null;
      ray.setFromCamera(ndc(e), camera);
      const hit = ray.intersectObjects(handles.map((h) => h.mesh), false)[0];
      return hit ? handles.find((h) => h.mesh === hit.object) ?? null : null;
    };
    type Drag = { id: string; plane: THREE.Plane; start: THREE.Vector3; basePos: Vec };
    type HDrag = { h: Handle; origin: THREE.Vector3; t0: number; value: number; cancelled: boolean; next: number };
    let down: { x: number; y: number; id: string | null; drag: Drag | null; hdrag: HDrag | null } | null = null;

    // Where along the handle's axis line the pointer ray passes closest, as a distance from the handle in mm.
    const axisParam = (e: PointerEvent, origin: THREE.Vector3, dir: THREE.Vector3) => {
      ray.setFromCamera(ndc(e), camera);
      const w0 = origin.clone().sub(ray.ray.origin);
      const b = dir.dot(ray.ray.direction);
      const d = dir.dot(w0), ee = ray.ray.direction.dot(w0);
      const den = 1 - b * b;
      return Math.abs(den) < 1e-6 ? 0 : (b * ee - d) / den;
    };
    function previewResize(hd: HDrag, value: number) {
      const en = entries.get(hd.h.id);
      if (!en) return;
      const body = latest.current.bodies.find((b) => b.id === hd.h.id);
      const k = value / hd.value;
      const dir = hd.h.dir;
      const anchor = hd.origin.clone().sub(dir.clone().multiplyScalar(hd.value));
      let scale: THREE.Matrix4;
      let about = anchor;
      if (latest.current.keepProportions && body) { scale = new THREE.Matrix4().makeScale(k, k, k); about = new THREE.Vector3(body.pos.x, body.pos.y, body.pos.z); }
      else {
        scale = new THREE.Matrix4().identity();
        const s = k - 1;
        scale.set(1 + s * dir.x * dir.x, s * dir.x * dir.y, s * dir.x * dir.z, 0, s * dir.y * dir.x, 1 + s * dir.y * dir.y, s * dir.y * dir.z, 0, s * dir.z * dir.x, s * dir.z * dir.y, 1 + s * dir.z * dir.z, 0, 0, 0, 0, 1);
      }
      const m = new THREE.Matrix4().makeTranslation(about.x, about.y, about.z).multiply(scale).multiply(new THREE.Matrix4().makeTranslation(-about.x, -about.y, -about.z));
      en.mesh.matrixAutoUpdate = false;
      en.mesh.matrix.copy(m);
      en.mesh.matrixWorldNeedsUpdate = true;
    }
    function hdragValue(e: PointerEvent, hd: HDrag) {
      const t = axisParam(e, hd.origin, hd.h.dir) - hd.t0;
      const p = latest.current;
      const raw = hd.value + t;
      const v = p.snapOn ? snap(raw, p.snapStep) : round3(raw);
      return Math.min(MAX_DIM, Math.max(MIN_DIM, v));
    }

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      gizmoDown = false;
      const p = latest.current;
      const hh = pickHandle(e);
      if (hh) {
        const origin = hh.mesh.position.clone();
        down = { x: e.clientX, y: e.clientY, id: null, drag: null, hdrag: { h: hh, origin, t0: axisParam(e, origin, hh.dir), value: hh.value, cancelled: false, next: hh.value } };
        controls.enabled = false;
        labelsEl.style.visibility = "hidden";
        setLive(`${hh.label} ${lenLabel(hh.value, p.units)}`);
        e.stopImmediatePropagation();
        return;
      }
      const hit = pickBody(e);
      down = { x: e.clientX, y: e.clientY, id: hit?.id ?? null, drag: null, hdrag: null };
      const body = hit ? p.bodies.find((b) => b.id === hit.id) : undefined;
      // Dragging the selected body (select tool only) moves it on a plane through the spot you grabbed.
      if (p.tool === "select" && hit && body && p.selectedIds.length === 1 && hit.id === p.selectedIds[0] && body.parent === null) {
        const normal = p.view === "front" ? new THREE.Vector3(0, 1, 0) : p.view === "right" ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
        down.drag = { id: hit.id, plane, start: hit.point, basePos: { ...body.pos } };
        controls.enabled = false;
        e.stopImmediatePropagation();
      }
    };
    const dragDelta = (e: PointerEvent, d: Drag): Vec | null => {
      ray.setFromCamera(ndc(e), camera);
      const at = new THREE.Vector3();
      if (!ray.ray.intersectPlane(d.plane, at)) return null;
      const p = latest.current;
      const s = p.snapOn ? p.snapStep : 0;
      const raw = at.sub(d.start);
      const next = { x: snap(d.basePos.x + raw.x, s), y: snap(d.basePos.y + raw.y, s), z: snap(d.basePos.z + raw.z, s) };
      if (p.view === "front") next.y = d.basePos.y;
      else if (p.view === "right") next.x = d.basePos.x;
      else next.z = d.basePos.z;
      return { x: next.x - d.basePos.x, y: next.y - d.basePos.y, z: next.z - d.basePos.z };
    };
    const onMovePtr = (e: PointerEvent) => {
      if (!down) return;
      if (down.hdrag) {
        const v = hdragValue(e, down.hdrag);
        down.hdrag.next = v;
        previewResize(down.hdrag, v);
        setLive(`${down.hdrag.h.label} ${lenLabel(v, latest.current.units)}`);
        render();
        return;
      }
      if (!down.drag) return;
      const delta = dragDelta(e, down.drag);
      const en = entries.get(down.drag.id);
      if (!delta || !en) return;
      en.mesh.position.set(delta.x, delta.y, delta.z);
      setLive(`Move ${["X", "Y", "Z"].map((a, i) => ({ a, v: [delta.x, delta.y, delta.z][i] })).filter((q) => Math.abs(q.v) > 0.0005).map((q) => `${q.a} ${lenLabel(round3(q.v), latest.current.units)}`).join("  ") || "0"}`);
      render();
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!pose) controls.enabled = true;
      if (!d) return;
      if (d.hdrag) {
        const hd = d.hdrag;
        setLive(null);
        labelsEl.style.visibility = "";
        const en = entries.get(hd.h.id);
        if (!hd.cancelled && Math.abs(hd.next - hd.value) > 0.0005) {
          if (en) hold(hd.h.id, en.mesh.matrix);
          latest.current.onDim(hd.h.id, hd.h.key, hd.next);
        } else resetMesh(hd.h.id);
        render();
        return;
      }
      if (d.drag) {
        const delta = dragDelta(e, d.drag);
        setLive(null);
        if (delta && Math.hypot(delta.x, delta.y, delta.z) > 0.0005) {
          const b = d.drag.basePos;
          hold(d.drag.id, new THREE.Matrix4().makeTranslation(delta.x, delta.y, delta.z));
          latest.current.onPose(d.drag.id, { pos: { x: round3(b.x + delta.x), y: round3(b.y + delta.y), z: round3(b.z + delta.z) } });
        } else resetMesh(d.drag.id);
        return;
      }
      if (gizmoDown) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) latest.current.onSelect(d.id, e.shiftKey || e.ctrlKey || e.metaKey);
    };
    const cancelDrag = () => {
      let did = false;
      if (down?.hdrag) { down.hdrag.cancelled = true; did = true; resetMesh(down.hdrag.h.id); setLive(null); }
      if (down?.drag) { resetMesh(down.drag.id); down.drag = null; did = true; setLive(null); }
      if (pose) { pose.cancelled = true; resetMesh(pose.id); setLive(null); did = true; proxy.position.copy(pose.pos); proxy.quaternion.identity(); }
      if (did) render();
      return did;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (cancelDrag()) { e.preventDefault(); return; }
        latest.current.onCancelTool();
        return;
      }
      const p = latest.current;
      if (p.selectedIds.length !== 1) return;
      const b = p.bodies.find((x) => x.id === p.selectedIds[0]);
      if (!b || b.parent) return;
      const s = p.snapOn ? p.snapStep : 1;
      const m: Record<string, Vec> = {
        ArrowLeft: { x: -s, y: 0, z: 0 }, ArrowRight: { x: s, y: 0, z: 0 }, ArrowUp: { x: 0, y: s, z: 0 }, ArrowDown: { x: 0, y: -s, z: 0 },
        PageUp: { x: 0, y: 0, z: s }, PageDown: { x: 0, y: 0, z: -s },
      };
      const d = m[e.key];
      if (!d) return;
      e.preventDefault();
      p.onNudge(b.id, d);
    };
    canvas.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMovePtr);
    window.addEventListener("pointerup", onUp);
    canvas.addEventListener("keydown", onKey);

    const themeObserver = new MutationObserver(() => { css(); render(); });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => { css(); render(); };
    mq.addEventListener("change", onScheme);

    api.current = {
      sync,
      fit,
      dispose() {
        cancelAnimationFrame(raf);
        ro.disconnect();
        themeObserver.disconnect();
        mq.removeEventListener("change", onScheme);
        canvas.removeEventListener("pointerdown", onDown, true);
        window.removeEventListener("pointermove", onMovePtr);
        window.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("keydown", onKey);
        clearOverlays();
        if (previewMesh) { scene.remove(previewMesh); previewMesh = null; }
        tcMove.dispose(); tcTurn.dispose();
        controls.dispose();
        for (const e of entries.values()) dropEntry(e);
        fine.geometry.dispose(); coarse.geometry.dispose();
        renderer.dispose();
        canvas.remove(); labelsEl.remove(); liveEl.remove();
      },
    };
    // A read-only helper so browser tests can find where a point of the scene lands on screen. It changes nothing.
    const toScreen = (v: THREE.Vector3) => { const r = canvas.getBoundingClientRect(); const q = v.clone().project(camera); return { x: r.left + (q.x * 0.5 + 0.5) * r.width, y: r.top + (-q.y * 0.5 + 0.5) * r.height }; };
    Object.assign(el, {
      __project: (p: [number, number, number]) => toScreen(new THREE.Vector3(...p)),
      __handles: () => handles.map((h) => ({ key: h.key, ...toScreen(h.mesh.position) })),
    });
    resize();
    sync(latest.current);
    fit(latest.current.view, false);
    return () => { api.current?.dispose(); api.current = null; };
  }, []);

  const first = useRef(true);
  useEffect(() => {
    api.current?.sync(props);
    // The very first geometry arrives after the engine loads; frame it once.
    if (first.current && props.evals.size > 0) { first.current = false; api.current?.fit(props.view, false); }
  }, [props.bodies, props.evals, props.selectedIds, props.tool, props.snapOn, props.snapStep, props.view, props.units, props.keepProportions, props.preview]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.current?.fit(props.view, false); }, [props.view, props.fitNonce]);
  const selFirst = useRef(true);
  useEffect(() => { if (selFirst.current) { selFirst.current = false; return; } api.current?.fit(props.view, true); }, [props.fitSelNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={host} className="dx-scene" data-testid="design-scene">
      {failed ? <div className="ws-stage-empty" role="status"><p>{failed}</p></div> : null}
    </div>
  );
}
