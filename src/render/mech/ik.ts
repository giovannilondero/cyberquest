// Analytic two-bone IK. Bones are modelled hanging along their local -Y axis;
// the child of the upper bone sits at (0, -upperLength, 0).
import * as THREE from 'three'

const _d = new THREE.Vector3()
const _p = new THREE.Vector3()
const _x = new THREE.Vector3()
const _y = new THREE.Vector3()
const _z = new THREE.Vector3()
const _y2 = new THREE.Vector3()
const _z2 = new THREE.Vector3()
const _w = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()

export interface TwoBoneResult {
  /** Upper bone orientation in the solver space. */
  readonly upper: THREE.Quaternion
  /** Lower bone orientation relative to the upper bone. */
  readonly lower: THREE.Quaternion
  /** Lower bone orientation in the solver space. */
  readonly lowerWorld: THREE.Quaternion
  readonly mid: THREE.Vector3
}

/**
 * Solves root→target with bone lengths `a` and `b`. The middle joint is pushed
 * towards `pole`. The upper bone's local +Z is oriented towards the side the
 * lower bone folds to (times `bend`: +1 elbow-style, -1 knee-style), so that
 * the hinge axis is always local X.
 */
export function solveTwoBone(
  root: THREE.Vector3,
  target: THREE.Vector3,
  a: number,
  b: number,
  pole: THREE.Vector3,
  bend: 1 | -1,
  out: TwoBoneResult,
): TwoBoneResult {
  _d.subVectors(target, root)
  let dist = _d.length()
  if (dist < 1e-6) {
    _d.set(0, -1, 0)
    dist = 1e-6
  } else _d.divideScalar(dist)
  dist = Math.min(Math.max(dist, Math.abs(a - b) + 1e-4), a + b - 1e-4)
  // Pole direction orthogonal to the root→target line.
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d))
  if (_p.lengthSq() < 1e-10) {
    // When the target and pole align, project a nonparallel axis instead.
    if (Math.abs(_d.z) < 0.9) _p.set(0, 0, 1).addScaledVector(_d, -_d.z)
    else _p.set(1, 0, 0).addScaledVector(_d, -_d.x)
  }
  _p.normalize()
  const cosA = (a * a + dist * dist - b * b) / (2 * a * dist)
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA))
  const mid = out.mid
    .copy(root)
    .addScaledVector(_d, a * cosA)
    .addScaledVector(_p, a * sinA)
  const end = _w.copy(root).addScaledVector(_d, dist)

  // Upper frame.
  _y.subVectors(root, mid).normalize()
  _z.subVectors(end, mid)
  _z.addScaledVector(_y, -_z.dot(_y))
  if (_z.lengthSq() < 1e-10) _z.copy(_p).negate()
  _z.normalize().multiplyScalar(bend)
  _x.crossVectors(_y, _z).normalize()
  _z.crossVectors(_x, _y)
  _m.makeBasis(_x, _y, _z)
  out.upper.setFromRotationMatrix(_m)

  // Lower frame shares the hinge axis.
  _y2.subVectors(mid, end).normalize()
  _z2.crossVectors(_x, _y2)
  _m.makeBasis(_x, _y2, _z2)
  out.lowerWorld.setFromRotationMatrix(_m)
  _q.copy(out.upper).invert()
  out.lower.copy(_q).multiply(out.lowerWorld)
  return out
}

export function twoBoneResult(): TwoBoneResult {
  return {
    upper: new THREE.Quaternion(),
    lower: new THREE.Quaternion(),
    lowerWorld: new THREE.Quaternion(),
    mid: new THREE.Vector3(),
  }
}
