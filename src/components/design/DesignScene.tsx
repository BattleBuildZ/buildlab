"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { BodyEval } from "@/lib/design/engine";
import { snap } from "@/lib/design/ops";
import type { Body, Vec } from "@/lib/design/types";
import type { ViewMode } from "./useDesignEditor";

const PRINT = 0x3f9d86, PLAIN = 0xb4ae9c, GHOST = 0x8a8f98, LIME = 0xc8ef3c;

type Props = {
  bodies: Body[];
  evals: Map<string, BodyEval>;
  selectedId: string | null;
  view: ViewMode;
  fitNonce: number;
  snapOn: boolean;
  snapStep: number;
  touchMove: boolean; // false: one-finger touch scrolls the page instead of moving the camera
  onSelect: (id: string | null) => void;
  onMove: (id: string, pos: Vec) => void;
  onNudge: (id: string, delta: Vec) => void;
};

type Entry = { mesh: THREE.Mesh; edges: THREE.LineSegments; sig: string; ghost: boolean };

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
  const api = useRef<{ sync: (p: Props) => void; fit: (v: ViewMode) => void; dispose: () => void } | null>(null);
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
      setFailed("This browser could not start 3D graphics (WebGL). The body list and inspector still work.");
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    el.appendChild(renderer.domElement);
    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "application");
    canvas.setAttribute("aria-label", "3D design view. Arrow keys move the selected body in X and Y, Page Up and Page Down move it in Z. Use the body list to choose bodies.");

    const scene = new THREE.Scene();
    const group = new THREE.Group();
    scene.add(group);
    scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.0);
    sun.position.set(500, -800, 1200);
    scene.add(sun);
    const back = new THREE.DirectionalLight(0xffffff, 0.35);
    back.position.set(-600, 700, 400);
    scene.add(back);
    // Z is up and the XY plane is the print bed. Grid lines every 10 mm, stronger every 100 mm.
    const fine = new THREE.GridHelper(2000, 200, 0x7a7a6a, 0xcfcab8);
    fine.rotation.x = Math.PI / 2;
    (fine.material as THREE.Material).transparent = true;
    (fine.material as THREE.Material).opacity = 0.4;
    const coarse = new THREE.GridHelper(2000, 20, 0x7a7a6a, 0x9c978a);
    coarse.rotation.x = Math.PI / 2;
    coarse.position.z = 0.01;
    scene.add(fine, coarse);
    const axis = (to: THREE.Vector3, color: number) => {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.05), to]);
      scene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color })));
    };
    axis(new THREE.Vector3(100, 0, 0.05), 0xd33f3f); // +X
    axis(new THREE.Vector3(0, 100, 0.05), 0x3fa34d); // +Y
    axis(new THREE.Vector3(0, 0, 100), 0x3f6fd3); // +Z (up)

    const persp = new THREE.PerspectiveCamera(40, 1, 1, 60000);
    const ortho = new THREE.OrthographicCamera(-500, 500, 500, -500, -60000, 60000);
    persp.up.set(0, 0, 1);
    let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = persp;
    persp.position.set(300, -300, 240);
    let controls = new OrbitControls(camera, canvas);

    const entries = new Map<string, Entry>();
    const ray = new THREE.Raycaster();
    let raf = 0;
    const render = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { renderer.render(scene, camera); });
    };
    const css = () => {
      const bg = getComputedStyle(el).getPropertyValue("--ws-recess").trim() || "#ece9dc";
      scene.background = new THREE.Color(bg);
    };
    css();

    function applyTouch() {
      const move = latest.current.touchMove;
      canvas.style.touchAction = move ? "none" : "pan-y";
      controls.touches = move ? { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN } : { ONE: -1 as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_PAN };
    }
    function setupControls(view: ViewMode) {
      const target = controls.target.clone();
      controls.dispose();
      camera = view === "perspective" ? persp : ortho;
      controls = new OrbitControls(camera, canvas);
      controls.target.copy(target);
      controls.enableDamping = false;
      controls.enableRotate = view === "perspective";
      controls.screenSpacePanning = true;
      controls.addEventListener("change", render);
      applyTouch();
      controls.update();
    }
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

    function fit(view: ViewMode) {
      const box = new THREE.Box3();
      for (const e of entries.values()) if (e.mesh.visible && !e.ghost) box.expandByObject(e.mesh);
      if (box.isEmpty()) box.set(new THREE.Vector3(-60, -60, 0), new THREE.Vector3(60, 60, 40));
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const radius = Math.max(size.length() / 2, 20);
      setupControls(view);
      controls.target.copy(center);
      if (view === "perspective") {
        const dist = (radius / Math.sin((persp.fov * Math.PI) / 360)) * 1.1;
        persp.position.copy(center).add(new THREE.Vector3(1, -1, 0.8).normalize().multiplyScalar(dist));
        persp.up.set(0, 0, 1);
        persp.near = Math.max(0.5, dist / 400); persp.far = dist * 60;
        persp.updateProjectionMatrix();
      } else {
        const w = el!.clientWidth || 1, h = el!.clientHeight || 1;
        const across = view === "top" ? size.x : view === "front" ? size.x : size.y;
        const down = view === "top" ? size.y : size.z;
        const half = Math.max(down / 2, across / 2 / (w / h), 10) * 1.2;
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

    function sync(p: Props) {
      const byId = new Map(p.bodies.map((b) => [b.id, b]));
      const sel = p.selectedId ? byId.get(p.selectedId) : undefined;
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
          const mat = new THREE.MeshStandardMaterial({ color: PLAIN, roughness: 0.75, metalness: 0.05, side: THREE.FrontSide });
          const mesh = new THREE.Mesh(geometry, mat);
          mesh.userData.id = b.id;
          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 30), new THREE.LineBasicMaterial({ color: 0x2b2b25 }));
          mesh.add(edges);
          group.add(mesh);
          e = { mesh, edges, sig, ghost: isGhost };
          entries.set(b.id, e);
        }
        const mat = e.mesh.material as THREE.MeshStandardMaterial;
        const isSel = b.id === p.selectedId;
        mat.color.setHex(isGhost ? GHOST : b.print ? PRINT : PLAIN);
        mat.transparent = isGhost;
        mat.opacity = isGhost ? 0.3 : 1;
        mat.depthWrite = !isGhost;
        mat.emissive.setHex(isSel ? LIME : 0x000000);
        mat.emissiveIntensity = isSel ? 0.35 : 0;
        (e.edges.material as THREE.LineBasicMaterial).color.setHex(isSel ? 0x4a5a00 : 0x2b2b25);
        e.mesh.position.set(0, 0, 0);
      }
      for (const [id, e] of entries) if (!seen.has(id)) { dropEntry(e); entries.delete(id); }
      controls.enabled = true;
      applyTouch();
      render();
    }

    /* ---- picking and dragging -------------------------------------------------------------- */
    const ndc = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    };
    const pick = (e: PointerEvent) => {
      ray.setFromCamera(ndc(e), camera);
      const solid = [...entries.values()].filter((x) => !x.ghost).map((x) => x.mesh);
      const hit = ray.intersectObjects(solid, false)[0];
      return hit ? { id: hit.object.userData.id as string, point: hit.point.clone() } : null;
    };
    type Drag = { id: string; plane: THREE.Plane; start: THREE.Vector3; basePos: Vec };
    let down: { x: number; y: number; id: string | null; drag: Drag | null } | null = null;

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      const hit = pick(e);
      down = { x: e.clientX, y: e.clientY, id: hit?.id ?? null, drag: null };
      const p = latest.current;
      const body = hit ? p.bodies.find((b) => b.id === hit.id) : undefined;
      // Dragging the selected body moves it on a plane through the spot you grabbed: along the bed, or across the screen in front/right views.
      if (hit && body && hit.id === p.selectedId && body.parent === null && (e.pointerType === "mouse" || p.touchMove)) {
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
      // Only the axes on the drag plane move.
      if (p.view === "front") next.y = d.basePos.y;
      else if (p.view === "right") next.x = d.basePos.x;
      else next.z = d.basePos.z;
      return { x: next.x - d.basePos.x, y: next.y - d.basePos.y, z: next.z - d.basePos.z };
    };
    const onMovePtr = (e: PointerEvent) => {
      if (!down?.drag) return;
      const delta = dragDelta(e, down.drag);
      const en = entries.get(down.drag.id);
      if (!delta || !en) return;
      en.mesh.position.set(delta.x, delta.y, delta.z);
      render();
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      controls.enabled = true;
      if (!d) return;
      if (d.drag) {
        const delta = dragDelta(e, d.drag);
        const en = entries.get(d.drag.id);
        if (en) en.mesh.position.set(0, 0, 0);
        if (delta && Math.hypot(delta.x, delta.y, delta.z) > 0.0005) {
          const b = d.drag.basePos;
          latest.current.onMove(d.drag.id, { x: b.x + delta.x, y: b.y + delta.y, z: b.z + delta.z });
        }
        return;
      }
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) latest.current.onSelect(d.id);
    };
    const onKey = (e: KeyboardEvent) => {
      const p = latest.current;
      if (!p.selectedId) return;
      const b = p.bodies.find((x) => x.id === p.selectedId);
      if (!b || b.parent) return;
      const s = p.snapOn ? p.snapStep : 1;
      const m: Record<string, Vec> = {
        ArrowLeft: { x: -s, y: 0, z: 0 }, ArrowRight: { x: s, y: 0, z: 0 }, ArrowUp: { x: 0, y: s, z: 0 }, ArrowDown: { x: 0, y: -s, z: 0 },
        PageUp: { x: 0, y: 0, z: s }, PageDown: { x: 0, y: 0, z: -s },
      };
      const d = m[e.key];
      if (!d) return;
      e.preventDefault();
      p.onNudge(p.selectedId, d);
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
        controls.dispose();
        for (const e of entries.values()) dropEntry(e);
        fine.geometry.dispose(); coarse.geometry.dispose();
        renderer.dispose();
        canvas.remove();
      },
    };
    resize();
    sync(latest.current);
    fit(latest.current.view);
    return () => { api.current?.dispose(); api.current = null; };
  }, []);

  const first = useRef(true);
  useEffect(() => {
    api.current?.sync(props);
    // The very first geometry arrives after the engine loads; frame it once.
    if (first.current && props.evals.size > 0) { first.current = false; api.current?.fit(props.view); }
  }, [props.bodies, props.evals, props.selectedId, props.touchMove, props.snapOn, props.snapStep, props.view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.current?.fit(props.view); }, [props.view, props.fitNonce]);

  return (
    <div ref={host} className="ws-scene" data-testid="design-scene">
      {failed ? <div className="ws-stage-empty" role="status"><p>{failed}</p></div> : null}
    </div>
  );
}
