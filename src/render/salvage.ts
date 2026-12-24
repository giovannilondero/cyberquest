import * as T from 'three'
import type { Biome } from '../game.ts'
import type { Expedition, Incident, Prop } from '../mission.ts'
import { box, cyl, Decals, Kit, mat, setMat, torus } from './objects/kit.ts'

/** Breakable salvage props (barrels, crates, relic vaults) plus the optional incident site. */
export interface Salvage {
  /** `visible(x, z, radius)` skips props that can neither show nor shade the screen. */
  update(
    exp: Expedition | undefined,
    time: number,
    visible?: (x: number, z: number, radius: number) => boolean,
  ): void
  dispose(): void
}

type Kind = Prop['kind']
type SiteKind = Incident['kind']

const KINDS: readonly Kind[] = ['barrel', 'crate', 'vault']
const PROP_CAP = 48
const TAU = Math.PI * 2
const GRAVITY = 21
export const INCIDENT_RADIUS = 4
export const INCIDENT_COLORS: Record<SiteKind, number> = {
  relay: 0x33e6ff,
  storm: 0xa64dff,
  convoy: 0x4cf0ff,
}
const GOLD = 0xffc23a
const FLASH = new T.Color(2.4, 2.2, 2)
const LOST = new T.Color(1.4, 0.2, 0.15)
const HOT = new T.Color(1.6, 0.9, 0.4)

/** Per-biome paint for crates and grime for barrels. */
const LIVERY: Record<Biome, { crate: number; accent: number; trim: number; grime: number }> = {
  rain: { crate: 0x2b4a63, accent: 0x33dfff, trim: 0x8fa3b5, grime: 0x24303a },
  lava: { crate: 0x6b3a1f, accent: 0xff8a1c, trim: 0x3d3532, grime: 0x2a1a14 },
  forest: { crate: 0x4a5a2c, accent: 0xb6ff3a, trim: 0x6f6a4f, grime: 0x2b3020 },
  abyss: { crate: 0x2d2552, accent: 0x5cffd6, trim: 0x5d5a7a, grime: 0x171628 },
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}
const shade = (hex: number, k: number) => new T.Color(hex).multiplyScalar(k).getHex()

// ---------------------------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------------------------

/** Places a part on the outside of a round/faceted body, facing outward at yaw `a`. */
const onSide = (a: number, r: number, lx: number, y: number, rz = 0, rx = 0, sx = 1, sy = sx, sz = sx) =>
  mat(Math.sin(a) * r + Math.cos(a) * lx, y, Math.cos(a) * r - Math.sin(a) * lx, rx, a, rz, sx, sy, sz)

function barrelModel(biome: Biome) {
  const l = LIVERY[biome]
  const red = 0xc31d16
  const body = new Kit()
    .add(cyl(0.5, 0.5, 1.18, 24), red, mat(0, 0.62, 0))
    .add(torus(0.505, 0.035, 6, 28), 0x8a130e, mat(0, 0.36, 0, Math.PI / 2))
    .add(torus(0.505, 0.035, 6, 28), 0x8a130e, mat(0, 0.9, 0, Math.PI / 2))
    .add(torus(0.48, 0.045, 6, 28), 0x575c63, mat(0, 0.04, 0, Math.PI / 2))
    .add(torus(0.48, 0.045, 6, 28), 0x575c63, mat(0, 1.21, 0, Math.PI / 2))
    .add(cyl(0.47, 0.47, 0.04, 24), 0x931812, mat(0, 1.22, 0))
    .add(cyl(0.075, 0.075, 0.07, 10), 0xb8bcc2, mat(0.24, 1.26, 0.08))
    .add(cyl(0.045, 0.045, 0.05, 8), 0xb8bcc2, mat(-0.18, 1.255, -0.2))
    .add(cyl(0.503, 0.503, 0.08, 24, true), 0xe9e6df, mat(0, 1.04, 0))
    .add(cyl(0.506, 0.506, 0.12, 24, true), l.grime, mat(0, 0.12, 0))
  // Hazard diamonds with a flame glyph on opposite sides: unmistakably explosive.
  for (const a of [0.4, 0.4 + Math.PI]) {
    body
      .add(box(0.44, 0.44, 0.012), 0x111111, onSide(a, 0.5, 0, 0.64, Math.PI / 4))
      .add(box(0.38, 0.38, 0.016), 0xf2c418, onSide(a, 0.504, 0, 0.64, Math.PI / 4))
      // flame: a tall teardrop with a lick on either side, and a base bar
      .add(cyl(0, 0.07, 0.2, 4), 0x161210, onSide(a, 0.516, 0, 0.67, 0, 0, 1, 1, 0.12))
      .add(cyl(0, 0.045, 0.12, 4), 0x161210, onSide(a, 0.516, -0.06, 0.63, 0.35, 0, 1, 1, 0.12))
      .add(cyl(0, 0.045, 0.12, 4), 0x161210, onSide(a, 0.516, 0.06, 0.63, -0.35, 0, 1, 1, 0.12))
      .add(box(0.2, 0.025, 0.01), 0x161210, onSide(a, 0.516, 0, 0.55))
  }
  const glow = new Kit()
    .add(cyl(0.05, 0.05, 0.05, 8), 0xff4a12, mat(-0.22, 1.255, 0.16), 1.8)
    .add(box(0.035, 0.32, 0.02), 0xff7a1c, onSide(0.4 + Math.PI / 2, 0.505, 0, 0.62), 1.4)
  return { body: body.build(), glow: glow.build() }
}

function crateModel(biome: Biome) {
  const l = LIVERY[biome]
  const s = 1.08
  const h = s / 2
  const k = new Kit().add(box(s - 0.04, 0.96, s - 0.04), l.crate, mat(0, 0.52, 0))
  const frame = 0x34383e
  for (const x of [-h, h])
    for (const z of [-h, h]) k.add(box(0.1, 1.02, 0.1), frame, mat(x * 0.96, 0.52, z * 0.96))
  for (const y of [0.05, 1.0])
    for (const sgn of [-1, 1]) {
      k.add(box(s, 0.09, 0.09), frame, mat(0, y, sgn * h * 0.96))
      k.add(box(0.09, 0.09, s), frame, mat(sgn * h * 0.96, y, 0))
    }
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2
    for (const y of [0.3, 0.52, 0.74])
      k.add(box(0.86, 0.14, 0.03), shade(l.crate, 0.78), onSide(a, h - 0.01, 0, y))
    k.add(box(1.1, 0.07, 0.03), shade(l.crate, 1.25), onSide(a, h + 0.005, 0, 0.52, 0.78))
    if (f % 2 === 0) {
      // supply cross and a livery stencil bar
      k.add(box(0.22, 0.07, 0.02), 0xf0f0ea, onSide(a, h + 0.02, -0.22, 0.78))
      k.add(box(0.07, 0.22, 0.02), 0xf0f0ea, onSide(a, h + 0.02, -0.22, 0.78))
      k.add(box(0.3, 0.06, 0.02), l.trim, onSide(a, h + 0.02, 0.18, 0.78))
      k.add(box(0.16, 0.06, 0.02), l.trim, onSide(a, h + 0.02, 0.25, 0.7))
    } else {
      k.add(box(0.26, 0.05, 0.06), 0x6c7178, onSide(a, h + 0.03, 0, 0.88))
    }
  }
  k.add(box(s - 0.12, 0.05, s - 0.12), shade(l.crate, 0.62), mat(0, 1.02, 0))
  k.hazard(0.8, 0.03, 0.04, 0, 1.045, h * 0.7)
  const glow = new Kit()
    .add(box(0.28, 0.035, 0.035), l.accent, mat(0.12, 1.05, -h * 0.6), 1.5)
    .add(box(0.05, 0.05, 0.02), l.accent, onSide(Math.PI / 2, h + 0.03, 0.3, 0.9), 1.8)
  return { body: k.build(), glow: glow.build() }
}

/** Hex face centres of a 6-segment CylinderGeometry sit at 30° + k·60°. */
const FACE = (k: number) => Math.PI / 6 + (k * Math.PI) / 3
const LEAN = -Math.atan(((0.6 - 0.5) * 0.866) / 1.5)

function vaultModel() {
  const k = new Kit()
    .add(cyl(0.8, 0.86, 0.18, 6), 0x1b1c23, mat(0, 0.09, 0))
    .add(cyl(0.7, 0.8, 0.08, 6), 0x2a2b33, mat(0, 0.22, 0))
    .add(cyl(0.5, 0.6, 1.5, 6), 0x0d0e14, mat(0, 1.0, 0))
    .add(cyl(0.22, 0.5, 0.24, 6), 0x16171f, mat(0, 1.87, 0))
    .add(cyl(0.24, 0.24, 0.05, 6), 0x3a3428, mat(0, 2.0, 0))
  for (let f = 0; f < 6; f++) {
    const a = FACE(f)
    // recessed glyph panels and thin brass inlays
    k.add(box(0.36, 1.1, 0.02), 0x1c1d27, onSide(a, 0.475, 0, 1.0, 0, LEAN))
    k.add(box(0.03, 1.2, 0.02), 0x6e5a2a, onSide(a, 0.49, 0.2, 1.0, 0, LEAN))
    k.add(box(0.24, 0.05, 0.08), 0x262833, onSide(a, 0.7, 0, 0.27))
  }
  const g = new Kit()
  // Gold luminous fractures zig-zagging up alternating faces.
  for (const f of [0, 2, 3, 5]) {
    const a = FACE(f)
    let x = (hash(f * 3.1) - 0.5) * 0.2
    let y = 0.32 + hash(f) * 0.15
    while (y < 1.6) {
      const len = 0.14 + hash(f * 7 + y * 13) * 0.16
      const tilt = (hash(f + y * 31) - 0.5) * 1.6
      const nx = x - Math.sin(tilt) * len
      g.add(box(0.022, len, 0.02), GOLD, onSide(a, 0.5, (x + nx) / 2, y + len / 2, tilt, LEAN), 1.7)
      if (hash(y * 17 + f) > 0.6)
        g.add(
          box(0.016, len * 0.6, 0.02),
          GOLD,
          onSide(a, 0.5, nx + 0.05, y + len * 0.7, tilt + 0.9, LEAN),
          1.2,
        )
      x = Math.max(-0.16, Math.min(0.16, nx))
      y += len * Math.cos(tilt)
    }
  }
  g.add(new T.OctahedronGeometry(0.13, 0), GOLD, mat(0, 2.12, 0, 0, 0.4), 2)
  g.add(torus(0.74, 0.012, 4, 6), GOLD, mat(0, 0.185, 0, Math.PI / 2, Math.PI / 6), 1.1)
  return { body: k.build(), glow: g.build() }
}

function wreckModel(kind: Kind, biome: Biome) {
  const l = LIVERY[biome]
  const k = new Kit()
  const g = new Kit()
  if (kind === 'barrel') {
    k.add(cyl(0.95, 1.1, 0.012, 20), 0x0a0908, mat(0, 0.006, 0))
    k.add(cyl(0.5, 0.5, 0.22, 20, true), 0x3a1410, mat(0, 0.12, 0))
    k.add(torus(0.48, 0.045, 6, 24), 0x2e2f33, mat(0, 0.04, 0, Math.PI / 2))
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + hash(i) * 0.4
      const len = 0.18 + hash(i * 3) * 0.22
      k.add(
        box(0.2, len, 0.025),
        i % 2 ? 0x4a1712 : 0x241312,
        onSide(a, 0.52, 0, 0.22 + len / 2, 0, 0.5 + hash(i) * 0.5),
      )
    }
    g.add(cyl(0.44, 0.44, 0.02, 16), 0xff5a14, mat(0, 0.03, 0), 0.9)
  } else if (kind === 'crate') {
    k.add(cyl(0.9, 1, 0.01, 16), shade(l.grime, 0.6), mat(0, 0.005, 0))
    k.add(box(1.06, 0.1, 1.06), 0x34383e, mat(0, 0.05, 0))
    k.add(box(1.0, 0.06, 1.0), shade(l.crate, 0.55), mat(0, 0.12, 0))
    k.add(box(0.1, 0.55, 0.1), 0x34383e, mat(0.48, 0.3, 0.48, 0.2, 0, -0.15))
    k.add(box(0.1, 0.32, 0.1), 0x34383e, mat(-0.48, 0.18, -0.48, -0.1, 0, 0.2))
    for (let i = 0; i < 4; i++)
      k.add(
        box(0.8, 0.05, 0.14),
        shade(l.crate, 0.7 + hash(i) * 0.3),
        mat((hash(i * 5) - 0.5) * 0.7, 0.17 + i * 0.05, (hash(i * 9) - 0.5) * 0.7, 0.1, hash(i) * TAU, 0.12),
      )
    g.add(box(0.05, 0.05, 0.02), shade(l.accent, 0.5), mat(0.5, 0.18, 0.2), 1)
  } else {
    k.add(cyl(0.8, 0.86, 0.18, 6), 0x1b1c23, mat(0, 0.09, 0))
    k.add(cyl(0.54, 0.6, 0.45, 6), 0x0d0e14, mat(0, 0.4, 0))
    for (let f = 0; f < 6; f++) {
      const a = FACE(f)
      const len = 0.12 + hash(f) * 0.3
      k.add(box(0.3, len, 0.06), 0x0d0e14, onSide(a, 0.5, 0, 0.62 + len / 2, (hash(f * 2) - 0.5) * 0.5, -0.2))
      g.add(
        box(0.022, 0.32, 0.02),
        GOLD,
        onSide(a, 0.56, (hash(f * 4) - 0.5) * 0.2, 0.38, hash(f) - 0.5, LEAN),
        1.2,
      )
    }
    g.add(cyl(0.46, 0.46, 0.02, 6), GOLD, mat(0, 0.63, 0), 1.4)
  }
  return { body: k.build(), glow: g.build() }
}

// ---------------------------------------------------------------------------------------------
// Particles
// ---------------------------------------------------------------------------------------------

const Mode = { Shard: 0, Smoke: 1, Spark: 2, Flash: 3 } as const
type Mode = (typeof Mode)[keyof typeof Mode]
const MODE_NAMES = ['shard', 'smoke', 'spark', 'flash'] as const

interface Particle {
  p: T.Vector3
  v: T.Vector3
  r: T.Vector3
  w: T.Vector3
  s: T.Vector3
  c: T.Color
  age: number
  life: number
}

/** Fixed-capacity instanced particle pool with simple ballistic physics. */
class Pool {
  readonly mesh: T.InstancedMesh
  readonly cap: number
  readonly mode: Mode
  private live = 0
  private next = 0
  private readonly items: Particle[] = []
  private readonly m = new T.Matrix4()
  private readonly c = new T.Color()
  private readonly q = new T.Quaternion()
  private readonly v = new T.Vector3()
  private readonly up = new T.Vector3(0, 1, 0)
  private readonly s = new T.Vector3()
  constructor(root: T.Object3D, geo: T.BufferGeometry, material: T.Material, cap: number, mode: Mode) {
    this.cap = cap
    this.mode = mode
    for (let i = 0; i < cap; i++)
      this.items.push({
        p: new T.Vector3(),
        v: new T.Vector3(),
        r: new T.Vector3(),
        w: new T.Vector3(),
        s: new T.Vector3(1, 1, 1),
        c: new T.Color(),
        age: 0,
        life: 1,
      })
    this.mesh = new T.InstancedMesh(geo, material, cap)
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.setColorAt(0, this.c.setRGB(1, 1, 1))
    this.mesh.instanceColor?.setUsage(T.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.name = `salvage:fx:${MODE_NAMES[mode]}`
    root.add(this.mesh)
  }
  get count() {
    return this.live
  }
  private at(i: number) {
    return this.items[i] as Particle
  }
  spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    sx: number,
    sy: number,
    sz: number,
    life: number,
    color: number | T.Color,
    seed: number,
  ) {
    let i: number
    if (this.live < this.cap) i = this.live++
    else i = this.next = (this.next + 1) % this.cap
    const it = this.at(i)
    it.p.set(x, y, z)
    it.v.set(vx, vy, vz)
    it.r.set(hash(seed) * TAU, hash(seed + 1) * TAU, hash(seed + 2) * TAU)
    const spin = this.mode === Mode.Shard ? 14 : 2
    it.w.set((hash(seed + 3) - 0.5) * spin, (hash(seed + 4) - 0.5) * spin, (hash(seed + 5) - 0.5) * spin)
    it.s.set(sx, sy, sz)
    it.age = 0
    it.life = life
    it.c.set(color)
  }
  private kill(i: number) {
    const j = --this.live
    if (i === j) return
    // swap the dead slot with the last live one, keeping the objects pooled
    const a = this.at(i)
    this.items[i] = this.at(j)
    this.items[j] = a
  }
  step(dt: number) {
    const mode = this.mode
    for (let i = 0; i < this.live;) {
      const it = this.at(i)
      it.age += dt
      if (it.age >= it.life) {
        this.kill(i)
        continue
      }
      const { p, v, r, w } = it
      if (mode === Mode.Shard) {
        v.y -= GRAVITY * dt
        p.addScaledVector(v, dt)
        r.addScaledVector(w, dt)
        const floor = rest(it)
        if (p.y < floor) {
          p.y = floor
          if (v.y < -1.2) {
            v.y *= -0.42
            v.x *= 0.62
            v.z *= 0.62
            w.x *= 0.55
            w.z *= 0.55
            w.y = w.y * 0.6 + (hash(i + it.age) - 0.5) * 3
          } else {
            // resting: slide to a halt and settle flat on the ground
            v.y = 0
            const k = Math.exp(-dt * 7)
            v.x *= k
            v.z *= k
            w.set(0, 0, 0)
            const flat = 1 - Math.exp(-dt * 10)
            r.x -= (r.x - Math.round(r.x / Math.PI) * Math.PI) * flat
            r.z -= (r.z - Math.round(r.z / Math.PI) * Math.PI) * flat
          }
        }
      } else if (mode === Mode.Smoke) {
        const drag = Math.exp(-dt * 1.6)
        v.x *= drag
        v.z *= drag
        v.y = v.y * drag + 0.9 * dt
        p.addScaledVector(v, dt)
        r.y += w.y * dt
      } else if (mode === Mode.Spark) {
        v.y -= GRAVITY * 0.8 * dt
        p.addScaledVector(v, dt)
        if (p.y < 0.02 && v.y < 0) {
          p.y = 0.02
          v.y *= -0.35
          v.x *= 0.5
          v.z *= 0.5
        }
      }
      i++
    }
    this.write()
  }
  private write() {
    const mode = this.mode
    const c = this.c
    for (let i = 0; i < this.live; i++) {
      const it = this.at(i)
      const { p, r, s } = it
      const t = it.age / it.life
      if (mode === Mode.Shard) {
        // shards stay as debris, then sink into the ground in their final moments
        const sink = clamp01((t - 0.9) / 0.1)
        setMat(this.m, p.x, p.y - sink * 0.3, p.z, r.x, r.y, r.z, s.x, s.y, s.z)
        c.copy(it.c)
        // glowing-hot for a moment, then cooling to the scorched base colour
        if (it.age < 0.6) c.lerp(HOT, (0.6 - it.age) * 0.6)
        else c.multiplyScalar(1.45 - 0.55 * clamp01(it.age / 2.5))
      } else if (mode === Mode.Smoke) {
        const scale = (0.4 + Math.sqrt(t) * 1.4) * (1 - t * t)
        setMat(this.m, p.x, p.y, p.z, r.x, r.y, r.z, s.x * scale)
        c.copy(it.c)
      } else if (mode === Mode.Spark) {
        this.v.copy(it.v)
        const speed = this.v.length()
        this.q.setFromUnitVectors(this.up, speed > 1e-4 ? this.v.multiplyScalar(1 / speed) : this.up)
        this.m.compose(p, this.q, this.s.set(s.x, s.y * (0.4 + Math.min(speed, 14) * 0.12), s.z))
        c.copy(it.c).multiplyScalar((1 - t) * (1 - t))
      } else {
        const scale = 0.25 + 0.75 * Math.sqrt(t)
        setMat(this.m, p.x, p.y, p.z, 0, r.y, 0, s.x * scale, s.y * scale, s.z * scale)
        c.copy(it.c).multiplyScalar((1 - t) * (1 - t) * (1 - t))
      }
      this.mesh.setMatrixAt(i, this.m)
      this.mesh.setColorAt(i, c)
    }
    this.mesh.count = this.live
    this.mesh.visible = this.live > 0
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }
}

const rest = (it: Particle) => 0.5 * Math.min(it.s.x, it.s.y, it.s.z)

// ---------------------------------------------------------------------------------------------
// Incident sites
// ---------------------------------------------------------------------------------------------

function siteModel(kind: SiteKind) {
  const c = INCIDENT_COLORS[kind]
  const alt = kind === 'convoy' ? INCIDENT_COLORS.storm : shade(c, 0.6)
  const k = new Kit()
    .add(cyl(1.5, 1.65, 0.22, 6), 0x1a1d26, mat(0, 0.11, 0))
    .add(cyl(1.25, 1.4, 0.1, 6), 0x2a2f3b, mat(0, 0.27, 0))
  const g = new Kit().add(torus(1.42, 0.03, 4, 6), c, mat(0, 0.235, 0, Math.PI / 2, Math.PI / 6), 1.3)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU
    k.add(box(0.36, 0.16, 0.5), 0x232733, mat(Math.sin(a) * 1.5, 0.08, Math.cos(a) * 1.5, 0, a))
    // ground conduits running out to the capture ring
    g.add(box(0.05, 0.02, 2.1), i % 2 ? alt : c, mat(Math.sin(a) * 2.75, 0.02, Math.cos(a) * 2.75, 0, a), 0.9)
  }
  if (kind === 'relay') {
    for (const [x, z] of [
      [-0.3, -0.3],
      [0.3, -0.3],
      [-0.3, 0.3],
      [0.3, 0.3],
    ] as const)
      k.add(box(0.07, 2.6, 0.07), 0x5a6170, mat(x * 0.7, 1.6, z * 0.7, z * 0.08, 0, -x * 0.08))
    for (let y = 0.6; y < 2.8; y += 0.45)
      for (let f = 0; f < 4; f++)
        k.add(box(0.42, 0.04, 0.04), 0x434958, onSide((f * Math.PI) / 2, 0.21, 0, y, (f % 2 ? 1 : -1) * 0.5))
    k.add(new T.SphereGeometry(0.62, 18, 8, 0, TAU, 0, 1.0), 0xc9ced8, mat(0.55, 1.7, 0.2, -1.1, 0.9))
    k.add(cyl(0.03, 0.03, 0.5, 6), 0x5a6170, mat(0.55, 1.7, 0.2, -1.1, 0.9))
    g.add(cyl(0.06, 0.06, 0.06, 8), c, mat(0.55, 1.95, 0.2), 2)
    for (let y = 0.9; y < 2.8; y += 0.6) g.add(box(0.05, 0.05, 0.05), c, mat(0.26, y, 0.26), 1.8)
  } else if (kind === 'storm') {
    k.add(cyl(0.22, 0.42, 2.4, 8), 0x1c1a2a, mat(0, 1.5, 0))
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5
      k.add(cyl(0.2, 0.24, 0.7, 10), 0x2e2a44, mat(Math.sin(a) * 0.95, 0.6, Math.cos(a) * 0.95))
      g.add(torus(0.21, 0.02, 4, 16), c, mat(Math.sin(a) * 0.95, 0.85, Math.cos(a) * 0.95, Math.PI / 2), 1.6)
    }
    for (const [y, r] of [
      [1.2, 0.55],
      [1.8, 0.46],
      [2.4, 0.36],
    ] as const)
      g.add(torus(r, 0.045, 6, 28), c, mat(0, y, 0, Math.PI / 2), 1.5)
  } else {
    for (const x of [-0.7, 0.7]) k.add(box(0.12, 0.12, 2.6), 0x4b515e, mat(x, 0.38, 0))
    k.add(box(1.2, 0.9, 1.9), 0x2b3242, mat(0, 1.05, 0))
    k.add(box(1.28, 0.14, 2.0), 0x3d4556, mat(0, 0.62, 0))
    k.add(box(1.0, 0.1, 1.6), 0x3d4556, mat(0, 1.55, 0))
    for (const z of [-0.9, 0.9]) k.add(box(1.4, 0.3, 0.12), 0x1e222c, mat(0, 0.7, z))
    k.hazard(1.0, 0.06, 0.02, 0, 0.82, 0.96)
    g.add(box(1.22, 0.05, 0.02), c, mat(0, 1.25, 0.96), 1.5)
    g.add(box(0.02, 0.05, 1.8), alt, mat(0.61, 1.25, 0), 1.5)
    g.add(box(0.02, 0.05, 1.8), alt, mat(-0.61, 1.25, 0), 1.5)
  }
  return { body: k.build(), glow: g.build() }
}

// ---------------------------------------------------------------------------------------------

interface Track {
  hp: number
  hitAt: number
  dead: boolean
  deadAt: number
  seen: number
}

export function createSalvage(scene: T.Scene, map: Biome, high: boolean): Salvage {
  const root = new T.Group()
  root.name = 'salvage'
  scene.add(root)
  const geos = new Set<T.BufferGeometry>()
  const mats = new Set<T.Material>()
  const g = <G extends T.BufferGeometry>(x: G) => (geos.add(x), x)
  const own = <M extends T.Material>(m: M) => (mats.add(m), m)

  const pbr: Record<Kind, T.MeshStandardMaterial> = {
    barrel: own(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.45, roughness: 0.38 })),
    crate: own(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.72 })),
    vault: own(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.88, roughness: 0.2 })),
  }
  const glowMat: Record<Kind, T.MeshBasicMaterial> = {
    barrel: own(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })),
    crate: own(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })),
    vault: own(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false })),
  }
  const inst = (geo: T.BufferGeometry, m: T.Material, name: string, cast = false) => {
    const mesh = new T.InstancedMesh(g(geo), m, PROP_CAP)
    mesh.name = name
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.count = 0
    mesh.frustumCulled = false
    mesh.castShadow = cast && high
    mesh.receiveShadow = cast && high
    if (m instanceof T.MeshStandardMaterial) {
      mesh.setColorAt(0, new T.Color(1, 1, 1))
      mesh.instanceColor?.setUsage(T.DynamicDrawUsage)
    }
    root.add(mesh)
    return mesh
  }
  const models = { barrel: barrelModel(map), crate: crateModel(map), vault: vaultModel() }
  const parts = Object.fromEntries(
    KINDS.map((kind) => {
      const w = wreckModel(kind, map)
      return [
        kind,
        {
          body: inst(models[kind].body, pbr[kind], `salvage:${kind}`, true),
          glow: inst(models[kind].glow, glowMat[kind], `salvage:${kind}:glow`),
          wreck: inst(w.body, pbr[kind], `salvage:${kind}:wreck`, true),
          wreckGlow: inst(w.glow, glowMat[kind], `salvage:${kind}:wreck-glow`),
        },
      ]
    }),
  ) as Record<Kind, Record<'body' | 'glow' | 'wreck' | 'wreckGlow', T.InstancedMesh>>
  const relic = inst(
    new T.OctahedronGeometry(0.2, 0),
    own(new T.MeshBasicMaterial({ color: new T.Color(GOLD).multiplyScalar(2.2), toneMapped: false })),
    'salvage:relic',
  )

  const shardCap = high ? 320 : 140
  const shards = {
    chunk: new Pool(
      root,
      g(new T.DodecahedronGeometry(0.5, 0)),
      own(new T.MeshStandardMaterial({ metalness: 0.6, roughness: 0.45 })),
      shardCap >> 1,
      Mode.Shard,
    ),
    plank: new Pool(
      root,
      g(new T.BoxGeometry(1, 1, 1)),
      own(new T.MeshStandardMaterial({ metalness: 0.15, roughness: 0.75 })),
      shardCap >> 1,
      Mode.Shard,
    ),
  }
  for (const p of Object.values(shards)) p.mesh.castShadow = high
  const smoke = new Pool(
    root,
    g(new T.IcosahedronGeometry(0.5, 1)),
    own(
      new T.MeshStandardMaterial({
        roughness: 1,
        metalness: 0,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    ),
    high ? 120 : 48,
    Mode.Smoke,
  )
  const additive = () =>
    own(
      new T.MeshBasicMaterial({
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    )
  const sparks = new Pool(root, g(new T.BoxGeometry(1, 1, 1)), additive(), high ? 320 : 120, Mode.Spark)
  const flashes = new Pool(root, g(new T.SphereGeometry(0.5, 16, 10)), additive(), 12, Mode.Flash)
  smoke.mesh.renderOrder = 3
  sparks.mesh.renderOrder = 4
  flashes.mesh.renderOrder = 4
  const light = high ? new T.PointLight(0xff8a2a, 0, 14, 2) : undefined
  if (light) root.add(light)
  let lightLevel = 0

  // --- incident site -------------------------------------------------------------------------
  const decals = new Decals(root, 4)
  const sites = new Map<
    SiteKind,
    { group: T.Group; glow: T.MeshBasicMaterial; beacon: T.Mesh; beam: T.Mesh; beamMat: T.MeshBasicMaterial }
  >()
  const siteFor = (kind: SiteKind) => {
    let s = sites.get(kind)
    if (s) return s
    const model = siteModel(kind)
    const group = new T.Group()
    group.name = `incident:${kind}`
    // its own copy: a material shared with the instanced vaults would switch program every frame
    const body = new T.Mesh(g(model.body), own(pbr.vault.clone()))
    body.castShadow = body.receiveShadow = high
    const glow = own(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
    const color = new T.Color(INCIDENT_COLORS[kind])
    const beacon = new T.Mesh(
      g(new T.OctahedronGeometry(0.32, 0)),
      own(new T.MeshBasicMaterial({ color: color.clone().multiplyScalar(2), toneMapped: false })),
    )
    beacon.name = 'beacon'
    const beamMat = own(
      new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.25,
        blending: T.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: T.DoubleSide,
        // additive and depth-free, so one pass draws both sides the same way two would
        forceSinglePass: true,
      }),
    )
    const beam = new T.Mesh(
      g(new T.CylinderGeometry(0.16, 0.42, 14, 16, 1, true).translate(0, 7, 0)),
      beamMat,
    )
    beam.name = 'beam'
    beam.renderOrder = 3
    group.add(body, new T.Mesh(g(model.glow), glow), beacon, beam)
    root.add(group)
    s = { group, glow, beacon, beam, beamMat }
    sites.set(kind, s)
    return s
  }
  // Built up front and hidden, so their materials compile with the world
  // instead of when the first incident appears.
  for (const kind of Object.keys(INCIDENT_COLORS) as SiteKind[]) siteFor(kind).group.visible = false
  let siteState: Incident['state'] | undefined
  let siteChangedAt = 0
  let siteKey = ''

  // --- update --------------------------------------------------------------------------------
  const tracks = new Map<number, Track>()
  const counts: Record<Kind, number> = { barrel: 0, crate: 0, vault: 0 }
  const m = new T.Matrix4()
  const tint = new T.Color()
  let last = -1
  let frame = 0

  const burst = (p: Prop, time: number) => {
    const seed = p.id * 97.13 + Math.floor(time * 10)
    const l = LIVERY[map]
    let n = 0
    const rnd = () => hash(seed + n++ * 1.618)
    const dir = (speed: number, lift: number) => {
      const a = rnd() * TAU
      const s = speed * (0.4 + rnd() * 0.8)
      return [Math.cos(a) * s, lift * (0.5 + rnd()), Math.sin(a) * s] as const
    }
    if (p.kind === 'barrel') {
      flashes.spawn(p.x, 0.9, p.z, 0, 0, 0, 4.8, 3.6, 4.8, 0.42, new T.Color(2.4, 1.1, 0.3), seed)
      flashes.spawn(p.x, 0.6, p.z, 0, 0, 0, 7.5, 0.6, 7.5, 0.3, new T.Color(1.4, 0.45, 0.1), seed + 1)
      for (let i = 0; i < 18; i++) {
        const [vx, vy, vz] = dir(7, 9)
        const plate = i % 3 !== 0
        const s = 0.12 + rnd() * 0.22
        ;(plate ? shards.plank : shards.chunk).spawn(
          p.x + vx * 0.04,
          0.3 + rnd() * 0.9,
          p.z + vz * 0.04,
          vx,
          vy,
          vz,
          plate ? s * 1.6 : s,
          plate ? 0.025 : s,
          plate ? s : s,
          14 + rnd() * 6,
          i % 4 === 0 ? 0x575c63 : i % 2 ? 0xc31d16 : 0x3a1410,
          seed + i * 7,
        )
      }
      for (let i = 0; i < 46; i++) {
        const [vx, vy, vz] = dir(11, 8)
        sparks.spawn(
          p.x,
          0.7,
          p.z,
          vx,
          vy,
          vz,
          0.035,
          0.22,
          0.035,
          0.4 + rnd() * 0.7,
          rnd() > 0.4 ? new T.Color(2.2, 1.2, 0.35) : new T.Color(2, 0.5, 0.1),
          seed + i,
        )
      }
      for (let i = 0; i < 16; i++) {
        const [vx, vy, vz] = dir(2.4, 2.6)
        const s = 0.9 + rnd() * 0.9
        smoke.spawn(
          p.x + vx * 0.2,
          0.6 + rnd() * 0.8,
          p.z + vz * 0.2,
          vx,
          vy,
          vz,
          s,
          s,
          s,
          2.4 + rnd() * 2,
          new T.Color(0.09, 0.08, 0.075),
          seed + i * 3,
        )
      }
      lightLevel = 1
      light?.position.set(p.x, 1.5, p.z)
    } else if (p.kind === 'crate') {
      for (let i = 0; i < 24; i++) {
        const [vx, vy, vz] = dir(4.5, 6.5)
        const frame = i % 5 === 0
        const len = 0.3 + rnd() * 0.5
        shards.plank.spawn(
          p.x + vx * 0.06,
          0.25 + rnd() * 0.8,
          p.z + vz * 0.06,
          vx,
          vy,
          vz,
          frame ? 0.08 : len,
          frame ? 0.08 : 0.04,
          frame ? len : 0.14,
          12 + rnd() * 6,
          frame ? 0x34383e : shade(l.crate, 0.65 + rnd() * 0.5),
          seed + i * 5,
        )
      }
      for (let i = 0; i < 12; i++) {
        const [vx, vy, vz] = dir(6, 5)
        sparks.spawn(
          p.x,
          0.6,
          p.z,
          vx,
          vy,
          vz,
          0.03,
          0.14,
          0.03,
          0.3 + rnd() * 0.3,
          new T.Color(1.6, 1.3, 0.8),
          seed + i,
        )
      }
      for (let i = 0; i < 9; i++) {
        const [vx, vy, vz] = dir(2, 1.2)
        const s = 0.6 + rnd() * 0.6
        smoke.spawn(
          p.x,
          0.3 + rnd() * 0.5,
          p.z,
          vx,
          vy,
          vz,
          s,
          s,
          s,
          1.4 + rnd(),
          new T.Color(l.trim).multiplyScalar(0.35),
          seed + i * 3,
        )
      }
    } else {
      flashes.spawn(p.x, 1.2, p.z, 0, 0, 0, 2.8, 4.2, 2.8, 0.6, new T.Color(GOLD).multiplyScalar(1.8), seed)
      for (let i = 0; i < 16; i++) {
        const [vx, vy, vz] = dir(5, 7)
        const s = 0.15 + rnd() * 0.25
        shards.chunk.spawn(
          p.x + vx * 0.05,
          0.6 + rnd() * 1.2,
          p.z + vz * 0.05,
          vx,
          vy,
          vz,
          s,
          s * 1.4,
          s * 0.6,
          16 + rnd() * 6,
          i % 4 === 0 ? GOLD : 0x101119,
          seed + i * 7,
        )
      }
      for (let i = 0; i < 40; i++) {
        const [vx, vy, vz] = dir(6, 9)
        sparks.spawn(
          p.x,
          1,
          p.z,
          vx,
          vy,
          vz,
          0.03,
          0.18,
          0.03,
          0.6 + rnd() * 0.9,
          new T.Color(GOLD).multiplyScalar(1.6 + rnd()),
          seed + i,
        )
      }
      for (let i = 0; i < 7; i++) {
        const [vx, vy, vz] = dir(1.6, 1.6)
        const s = 0.7 + rnd() * 0.5
        smoke.spawn(
          p.x,
          0.8,
          p.z,
          vx,
          vy,
          vz,
          s,
          s,
          s,
          2 + rnd(),
          new T.Color(0.12, 0.09, 0.16),
          seed + i * 3,
        )
      }
      lightLevel = Math.max(lightLevel, 0.6)
      light?.position.set(p.x, 1.8, p.z)
    }
  }

  const updateProps = (
    props: readonly Prop[],
    time: number,
    visible?: (x: number, z: number, radius: number) => boolean,
  ) => {
    frame++
    counts.barrel = counts.crate = counts.vault = 0
    const wreckCounts: Record<Kind, number> = { barrel: 0, crate: 0, vault: 0 }
    let relics = 0
    for (const p of props) {
      let t = tracks.get(p.id)
      if (!t) {
        // Props already broken when first seen (late join) show only their wreck.
        t = { hp: p.hp, hitAt: -9, dead: p.hp <= 0, deadAt: -9, seen: frame }
        tracks.set(p.id, t)
      }
      t.seen = frame
      if (p.hp < t.hp - 1e-6) t.hitAt = time
      if (p.hp <= 0 && !t.dead) {
        t.dead = true
        t.deadAt = time
        burst(p, time)
      } else if (p.hp > 0 && t.dead) t.dead = false
      t.hp = p.hp
      // Off screen: hits and bursts are tracked above, nothing is drawn.
      if (visible && !visible(p.x, p.z, 2)) continue
      const yaw = hash(p.id * 3.7) * TAU
      const set = parts[p.kind]
      if (t.dead) {
        const i = wreckCounts[p.kind]++
        if (i >= PROP_CAP) continue
        setMat(m, p.x, 0, p.z, 0, yaw, 0)
        set.wreck.setMatrixAt(i, m)
        set.wreck.setColorAt(i, tint.setScalar(1))
        set.wreckGlow.setMatrixAt(i, m)
        if (p.kind === 'vault') {
          // The secret: a relic shard floats out of the shattered vault.
          const rise = clamp01((time - t.deadAt) / 1.6)
          const ease = 1 - (1 - rise) * (1 - rise)
          setMat(
            m,
            p.x,
            0.7 + ease * 0.75 + Math.sin(time * 2 + p.id) * 0.08,
            p.z,
            0,
            time * 1.4 + p.id,
            0.35,
            0.6 + ease * 0.4,
            1.4,
            0.6 + ease * 0.4,
          )
          relic.setMatrixAt(relics++, m)
        } else if (p.kind === 'barrel' && time - t.deadAt < 7 && frame % 5 === 0) {
          const s = 0.4 + hash(time) * 0.4
          smoke.spawn(
            p.x + (hash(time * 3) - 0.5) * 0.4,
            0.3,
            p.z + (hash(time * 5) - 0.5) * 0.4,
            0,
            1.2,
            0,
            s,
            s,
            s,
            1.8,
            new T.Color(0.07, 0.065, 0.06),
            time * 31 + p.id,
          )
        }
        continue
      }
      const i = counts[p.kind]++
      if (i >= PROP_CAP) continue
      const since = time - t.hitAt
      const shake = since >= 0 && since < 0.6 ? Math.exp(-since * 9) : 0
      const wob = Math.sin(since * 46) * shake
      const frac = clamp01(p.hp / Math.max(1, p.maxHp))
      const idle = p.kind === 'vault' ? Math.sin(time * 1.3 + p.id) * 0.004 : 0
      setMat(
        m,
        p.x,
        0,
        p.z,
        wob * 0.09,
        yaw + wob * 0.05,
        wob * 0.11,
        1 + shake * 0.06,
        1 - shake * 0.08 + idle,
        1 + shake * 0.06,
      )
      set.body.setMatrixAt(i, m)
      set.glow.setMatrixAt(i, m)
      // scorch as health drops, flash white on impact
      const scorch = 0.55 + 0.45 * frac
      tint.setScalar(scorch).lerp(FLASH, shake * 0.8)
      set.body.setColorAt(i, tint)
      if (p.kind === 'barrel' && frac < 0.4 && frame % 4 === 0) {
        // leaking, sparking fuel drum about to blow
        const sd = time * 13 + p.id
        sparks.spawn(
          p.x + Math.sin(yaw) * 0.5,
          0.9,
          p.z + Math.cos(yaw) * 0.5,
          (hash(sd) - 0.5) * 3,
          2 + hash(sd + 1) * 2,
          (hash(sd + 2) - 0.5) * 3,
          0.03,
          0.12,
          0.03,
          0.35,
          new T.Color(2, 1, 0.3),
          sd,
        )
        if (frame % 12 === 0)
          smoke.spawn(p.x, 1.3, p.z, 0, 1, 0, 0.35, 0.35, 0.35, 1.6, new T.Color(0.08, 0.07, 0.07), sd)
      }
    }
    for (const [id, t] of tracks) if (t.seen !== frame) tracks.delete(id)
    for (const kind of KINDS) {
      const set = parts[kind]
      for (const [mesh, n] of [
        [set.body, counts[kind]],
        [set.glow, counts[kind]],
        [set.wreck, wreckCounts[kind]],
        [set.wreckGlow, wreckCounts[kind]],
      ] as const) {
        mesh.count = Math.min(n, PROP_CAP)
        // Empty batches skip their draws in both passes.
        mesh.visible = mesh.count > 0
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      }
    }
    relic.count = relics
    relic.visible = relics > 0
    relic.instanceMatrix.needsUpdate = true
    glowMat.barrel.color.setScalar(0.65 + 0.35 * Math.max(0, Math.sin(time * 6)))
    glowMat.crate.color.setScalar(0.85 + 0.15 * Math.sin(time * 2.2))
    const flicker = hash(Math.floor(time * 14)) > 0.93 ? 0.55 : 1
    glowMat.vault.color.setScalar((0.7 + 0.3 * Math.sin(time * 1.7)) * flicker)
  }

  const updateIncident = (inc: Incident | undefined, time: number) => {
    decals.uTime.value = time
    decals.begin()
    for (const [kind, s] of sites) s.group.visible = !!inc && inc.kind === kind
    if (!inc) {
      siteState = undefined
      decals.end()
      return
    }
    const key = `${inc.kind}:${inc.x}:${inc.z}`
    if (key !== siteKey) {
      siteKey = key
      siteState = undefined
    }
    const s = siteFor(inc.kind)
    s.group.position.set(inc.x, 0, inc.z)
    if (inc.state !== siteState) {
      const finished = inc.state === 'won' || inc.state === 'lost'
      if (siteState !== undefined && finished) {
        const col =
          inc.state === 'won'
            ? new T.Color(INCIDENT_COLORS[inc.kind]).multiplyScalar(2)
            : new T.Color(2, 0.25, 0.2)
        for (let i = 0; i < 36; i++) {
          const a = (i / 36) * TAU
          sparks.spawn(
            inc.x,
            3,
            inc.z,
            Math.cos(a) * 5,
            5 + hash(i) * 6,
            Math.sin(a) * 5,
            0.04,
            0.22,
            0.04,
            0.9 + hash(i * 3) * 0.6,
            col,
            time * 7 + i,
          )
        }
        flashes.spawn(inc.x, 3, inc.z, 0, 0, 0, 3, 3, 3, 0.5, col, time)
        siteChangedAt = time
      } else siteChangedAt = finished ? time - 10 : time
      siteState = inc.state
    }
    const color = new T.Color(INCIDENT_COLORS[inc.kind])
    const since = time - siteChangedAt
    const done = inc.state === 'won' || inc.state === 'lost'
    const active = inc.state === 'active'
    // after resolution the site powers down over ~1.2s (a lost site flickers red first)
    let power = done ? clamp01(1 - since / 1.2) : active ? 1 : 0.55 + 0.2 * Math.sin(time * 2.4)
    if (inc.state === 'lost' && power > 0) {
      color.lerp(new T.Color(1, 0.15, 0.1), clamp01(since * 3))
      power *= hash(Math.floor(time * 20)) > 0.35 ? 1 : 0.2
    }
    // vertex colours already carry the hue; the material only dims and tints toward red on loss
    s.glow.color.setScalar(0.12 + power * 0.88)
    if (inc.state === 'lost') s.glow.color.lerp(LOST, clamp01(since * 3) * power)
    const bob = Math.sin(time * 2.2) * 0.15
    const top = inc.kind === 'relay' ? 3.4 : inc.kind === 'storm' ? 3.2 : 2.3
    s.beacon.visible = power > 0.01
    s.beacon.position.set(0, top + bob, 0)
    s.beacon.rotation.set(0.3, time * (active ? 3.2 : 1.1), 0)
    s.beacon.scale.setScalar((0.6 + 0.4 * power) * (active ? 1 + 0.12 * Math.sin(time * 9) : 1))
    ;(s.beacon.material as T.MeshBasicMaterial).color.copy(color).multiplyScalar(2 * power + 0.05)
    s.beam.visible = power > 0.01
    s.beamMat.opacity = (active ? 0.32 + 0.1 * Math.sin(time * 7) : 0.14) * power
    s.beam.scale.set(1 + 0.1 * Math.sin(time * 5), 1, 1 + 0.1 * Math.sin(time * 5))
    if (power > 0.01) {
      decals.push(
        inc.x,
        inc.z,
        INCIDENT_RADIUS,
        done ? 1 : clamp01(inc.progress),
        0,
        color,
        0.35 + 0.75 * power,
        inc.x,
      )
      decals.push(inc.x, inc.z, 1.7, 0, 1, color, 0.5 * power, inc.z)
      if (inc.kind === 'storm' && active)
        decals.push(inc.x, inc.z, INCIDENT_RADIUS - 0.4, clamp01(inc.progress), 4, color, 0.4, 0)
      if (active && frame % 3 === 0) {
        // data motes streaming up the beam
        const a = time * 5
        sparks.spawn(
          inc.x + Math.cos(a) * 1.1,
          0.4,
          inc.z + Math.sin(a) * 1.1,
          -Math.cos(a) * 0.8,
          5,
          -Math.sin(a) * 0.8,
          0.05,
          0.12,
          0.05,
          0.6,
          color.clone().multiplyScalar(1.6),
          time,
        )
      }
    }
    decals.end()
  }

  return {
    update(exp, time, visible) {
      const dt = last < 0 ? 0 : Math.min(0.05, Math.max(0, time - last))
      last = time
      updateProps(exp?.props ?? [], time, visible)
      updateIncident(exp?.incident, time)
      shards.chunk.step(dt)
      shards.plank.step(dt)
      smoke.step(dt)
      sparks.step(dt)
      flashes.step(dt)
      lightLevel *= Math.exp(-dt * 7)
      if (light) light.intensity = lightLevel * 60
    },
    dispose() {
      scene.remove(root)
      for (const mesh of [
        shards.chunk.mesh,
        shards.plank.mesh,
        smoke.mesh,
        sparks.mesh,
        flashes.mesh,
        relic,
        decals.mesh,
        ...KINDS.flatMap((k) => Object.values(parts[k])),
      ])
        mesh.dispose()
      decals.mesh.geometry.dispose()
      ;(decals.mesh.material as T.Material).dispose()
      for (const x of geos) x.dispose()
      for (const x of mats) x.dispose()
      light?.dispose()
      tracks.clear()
      sites.clear()
    },
  }
}
