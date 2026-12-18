import { tissue, type Models } from '../baku.ts'
// Procedural geometry kit for the biomechanical monsters. Everything is built
// from three.js primitives, displaced with value noise and tagged with a
// per-vertex `aPart` attribute (x = emissive mask, y = chitin vs flesh,
// z = molten crack / vein glow) that the monster material reads.

import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Matrix4,
  Quaternion,
  Euler,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// ---------------------------------------------------------------- noise ---

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967295
}

/** Smooth 3D value noise in [0, 1]. */
export function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  const fx = x - ix
  const fy = y - iy
  const fz = z - iz
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const uz = fz * fz * (3 - 2 * fz)
  const l = (a: number, b: number, t: number): number => a + (b - a) * t
  const x00 = l(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), ux)
  const x10 = l(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), ux)
  const x01 = l(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), ux)
  const x11 = l(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), ux)
  return l(l(x00, x10, uy), l(x01, x11, uy), uz)
}

/** Fractal noise in roughly [-1, 1]. */
export function fbm3(x: number, y: number, z: number, octaves = 3): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i++) {
    sum += amp * (noise3(x * freq, y * freq, z * freq) * 2 - 1)
    amp *= 0.5
    freq *= 2.03
  }
  return sum * 1.6
}

// ------------------------------------------------------------ deformers ---

/** Displace every vertex along its normal by noise; recomputes normals. */
export function roughen(geo: BufferGeometry, amp: number, freq: number, seed = 0): BufferGeometry {
  geo.computeVertexNormals()
  const pos = geo.getAttribute('position')
  const nor = geo.getAttribute('normal')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const d = fbm3(x * freq + seed * 13.1, y * freq + seed * 7.7, z * freq - seed * 3.3) * amp
    pos.setXYZ(i, x + nor.getX(i) * d, y + nor.getY(i) * d, z + nor.getZ(i) * d)
  }
  geo.computeVertexNormals()
  return geo
}

/** Arbitrary per-vertex warp; recomputes normals. */
export function warp(geo: BufferGeometry, fn: (p: Vector3) => void): BufferGeometry {
  const pos = geo.getAttribute('position')
  const v = new Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i))
    fn(v)
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  geo.computeVertexNormals()
  return geo
}

// ------------------------------------------------------------ primitives ---

/** Noisy ellipsoid centred at the origin. */
export function blob(
  rx: number,
  ry: number,
  rz: number,
  rough = 0.06,
  freq = 3,
  seed = 0,
  seg = 18,
): BufferGeometry {
  const g = new SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.7)))
  g.scale(rx, ry, rz)
  return roughen(g, rough * Math.min(rx, ry, rz) * 3, freq / Math.max(rx, rz), seed)
}

/**
 * Armour plate: flattened ellipsoid with a raised dorsal keel and ridged
 * edges, the building block of segmented carapace.
 */
export function plate(w: number, h: number, l: number, keel = 0.35, seed = 0): BufferGeometry {
  const g = new SphereGeometry(1, 20, 12)
  warp(g, (p) => {
    const top = Math.max(0, p.y)
    // keel along the spine
    p.y += keel * top * Math.exp(-p.x * p.x * 9)
    // flare the rear lip downward and outward so plates overlap like scales
    p.y -= 0.25 * Math.max(0, -p.z) * (1 - top)
    // ridged growth lines
    p.y += 0.06 * Math.sin(p.z * 9 + seed) * top
  })
  g.scale(w, h, l)
  return roughen(g, 0.012 + 0.02 * h, 6 / Math.max(w, l), seed)
}

/**
 * Curved horn / spike along +Y from the base, bending toward +Z by `curve`
 * (fraction of its length). Optionally flattened into a blade along X.
 */
export function horn(len: number, r: number, curve = 0.3, flat = 1, seg = 8): BufferGeometry {
  const g = new CylinderGeometry(0, r, len, seg, 6, false)
  g.translate(0, len / 2, 0)
  warp(g, (p) => {
    const t = Math.max(0, p.y / len)
    p.z += curve * len * t * t
    p.y -= curve * len * 0.35 * t * t * t
    p.x *= flat
  })
  return g
}

/**
 * Limb segment along +Z from 0 to `len`. Joint knob at the root, tapering
 * shaft, optional spurs on +Y (the outer side of the bend).
 */
export function limb(
  len: number,
  r0: number,
  r1: number,
  opts: { spurs?: number; spurLen?: number; claw?: number; seed?: number; seg?: number } = {},
): BufferGeometry {
  const pts: Vector2[] = []
  const steps = 14
  const claw = opts.claw ?? 0
  const shaft = len * (1 - claw)
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const y = t * shaft
    // knob at root, slight belly, tapering end
    const knob = Math.exp(-((t * 7) ** 2)) * r0 * 0.35
    const belly = Math.sin(Math.PI * Math.min(1, t * 1.2)) * r0 * 0.12
    const ring = 0.04 * r0 * Math.max(0, Math.sin(t * 22))
    pts.push(new Vector2(Math.max(0.002, r0 + (r1 - r0) * t + knob + belly + ring), y))
  }
  if (claw > 0) {
    // tapering talon
    pts.push(new Vector2(r1 * 0.7, shaft + len * claw * 0.3))
    pts.push(new Vector2(r1 * 0.35, shaft + len * claw * 0.7))
  }
  pts.push(new Vector2(0.001, len))
  pts.unshift(new Vector2(0.001, -r0 * 0.4))
  const g = new LatheGeometry(pts, opts.seg ?? 9)
  g.rotateX(Math.PI / 2)
  if (claw > 0) {
    // hook the talon downward
    warp(g, (p) => {
      const t = Math.max(0, (p.z - shaft) / (len * claw))
      p.y -= t * t * len * claw * 0.45
    })
  }
  roughen(g, r0 * 0.1, 5 / Math.max(0.2, len), opts.seed ?? 0)
  const spurs = opts.spurs ?? 0
  if (spurs <= 0) return g
  const parts: BufferGeometry[] = [g]
  for (let i = 0; i < spurs; i++) {
    const t = (i + 0.6) / (spurs + 0.4)
    const rr = r0 + (r1 - r0) * t
    const s = horn(opts.spurLen ?? rr * 2.2, rr * 0.45, 0.6, 1, 6)
    s.rotateX(-0.5)
    s.translate(0, rr * 0.8, t * shaft)
    parts.push(s)
  }
  return mergeAll(parts)
}

/** Torus ring lying in the XZ plane. */
export function ring(r: number, tube: number, arc = Math.PI * 2, seg = 32): BufferGeometry {
  const g = new TorusGeometry(r, tube, 6, seg, arc)
  g.rotateX(Math.PI / 2)
  return g
}

// ------------------------------------------------------------- assembly ---

const _m = new Matrix4()
const _q = new Quaternion()
const _e = new Euler()
const _v = new Vector3()
const _s = new Vector3()

export interface Place {
  /** emissive mask 0..1 */
  glow?: number
  /** 1 = chitin/carapace, 0 = flesh */
  shell?: number
  /** molten crack / vein glow amount */
  crack?: number
  at?: readonly [number, number, number]
  /** Euler XYZ radians */
  rot?: readonly [number, number, number]
  scale?: number | readonly [number, number, number]
  /** also add a copy mirrored across X = 0 */
  mirror?: boolean
}

function tagged(g: BufferGeometry, p: Place): BufferGeometry {
  g.deleteAttribute('uv')
  const n = g.getAttribute('position').count
  const arr = new Float32Array(n * 3)
  const glow = p.glow ?? 0
  const shell = p.shell ?? 0
  const crack = p.crack ?? 0
  for (let i = 0; i < n; i++) {
    arr[i * 3] = glow
    arr[i * 3 + 1] = shell
    arr[i * 3 + 2] = crack
  }
  g.setAttribute('aPart', new Float32BufferAttribute(arr, 3))
  return g
}

function mirrored(src: BufferGeometry): BufferGeometry {
  const g = src.clone()
  g.applyMatrix4(_m.makeScale(-1, 1, 1))
  const idx = g.index
  if (idx) {
    const a = idx.array
    for (let i = 0; i < a.length; i += 3) {
      const t = a[i + 1] ?? 0
      a[i + 1] = a[i + 2] ?? 0
      a[i + 2] = t
    }
    idx.needsUpdate = true
  } else {
    // swap vertices 1 and 2 of each triangle for every attribute
    for (const name of Object.keys(g.attributes)) {
      const at = g.getAttribute(name)
      if (!(at instanceof BufferAttribute)) continue
      const s = at.itemSize
      const a = at.array
      for (let tri = 0; tri < at.count; tri += 3) {
        for (let k = 0; k < s; k++) {
          const i1 = (tri + 1) * s + k
          const i2 = (tri + 2) * s + k
          const t = a[i1] ?? 0
          a[i1] = a[i2] ?? 0
          a[i2] = t
        }
      }
    }
  }
  return g
}

function mergeAll(list: BufferGeometry[]): BufferGeometry {
  const anyFlat = list.some((g) => !g.index)
  const prepared = list.map((g) => {
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'aPart') g.deleteAttribute(name)
    }
    return anyFlat && g.index ? g.toNonIndexed() : g
  })
  const merged = mergeGeometries(prepared, false)
  if (!merged) throw new Error('monsters: geometry merge failed')
  for (const g of prepared) g.dispose()
  return merged
}

/** Accumulates tagged, transformed pieces into one rigid geometry. */
export class Kit {
  private readonly pieces: BufferGeometry[] = []

  add(geo: BufferGeometry, p: Place = {}): this {
    const g = tagged(geo, p)
    const sc = p.scale ?? 1
    if (typeof sc === 'number') _s.set(sc, sc, sc)
    else _s.set(sc[0], sc[1], sc[2])
    const r = p.rot ?? [0, 0, 0]
    const at = p.at ?? [0, 0, 0]
    _q.setFromEuler(_e.set(r[0], r[1], r[2], 'XYZ'))
    _m.compose(_v.set(at[0], at[1], at[2]), _q, _s)
    g.applyMatrix4(_m)
    this.pieces.push(g)
    if (p.mirror) this.pieces.push(mirrored(g))
    return this
  }

  build(): BufferGeometry {
    const g = mergeAll(this.pieces)
    this.pieces.length = 0
    g.computeBoundingSphere()
    return g
  }
}

export function anatomy(models: Models | undefined, part: string, original: () => Kit): Kit {
  const pieces = models?.get(part)
  if (!pieces) return original()
  const kit = new Kit()
  for (const { geometry, finish } of pieces) kit.add(geometry.clone(), tissue[finish])
  return kit
}
