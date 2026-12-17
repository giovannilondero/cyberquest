// Hard-surface modelling kit: every part is authored into per-material buckets in
// the local space of the group (bone) that moves it, then merged so that each
// moving group costs one draw call per material it uses.
import * as THREE from 'three'
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'

export type Slot = 'paint' | 'metal' | 'glow' | 'cloth' | 'decal'
export const SLOTS: readonly Slot[] = ['paint', 'metal', 'glow', 'cloth', 'decal']

export type V3 = readonly [number, number, number]

export interface Place {
  readonly p?: V3
  readonly r?: V3
  readonly s?: V3 | number
  /** Overrides `r` when given. */
  readonly q?: THREE.Quaternion
}

/** Merged geometry of one moving group, one entry per material slot. */
export type Part = ReadonlyMap<Slot, THREE.BufferGeometry>

const UV_SCALE = 1.35
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _v = new THREE.Vector3()
const _s = new THREE.Vector3()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()

export function placeMatrix(place: Place, out = new THREE.Matrix4()): THREE.Matrix4 {
  const p = place.p ?? [0, 0, 0]
  const r = place.r ?? [0, 0, 0]
  const s = place.s ?? 1
  _v.set(p[0], p[1], p[2])
  if (place.q) _q.copy(place.q)
  else _q.setFromEuler(_e.set(r[0], r[1], r[2], 'XYZ'))
  if (typeof s === 'number') _s.setScalar(s)
  else _s.set(s[0], s[1], s[2])
  return out.compose(_v, _q, _s)
}

/** Small deterministic PRNG so that every mech of a configuration is identical. */
export function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Kit {
  private readonly buckets = new Map<Slot, THREE.BufferGeometry[]>()
  private readonly stack: THREE.Matrix4[] = [new THREE.Matrix4()]
  private readonly jitter: () => number

  constructor(seed = 1) {
    this.jitter = rng(seed)
  }

  get matrix(): THREE.Matrix4 {
    const top = this.stack[this.stack.length - 1]
    if (!top) throw new Error('kit stack underflow')
    return top
  }

  /** Runs `fn` with `place` composed onto the current transform. */
  at(place: Place, fn: () => void): void {
    this.stack.push(this.matrix.clone().multiply(placeMatrix(place)))
    try {
      fn()
    } finally {
      this.stack.pop()
    }
  }

  /** Runs `fn` twice, the second time mirrored across the YZ plane (x → -x). */
  mirrorX(fn: (side: 1 | -1) => void): void {
    fn(1)
    this.stack.push(this.matrix.clone().multiply(_m.makeScale(-1, 1, 1)))
    try {
      fn(-1)
    } finally {
      this.stack.pop()
    }
  }

  /**
   * Adds `geo` (consumed) in `slot` with a flat vertex colour. `place` is applied
   * after the current kit transform. Brightness is jittered slightly per part so
   * that panels do not read as one flat colour.
   */
  add(
    geo: THREE.BufferGeometry,
    slot: Slot,
    color: THREE.ColorRepresentation,
    place: Place = {},
    opts: { keepUv?: boolean; jitter?: number; emissive?: number } = {},
  ): void {
    let g = geo.index ? geo.toNonIndexed() : geo
    if (g !== geo) geo.dispose()
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name)
    }
    g.morphAttributes = {}
    const m = this.matrix.clone().multiply(placeMatrix(place))
    g.applyMatrix4(m)
    if (m.determinant() < 0) flipWinding(g)
    const count = g.getAttribute('position').count
    if (!opts.keepUv || !g.getAttribute('uv')) boxUv(g)
    const c = new THREE.Color(color)
    const j = opts.jitter ?? 0.05
    const k = (1 + (this.jitter() * 2 - 1) * j) * (opts.emissive ?? 1)
    const colors = new Float32Array(count * 3)
    const nrm = g.getAttribute('normal')
    // Cheap baked sky occlusion: undersides read darker and dirtier.
    const ao = slot === 'paint' || slot === 'metal' || slot === 'cloth' ? 0.3 : 0
    for (let i = 0; i < count; i++) {
      const sky = 1 - ao * (0.5 - 0.5 * nrm.getY(i))
      colors[i * 3] = c.r * k * sky
      colors[i * 3 + 1] = c.g * k * sky
      colors[i * 3 + 2] = c.b * k * sky
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const list = this.buckets.get(slot)
    if (list) list.push(g)
    else this.buckets.set(slot, [g])
  }

  build(): Part {
    const out = new Map<Slot, THREE.BufferGeometry>()
    for (const slot of SLOTS) {
      const list = this.buckets.get(slot)
      if (!list || list.length === 0) continue
      const merged = mergeGeometries(list, false)
      for (const g of list) g.dispose()
      if (!merged) throw new Error(`mech: could not merge ${slot}`)
      merged.computeBoundingSphere()
      merged.computeBoundingBox()
      out.set(slot, merged)
    }
    this.buckets.clear()
    return out
  }
}

function flipWinding(g: THREE.BufferGeometry): void {
  for (const name of Object.keys(g.attributes)) {
    const attr = g.getAttribute(name)
    const size = attr.itemSize
    const arr = attr.array
    for (let i = 0; i < attr.count; i += 3) {
      for (let k = 0; k < size; k++) {
        const a = (i + 1) * size + k
        const b = (i + 2) * size + k
        const t = arr[a] ?? 0
        arr[a] = arr[b] ?? 0
        arr[b] = t
      }
    }
  }
}

/** Triplanar-style box projection per triangle, in the group's local space. */
function boxUv(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position')
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i += 3) {
    _a.fromBufferAttribute(pos, i)
    _b.fromBufferAttribute(pos, i + 1)
    _c.fromBufferAttribute(pos, i + 2)
    _b.sub(_a)
    _c.sub(_a)
    _v.crossVectors(_b, _c)
    const ax = Math.abs(_v.x)
    const ay = Math.abs(_v.y)
    const az = Math.abs(_v.z)
    for (let k = 0; k < 3; k++) {
      _a.fromBufferAttribute(pos, i + k)
      let u: number
      let v: number
      if (ax >= ay && ax >= az) {
        u = _a.z * Math.sign(_v.x || 1)
        v = _a.y
      } else if (ay >= az) {
        u = _a.x
        v = _a.z * Math.sign(_v.y || 1) + 0.37
      } else {
        u = -_a.x * Math.sign(_v.z || 1) + 0.61
        v = _a.y
      }
      uv[(i + k) * 2] = u * UV_SCALE
      uv[(i + k) * 2 + 1] = v * UV_SCALE
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

// ───────────────────────────── primitives ─────────────────────────────

/** Convex hull with crease-aware normals: hard chamfers, smooth curved panels. */
export function hull(points: readonly THREE.Vector3[], crease = 0.45): THREE.BufferGeometry {
  const g = new ConvexGeometry(points as THREE.Vector3[])
  const c = toCreasedNormals(g, crease)
  g.dispose()
  return c
}

export interface BoxShape {
  /** Chamfer size. */
  readonly c?: number
  /** Scale of the top face (x, z) relative to the bottom one. */
  readonly top?: readonly [number, number]
  /** Offset of the top face (x, z) relative to the bottom one. */
  readonly shift?: readonly [number, number]
  /** Scale of the front face (x, y) relative to the back one. */
  readonly front?: readonly [number, number]
}

/** Chamfered box, optionally tapered/sheared, centred at the origin. */
export function cbox(w: number, h: number, d: number, shape: BoxShape = {}): THREE.BufferGeometry {
  const c = Math.min(shape.c ?? Math.min(w, h, d) * 0.18, w * 0.45, h * 0.45, d * 0.45)
  const hx = w / 2
  const hy = h / 2
  const hz = d / 2
  const pts: THREE.Vector3[] = []
  const [tx, tz] = shape.top ?? [1, 1]
  const [sx, sz] = shape.shift ?? [0, 0]
  const [fx, fy] = shape.front ?? [1, 1]
  const push = (x: number, y: number, z: number): void => {
    const t = (y / hy + 1) / 2 // 0 bottom, 1 top
    const f = (z / hz + 1) / 2 // 0 back, 1 front
    const kx = (1 + (tx - 1) * t) * (1 + (fx - 1) * f)
    const kz = 1 + (tz - 1) * t
    const ky = 1 + (fy - 1) * f
    pts.push(new THREE.Vector3(x * kx + sx * t, y * ky, z * kz + sz * t))
  }
  for (const X of [-1, 1]) {
    for (const Y of [-1, 1]) {
      for (const Z of [-1, 1]) {
        push(X * (hx - c), Y * (hy - c), Z * hz)
        push(X * (hx - c), Y * hy, Z * (hz - c))
        push(X * hx, Y * (hy - c), Z * (hz - c))
      }
    }
  }
  return hull(pts, 0.3)
}

/**
 * Prism from a convex profile in the YZ plane extruded along X (width `w`), with
 * chamfered side edges.
 */
export function prism(
  profile: ReadonlyArray<readonly [number, number]>,
  w: number,
  c = 0.01,
): THREE.BufferGeometry {
  let cy = 0
  let cz = 0
  for (const [y, z] of profile) {
    cy += y
    cz += z
  }
  cy /= profile.length
  cz /= profile.length
  const pts: THREE.Vector3[] = []
  for (const [y, z] of profile) {
    const dy = y - cy
    const dz = z - cz
    const len = Math.hypot(dy, dz) || 1
    const iy = y - (dy / len) * c
    const iz = z - (dz / len) * c
    for (const X of [-1, 1]) {
      pts.push(new THREE.Vector3(X * (w / 2 - c), y, z))
      pts.push(new THREE.Vector3((X * w) / 2, iy, iz))
    }
  }
  return hull(pts, 0.3)
}

/** Ellipsoid cap (|angle| ≤ `cut` from +Y is kept down to y = cosine of `cut`). */
export function dome(
  rx: number,
  ry: number,
  rz: number,
  opts: { floor?: number; seg?: number; front?: number; crease?: number } = {},
): THREE.BufferGeometry {
  const seg = opts.seg ?? 14
  const floor = opts.floor ?? -0.15
  const front = opts.front ?? 1
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= seg; i++) {
    const phi = (i / seg) * Math.PI
    for (let j = 0; j < seg * 2; j++) {
      const th = (j / (seg * 2)) * Math.PI * 2
      let x = Math.sin(phi) * Math.cos(th)
      let y = Math.cos(phi)
      let z = Math.sin(phi) * Math.sin(th)
      if (y < floor) y = floor
      if (z > 0) z *= front
      x *= rx
      y *= ry
      z *= rz
      pts.push(new THREE.Vector3(x, y, z))
    }
  }
  return hull(pts, opts.crease ?? 0.6)
}

export type Axis = 'x' | 'y' | 'z'

const AXIS_ROT: Record<Axis, V3> = { x: [0, 0, Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] }

/** Cylinder along `axis`. */
export function cyl(r: number, h: number, axis: Axis = 'y', seg = 16, r2 = r): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r2, r, h, seg, 1)
  g.applyMatrix4(placeMatrix({ r: AXIS_ROT[axis] }))
  return g
}

/** Cylinder with chamfered caps (looks machined), along `axis`. */
export function ccyl(
  r: number,
  h: number,
  axis: Axis = 'y',
  seg = 18,
  c = Math.min(r, h) * 0.2,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0, -h / 2),
    new THREE.Vector2(r - c, -h / 2),
    new THREE.Vector2(r, -h / 2 + c),
    new THREE.Vector2(r, h / 2 - c),
    new THREE.Vector2(r - c, h / 2),
    new THREE.Vector2(0, h / 2),
  ]
  const g = new THREE.LatheGeometry(pts, seg)
  const t = toCreasedNormals(g, 0.5)
  g.dispose()
  t.applyMatrix4(placeMatrix({ r: AXIS_ROT[axis] }))
  return t
}

export function lathe(
  profile: ReadonlyArray<readonly [number, number]>,
  axis: Axis = 'y',
  seg = 18,
  crease = 0.5,
): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    seg,
  )
  const t = toCreasedNormals(g, crease)
  g.dispose()
  t.applyMatrix4(placeMatrix({ r: AXIS_ROT[axis] }))
  return t
}

export function sphere(r: number, seg = 14): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7)))
}

export function torus(
  r: number,
  tube: number,
  axis: Axis = 'y',
  seg = 24,
  arc = Math.PI * 2,
): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, tube, 8, seg, arc)
  // Torus lies in XY with its axis on Z.
  const rot: Record<Axis, V3> = { x: [0, Math.PI / 2, 0], y: [Math.PI / 2, 0, 0], z: [0, 0, 0] }
  g.applyMatrix4(placeMatrix({ r: rot[axis] }))
  return g
}

/** Flexible cable/hose through `points`. */
export function tube(points: readonly V3[], r: number, seg = 18, radial = 6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)))
  return new THREE.TubeGeometry(curve, seg, r, radial, false)
}

/** Ribbed hose (accordion boot) along +Y from 0 to h. */
export function bellows(r: number, h: number, rings = 6, depth = 0.18): THREE.BufferGeometry {
  const prof: Array<readonly [number, number]> = [[0.0001, 0]]
  for (let i = 0; i <= rings * 2; i++) {
    const y = (i / (rings * 2)) * h
    prof.push([i % 2 === 0 ? r : r * (1 - depth), y])
  }
  prof.push([0.0001, h])
  return lathe(prof, 'y', 14, 1.2)
}

export function quad(
  w: number,
  h: number,
  uv?: readonly [number, number, number, number],
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h)
  if (uv) {
    const [u0, v0, u1, v1] = uv
    const a = g.getAttribute('uv')
    for (let i = 0; i < a.count; i++) {
      a.setXY(i, a.getX(i) === 0 ? u0 : u1, a.getY(i) === 0 ? v0 : v1)
    }
  }
  return g
}

// ───────────────────────────── details ─────────────────────────────

/** Recessed vent: dark housing with slanted slats, facing +Z. */
export function vent(
  kit: Kit,
  w: number,
  h: number,
  slats: number,
  place: Place,
  frame: THREE.ColorRepresentation,
  inner: THREE.ColorRepresentation,
): void {
  kit.at(place, () => {
    kit.add(cbox(w, h, 0.03, { c: 0.006 }), 'metal', frame, { p: [0, 0, 0] })
    kit.add(
      cbox(w * 0.86, h * 0.84, 0.01, { c: 0.002 }),
      'metal',
      0x050506,
      { p: [0, 0, 0.012] },
      { jitter: 0 },
    )
    const step = (h * 0.8) / slats
    for (let i = 0; i < slats; i++) {
      const y = -h * 0.4 + step * (i + 0.5)
      kit.add(cbox(w * 0.84, step * 0.42, 0.012, { c: 0.002 }), 'metal', inner, {
        p: [0, y, 0.016],
        r: [-0.6, 0, 0],
      })
    }
  })
}

/** Row of hex bolts on a surface facing +Z. */
export function bolts(
  kit: Kit,
  pts: ReadonlyArray<readonly [number, number]>,
  z: number,
  r = 0.007,
  color: THREE.ColorRepresentation = 0x7d8288,
): void {
  for (const [x, y] of pts) {
    kit.add(cyl(r, 0.008, 'z', 6), 'metal', color, { p: [x, y, z + 0.003] }, { jitter: 0.1 })
  }
}

/** Flat marking strip slightly proud of a +Z facing surface. */
export function stripe(
  kit: Kit,
  w: number,
  h: number,
  place: Place,
  color: THREE.ColorRepresentation,
  skew = 0,
): void {
  const g = cbox(w, h, 0.004, { c: 0.001 })
  if (skew !== 0) {
    const p = g.getAttribute('position')
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + p.getY(i) * skew)
  }
  kit.add(g, 'paint', color, place, { jitter: 0.02 })
}

/** Hazard chevrons: alternating slanted stripes inside a w×h band. */
export function hazard(
  kit: Kit,
  w: number,
  h: number,
  n: number,
  place: Place,
  color: THREE.ColorRepresentation,
): void {
  kit.at(place, () => {
    const step = w / n
    for (let i = 0; i < n; i++) {
      stripe(kit, step * 0.5, h, { p: [-w / 2 + step * (i + 0.5), 0, 0] }, color, 0.7)
    }
  })
}

// Decal atlas cells (u0, v0, u1, v1) — see textures.ts.
export const DECAL = {
  number: [0, 0.5, 0.5, 1],
  code: [0.5, 0.75, 1, 1],
  barcode: [0.5, 0.5, 1, 0.75],
  arrow: [0, 0.25, 0.25, 0.5],
  warning: [0.25, 0.25, 0.5, 0.5],
  ring: [0.5, 0.25, 0.75, 0.5],
  stripes: [0.75, 0.25, 1, 0.5],
  dots: [0, 0, 0.5, 0.25],
  text: [0.5, 0, 1, 0.25],
} as const satisfies Record<string, readonly [number, number, number, number]>

export type DecalName = keyof typeof DECAL

/** Decal quad facing +Z at `place`, 1.5 mm proud of the surface. */
export function decal(
  kit: Kit,
  name: DecalName,
  w: number,
  h: number,
  place: Place,
  color: THREE.ColorRepresentation,
): void {
  kit.at(place, () => {
    const [u0, v0, u1, v1] = DECAL[name]
    // Never print mirrored text: undo the mirror in UV space.
    const uv = kit.matrix.determinant() < 0 ? ([u1, v0, u0, v1] as const) : DECAL[name]
    kit.add(quad(w, h, uv), 'decal', color, { p: [0, 0, 0.0015] }, { keepUv: true, jitter: 0 })
  })
}

const _up = new THREE.Vector3(0, 1, 0)

/** Places `make(length)` (built along Y, centred) between points `a` and `b`. */
export function link(
  kit: Kit,
  a: V3,
  b: V3,
  make: (len: number) => THREE.BufferGeometry,
  slot: Slot,
  color: THREE.ColorRepresentation,
  roll = 0,
): void {
  const va = new THREE.Vector3(...a)
  const vb = new THREE.Vector3(...b)
  const dir = vb.clone().sub(va)
  const len = dir.length()
  if (len < 1e-6) return
  dir.divideScalar(len)
  const q = new THREE.Quaternion().setFromUnitVectors(_up, dir)
  if (roll !== 0) q.multiply(new THREE.Quaternion().setFromAxisAngle(_up, roll))
  const mid = va.add(vb).multiplyScalar(0.5)
  kit.add(make(len), slot, color, { p: [mid.x, mid.y, mid.z], q })
}
