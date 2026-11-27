// Placement maths shared by the canvas handles and the saved design. A body is placed as: shift by -pivot, scale about
// the origin, rotate (about X, then Y, then Z, in degrees), then shift by pos. These helpers turn that into matrices so
// the canvas can preview a drag and then store exactly the same pose.
import * as THREE from "three";
import { round3, type Body, type Vec } from "./types";

const RAD = Math.PI / 180;
export type Axis = 0 | 1 | 2;

// X first, then Y, then Z, all about the fixed world axes: that is the matrix Rz * Ry * Rx, three.js order "ZYX".
export const rotationMatrix = (rot: Vec) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot.x * RAD, rot.y * RAD, rot.z * RAD, "ZYX"));

export function bodyMatrix(b: Pick<Body, "pos" | "rot" | "scale" | "pivot">): THREE.Matrix4 {
  return new THREE.Matrix4()
    .makeTranslation(b.pos.x, b.pos.y, b.pos.z)
    .multiply(rotationMatrix(b.rot))
    .multiply(new THREE.Matrix4().makeScale(b.scale.x, b.scale.y, b.scale.z))
    .multiply(new THREE.Matrix4().makeTranslation(-b.pivot.x, -b.pivot.y, -b.pivot.z));
}

const unit = (a: Axis) => new THREE.Vector3(a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0);

// The direction of the body's own X, Y or Z axis in the world (unit length).
export const axisWorld = (b: Pick<Body, "rot">, a: Axis) => unit(a).applyMatrix4(rotationMatrix(b.rot));

export const rotateVec = (v: Vec, rot: Vec): Vec => {
  const r = new THREE.Vector3(v.x, v.y, v.z).applyMatrix4(rotationMatrix(rot));
  return { x: round3(r.x), y: round3(r.y), z: round3(r.z) };
};

const norm180 = (d: number) => { const n = (((d % 360) + 360) % 360); return round3(n > 180 ? n - 360 : n); };

export function eulerOf(m: THREE.Matrix4): Vec {
  const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m), "ZYX");
  return { x: norm180(e.x / RAD), y: norm180(e.y / RAD), z: norm180(e.z / RAD) };
}

// A move or turn of the whole body in the world, given as a matrix D (a shift, or a turn about the body's pivot).
// Returns the body's new pos and rot. Scale and pivot are untouched, so a body keeps its own dimensions however it is turned.
export function poseAfter(b: Pick<Body, "pos" | "rot">, d: THREE.Matrix4): { pos: Vec; rot: Vec } {
  const p = new THREE.Vector3(b.pos.x, b.pos.y, b.pos.z).applyMatrix4(d);
  const next = new THREE.Matrix4().extractRotation(d).multiply(rotationMatrix(b.rot));
  return { pos: { x: round3(p.x), y: round3(p.y), z: round3(p.z) }, rot: eulerOf(next) };
}

// D for a turn of `deg` degrees about the world axis through `about`.
export const turnAbout = (about: Vec, axis: "x" | "y" | "z", deg: number) =>
  new THREE.Matrix4()
    .makeTranslation(about.x, about.y, about.z)
    .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(axis === "x" ? 1 : 0, axis === "y" ? 1 : 0, axis === "z" ? 1 : 0), deg * RAD))
    .multiply(new THREE.Matrix4().makeTranslation(-about.x, -about.y, -about.z));

// How far pos must move when one size grows by `grow` mm along the body's own axis `a`, so that the face on the minus
// side of that axis stays where it is and only the plus side moves.
export function anchorShift(b: Pick<Body, "rot">, a: Axis, grow: number): Vec {
  const w = axisWorld(b, a).multiplyScalar(grow / 2);
  return { x: round3(w.x), y: round3(w.y), z: round3(w.z) };
}
