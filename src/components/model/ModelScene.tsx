"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { ViewMode } from "./useModelEditor";
import { snap } from "@/lib/model/ops";
import type { Piece, Vec } from "@/lib/model/types";

const COLORS: Record<Piece["method"], number> = { wood: 0xb98f5a, print: 0x3f9d86, reference: 0x8a8f98 };
const LIME = 0xc8ef3c;

type Props = {
  pieces: Piece[];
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

type Entry = { mesh: THREE.Mesh; edges: THREE.LineSegments; piece: Piece };

function geometryFor(p: Piece) {
  // Local axes: X = length, Y = thickness (up), Z = width. A cylinder's axis lies along X.
  if (p.shape === "cylinder") {
    const g = new THREE.CylinderGeometry(p.diameter / 2, p.diameter / 2, p.length, 48);
    g.rotateZ(Math.PI / 2);
    return g;
  }
  return new THREE.BoxGeometry(p.length, p.thickness, p.width);
}

export default function ModelScene(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ render: () => void; sync: (p: Props) => void; fit: (v: ViewMode) => void; dispose: () => void } | null>(null);
  const latest = useRef(props);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => { latest.current = props; });

  // Build the renderer once.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      // WebGL is an external system that can be missing; reporting that is a legitimate state change here.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed("This browser could not start 3D graphics (WebGL). The object list and inspector still work.");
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
    canvas.setAttribute("aria-label", "3D model view. Arrow keys move the selected piece, Page Up and Page Down move it up and down. Use the object list to choose pieces.");

    const scene = new THREE.Scene();
    const group = new THREE.Group();
    scene.add(group);
    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 1.1);
    sun.position.set(600, 1200, 500);
    scene.add(sun);
    const grid = new THREE.GridHelper(4000, 40, 0x7a7a6a, 0xb8b5a4); // 100 mm cells
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.55;
    scene.add(grid);
    const axes = new THREE.Group();
    const axis = (to: THREE.Vector3, color: number) => {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.5, 0), to]);
      axes.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color })));
    };
    axis(new THREE.Vector3(150, 0.5, 0), 0xd33f3f); // +X
    axis(new THREE.Vector3(0, 150, 0), 0x3fa34d); // +Y (up)
    axis(new THREE.Vector3(0, 0.5, 150), 0x3f6fd3); // +Z
    scene.add(axes);

    const persp = new THREE.PerspectiveCamera(40, 1, 1, 60000);
    const ortho = new THREE.OrthographicCamera(-500, 500, 500, -500, -60000, 60000);
    let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = persp;
    persp.position.set(900, 700, 900);
    let controls = new OrbitControls(camera, canvas);

    const entries = new Map<string, Entry>();
    const ray = new THREE.Raycaster();
    let raf = 0;
    const render = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { renderer.render(scene, camera); });
    };

    const css = () => {
      const s = getComputedStyle(el);
      const bg = s.getPropertyValue("--ws-recess").trim() || "#e6e2d3";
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
      group.children.forEach((c) => { if (c.visible) box.expandByObject(c); });
      if (box.isEmpty()) box.set(new THREE.Vector3(-300, 0, -300), new THREE.Vector3(300, 200, 300));
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const radius = Math.max(size.length() / 2, 50);
      setupControls(view);
      controls.target.copy(center);
      if (view === "perspective") {
        const dist = radius / Math.sin((persp.fov * Math.PI) / 360) * 1.1;
        persp.position.copy(center).add(new THREE.Vector3(1, 0.8, 1).normalize().multiplyScalar(dist));
        persp.near = Math.max(1, dist / 200); persp.far = dist * 40;
        persp.updateProjectionMatrix();
      } else {
        const w = el!.clientWidth || 1, h = el!.clientHeight || 1;
        const a = size.x; // horizontal extent in both views
        const b = view === "top" ? size.z : size.y;
        const half = Math.max(b / 2, a / 2 / (w / h), 20) * 1.2;
        ortho.left = -half * (w / h); ortho.right = half * (w / h); ortho.top = half; ortho.bottom = -half;
        ortho.near = -60000; ortho.far = 60000;
        ortho.position.copy(center).add(view === "top" ? new THREE.Vector3(0, 5000, 0) : new THREE.Vector3(0, 0, 5000));
        ortho.up.set(0, view === "top" ? 0 : 1, view === "top" ? -1 : 0);
        ortho.zoom = 1;
        ortho.updateProjectionMatrix();
      }
      controls.update();
      render();
    }

    function sync(p: Props) {
      const seen = new Set<string>();
      for (const piece of p.pieces) {
        seen.add(piece.id);
        let e = entries.get(piece.id);
        const geoKey = `${piece.shape}|${piece.length}|${piece.width}|${piece.thickness}|${piece.diameter}`;
        if (!e || (e.mesh.userData.geoKey as string) !== geoKey) {
          if (e) { e.mesh.geometry.dispose(); e.edges.geometry.dispose(); (e.mesh.material as THREE.Material).dispose(); group.remove(e.mesh); }
          const geometry = geometryFor(piece);
          const mat = new THREE.MeshStandardMaterial({ color: COLORS[piece.method], roughness: 0.8, metalness: 0.05 });
          const mesh = new THREE.Mesh(geometry, mat);
          mesh.userData.id = piece.id;
          mesh.userData.geoKey = geoKey;
          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 25), new THREE.LineBasicMaterial({ color: 0x2b2b25 }));
          mesh.add(edges);
          group.add(mesh);
          e = { mesh, edges, piece };
          entries.set(piece.id, e);
        }
        e.piece = piece;
        const m = e.mesh.material as THREE.MeshStandardMaterial;
        m.color.setHex(COLORS[piece.method]);
        m.transparent = piece.method === "reference";
        m.opacity = piece.method === "reference" ? 0.45 : 1;
        const sel = piece.id === p.selectedId;
        m.emissive.setHex(sel ? LIME : 0x000000);
        m.emissiveIntensity = sel ? 0.35 : 0;
        (e.edges.material as THREE.LineBasicMaterial).color.setHex(sel ? 0x4a5a00 : 0x2b2b25);
        e.mesh.visible = !piece.hidden;
        e.mesh.position.set(piece.pos.x, piece.pos.y, piece.pos.z);
        e.mesh.rotation.set(THREE.MathUtils.degToRad(piece.rot.x), THREE.MathUtils.degToRad(piece.rot.y), THREE.MathUtils.degToRad(piece.rot.z), "XYZ");
      }
      for (const [id, e] of entries) {
        if (!seen.has(id)) { e.mesh.geometry.dispose(); e.edges.geometry.dispose(); (e.mesh.material as THREE.Material).dispose(); group.remove(e.mesh); entries.delete(id); }
      }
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
      const hit = ray.intersectObjects([...entries.values()].filter((x) => x.mesh.visible).map((x) => x.mesh), false)[0];
      return hit ? (hit.object.userData.id as string) : null;
    };
    let down: { x: number; y: number; id: string | null; drag: null | { id: string; plane: THREE.Plane; offset: THREE.Vector3; start: THREE.Vector3 } } | null = null;

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      const id = pick(e);
      down = { x: e.clientX, y: e.clientY, id, drag: null };
      const p = latest.current;
      // Dragging a piece moves it: a selected piece, on a plane parallel to the ground (or to the screen in front view).
      if (id && id === p.selectedId && (e.pointerType === "mouse" || p.touchMove)) {
        const en = entries.get(id)!;
        const normal = p.view === "front" ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, en.mesh.position);
        ray.setFromCamera(ndc(e), camera);
        const at = new THREE.Vector3();
        if (ray.ray.intersectPlane(plane, at)) {
          down.drag = { id, plane, offset: en.mesh.position.clone().sub(at), start: en.mesh.position.clone() };
          controls.enabled = false;
          e.stopImmediatePropagation();
        }
      }
    };
    const onMovePtr = (e: PointerEvent) => {
      if (!down?.drag) return;
      const d = down.drag;
      ray.setFromCamera(ndc(e), camera);
      const at = new THREE.Vector3();
      if (!ray.ray.intersectPlane(d.plane, at)) return;
      const next = at.add(d.offset);
      const p = latest.current;
      const en = entries.get(d.id);
      if (!en) return;
      const s = p.snapOn ? p.snapStep : 0;
      en.mesh.position.set(snap(next.x, s), p.view === "front" ? snap(next.y, s) : d.start.y, p.view === "front" ? d.start.z : snap(next.z, s));
      render();
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      controls.enabled = true;
      if (!d) return;
      if (d.drag) {
        const en = entries.get(d.drag.id);
        if (en) {
          const pos = { x: en.mesh.position.x, y: en.mesh.position.y, z: en.mesh.position.z };
          const moved = Math.hypot(pos.x - d.drag.start.x, pos.y - d.drag.start.y, pos.z - d.drag.start.z) > 0.0005;
          if (moved) latest.current.onMove(d.drag.id, pos);
        }
        return;
      }
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) latest.current.onSelect(d.id);
    };
    const onKey = (e: KeyboardEvent) => {
      const p = latest.current;
      if (!p.selectedId) return;
      const s = p.snapOn ? p.snapStep : 1;
      const m: Record<string, Vec> = {
        ArrowLeft: { x: -s, y: 0, z: 0 }, ArrowRight: { x: s, y: 0, z: 0 }, ArrowUp: { x: 0, y: 0, z: -s }, ArrowDown: { x: 0, y: 0, z: s },
        PageUp: { x: 0, y: s, z: 0 }, PageDown: { x: 0, y: -s, z: 0 },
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
      render,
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
        for (const e of entries.values()) { e.mesh.geometry.dispose(); e.edges.geometry.dispose(); (e.mesh.material as THREE.Material).dispose(); }
        grid.geometry.dispose();
        renderer.dispose();
        canvas.remove();
      },
    };
    resize();
    sync(latest.current);
    fit(latest.current.view);
    return () => { api.current?.dispose(); api.current = null; };
  }, []);

  useEffect(() => { api.current?.sync(props); }, [props.pieces, props.selectedId, props.touchMove, props.snapOn, props.snapStep, props.view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.current?.fit(props.view); }, [props.view, props.fitNonce]);

  return (
    <div ref={host} className="ws-scene" data-testid="model-scene">
      {failed ? <div className="ws-stage-empty" role="status"><p>{failed}</p></div> : null}
    </div>
  );
}
