// Rig contract and pose math shared by every monster. A rig owns a handful
// of rigid part geometries; each frame it writes one local matrix per part
// instance (relative to the creature root: +Z forward, Y up, ground y = 0).

import { Euler, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three'

export interface PoseCtx {
  /** seconds */
  t: number
  dt: number
  /** 0..1 stable per enemy */
  seed: number
  /** accumulated locomotion cycles */
  gait: number
  /** 0..1 locomotion intensity */
  move: number
  /** rig-space ground speed, units/s (unclamped; dashes run far above 1) */
  speed: number
  /** local-space unit direction of travel (x right, z forward) */
  dirX: number
  dirZ: number
  /** smoothed yaw rate, rad/s */
  turn: number
  charge: number
  flash: number
  /** 1 right after an attack is released, decays to 0 */
  recoil: number
  /** 0 alive, ramps to 1 while dying */
  death: number
}

export interface RigPart {
  geometry: BufferGeometry
  /** instances of this part per creature */
  count: number
  /** false for light-like parts (beams) that must not cast shadows */
  shadow?: boolean
}

export interface Rig {
  /** radius the rig is modelled at; instances are scaled by actual/nominal */
  nominalRadius: number
  /** pattern scale for the procedural surface shader */
  detail: number
  /** rig-space distance travelled per locomotion cycle */
  strideLen: number
  parts: RigPart[]
  /** Fill `out[part][instance]` with root-relative matrices. */
  pose(ctx: PoseCtx, out: Matrix4[][]): void
}

// ----------------------------------------------------------- matrix help ---

const _e = new Euler()
const _q = new Quaternion()
const _p = new Vector3()
const _s = new Vector3()

/** Translate · Ry · Rx · Rz · Scale (yaw, then pitch +down, then roll). */
export function trs(
  out: Matrix4,
  x: number,
  y: number,
  z: number,
  pitch = 0,
  yaw = 0,
  roll = 0,
  sx = 1,
  sy = sx,
  sz = sx,
): Matrix4 {
  _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ'))
  return out.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz))
}

/** out = parent · local(trs) */
export function child(
  out: Matrix4,
  parent: Matrix4,
  x: number,
  y: number,
  z: number,
  pitch = 0,
  yaw = 0,
  roll = 0,
  sx = 1,
  sy = sx,
  sz = sx,
): Matrix4 {
  trs(out, x, y, z, pitch, yaw, roll, sx, sy, sz)
  return out.premultiply(parent)
}

// -------------------------------------------------------------------- IK ---

const _hip = new Vector3()
const _foot = new Vector3()
const _d = new Vector3()
const _pole = new Vector3()
const _knee = new Vector3()
const _look = new Matrix4()
const _one = new Vector3(1, 1, 1)

function orient(out: Matrix4, from: Vector3, to: Vector3, up: Vector3): void {
  // Matrix4.lookAt points +Z from `target` to `eye`; we want +Z from→to.
  _look.lookAt(to, from, up)
  _q.setFromRotationMatrix(_look)
  out.compose(from, _q, _one)
}

/**
 * Two-bone IK. Limb geometries run along +Z with their outer side on +Y;
 * the joint bends toward `pole`. Hip and foot in root space.
 */
export function ik2(
  upper: Matrix4,
  lower: Matrix4,
  hip: Vector3,
  foot: Vector3,
  a: number,
  b: number,
  poleX: number,
  poleY: number,
  poleZ: number,
): void {
  _hip.copy(hip)
  _foot.copy(foot)
  _d.subVectors(_foot, _hip)
  let dist = _d.length()
  const maxD = (a + b) * 0.999
  if (dist > maxD) {
    _d.multiplyScalar(maxD / dist)
    dist = maxD
    _foot.addVectors(_hip, _d)
  }
  dist = Math.max(dist, Math.abs(a - b) + 1e-3)
  _d.normalize()
  _pole.set(poleX, poleY, poleZ)
  _pole.addScaledVector(_d, -_pole.dot(_d))
  if (_pole.lengthSq() < 1e-6) _pole.set(0, 1, 0).addScaledVector(_d, -_d.y)
  _pole.normalize()
  const cosA = Math.min(1, Math.max(-1, (a * a + dist * dist - b * b) / (2 * a * dist)))
  const sinA = Math.sqrt(1 - cosA * cosA)
  _knee
    .copy(_hip)
    .addScaledVector(_d, a * cosA)
    .addScaledVector(_pole, a * sinA)
  orient(upper, _hip, _knee, _pole)
  orient(lower, _knee, _foot, _pole)
}

// ------------------------------------------------------------------ gait ---

/** Fraction 0..1 of the cycle for a limb with the given phase offset. */
export function phase(gait: number, offset: number): number {
  const p = gait + offset
  return p - Math.floor(p)
}

/**
 * Planted-foot stepping. Writes the foot target (root space) into `out`:
 * stance half slides the foot back along travel, swing half lifts it forward.
 */
export function stepFoot(
  out: Vector3,
  ctx: PoseCtx,
  offset: number,
  restX: number,
  restZ: number,
  stride: number,
  lift: number,
): Vector3 {
  const p = phase(ctx.gait, offset)
  let s: number
  let h = 0
  if (p < 0.5) {
    s = 1 - p * 4 // +1 → -1
  } else {
    const q = (p - 0.5) * 2
    s = -1 + q * 2
    h = Math.sin(Math.PI * q)
  }
  const k = stride * ctx.move
  return out.set(restX + ctx.dirX * s * k, h * lift * ctx.move, restZ + ctx.dirZ * s * k)
}

const _piv = new Matrix4()

/** Body matrix rotating about a pivot at height `h` (root space). */
export function bodyMatrix(
  out: Matrix4,
  h: number,
  dx: number,
  dy: number,
  dz: number,
  pitch: number,
  yaw: number,
  roll: number,
): Matrix4 {
  trs(out, dx, h + dy, dz, pitch, yaw, roll)
  return out.multiply(_piv.makeTranslation(0, -h, 0))
}

/** Allocate scratch matrices sized for a rig. */
export function scratchFor(rig: Rig): Matrix4[][] {
  return rig.parts.map((p) => Array.from({ length: p.count }, () => new Matrix4()))
}

/** Safe indexed access for preallocated scratch arrays. */
export function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i]
  if (v === undefined) throw new Error(`monsters: index ${i} out of range`)
  return v
}

export interface LegSpec {
  /** hip in body space */
  hip: readonly [number, number, number]
  /** resting foot position on the ground (root space x, z) */
  rest: readonly [number, number]
  /** gait phase offset 0..1 */
  offset: number
  /** knee bend direction (root space) */
  pole: readonly [number, number, number]
}

const _h = new Vector3()
const _f = new Vector3()

/**
 * Pose a set of legs with planted-foot stepping and IK. `tuck` (0..1) pulls
 * the feet in under the hips, used for death curls and lunges.
 */
export function poseLegs(
  ctx: PoseCtx,
  body: Matrix4,
  legs: readonly LegSpec[],
  a: number,
  b: number,
  stride: number,
  lift: number,
  uppers: readonly Matrix4[],
  lowers: readonly Matrix4[],
  tuck = 0,
): void {
  for (let i = 0; i < legs.length; i++) {
    const L = at(legs, i)
    _h.set(L.hip[0], L.hip[1], L.hip[2]).applyMatrix4(body)
    stepFoot(_f, ctx, L.offset, L.rest[0], L.rest[1], stride, lift)
    if (tuck > 0) {
      _f.x += (_h.x * 0.9 - _f.x) * tuck
      _f.z += (_h.z - _f.z) * tuck
      _f.y += (_h.y * 0.55 - _f.y) * tuck
    }
    ik2(at(uppers, i), at(lowers, i), _h, _f, a, b, L.pole[0], L.pole[1], L.pole[2])
  }
}

/** Mirror a list of right-side legs (x > 0) to both sides. */
export function bothSides(right: readonly LegSpec[], phaseShift = 0.5): LegSpec[] {
  const out: LegSpec[] = []
  for (const L of right) {
    out.push(L)
    out.push({
      hip: [-L.hip[0], L.hip[1], L.hip[2]],
      rest: [-L.rest[0], L.rest[1]],
      offset: L.offset + phaseShift,
      pole: [-L.pole[0], L.pole[1], L.pole[2]],
    })
  }
  return out
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}
