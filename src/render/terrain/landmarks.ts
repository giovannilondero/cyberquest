import * as T from 'three'
import type { Biome } from '../../game.ts'
import { TILE, type Mission } from '../../mission.ts'
import { type Ctx, jitter, mulberry32 } from '../arena/common.ts'
import { Bake, pebble } from '../arena/ground.ts'
import type { Field } from './field.ts'
import { BONE, GLOW, HOT, KELP, LEAF, METAL, ROCK, TIPS } from './props.ts'
import type { Theme } from './theme.ts'
import { finish, type Job } from '../slice.ts'

/*
 * Environmental storytelling: a handful of large hero landmarks per map (turbines, harbour cranes,
 * fallen observation dishes, fossil skeletons, ruined shrines, ancient drills, sunken ring gates,
 * radio masts) set on solid ground beside the main routes, plus small animated fauna.
 *
 * Every landmark is fitted to its site: its footprint stays inside solid ground with a margin from
 * walkable tiles, and its height is clamped to the same north-clearance budget the props use, so it
 * never hides floor from the chase camera. Static parts are baked into one mesh per landmark with
 * the shared prop material; animated parts (rotors, fauna) are a bounded number of extra meshes.
 */

export type LandmarkKind = 'turbine' | 'crane' | 'dish' | 'fossil' | 'shrine' | 'drill' | 'ring' | 'mast'

interface Spec {
  /** horizontal footprint radius at scale 1 (m) */
  readonly R: number
  /** height at scale 1 (m) */
  readonly H: number
  /** smallest acceptable scale */
  readonly min: number
}

const SPECS: Record<LandmarkKind, Spec> = {
  turbine: { R: 5.8, H: 15.6, min: 0.45 },
  crane: { R: 6.4, H: 11.5, min: 0.5 },
  dish: { R: 5.2, H: 6.2, min: 0.55 },
  fossil: { R: 8, H: 4.2, min: 0.5 },
  shrine: { R: 5.8, H: 6.4, min: 0.55 },
  drill: { R: 5, H: 8.6, min: 0.5 },
  ring: { R: 5, H: 8, min: 0.5 },
  mast: { R: 3.6, H: 16, min: 0.45 },
}

/** Per-biome landmark pools; the stage rotates which ones lead, the mission id breaks ties. */
const POOLS: Record<Biome, readonly LandmarkKind[]> = {
  rain: ['turbine', 'crane', 'mast', 'dish'],
  lava: ['fossil', 'drill', 'shrine', 'crane'],
  forest: ['shrine', 'dish', 'fossil', 'ring'],
  abyss: ['ring', 'fossil', 'drill', 'dish'],
}

export interface Site {
  readonly kind: LandmarkKind
  readonly x: number
  readonly z: number
  /** ground height the landmark stands on */
  readonly y: number
  /** local +z faces the nearest route */
  readonly yaw: number
  readonly scale: number
  /** world footprint radius (m) */
  readonly radius: number
  /** height budget above `y` (m) */
  readonly room: number
}

/** Landmarks weather in three stages, one every ten missions. */
export const weatheringStage = (mission: Pick<Mission, 'id'>): number =>
  Math.max(0, Math.min(2, Math.floor((mission.id - 1) / 10)))

/** Gap (m) kept between a landmark footprint and the nearest walkable ground. */
export const MARGIN = 1.2

/** Deterministically choose landmark sites for a mission. Pure: no scene access. */
export function planLandmarks(
  mission: Mission,
  field: Field,
  th: Theme,
  h: (x: number, z: number) => number,
  high = true,
): Site[] {
  return finish(planJob(mission, field, th, h, high))
}

/** `planLandmarks` as a resumable job (see slice.ts). */
export function* planJob(
  mission: Mission,
  field: Field,
  th: Theme,
  h: (x: number, z: number) => number,
  high = true,
): Job<Site[]> {
  const r = mulberry32(mission.id * 104729 + 7)
  const stage = weatheringStage(mission)
  const pool = POOLS[th.biome]
  let walk = 0
  for (let row = 0; row < field.rows; row++)
    for (let c = 0; c < field.cols; c++) if (!field.solidCell(c, row)) walk++
  const want = Math.max(2, Math.min(high ? 5 : 4, Math.round(walk / 40)))
  const order: LandmarkKind[] = []
  // the stage decides which landmark leads; later slots rotate so a map rarely repeats one
  const twist = mission.id % 2
  for (let i = 0; i < want; i++)
    order.push(pool[(stage + (i === 0 ? 0 : i + twist * (pool.length - 2))) % pool.length]!)

  const cap = (x: number, z: number): number => th.lip + 0.6 + field.northAt(x, z) * 1.6
  interface Cand {
    x: number
    z: number
    s: number
  }
  const cands: Cand[] = []
  const step = 2.5
  for (let z = field.z0 + 4; z < field.z1 - 4; z += step) {
    yield
    for (let x = field.x0 + 4; x < field.x1 - 4; x += step) {
      const px = x + (r() - 0.5) * step
      const pz = z + (r() - 0.5) * step
      const s = field.sdAt(px, pz)
      if (s > 2.2 && s < 13) cands.push({ x: px, z: pz, s })
    }
  }

  const sites: Site[] = []
  const fit = (kind: LandmarkKind, c: Cand): Site | undefined => {
    const sp = SPECS[kind]
    let scale = Math.min(1.15, (c.s - MARGIN) / sp.R)
    if (scale < sp.min) return undefined
    // the footprint must stay clear of walkable ground everywhere, not just at the centre
    const rad = sp.R * scale
    let base = h(c.x, c.z)
    let top = cap(c.x, c.z)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      for (const k of [0.55, 1]) {
        const x = c.x + Math.cos(a) * rad * k
        const z = c.z + Math.sin(a) * rad * k
        if (field.sdAt(x, z) < MARGIN) return undefined
        base = Math.min(base, h(x, z))
        top = Math.min(top, cap(x, z))
      }
    }
    if (base < (th.biome === 'abyss' ? -1.2 : -0.35)) return undefined
    const room = top - base
    scale = Math.min(scale, room / sp.H)
    if (scale < sp.min) return undefined
    for (const o of sites)
      if (Math.hypot(o.x - c.x, o.z - c.z) < o.radius + sp.R * scale + 14) return undefined
    const gx = field.sdAt(c.x + 1, c.z) - field.sdAt(c.x - 1, c.z)
    const gz = field.sdAt(c.x, c.z + 1) - field.sdAt(c.x, c.z - 1)
    const yaw = Math.atan2(-gx, -gz)
    return { kind, x: c.x, z: c.z, y: base - 0.05, yaw, scale, radius: sp.R * scale, room }
  }
  const tried = new Set<LandmarkKind>()
  for (let i = 0; i < order.length; i++) {
    const kinds = [order[i]!, ...pool.filter((k) => k !== order[i])]
    let best: Site | undefined
    let bestScore = -Infinity
    for (const kind of kinds) {
      if (best && tried.has(kind)) break
      for (const c of cands) {
        yield
        const s = fit(kind, c)
        if (!s) continue
        // prefer large, near the route (shallow), with a little seeded variety
        const depth = c.s - s.radius - MARGIN
        const inside = c.x > 0 && c.z > 0 && c.x < (field.cols - 1) * TILE && c.z < (field.rows - 1) * TILE
        const score = s.scale * 2 - 0.35 * depth + (inside ? 1.6 : 0) + r() * 0.6
        if (score > bestScore) {
          bestScore = score
          best = s
        }
      }
      if (best) break
    }
    if (best) {
      sites.push(best)
      tried.add(best.kind)
    }
  }
  return sites
}

/** True where (x, z) lies inside a landmark footprint (plus a small skirt). */
export function landmarkClear(sites: readonly Site[]): (x: number, z: number) => boolean {
  return (x, z) => {
    for (const s of sites) {
      const d = s.radius + 0.6
      const dx = x - s.x
      const dz = z - s.z
      if (dx * dx + dz * dz < d * d) return true
    }
    return false
  }
}

const UP = new T.Vector3(0, 1, 0)

interface PartOpts {
  rx?: number
  ry?: number
  rz?: number
  q?: T.Quaternion
  s?: number | T.Vector3
  c: T.Color
  kind: number
  seed?: number
}

/** A site-local builder: local +z faces the route, y up, origin on the ground at the site centre. */
class Frame {
  private readonly qYaw: T.Quaternion
  private readonly qTmp = new T.Quaternion()
  private readonly e = new T.Euler()
  private readonly v = new T.Vector3()
  readonly b: Bake
  readonly site: Site
  constructor(b: Bake, site: Site) {
    this.b = b
    this.site = site
    this.qYaw = new T.Quaternion().setFromAxisAngle(UP, site.yaw)
  }

  world(l: T.Vector3, out = new T.Vector3()): T.Vector3 {
    const S = this.site.scale
    return out
      .copy(l)
      .multiplyScalar(S)
      .applyQuaternion(this.qYaw)
      .add(this.v.set(this.site.x, this.site.y, this.site.z))
  }

  put(g: T.BufferGeometry, lx: number, ly: number, lz: number, o: PartOpts): void {
    const S = this.site.scale
    const p = this.world(new T.Vector3(lx, ly, lz))
    const ql = o.q ?? this.qTmp.setFromEuler(this.e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ'))
    const qw = this.qYaw.clone().multiply(ql)
    this.e.setFromQuaternion(qw, 'YXZ')
    const s =
      o.s === undefined
        ? new T.Vector3(S, S, S)
        : typeof o.s === 'number'
          ? new T.Vector3(o.s * S, o.s * S, o.s * S)
          : o.s.clone().multiplyScalar(S)
    this.b.add(g, p.x, p.y, p.z, {
      rx: this.e.x,
      ry: this.e.y,
      rz: this.e.z,
      s,
      c: o.c,
      kind: o.kind,
      seed: o.seed ?? 0,
    })
  }

  /** A strut (unit template along +y from 0..1) from local a to b with the given thickness. */
  seg(
    g: T.BufferGeometry,
    a: T.Vector3,
    b: T.Vector3,
    thick: number,
    c: T.Color,
    kind: number,
    seed = 0,
  ): void {
    const d = b.clone().sub(a)
    const len = d.length()
    if (len < 1e-4) return
    const q = new T.Quaternion().setFromUnitVectors(UP, d.divideScalar(len))
    this.put(g, a.x, a.y, a.z, { q, s: new T.Vector3(thick, len, thick), c, kind, seed })
  }
}

interface Kit {
  box: T.BufferGeometry
  cyl: T.BufferGeometry
  taper: T.BufferGeometry
  hex: T.BufferGeometry
  cone: T.BufferGeometry
  sphere: T.BufferGeometry
  rib: T.BufferGeometry
  ribBroken: T.BufferGeometry
  dish: T.BufferGeometry
  torus: T.BufferGeometry
  shard: T.BufferGeometry
  blob: T.BufferGeometry
  rocks: T.BufferGeometry[]
  skull: T.BufferGeometry
}

/** Inside and outside of an open shell so it reads from every angle with a front-face material. */
function twoSided(g: T.BufferGeometry): T.BufferGeometry {
  const a = g.index ? g.toNonIndexed() : g
  a.computeVertexNormals()
  const pos = a.attributes['position'] as T.BufferAttribute
  const nor = a.attributes['normal'] as T.BufferAttribute
  const n = pos.count
  const P = new Float32Array(n * 6)
  const N = new Float32Array(n * 6)
  P.set(pos.array as Float32Array)
  N.set(nor.array as Float32Array)
  for (let i = 0; i < n; i += 3)
    for (let k = 0; k < 3; k++) {
      const src = i + (k === 0 ? 0 : 3 - k)
      for (let c = 0; c < 3; c++) {
        P[(n + i + k) * 3 + c] = pos.array[src * 3 + c]!
        N[(n + i + k) * 3 + c] = -nor.array[src * 3 + c]!
      }
    }
  const out = new T.BufferGeometry()
  out.setAttribute('position', new T.BufferAttribute(P, 3))
  out.setAttribute('normal', new T.BufferAttribute(N, 3))
  if (a !== g) a.dispose()
  g.dispose()
  return out
}

function kit(): Kit {
  const skull = jitter(new T.IcosahedronGeometry(1, 2), 0.12, 1.6, 11)
  return {
    box: new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
    cyl: new T.CylinderGeometry(0.5, 0.5, 1, 10, 1).translate(0, 0.5, 0),
    taper: new T.CylinderGeometry(0.3, 0.5, 1, 14, 1).translate(0, 0.5, 0),
    hex: new T.CylinderGeometry(0.5, 0.56, 1, 6, 1).translate(0, 0.5, 0),
    cone: new T.ConeGeometry(0.5, 1, 10, 1).translate(0, 0.5, 0),
    sphere: new T.SphereGeometry(0.5, 14, 8),
    rib: new T.TorusGeometry(1, 0.09, 5, 16, Math.PI),
    ribBroken: new T.TorusGeometry(1, 0.09, 5, 9, Math.PI * 0.55),
    // concave bowl, vertex at the origin, opening upward (radius 7 sphere cap)
    dish: twoSided(new T.SphereGeometry(7, 28, 7, 0, Math.PI * 2, Math.PI - 0.6, 0.6).translate(0, 7, 0)),
    torus: new T.TorusGeometry(1, 0.12, 8, 32),
    shard: jitter(new T.OctahedronGeometry(0.5, 0), 0.15, 1.3, 9).translate(0, 0.35, 0),
    blob: jitter(new T.IcosahedronGeometry(1, 1), 0.35, 1.1, 4),
    rocks: [0, 1, 2].map((i) => pebble(i * 5.1 + 3, 1)),
    skull: skull.scale(1, 0.62, 0.72),
  }
}

/** Palette per biome: structural metal, stone, bone, overgrowth. */
function palette(biome: Biome): {
  metal: number
  paint: number
  stone: number
  bone: number
  grow: number
  growKind: number
} {
  switch (biome) {
    case 'lava':
      return {
        metal: 0x5a4a42,
        paint: 0x7a3a22,
        stone: 0x2c2628,
        bone: 0xb8a88a,
        grow: 0x2b2523,
        growKind: HOT,
      }
    case 'forest':
      return {
        metal: 0x7d8278,
        paint: 0xa88a3a,
        stone: 0x8a8a7a,
        bone: 0xd2c8ac,
        grow: 0x3d6a22,
        growKind: LEAF,
      }
    case 'abyss':
      return {
        metal: 0x4f6668,
        paint: 0x6a8a7a,
        stone: 0x5d6e6e,
        bone: 0xc8c4b0,
        grow: 0xd8577a,
        growKind: TIPS,
      }
    default:
      return {
        metal: 0x9aa0a8,
        paint: 0xd0a62a,
        stone: 0x6b7079,
        bone: 0xc8c0aa,
        grow: 0x3a3c40,
        growKind: ROCK,
      }
  }
}

type Animator = (time: number) => void

/** Bake and add every landmark plus its animated parts. Uses the shared prop material. */
export function buildLandmarks(
  ctx: Ctx,
  sites: readonly Site[],
  th: Theme,
  h: (x: number, z: number) => number,
  mat: T.Material,
  stage: number,
): void {
  finish(landmarksJob(ctx, sites, th, h, mat, stage))
}

/** `buildLandmarks` as a resumable job (see slice.ts): it pauses between sites. */
export function* landmarksJob(
  ctx: Ctx,
  sites: readonly Site[],
  th: Theme,
  h: (x: number, z: number) => number,
  mat: T.Material,
  stage: number,
): Job {
  if (!sites.length) return
  const r = mulberry32(Math.round(sites[0]!.x * 131 + sites[0]!.z * 17) + stage * 999)
  const K = kit()
  const pal = palette(th.biome)
  const col = (hex: number, v = 0.18): T.Color => new T.Color(hex).multiplyScalar(1 - v / 2 + r() * v)
  const anim: Animator[] = []
  const V = (x: number, y: number, z: number): T.Vector3 => new T.Vector3(x, y, z)

  /** Overgrowth / debris clustered at a landmark's feet, biome-flavoured. */
  const skirt = (f: Frame, n: number, spread: number): void => {
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2
      const d = (0.35 + r() * 0.6) * spread
      const lx = Math.cos(a) * d
      const lz = Math.sin(a) * d
      const roll = r()
      if (roll < 0.45)
        f.put(K.rocks[Math.floor(r() * 3)]!, lx, 0, lz, {
          s: V(0.5 + r() * 0.6, 0.3 + r() * 0.35, 0.5 + r() * 0.5),
          ry: r() * 6.28,
          c: col(pal.stone),
          kind: th.biome === 'lava' && r() < 0.5 ? HOT : ROCK,
          seed: r(),
        })
      else if (th.biome === 'forest')
        f.put(K.blob, lx, 0.15, lz, {
          s: V(0.7, 0.45, 0.7),
          ry: r() * 6,
          c: col(pal.grow, 0.35),
          kind: LEAF,
          seed: r(),
        })
      else if (th.biome === 'abyss')
        for (let k = 0; k < 4; k++)
          f.put(K.cyl, lx + (r() - 0.5) * 0.6, 0, lz + (r() - 0.5) * 0.6, {
            s: V(0.08, 0.4 + r() * 0.9, 0.08),
            rx: (r() - 0.5) * 0.6,
            rz: (r() - 0.5) * 0.6,
            c: new T.Color(pal.grow).lerp(th.accent, r() * 0.4).multiplyScalar(0.7),
            kind: TIPS,
            seed: r(),
          })
      else
        f.put(K.box, lx, 0, lz, {
          s: V(0.4 + r() * 0.7, 0.08 + r() * 0.2, 0.3 + r() * 0.6),
          ry: r() * 6,
          rz: (r() - 0.5) * 0.3,
          c: col(pal.metal),
          kind: METAL,
          seed: r(),
        })
    }
  }

  /** Lattice column from local a to b: chords plus zig-zag bracing. */
  const truss = (f: Frame, a: T.Vector3, b: T.Vector3, w: number, c: T.Color, bays: number): void => {
    const d = b.clone().sub(a)
    const side = Math.abs(d.y) > Math.abs(d.x) + Math.abs(d.z) ? V(1, 0, 0) : V(0, 1, 0)
    const u = d
      .clone()
      .cross(side)
      .normalize()
      .multiplyScalar(w / 2)
    const v = d
      .clone()
      .cross(u)
      .normalize()
      .multiplyScalar(w / 2)
    const corners = [u.clone().add(v), u.clone().sub(v), u.clone().negate().sub(v), u.clone().negate().add(v)]
    for (const o of corners) f.seg(K.box, a.clone().add(o), b.clone().add(o), 0.14, c, METAL)
    for (let i = 0; i < bays; i++) {
      const p0 = a.clone().addScaledVector(d, i / bays)
      const p1 = a.clone().addScaledVector(d, (i + 1) / bays)
      for (let k = 0; k < 4; k++) {
        const o0 = corners[k]!
        const o1 = corners[(k + 1) % 4]!
        f.seg(K.box, p0.clone().add(i % 2 ? o0 : o1), p1.clone().add(i % 2 ? o1 : o0), 0.07, c, METAL)
      }
    }
  }

  const rotorAt = (f: Frame, hub: T.Vector3, len: number, broken: boolean): void => {
    const rb = new Bake()
    const metal = col(0xd9dcdf, 0.08)
    rb.add(K.sphere, 0, 0, 0.3, { s: V(0.9, 0.9, 1.3), c: metal, kind: METAL, seed: r() })
    for (let i = 0; i < 3; i++) {
      const L = broken && i === 1 ? len * 0.4 : len
      rb.add(K.taper, 0, 0, 0.35, {
        s: V(0.55, L, 0.14),
        rz: (i * Math.PI * 2) / 3,
        ry: 0.25,
        c: metal,
        kind: METAL,
        seed: r(),
      })
      rb.add(K.box, 0, 0, 0.35, {
        s: V(0.5, 0.35, 0.15),
        rz: (i * Math.PI * 2) / 3,
        c: new T.Color(0.9, 0.2, 0.1),
        kind: METAL,
      })
    }
    const g = new T.Group()
    const wp = f.world(hub)
    g.position.copy(wp)
    g.rotation.y = f.site.yaw
    g.scale.setScalar(f.site.scale)
    const m = new T.Mesh(rb.build(), mat)
    m.castShadow = ctx.high
    m.receiveShadow = true
    m.name = 'terrain:landmark-rotor'
    g.add(m)
    ctx.root.add(g)
    const speed = broken ? 0.18 : 0.55 + r() * 0.3
    const phase = r() * 6.28
    anim.push((t) => {
      m.rotation.z = broken ? Math.sin(t * speed) * 0.35 + phase : t * speed + phase
    })
  }

  const builders: Record<LandmarkKind, (f: Frame) => void> = {
    turbine(f) {
      const broken = stage === 2 || th.biome !== 'rain'
      const white = col(0xd5d8dc, 0.08)
      f.put(K.hex, 0, -0.4, 0, { s: V(3, 1.1, 3), c: col(pal.stone), kind: ROCK, seed: r() })
      if (!broken) {
        f.put(K.taper, 0, 0.5, 0, { s: V(0.85, 10.6, 0.85), c: white, kind: METAL, seed: r() })
        f.put(K.box, 0, 0.5, 0, { s: V(1, 0.5, 1), c: col(pal.paint), kind: METAL, seed: r() })
        f.put(K.box, 0, 10.9, -0.6, { s: V(1.1, 1.1, 2.8), c: white, kind: METAL, seed: r() })
        f.put(K.box, 0, 12.05, -1.4, { s: 0.2, c: new T.Color(1, 0.15, 0.08), kind: GLOW, seed: r() })
        rotorAt(f, V(0, 11.45, 0.85), 4, stage === 1)
      } else {
        // snapped tower; the top section lies along the route with its nacelle and a bent blade
        f.put(K.taper, 0, 0.5, 0, { s: V(0.85, 5.2, 0.85), c: white, kind: METAL, seed: r() })
        f.put(K.shard, 0, 5.4, 0, { s: V(0.9, 1.1, 0.9), c: col(pal.metal), kind: METAL, seed: r() })
        f.put(K.taper, -0.6, 0.35, 0.4, {
          s: V(0.7, 3.6, 0.7),
          rz: Math.PI / 2 - 0.08,
          c: white,
          kind: METAL,
          seed: r(),
        })
        f.put(K.box, -4.3, 0, 0.4, {
          s: V(2.6, 1.1, 1.1),
          ry: 0.2,
          rz: 0.12,
          c: white,
          kind: METAL,
          seed: r(),
        })
        f.put(K.taper, -4.4, 0.4, 0.4, {
          s: V(0.5, 3.4, 0.13),
          rz: -0.5,
          rx: 0.4,
          c: white,
          kind: METAL,
          seed: r(),
        })
        f.put(K.taper, -4.8, 0.2, -0.3, {
          s: V(0.5, 3, 0.13),
          rz: 2.1,
          rx: -0.2,
          c: white,
          kind: METAL,
          seed: r(),
        })
      }
      skirt(f, 6, 3.4)
    },
    crane(f) {
      const paint = th.biome === 'rain' ? col(pal.paint, 0.1) : col(pal.metal, 0.2)
      const legs = [V(-2.2, 0, -1.3), V(2.2, 0, -1.3), V(-2.2, 0, 1.3), V(2.2, 0, 1.3)]
      const H = 8.2
      for (const p of legs) {
        f.put(K.box, p.x, -0.2, p.z, { s: V(0.9, 0.5, 0.9), c: col(pal.stone), kind: ROCK, seed: r() })
        truss(f, p.clone().setY(0.3), V(p.x * 0.75, H, p.z * 0.75), 0.6, paint, 6)
      }
      for (const z of [-1, 1]) f.seg(K.box, V(-1.9, H, z), V(1.9, H, z), 0.5, paint, METAL, r())
      f.put(K.box, 0, H + 0.2, 0, { s: V(4.6, 0.5, 2.6), c: paint, kind: METAL, seed: r() })
      f.put(K.box, 0.7, H + 0.7, 0.6, { s: V(1.6, 1.3, 1.3), c: col(0x3a4048), kind: METAL, seed: r() })
      f.put(K.box, 0.7, H + 1.05, 1.27, {
        s: V(1.3, 0.55, 0.04),
        c: new T.Color(0.4, 0.4, 0.4),
        kind: GLOW,
        seed: r(),
      })
      // boom along the route's tangent, counterweight behind
      const tip = V(-5.1, H + 2.1, 0)
      truss(f, V(-0.8, H + 0.5, 0), tip, 0.7, paint, 7)
      f.put(K.box, 2.6, H + 0.4, 0, { s: V(1.4, 1.2, 1.6), c: col(pal.stone), kind: ROCK, seed: r() })
      f.seg(K.cyl, V(0.4, H + 3.1, 0), tip, 0.06, col(0x22252a), METAL)
      f.seg(K.box, V(0.4, H + 0.5, 0), V(0.4, H + 3.1, 0), 0.25, paint, METAL)
      const hookY = Math.max(1.2, H - 3.5 - r() * 2.5)
      f.seg(K.cyl, V(tip.x, hookY + 0.6, 0), V(tip.x, tip.y, 0), 0.05, col(0x22252a), METAL)
      f.put(K.box, tip.x, hookY, 0, { s: V(0.6, 0.6, 0.4), c: col(0xd9541c), kind: METAL, seed: r() })
      f.put(K.box, -0.4, H + 2.4, 0, { s: 0.18, c: new T.Color(1, 0.2, 0.08), kind: GLOW, seed: r() })
      // dangling container left mid-lift on later acts
      if (stage > 0)
        f.put(K.box, tip.x, Math.max(0, hookY - 2.6), 0, {
          s: V(1.4, 1.2, 3),
          ry: 0.5,
          rz: 0.12,
          c: col([0x2f6fd6, 0xd9541c, 0x3b8f3e][Math.floor(r() * 3)]!),
          kind: METAL,
          seed: r(),
        })
      skirt(f, 7, 4.5)
    },
    dish(f) {
      // fallen observation dish: bowl tipped against its broken pedestal, feed arm snapped
      f.put(K.hex, 0.8, -0.3, -1.2, { s: V(2.2, 2.4, 2.2), c: col(pal.stone), kind: ROCK, seed: r() })
      f.put(K.box, 0.8, 1.9, -1.2, {
        s: V(1.6, 0.9, 1.3),
        rz: 0.3,
        c: col(pal.metal),
        kind: METAL,
        seed: r(),
      })
      const tilt = new T.Quaternion().setFromEuler(new T.Euler(0.95, 0.35, 0.2, 'YXZ'))
      const at = (p: T.Vector3): T.Vector3 =>
        p
          .clone()
          .applyQuaternion(tilt)
          .add(V(-0.4, 0.4, 0.6))
      const o = at(V(0, 0, 0))
      f.put(K.dish, o.x, o.y, o.z, { q: tilt, c: col(0xd8dad6, 0.06), kind: METAL, seed: r() })
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4
        const rim = V(Math.cos(a) * 3.6, 1.05, Math.sin(a) * 3.6)
        const focus = V(0, i === 0 ? 2.1 : 3.4, 0)
        f.seg(K.cyl, at(rim), at(i === 0 ? rim.clone().lerp(focus, 0.55) : focus), 0.12, col(0x3a3f46), METAL)
      }
      const fc = at(V(0, 3.4, 0))
      f.put(K.box, fc.x, fc.y - 0.3, fc.z, {
        q: tilt,
        s: V(0.6, 0.6, 0.6),
        c: col(0x2a2e33),
        kind: METAL,
        seed: r(),
      })
      f.put(K.box, fc.x, fc.y + 0.25, fc.z, { s: 0.16, c: new T.Color(0.5, 0.5, 0.5), kind: GLOW, seed: r() })
      // torn panels
      for (let i = 0; i < 5; i++)
        f.put(K.box, (r() - 0.5) * 7, 0, (r() - 0.5) * 6, {
          s: V(0.8 + r(), 0.05, 0.6 + r() * 0.8),
          ry: r() * 6,
          rx: (r() - 0.5) * 0.5,
          c: col(0xc8cac6),
          kind: METAL,
          seed: r(),
        })
      if (th.biome === 'forest')
        for (let i = 0; i < 6; i++) {
          const p = at(V(Math.cos(i) * 3.4, 0.9, Math.sin(i) * 3.4))
          f.put(K.blob, p.x, p.y, p.z, {
            s: V(0.6, 0.35, 0.6),
            ry: r() * 6,
            c: col(pal.grow, 0.35),
            kind: LEAF,
            seed: r(),
          })
        }
      skirt(f, 6, 4.4)
    },
    fossil(f) {
      // colossal skeleton half-sunk in the ground: spine along x, ribs arching over it, skull toward +x
      const bone = col(pal.bone, 0.1)
      const n = 13
      const spine = (t: number): T.Vector3 =>
        V(-5.8 + t * 10.6, 0.9 * Math.sin(t * Math.PI) - 0.25, Math.sin(t * 4.2) * 0.7)
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1)
        const p = spine(t)
        const s = 0.35 + 0.35 * Math.sin(t * Math.PI * 0.9 + 0.2)
        f.put(K.hex, p.x, p.y - s * 0.4, p.z, {
          s: V(s * 1.4, s * 1.2, s * 1.4),
          rz: Math.PI / 2,
          ry: r() * 0.3,
          c: bone,
          kind: BONE,
          seed: r(),
        })
        f.put(K.cone, p.x, p.y + s * 0.3, p.z, {
          s: V(s * 0.5, s * 1.4, s * 0.3),
          rz: -0.3,
          c: bone,
          kind: BONE,
          seed: r(),
        })
        if (t > 0.25 && t < 0.85) {
          const R = 2.6 * Math.sin(((t - 0.2) / 0.7) * Math.PI) + 0.6
          const brk = r() < 0.3
          f.put(brk ? K.ribBroken : K.rib, p.x, p.y - 0.5, p.z, {
            s: V(R, R * 0.95, 1.3),
            ry: Math.PI / 2 + (r() - 0.5) * 0.25,
            rx: (r() - 0.5) * 0.18,
            rz: brk ? r() * 0.6 : 0,
            c: bone,
            kind: BONE,
            seed: r(),
          })
        }
      }
      const head = spine(1).add(V(1.4, 0.3, 0))
      f.put(K.skull, head.x, head.y, head.z, {
        s: V(1.5, 1.35, 1.2),
        ry: 0.15,
        rz: -0.25,
        c: bone,
        kind: BONE,
        seed: r(),
      })
      f.put(K.box, head.x + 0.6, head.y - 0.85, head.z, {
        s: V(2.2, 0.3, 1.1),
        ry: 0.1,
        rz: -0.35,
        c: bone,
        kind: BONE,
        seed: r(),
      })
      for (const side of [-1, 1])
        f.put(K.cone, head.x - 0.4, head.y + 0.5, head.z + side * 0.6, {
          s: V(0.3, 1.8, 0.3),
          rz: 0.9,
          rx: side * 0.5,
          c: bone,
          kind: BONE,
          seed: r(),
        })
      // limb bones scattered and a sunken pelvis
      for (let i = 0; i < 3; i++)
        f.put(K.cyl, (r() - 0.5) * 8, 0.1, (r() < 0.5 ? -1 : 1) * (2.4 + r() * 1.4), {
          s: V(0.32, 2 + r() * 1.5, 0.32),
          rz: Math.PI / 2,
          ry: r() * 6,
          c: bone,
          kind: BONE,
          seed: r(),
        })
      skirt(f, 9, 6)
      if (th.biome === 'abyss')
        for (let i = 0; i < 6; i++)
          f.put(K.cyl, -4 + r() * 8, 0, (r() - 0.5) * 3, {
            s: V(1.4, 2 + r() * 2.2, 1.4),
            c: col(r() < 0.5 ? 0x6f9a2e : 0x9a7a2a, 0.3),
            kind: KELP,
            seed: r(),
          })
    },
    shrine(f) {
      const stone = col(pal.stone, 0.12)
      for (let i = 0; i < 3; i++)
        f.put(K.box, 0, -0.5 + i * 0.4, 0, {
          s: V(7 - i * 1.5, 0.5, 7 - i * 1.5),
          ry: 0.02 * i,
          c: stone,
          kind: ROCK,
          seed: r(),
        })
      const top = 0.7
      const ring = 2.5
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6
        const x = Math.cos(a) * ring
        const z = Math.sin(a) * ring
        const front = i === 0 || i === 1
        const ph = front ? 4.6 : i === 4 ? 0 : 1.2 + r() * 2.6
        if (ph === 0) {
          // toppled pillar drums lying downhill of their base
          for (let k = 0; k < 3; k++)
            f.put(K.hex, x - 1 - k * 1.15, 0.45, z - 1.5 - k * 0.25, {
              s: V(0.85, 1.05, 0.85),
              rz: Math.PI / 2,
              ry: 0.3 + k * 0.1,
              c: stone,
              kind: ROCK,
              seed: r(),
            })
          f.put(K.hex, x, top, z, { s: V(0.9, 0.35, 0.9), c: stone, kind: ROCK, seed: r() })
          continue
        }
        f.put(K.hex, x, top, z, { s: V(0.85, ph, 0.85), ry: r(), c: stone, kind: ROCK, seed: r() })
        if (!front)
          f.put(K.shard, x, top + ph - 0.25, z, {
            s: V(0.8, 0.6, 0.8),
            ry: r() * 6,
            c: stone,
            kind: ROCK,
            seed: r(),
          })
        if (th.biome === 'forest')
          f.put(K.blob, x, top + ph * (front ? 0.3 : 0.9), z, {
            s: V(0.6, 0.35, 0.6),
            c: col(pal.grow, 0.3),
            kind: LEAF,
            seed: r(),
          })
      }
      // gate lintel between the two front pillars, facing the route
      const ga = Math.PI / 6
      const gb = Math.PI / 2
      const p0 = V(Math.cos(ga) * ring, top + 4.6, Math.sin(ga) * ring)
      const p1 = V(Math.cos(gb) * ring, top + 4.6, Math.sin(gb) * ring)
      f.seg(K.box, p0.clone().add(V(0.6, 0, -0.35)), p1.clone().add(V(-0.6, 0, 0.35)), 0.55, stone, ROCK, r())
      f.seg(
        K.box,
        p0.clone().add(V(0.75, 0.45, -0.45)),
        p1.clone().add(V(-0.75, 0.45, 0.45)),
        0.35,
        col(pal.stone, 0.2),
        ROCK,
        r(),
      )
      // altar and its relic
      f.put(K.box, 0, top, 0, { s: V(1.2, 1, 1.2), c: stone, kind: ROCK, seed: r() })
      f.put(K.shard, 0, top + 1.35, 0, {
        s: V(0.6, 1.3, 0.6),
        ry: 0.4,
        c: new T.Color(0.2, 0.2, 0.22),
        kind: GLOW,
        seed: r(),
      })
      for (const [x, z] of [
        [-2.9, 2.9],
        [2.9, 2.9],
        [-2.9, -2.9],
        [2.9, -2.9],
      ] as const) {
        f.put(K.box, x, -0.2, z, { s: V(0.35, 1.1, 0.35), c: stone, kind: ROCK, seed: r() })
        f.put(K.box, x, 0.9, z, { s: V(0.5, 0.42, 0.5), c: col(pal.stone, 0.1), kind: ROCK, seed: r() })
        f.put(K.box, x, 0.97, z, {
          s: V(0.3, 0.26, 0.52),
          c: new T.Color(0.45, 0.3, 0.2),
          kind: GLOW,
          seed: r(),
        })
      }
      if (th.biome === 'lava')
        for (let i = 0; i < 4; i++)
          f.put(K.shard, (r() - 0.5) * 6, 0, (r() - 0.5) * 6, {
            s: V(0.4, 0.9, 0.4),
            ry: r() * 6,
            c: col(0x2b2523),
            kind: HOT,
            seed: r(),
          })
      skirt(f, 7, 4.2)
    },
    drill(f) {
      // ancient boring machine: inclined barrel biting into the ground, gear ring, A-frame, stacks
      const hull = col(pal.metal, 0.15)
      const lo = V(2.2, -0.6, 0.3)
      const hi = V(-2.6, 5.6, -0.6)
      const ax = hi.clone().sub(lo).normalize()
      f.seg(K.cyl, lo, hi, 2.4, hull, METAL, r())
      f.seg(
        K.cone,
        lo,
        lo.clone().addScaledVector(ax, -2.2),
        2.2,
        col(0x3a3030),
        th.biome === 'lava' ? HOT : METAL,
        r(),
      )
      const qa = new T.Quaternion().setFromUnitVectors(V(0, 0, 1), ax)
      for (const t of [1.6, 4.1]) {
        const p = lo.clone().addScaledVector(ax, t)
        f.put(K.torus, p.x, p.y, p.z, {
          q: qa,
          s: V(1.55, 1.55, 2.2),
          c: col(pal.paint),
          kind: METAL,
          seed: r(),
        })
      }
      const cap = hi.clone()
      f.put(K.sphere, cap.x, cap.y, cap.z, { s: 2.3, c: hull, kind: METAL, seed: r() })
      for (const z of [-1.5, 1.5]) {
        f.seg(
          K.box,
          V(-0.4, 0, z),
          hi.clone().add(V(0.6, -0.4, z * 0.6)),
          0.4,
          col(pal.metal, 0.25),
          METAL,
          r(),
        )
        f.seg(
          K.cyl,
          V(1.2, 0, z * 1.1),
          lo
            .clone()
            .addScaledVector(ax, 3)
            .add(V(0, 0, z * 0.55)),
          0.28,
          col(0x8a8f96),
          METAL,
          r(),
        )
      }
      for (let i = 0; i < 2; i++) {
        const b = V(-3.2 + i * 0.9, 0, 1.6 + i * 0.3)
        const H = Math.max(1.8, 4.4 - i * 1.3)
        f.put(K.cyl, b.x, b.y, b.z, { s: V(0.6, H, 0.6), c: col(0x3a3f46), kind: METAL, seed: r() })
        f.put(K.cyl, b.x, H, b.z, {
          s: V(0.7, 0.25, 0.7),
          c: new T.Color(0.3, 0.3, 0.3),
          kind: GLOW,
          seed: r(),
        })
      }
      skirt(f, 9, 4.6)
    },
    ring(f) {
      // sunken ring gate standing upright, facing the route, with glyph nodes
      const stone = col(pal.stone, 0.12)
      const R = 3.7
      f.put(K.torus, 0, R - 0.8, 0, { s: V(R, R, 3.4), rz: 0.12, c: stone, kind: ROCK, seed: r() })
      for (let i = 0; i < 9; i++) {
        const a = 0.12 + (i / 9) * Math.PI * 2
        const y = R - 0.8 + Math.sin(a) * R
        if (y < 0.3) continue
        f.put(K.box, Math.cos(a) * R, y - 0.25, 0, {
          s: V(0.5, 0.5, 0.62),
          rz: a,
          c: new T.Color(0.22, 0.22, 0.24),
          kind: GLOW,
          seed: r(),
        })
      }
      for (const x of [-4.1, 4.1])
        f.put(K.box, x, -0.3, 0, { s: V(1.3, 1.1, 1.6), ry: r() * 0.3, c: stone, kind: ROCK, seed: r() })
      f.put(K.shard, -3, 0, 2.4, { s: V(1.2, 0.9, 1.4), rz: 1.2, c: stone, kind: ROCK, seed: r() })
      if (th.biome === 'forest')
        for (let i = 0; i < 5; i++) {
          const a = Math.PI * (0.2 + r() * 0.6)
          f.put(K.blob, Math.cos(a) * R, R - 0.8 + Math.sin(a) * R, 0, {
            s: V(0.55, 0.35, 0.7),
            c: col(pal.grow, 0.3),
            kind: LEAF,
            seed: r(),
          })
        }
      skirt(f, 8, 4.2)
    },
    mast(f) {
      const red = col(0xc8452a, 0.1)
      const white = col(0xd8dbe0, 0.06)
      const H = 14.5
      f.put(K.box, 0, -0.3, 0, { s: V(2.2, 0.6, 2.2), c: col(pal.stone), kind: ROCK, seed: r() })
      const bands = 5
      for (let i = 0; i < bands; i++) {
        const a = V(0, 0.3 + (i / bands) * H, 0)
        const b = V(0, 0.3 + ((i + 1) / bands) * H, 0)
        truss(f, a, b, 1.1 - i * 0.12, i % 2 ? white : red, 3)
      }
      f.put(K.box, 0, H + 0.3, 0, { s: 0.24, c: new T.Color(1, 0.15, 0.08), kind: GLOW, seed: r() })
      f.put(K.box, 0.55, H * 0.55, 0, { s: 0.18, c: new T.Color(1, 0.15, 0.08), kind: GLOW, seed: r() })
      const mid = V(0, H * 0.62, 0)
      f.put(K.dish, 0.7, mid.y, 0.4, { s: 0.16, rx: 1.35, c: white, kind: METAL, seed: r() })
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5
        const anchor = V(Math.cos(a) * 3.2, 0.1, Math.sin(a) * 3.2)
        f.seg(K.cyl, anchor, V(0, H * 0.78, 0), 0.035, col(0x2a2c30), METAL)
        f.put(K.box, anchor.x, -0.15, anchor.z, { s: 0.5, c: col(pal.stone), kind: ROCK, seed: r() })
      }
      skirt(f, 5, 3)
    },
  }

  for (const site of sites) {
    yield
    const b = new Bake()
    builders[site.kind](new Frame(b, site))
    if (!b.vertexCount) continue
    const m = new T.Mesh(b.build(), mat)
    m.castShadow = ctx.high
    m.receiveShadow = true
    m.name = `terrain:landmark:${site.kind}`
    ctx.root.add(m)
  }
  yield
  buildFauna(ctx, sites, th, h, anim)
  if (anim.length)
    ctx.updaters.push((t) => {
      for (const a of anim) a(t)
    })
  for (const g of Object.values(K).flat()) g.dispose()
}

/**
 * Small animated fauna circling over landmarks: gulls (rain), birds (forest), ember moths (lava),
 * jellyfish (abyss). One instanced draw call; paths stay inside landmark footprints and height budget.
 */
function buildFauna(
  ctx: Ctx,
  sites: readonly Site[],
  th: Theme,
  h: (x: number, z: number) => number,
  anim: Animator[],
): void {
  const hosts = sites.slice(0, 3)
  const per = ctx.high ? 6 : 3
  const count = hosts.length * per
  if (!count) return
  let geo: T.BufferGeometry
  let mat: T.MeshStandardMaterial
  const jelly = th.biome === 'abyss'
  const moth = th.biome === 'lava'
  if (jelly) {
    const dome = new T.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2)
    const tail = new T.ConeGeometry(0.32, 1.1, 8, 1, true).rotateX(Math.PI).translate(0, -0.5, 0)
    geo = mergeSimple([dome, tail])
    mat = new T.MeshStandardMaterial({
      color: th.accent.clone().lerp(new T.Color(0x9fe8ff), 0.5),
      emissive: th.accent.clone().lerp(new T.Color(0x66ccff), 0.5),
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.75,
      roughness: 0.3,
      side: T.DoubleSide,
      depthWrite: false,
    })
  } else {
    // V-shaped wings around a thin body; scaling y flips the tips for a flap
    const P = new Float32Array([
      0, 0, 0.18, -0.55, 0.12, -0.05, 0, 0, -0.18, 0, 0, 0.18, 0, 0, -0.18, 0.55, 0.12, -0.05, 0, 0.02, 0.3,
      -0.05, 0, -0.25, 0.05, 0, -0.25,
    ])
    geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(P, 3))
    geo.computeVertexNormals()
    mat = new T.MeshStandardMaterial({
      color: moth ? 0x2a1a14 : th.biome === 'rain' ? 0xd8dde2 : 0x2a2a24,
      emissive: moth ? new T.Color(1, 0.38, 0.08).lerp(th.accent, 0.25) : new T.Color(0),
      emissiveIntensity: moth ? 2.2 : 0,
      roughness: 0.8,
      side: T.DoubleSide,
    })
  }
  const im = new T.InstancedMesh(geo, mat, count)
  im.name = 'terrain:fauna'
  im.frustumCulled = false
  im.castShadow = false
  im.receiveShadow = false
  im.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const r = mulberry32(count * 31 + Math.round(hosts[0]!.x))
  interface Mote {
    cx: number
    cz: number
    rad: number
    y0: number
    amp: number
    w: number
    ph: number
    size: number
  }
  const motes: Mote[] = []
  for (const s of hosts) {
    const lo = Math.min(s.room * 0.55, jelly ? 2.2 : 3.5)
    const hi = Math.max(lo + 0.5, s.room * (jelly ? 0.6 : 0.85))
    for (let i = 0; i < per; i++)
      motes.push({
        cx: s.x,
        cz: s.z,
        rad: s.radius * (0.35 + r() * 0.6),
        y0: s.y + lo + r() * (hi - lo),
        amp: jelly ? 0.6 : 0.4,
        w: (jelly ? 0.12 : moth ? 0.9 : 0.45) * (r() < 0.5 ? -1 : 1) * (0.7 + r() * 0.6),
        ph: r() * 6.28,
        size: jelly ? 0.7 + r() * 0.6 : moth ? 0.35 : 0.8 + r() * 0.4,
      })
  }
  const o = new T.Object3D()
  anim.push((t) => {
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i]!
      const a = t * m.w + m.ph
      const wob = moth ? Math.sin(t * 3.1 + m.ph * 3) * 0.6 : 0
      const x = m.cx + Math.cos(a) * (m.rad + wob)
      const z = m.cz + Math.sin(a) * (m.rad + wob)
      const y = Math.max(m.y0 + Math.sin(t * (jelly ? 0.7 : 1.3) + m.ph) * m.amp, h(x, z) + 0.6)
      o.position.set(x, y, z)
      if (jelly) {
        const pulse = 1 + 0.12 * Math.sin(t * 2.2 + m.ph)
        o.rotation.set(Math.sin(t * 0.5 + m.ph) * 0.15, a, 0)
        o.scale.set(m.size * pulse, m.size / pulse, m.size * pulse)
      } else {
        // heading along the tangent of the circle
        o.rotation.set(0, -a + (m.w > 0 ? 0 : Math.PI), Math.sin(a) * 0.2)
        const flap = Math.sin(t * (moth ? 22 : 9) + m.ph * 7)
        o.scale.set(m.size, m.size * flap * 1.4, m.size)
      }
      o.updateMatrix()
      im.setMatrixAt(i, o.matrix)
    }
    im.instanceMatrix.needsUpdate = true
  })
  ctx.root.add(im)
}

function mergeSimple(geos: T.BufferGeometry[]): T.BufferGeometry {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g))
  let n = 0
  for (const p of parts) n += p.attributes['position']!.count
  const P = new Float32Array(n * 3)
  const N = new Float32Array(n * 3)
  let o = 0
  for (const p of parts) {
    if (!p.attributes['normal']) p.computeVertexNormals()
    P.set(p.attributes['position']!.array as Float32Array, o * 3)
    N.set(p.attributes['normal']!.array as Float32Array, o * 3)
    o += p.attributes['position']!.count
  }
  const out = new T.BufferGeometry()
  out.setAttribute('position', new T.BufferAttribute(P, 3))
  out.setAttribute('normal', new T.BufferAttribute(N, 3))
  for (const g of [...geos, ...parts]) g.dispose()
  return out
}
