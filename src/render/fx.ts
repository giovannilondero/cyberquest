import type * as THREE from 'three'
import type { Turret } from '../mission.ts'
import type { Bullet, Enemy, GameEvent, Player, View } from '../game.ts'
import { Decals, G, S, Sprites } from './fx/batch.ts'
import { createFinale } from './fx/finale.ts'
import { Particles, Rings, type Rgb } from './fx/pools.ts'

export interface Effects {
  emit(view: View, localId: number): void
  update(view: View, dt: number, localId: number): void
  /**
   * End-of-run death sequence on the frozen final view: the boss dying on a
   * win, the local pilot on a defeat. Call once per render frame before
   * `update`, with real seconds since the finale began (0..~2.6).
   */
  finale(won: boolean, x: number, z: number, elapsed: number, reduced: boolean): void
  dispose(): void
}

const BULLET_Y = 0.85
const TAU = Math.PI * 2

// Linear HDR colours: fuchsia-red hostile, cyan friendly, green hacked.
const HOSTILE: Rgb = [1.0, 0.05, 0.3]
const HOSTILE_HOT: Rgb = [1.0, 0.4, 0.66]
const CYAN: Rgb = [0.06, 0.62, 1.0]
const CYAN_HOT: Rgb = [0.55, 0.92, 1.0]
const PELLET: Rgb = [0.3, 0.82, 1.0]
const RAIL: Rgb = [0.3, 0.45, 1.0]
const RAIL_HOT: Rgb = [0.7, 0.8, 1.0]
const PLASMA: Rgb = [0.05, 1.0, 0.78]
const GREEN: Rgb = [0.18, 1.0, 0.28]
const GREEN_HOT: Rgb = [0.7, 1.0, 0.62]
const WHITE: Rgb = [1, 1, 1]
const SPARK_HOT: Rgb = [1.0, 0.93, 0.78]
const FIRE: Rgb = [1.0, 0.6, 0.24]
const EMBER: Rgb = [0.9, 0.12, 0.05]
const ASH_HOSTILE: Rgb = [0.6, 0.02, 0.22]
const ASH_FRIENDLY: Rgb = [0.04, 0.22, 0.8]
const SMOKE: Rgb = [0.045, 0.04, 0.05]
const MUZZLE_SMOKE: Rgb = [0.08, 0.09, 0.1]
const SCORCH: Rgb = [0.014, 0.012, 0.016]
const WRAITH: Rgb = [0.72, 0.86, 1.0]
const WRAITH_DECAY: Rgb = [0.35, 0.08, 0.75]
const MINIGUN: Rgb = [1.0, 0.5, 0.08]
const MINIGUN_HOT: Rgb = [1.0, 0.86, 0.5]
const CRYO: Rgb = [0.32, 0.78, 1.0]
const CRYO_HOT: Rgb = [0.86, 0.97, 1.0]
const FROST: Rgb = [0.5, 0.7, 0.95]
const ARC: Rgb = [0.5, 0.32, 1.0]
const ARC_HOT: Rgb = [0.86, 0.82, 1.0]
const MISSILE: Rgb = [1.0, 0.36, 0.08]
const EXHAUST: Rgb = [1.0, 0.72, 0.34]
const CHIP: Rgb = [0.62, 0.66, 0.74]
const CHIP_DARK: Rgb = [0.12, 0.12, 0.15]
const GOLD: Rgb = [1.0, 0.78, 0.2]
const GOLD_HOT: Rgb = [1.0, 0.95, 0.7]
const MEDKIT: Rgb = [0.2, 1.0, 0.45]
const FOAM: Rgb = [0.75, 0.82, 0.9]

const weapons = ['rifle', 'shotgun', 'rail', 'plasma', 'minigun', 'cryo', 'arc', 'missile'] as const
type Weapon = (typeof weapons)[number]

const chestY: Record<Enemy['kind'], number> = {
  crawler: 0.55,
  spitter: 1.15,
  brute: 1.55,
  wisp: 1.35,
  boss: 2.6,
  reaper: 1.45,
  sniper: 1.5,
  mortar: 1.2,
  swarm: 0.45,
}
const laneLength: Record<Enemy['kind'], number> = {
  crawler: 4,
  spitter: 6,
  brute: 7.5,
  wisp: 5,
  boss: 9,
  reaper: 3.5,
  sniper: 22,
  mortar: 9,
  swarm: 2.5,
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
const rnd = (a: number, b: number): number => a + Math.random() * (b - a)
const hash = (n: number): number => {
  const s = Math.sin(n * 12.9898) * 43758.5453
  return s - Math.floor(s)
}

const bulletColors: Partial<Record<Bullet['kind'], Rgb>> = {
  hostile: HOSTILE,
  hacked: GREEN,
  rail: RAIL,
  plasma: PLASMA,
  minigun: MINIGUN,
  cryo: CRYO,
  arc: ARC,
  missile: MISSILE,
}
const bulletColor = (k: Bullet['kind']): Rgb => bulletColors[k] ?? CYAN

const muzzleColors: Record<Weapon, Rgb> = {
  rifle: CYAN,
  shotgun: CYAN,
  rail: RAIL,
  plasma: PLASMA,
  minigun: MINIGUN,
  cryo: CRYO,
  arc: ARC,
  missile: MISSILE,
}
const muzzleSize: Record<Weapon, number> = {
  rifle: 1,
  shotgun: 1.4,
  rail: 1.3,
  plasma: 1.15,
  minigun: 0.75,
  cryo: 1.2,
  arc: 1.05,
  missile: 1.25,
}

interface Track {
  x: number
  z: number // last simulated position
  vx: number
  vz: number // measured units/second
  tick: number
  kind: Bullet['kind']
  radius: number
  seen: number
  dist: number
  age: number
  rx: number
  rz: number // rendered position
  px: number
  pz: number // previous rendered position
  seed: number
  acc: number // seconds since the last trail puff
}

interface Dash {
  t: number
  lx: number
  lz: number
  acc: number
}

export function createEffects(
  scene: THREE.Scene,
  high: boolean,
  onPilotShot?: (event: GameEvent) => void,
): Effects {
  let previousTurrets: readonly Turret[] | undefined
  const q = high ? 1 : 0.5
  const uTime = { value: 0 }
  const scorch = new Decals(high ? 160 : 80, uTime, { normal: true, depthTest: true }, 10)
  const ground = new Decals(high ? 2400 : 1200, uTime, { normal: false, depthTest: true }, 11)
  const smokeBatch = new Sprites(high ? 700 : 220, uTime, { normal: true, depthTest: true }, 12)
  const glow = new Sprites(high ? 14000 : 6000, uTime, { normal: false, depthTest: true }, 13)
  const overlay = new Sprites(32, uTime, { normal: false, depthTest: false }, 40)
  const batches = [scorch, ground, smokeBatch, glow, overlay] as const
  for (const b of batches) scene.add(b.mesh)

  const sparks = new Particles(high ? 7000 : 2600)
  const smoke = new Particles(high ? 640 : 200)
  const rings = new Rings(high ? 320 : 160)

  const tracks = new Map<number, Track>()
  const spare: Track[] = []
  const dashes = new Map<number, Dash>()
  /** Full kill explosions this emit; a mass swarm death falls back to pops. */
  let blasts = 0
  let hits = 0
  let last: View | undefined
  let now = 0
  let frame = 0
  let lastTick = -1
  let sinceTick = 0
  let tickGap = 1 / 60
  let hurtT = 0
  /** Frame on which `finale` last ran; the normal downed/revive fx stand down meanwhile. */
  let finaleFrame = -10
  let bossBlast = { t: -10, x: 0, z: 0 }
  const inFinale = (): boolean => frame - finaleFrame <= 1

  const nearestEnemy = (x: number, z: number, within: number): Enemy | undefined => {
    if (last === undefined) return undefined
    let best: Enemy | undefined
    let bd = within * within
    for (const e of last.enemies) {
      const d = (e.x - x) ** 2 + (e.z - z) ** 2
      if (d < bd) {
        bd = d
        best = e
      }
    }
    return best
  }

  // ---------------------------------------------------------------- events

  const flare = (x: number, y: number, z: number, size: number, c: Rgb, a: number, life: number): void => {
    sparks.add({ x, y, z, life, size, size1: size * 0.55, c: WHITE, c1: c, a, shape: S.flare, fade: 1 })
  }

  /** A jagged lightning segment chain from one point to another, as fixed-axis sparks. */
  const bolt = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    a: number,
    life: number,
  ): void => {
    const dx = x1 - x0
    const dy = y1 - y0
    const dz = z1 - z0
    const len = Math.hypot(dx, dz)
    const n = clamp(Math.round(len * 1.6), 2, high ? 10 : 6)
    const px = len > 1e-3 ? -dz / len : 0
    const pz = len > 1e-3 ? dx / len : 0
    const amp = clamp(len * 0.12, 0.08, 0.6)
    let lx = x0
    let ly = y0
    let lz = z0
    for (let i = 1; i <= n; i++) {
      const u = i / n
      const o = i === n ? 0 : rnd(-amp, amp)
      const nx = x0 + dx * u + px * o
      const ny = y0 + dy * u + (i === n ? 0 : rnd(-amp, amp) * 0.5)
      const nz = z0 + dz * u + pz * o
      sparks.add({
        x: lx,
        y: ly,
        z: lz,
        ax: nx - lx,
        ay: ny - ly,
        az: nz - lz,
        life,
        size: 0.05,
        c: WHITE,
        c1: ARC,
        a: 1.8 * a,
        shape: S.spark,
        tail: 0,
        fade: 1.6,
      })
      lx = nx
      ly = ny
      lz = nz
    }
  }

  const arc = (ev: GameEvent, localId: number): void => {
    const k = ev.playerId === localId || ev.playerId < 0 ? 1 : 0.75
    const y = BULLET_Y + 0.15
    const tx = ev.tx
    const tz = ev.tz
    if (tx !== undefined && tz !== undefined && Number.isFinite(tx) && Number.isFinite(tz)) {
      const e = nearestEnemy(tx, tz, 1.5)
      const ty = e !== undefined ? Math.min(chestY[e.kind], 1.8) : BULLET_Y
      // A main bolt, a fainter forked twin, and a short afterimage.
      bolt(ev.x, y, ev.z, tx, ty, tz, k, 0.12)
      if (high) bolt(ev.x, y, ev.z, tx, ty, tz, 0.45 * k, 0.2)
      flare(tx, ty, tz, 0.55, ARC, 1.8 * k, 0.1)
      rings.add({ x: tx, z: tz, r0: 0.15, r1: 0.9, life: 0.2, c: ARC_HOT, a: 0.9 * k, th: 0.035 })
      rings.add({ x: tx, z: tz, r0: 0.9, life: 0.14, c: ARC, a: 0.4 * k, shape: G.pool })
      for (let i = 0; i < Math.round(4 * q) + 1; i++) {
        const a = rnd(0, TAU)
        const sp = rnd(3, 7)
        sparks.add({
          x: tx,
          y: ty,
          z: tz,
          vx: Math.sin(a) * sp,
          vy: rnd(0, 3),
          vz: Math.cos(a) * sp,
          life: rnd(0.1, 0.22),
          size: 0.022,
          c: WHITE,
          c1: ARC,
          a: 1.5 * k,
          shape: S.spark,
          stretch: 0.025,
          grav: -8,
          drag: 4,
        })
      }
    } else {
      // No target: a crackling discharge around the origin.
      for (let i = 0; i < Math.round(3 * q) + 2; i++) {
        const a = rnd(0, TAU)
        const d = rnd(0.6, 1.6)
        bolt(ev.x, y, ev.z, ev.x + Math.sin(a) * d, rnd(0.1, 1.2), ev.z + Math.cos(a) * d, 0.8 * k, 0.1)
      }
      rings.add({ x: ev.x, z: ev.z, r0: 0.2, r1: 1.6, life: 0.22, c: ARC_HOT, a: 0.8 * k, th: 0.04 })
    }
    flare(ev.x, y, ev.z, 0.35, ARC, 1.2 * k, 0.06)
  }

  const pickup = (ev: GameEvent, localId: number): void => {
    const k = ev.playerId === localId ? 1 : 0.6
    const credits = ev.value > 0
    const c = credits ? GOLD : CYAN
    const hot = credits ? GOLD_HOT : CYAN_HOT
    const n = credits ? clamp(Math.round(3 + Math.log2(1 + ev.value) * 1.5), 4, 16) : 8
    flare(ev.x, 0.7, ev.z, 0.6, c, 1.5 * k, 0.12)
    rings.add({ x: ev.x, z: ev.z, r0: 0.2, r1: 1.3, life: 0.3, c: hot, a: 1.1 * k, th: 0.05, ease: 3 })
    rings.add({ x: ev.x, z: ev.z, r0: 1, life: 0.2, c, a: 0.45 * k, shape: G.pool })
    // Glints spiral up and vanish: coins for credits, data motes for gear.
    for (let i = 0; i < Math.round(n * q) + 2; i++) {
      const a = (i / n) * TAU + rnd(-0.2, 0.2)
      const r = rnd(0.25, 0.6)
      sparks.add({
        x: ev.x + Math.sin(a) * r,
        y: rnd(0.2, 0.6),
        z: ev.z + Math.cos(a) * r,
        vx: Math.cos(a) * 1.4,
        vy: rnd(2.5, 4.5),
        vz: -Math.sin(a) * 1.4,
        life: rnd(0.4, 0.7),
        size: credits ? rnd(0.04, 0.065) : 0.035,
        size1: 0.01,
        c: hot,
        c1: c,
        a: 1.5 * k,
        shape: credits ? S.flare : S.orb,
        drag: 2.5,
        fade: 1.2,
      })
    }
  }

  const gear = (ev: GameEvent, localId: number): void => {
    const k = ev.playerId === localId ? 1 : 0.6
    const x = ev.x
    const z = ev.z
    switch (Math.round(ev.value)) {
      case 0: {
        // Medkit: a green cross-shaft and rising healing motes.
        sparks.add({
          x,
          y: 0,
          z,
          ax: 0,
          ay: 3,
          az: 0,
          life: 0.5,
          size: 0.45,
          size1: 0.1,
          c: WHITE,
          c1: MEDKIT,
          a: 1.6 * k,
          shape: S.shaft,
          tail: 1,
          fade: 1.2,
        })
        rings.add({ x, z, r0: 0.3, r1: 2, life: 0.45, c: MEDKIT, a: 1.1 * k, th: 0.07 })
        for (let i = 0; i < Math.round(16 * q) + 3; i++) {
          const a = rnd(0, TAU)
          const d = rnd(0.2, 1)
          sparks.add({
            x: x + Math.sin(a) * d,
            y: rnd(0.1, 0.9),
            z: z + Math.cos(a) * d,
            vy: rnd(1.2, 3),
            life: rnd(0.5, 0.9),
            size: rnd(0.035, 0.06),
            c: WHITE,
            c1: MEDKIT,
            a: 1.3 * k,
            shape: S.soft,
            jitter: 0.15,
            fade: 1,
          })
        }
        break
      }
      case 1: {
        // Welder: a fountain of hot sparks bouncing off the floor.
        flare(x, 0.8, z, 0.5, FIRE, 2 * k, 0.08)
        for (let i = 0; i < Math.round(22 * q) + 4; i++) {
          const a = rnd(0, TAU)
          const sp = rnd(2, 6)
          sparks.add({
            x,
            y: 0.8,
            z,
            vx: Math.sin(a) * sp,
            vy: rnd(1, 5),
            vz: Math.cos(a) * sp,
            life: rnd(0.3, 0.7),
            size: rnd(0.018, 0.03),
            c: SPARK_HOT,
            c1: FIRE,
            a: 1.6 * k,
            shape: S.spark,
            stretch: 0.03,
            grav: -18,
            bounce: 0.5,
            drag: 1.5,
          })
        }
        rings.add({ x, z, r0: 0.8, life: 0.25, c: FIRE, a: 0.5 * k, shape: G.pool })
        break
      }
      case 2: {
        // Turret: a deploy sigil that unfolds and locks.
        rings.add({ x, z, r0: 1.8, life: 0.7, c: CYAN, a: 0.9 * k, shape: G.sigil, extra: 1 })
        rings.add({ x, z, r0: 0.2, r1: 1.6, life: 0.3, c: CYAN_HOT, a: 1.1 * k, th: 0.05, ease: 3 })
        rings.add({ x, z, r0: 1.6, life: 0.25, delay: 0.3, c: WHITE, a: 0.7 * k, th: 0.03 })
        flare(x, 0.9, z, 0.7, CYAN, 1.6 * k, 0.1)
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU + Math.PI / 4
          sparks.add({
            x: x + Math.sin(a) * 1.5,
            y: 0.06,
            z: z + Math.cos(a) * 1.5,
            ax: -Math.sin(a) * 0.9,
            ay: 0,
            az: -Math.cos(a) * 0.9,
            life: 0.35,
            size: 0.04,
            c: WHITE,
            c1: CYAN,
            a: 1.3 * k,
            shape: S.spark,
            tail: 1,
            fade: 1,
          })
        }
        break
      }
      case 3: {
        // Extinguisher: a cold foam cloud that rolls outward.
        rings.add({
          x,
          z,
          r0: 0.4,
          r1: 3,
          life: 0.6,
          c: FOAM,
          a: 0.7 * k,
          th: 0.3,
          shape: G.pulse,
          ease: 2.5,
        })
        for (let i = 0; i < Math.round(10 * q) + 3; i++) {
          const a = rnd(0, TAU)
          const sp = rnd(1.5, 4)
          smoke.add({
            x,
            y: rnd(0.3, 0.9),
            z,
            vx: Math.sin(a) * sp,
            vy: rnd(0, 0.6),
            vz: Math.cos(a) * sp,
            life: rnd(0.8, 1.4),
            size: 0.3,
            size1: rnd(0.9, 1.4),
            c: FOAM,
            a: 0.32 * k,
            shape: S.smoke,
            drag: 2.2,
            rise: 0.05,
            fade: 1,
          })
        }
        break
      }
    }
  }

  const muzzle = (x: number, z: number, fx: number, fz: number, kind: Weapon, mine: boolean): void => {
    const y = BULLET_Y
    const c = muzzleColors[kind]
    const big = muzzleSize[kind]
    const k = mine ? 1 : 0.65
    const tint =
      kind === 'minigun' ? MINIGUN_HOT : kind === 'cryo' ? CRYO_HOT : kind === 'arc' ? ARC_HOT : CYAN_HOT
    sparks.add({
      x,
      y,
      z,
      life: 0.055 * big,
      size: 0.42 * big,
      size1: 0.18,
      c: tint,
      c1: c,
      a: 2.2 * k,
      shape: S.flare,
      fade: 1,
    })
    const len = 0.9 * big
    sparks.add({
      x: x + fx * len,
      y,
      z: z + fz * len,
      ax: -fx * len,
      ay: 0,
      az: -fz * len,
      life: 0.05,
      size: 0.15 * big,
      c: WHITE,
      c1: c,
      a: 2 * k,
      shape: S.spark,
      tail: 0.7,
      fade: 1,
    })
    const yaw = Math.atan2(fx, fz)
    const spread = kind === 'shotgun' ? 0.5 : 0.25
    const n = Math.round((kind === 'shotgun' ? 9 : kind === 'minigun' ? 1.5 : 4) * q * k) + 1
    for (let i = 0; i < n; i++) {
      const a = yaw + rnd(-spread, spread)
      const sp = rnd(7, 16)
      sparks.add({
        x,
        y,
        z,
        vx: Math.sin(a) * sp,
        vy: rnd(-0.5, 1.5),
        vz: Math.cos(a) * sp,
        life: rnd(0.06, 0.14),
        size: 0.03,
        c: WHITE,
        c1: c,
        a: 1.6 * k,
        shape: S.spark,
        stretch: 0.025,
        drag: 8,
      })
    }
    if (high && kind !== 'plasma' && kind !== 'arc' && (kind !== 'minigun' || Math.random() < 0.3)) {
      smoke.add({
        x: x + fx * 0.3,
        y: y + 0.1,
        z: z + fz * 0.3,
        vx: fx * 1.2,
        vy: 0.5,
        vz: fz * 1.2,
        life: 0.5,
        size: 0.16,
        size1: 0.5,
        c: MUZZLE_SMOKE,
        a: 0.22 * k,
        shape: S.smoke,
        drag: 3,
        rise: 0.05,
        fade: 1,
      })
    }
    rings.add({ x: x + fx * 0.4, z: z + fz * 0.4, r0: 1.7 * big, life: 0.09, c, a: 0.45 * k, shape: G.pool })
    if (kind === 'minigun') {
      // A hot brass casing kicked out to the right.
      const sx = fz
      const sz = -fx
      sparks.add({
        x,
        y: y + 0.1,
        z,
        vx: sx * rnd(2.5, 4) - fx,
        vy: rnd(2, 3.5),
        vz: sz * rnd(2.5, 4) - fz,
        life: rnd(0.35, 0.55),
        size: 0.03,
        c: MINIGUN_HOT,
        c1: EMBER,
        a: 1.2 * k,
        shape: S.spark,
        stretch: 0.02,
        grav: -18,
        bounce: 0.45,
        drag: 1.5,
      })
    } else if (kind === 'cryo') {
      rings.add({ x, z, r0: 0.15, r1: 1.1, life: 0.3, c: CRYO_HOT, a: 0.9 * k, th: 0.04 })
      for (let i = 0; i < Math.round(5 * q * k) + 1; i++) {
        smoke.add({
          x: x + fx * 0.3,
          y,
          z: z + fz * 0.3,
          vx: fx * rnd(1, 3) + rnd(-0.6, 0.6),
          vy: rnd(-0.4, 0.3),
          vz: fz * rnd(1, 3) + rnd(-0.6, 0.6),
          life: rnd(0.4, 0.7),
          size: 0.12,
          size1: 0.45,
          c: FROST,
          a: 0.16 * k,
          shape: S.smoke,
          drag: 3,
          grav: 1.2,
          fade: 1,
        })
      }
    } else if (kind === 'arc') {
      for (let i = 0; i < 3; i++)
        bolt(
          x,
          y,
          z,
          x + fx * 0.9 + rnd(-0.5, 0.5),
          y + rnd(-0.3, 0.4),
          z + fz * 0.9 + rnd(-0.5, 0.5),
          0.6 * k,
          0.07,
        )
    } else if (kind === 'missile') {
      // Back-blast: exhaust and smoke thrown behind the launcher.
      for (let i = 0; i < Math.round(5 * q * k) + 1; i++) {
        smoke.add({
          x: x - fx * 0.5,
          y: y + 0.1,
          z: z - fz * 0.5,
          vx: -fx * rnd(2, 4) + rnd(-0.8, 0.8),
          vy: rnd(0.2, 0.9),
          vz: -fz * rnd(2, 4) + rnd(-0.8, 0.8),
          life: rnd(0.6, 1.0),
          size: 0.2,
          size1: 0.7,
          c: MUZZLE_SMOKE,
          a: 0.3 * k,
          shape: S.smoke,
          drag: 2.5,
          rise: 0.04,
          fade: 1,
        })
      }
      flare(x - fx * 0.4, y, z - fz * 0.4, 0.5, EXHAUST, 1.4 * k, 0.08)
    }
    if (kind === 'rail') {
      rings.add({ x, z, r0: 0.2, r1: 1.4, life: 0.25, c: RAIL_HOT, a: 1.1 * k, th: 0.05 })
      sparks.add({
        x: x + fx * 3.2,
        y,
        z: z + fz * 3.2,
        ax: -fx * 3.2,
        ay: 0,
        az: -fz * 3.2,
        life: 0.09,
        size: 0.07,
        c: WHITE,
        c1: RAIL,
        a: 2 * k,
        shape: S.spark,
        tail: 0.9,
        fade: 1,
      })
    }
  }

  const hostileMuzzle = (x: number, y: number, z: number, fx: number, fz: number): void => {
    flare(x, y, z, 0.5, HOSTILE, 1.6, 0.07)
    if (fx !== 0 || fz !== 0) {
      for (let i = 0; i < Math.round(3 * q) + 1; i++) {
        const a = Math.atan2(fx, fz) + rnd(-0.4, 0.4)
        const sp = rnd(4, 9)
        sparks.add({
          x,
          y,
          z,
          vx: Math.sin(a) * sp,
          vy: rnd(0, 1.5),
          vz: Math.cos(a) * sp,
          life: rnd(0.08, 0.16),
          size: 0.03,
          c: HOSTILE_HOT,
          c1: HOSTILE,
          a: 1.4,
          shape: S.spark,
          stretch: 0.025,
          drag: 7,
        })
      }
    }
    rings.add({ x, z, r0: 1.3, life: 0.1, c: HOSTILE, a: 0.45, shape: G.pool })
  }

  const shot = (ev: GameEvent, localId: number, view: View): void => {
    // Several commands can be simulated between draws. Use the aim from the
    // tick that fired this round, even if the player turned since the last draw.
    // A sentry credits its owner, but fires from a fixed pedestal. Its last
    // shot can land on the very tick the simulation removes the pedestal.
    const atOrigin = (t: Turret) => t.x === ev.x && t.z === ev.z
    const sentry =
      ev.value === 4
        ? (view.expedition?.turrets.find(atOrigin) ?? previousTurrets?.find(atOrigin))
        : undefined
    if (sentry) {
      muzzle(ev.x, ev.z, Math.sin(sentry.yaw), Math.cos(sentry.yaw), 'minigun', false)
      return
    }
    const p = view.players.find((player) => player.id === ev.playerId)
    if (p !== undefined) {
      onPilotShot?.(ev)
      const fx = Math.sin(p.yaw)
      const fz = Math.cos(p.yaw)
      const kind = weapons[clamp(Math.round(ev.value), 0, weapons.length - 1)] ?? 'rifle'
      muzzle(ev.x, ev.z, fx, fz, kind, ev.playerId === localId)
      return
    }
    const e = nearestEnemy(ev.x, ev.z, 2.5)
    if (e !== undefined)
      hostileMuzzle(ev.x, Math.min(chestY[e.kind], 1.6), ev.z, Math.sin(e.yaw), Math.cos(e.yaw))
    else hostileMuzzle(ev.x, BULLET_Y, ev.z, 0, 0)
  }

  const impact = (ev: GameEvent): void => {
    const x = ev.x
    const z = ev.z
    const damage = Number.isFinite(ev.value) ? ev.value : 1
    const y = BULLET_Y
    // Hit weight: light taps stay crisp, heavy rounds read as a clear thump.
    const s = clamp(Math.sqrt(Math.max(damage, 1)) / 4, 0.5, 2.2)
    const heavy = clamp((s - 0.9) / 1.1, 0, 1)
    // Many hits in one frame (shotgun, minigun, splash) share a budget.
    hits++
    const share = hits > 12 ? 0.25 : hits > 6 ? 0.55 : 1
    // Impact direction (attacker → target). Ricochets kick back toward the
    // shooter and fan out sideways; exit spray continues through.
    let dx = 0
    let dz = 0
    const tx = ev.tx
    const tz = ev.tz
    if (tx !== undefined && tz !== undefined && Number.isFinite(tx) && Number.isFinite(tz)) {
      const l = Math.hypot(tx, tz)
      if (l > 1e-3) {
        dx = tx / l
        dz = tz / l
      }
    }
    const aimed = dx !== 0 || dz !== 0
    // Surface point nudged back toward the shooter so sparks start on the hull.
    const hx = x - dx * 0.25
    const hz = z - dz * 0.25
    sparks.add({
      x: hx,
      y,
      z: hz,
      life: 0.06 + 0.03 * heavy,
      size: 0.34 * s,
      size1: 0.12,
      c: WHITE,
      c1: CYAN,
      a: 1.9,
      shape: S.flare,
      fade: 1,
    })
    if (heavy > 0.3)
      sparks.add({
        x: hx,
        y,
        z: hz,
        life: 0.12,
        size: 0.5 * s,
        size1: 0.9 * s,
        c: SPARK_HOT,
        c1: FIRE,
        a: 0.5 * heavy,
        shape: S.soft,
        fade: 1,
      })
    // Ricochet sparks: a cone back off the armour, biased by the incoming angle.
    const n = Math.round((5 + 5 * s) * q * share)
    for (let i = 0; i < n; i++) {
      let vx: number
      let vz: number
      const sp = rnd(5, 12) * (0.85 + 0.25 * heavy)
      if (aimed) {
        // Reflect off a jittered normal: mostly back and to the sides.
        const back = rnd(0.15, 0.85)
        const side = rnd(-1, 1)
        vx = -dx * back + dz * side
        vz = -dz * back - dx * side
        const l = Math.hypot(vx, vz) || 1
        vx = (vx / l) * sp
        vz = (vz / l) * sp
      } else {
        const a = rnd(0, TAU)
        vx = Math.sin(a) * sp
        vz = Math.cos(a) * sp
      }
      sparks.add({
        x: hx,
        y,
        z: hz,
        vx,
        vy: rnd(0, 5),
        vz,
        life: rnd(0.16, 0.4),
        size: rnd(0.018, 0.03),
        c: SPARK_HOT,
        c1: i & 1 ? CYAN : FIRE,
        a: 1.5,
        shape: S.spark,
        stretch: 0.035,
        grav: -18,
        bounce: 0.35,
        drag: 2.6,
      })
    }
    // Through-spray: a short, tight streak continuing along the shot line.
    if (aimed) {
      const m = Math.round((2 + 3 * heavy) * q * share)
      for (let i = 0; i < m; i++) {
        const sp = rnd(7, 13)
        const side = rnd(-0.3, 0.3)
        sparks.add({
          x,
          y,
          z,
          vx: (dx + dz * side) * sp,
          vy: rnd(-0.5, 2),
          vz: (dz - dx * side) * sp,
          life: rnd(0.08, 0.16),
          size: 0.022,
          c: WHITE,
          c1: CYAN,
          a: 1.2,
          shape: S.spark,
          stretch: 0.045,
          drag: 5,
        })
      }
    }
    // Metal chips: tumbling, dim flakes that bounce and settle — weight, not glow.
    const chips = Math.round((1 + 3 * s) * q * share)
    for (let i = 0; i < chips; i++) {
      const sp = rnd(1.5, 4.5) * (0.8 + 0.4 * heavy)
      const a = rnd(0, TAU)
      const bx = aimed ? -dx * 0.6 : 0
      const bz = aimed ? -dz * 0.6 : 0
      sparks.add({
        x: hx,
        y,
        z: hz,
        vx: (Math.sin(a) + bx) * sp,
        vy: rnd(2, 5),
        vz: (Math.cos(a) + bz) * sp,
        life: rnd(0.4, 0.75),
        size: rnd(0.026, 0.045) * (0.8 + 0.4 * heavy),
        c: CHIP,
        c1: CHIP_DARK,
        a: 0.9,
        shape: S.orb,
        grav: -20,
        bounce: 0.3,
        drag: 1.2,
      })
    }
    // A couple of hostile-coloured fragments sell what was hit.
    for (let i = 0; i < Math.round(2 * s * q * share); i++) {
      const a = rnd(0, TAU)
      const sp = rnd(2, 5)
      sparks.add({
        x,
        y,
        z,
        vx: Math.sin(a) * sp + dx * 2,
        vy: rnd(1, 4),
        vz: Math.cos(a) * sp + dz * 2,
        life: rnd(0.25, 0.4),
        size: rnd(0.04, 0.06),
        c: HOSTILE_HOT,
        c1: HOSTILE,
        a: 1.2,
        shape: S.orb,
        grav: -10,
        drag: 2,
      })
    }
    if (share < 1 && heavy < 0.3) return
    rings.add({ x: hx, z: hz, r0: 0.9 * s, life: 0.12, c: CYAN_HOT, a: 0.45, shape: G.pool })
    rings.add({ x: hx, z: hz, r0: 0.1, r1: 0.8 * s, life: 0.18, c: CYAN_HOT, a: 0.6, th: 0.035 })
    if (heavy > 0.5)
      rings.add({
        x: hx,
        z: hz,
        r0: 0.2,
        r1: 1.3 * s,
        life: 0.22,
        c: FIRE,
        a: 0.35 * heavy,
        th: 0.05,
        ease: 4,
      })
  }

  const hurt = (ev: GameEvent, localId: number): void => {
    const mine = ev.playerId === localId
    const y = 1.1
    flare(ev.x, y, ev.z, mine ? 0.8 : 0.55, HOSTILE, 2, 0.09)
    const n = Math.round((mine ? 14 : 8) * q) + 2
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(3, 10)
      sparks.add({
        x: ev.x,
        y,
        z: ev.z,
        vx: Math.sin(a) * sp,
        vy: rnd(0, 5),
        vz: Math.cos(a) * sp,
        life: rnd(0.2, 0.45),
        size: rnd(0.022, 0.035),
        c: WHITE,
        c1: HOSTILE,
        a: 1.6,
        shape: S.spark,
        stretch: 0.03,
        grav: -14,
        bounce: 0.3,
        drag: 2,
      })
    }
    if (mine) {
      hurtT = 0.45
      rings.add({ x: ev.x, z: ev.z, r0: 0.4, r1: 2.3, life: 0.35, c: HOSTILE, a: 1.3, th: 0.06 })
    }
  }

  const explode = (x: number, z: number, s: number, hostile: boolean): void => {
    const y = 0.55 + 0.45 * s
    const tint = hostile ? HOSTILE : CYAN
    const hot = hostile ? HOSTILE_HOT : CYAN_HOT
    sparks.add({
      x,
      y: y + 0.2,
      z,
      life: 0.11,
      size: 1.9 * s,
      size1: 2.5 * s,
      c: WHITE,
      c1: hot,
      a: 2.2,
      shape: S.flare,
      fade: 1.2,
    })
    sparks.add({
      x,
      y,
      z,
      life: 0.24,
      size: 1.2 * s,
      size1: 1.8 * s,
      c: [1.0, 0.85, 0.7],
      c1: tint,
      a: 1.6,
      shape: S.orb,
      fade: 2,
    })
    const fire = Math.round(8 * s * q) + 3
    for (let i = 0; i < fire; i++) {
      const a = rnd(0, TAU)
      const h = rnd(0.1, 1)
      const sp = rnd(1.5, 4) * s
      sparks.add({
        x: x + Math.sin(a) * 0.25 * s,
        y: y + h * 0.3 * s,
        z: z + Math.cos(a) * 0.25 * s,
        vx: Math.sin(a) * sp * (1 - h * 0.5),
        vy: h * sp,
        vz: Math.cos(a) * sp * (1 - h * 0.5),
        life: rnd(0.35, 0.7),
        size: rnd(0.32, 0.55) * s,
        size1: rnd(0.65, 1.0) * s,
        c: FIRE,
        c1: hostile ? ASH_HOSTILE : ASH_FRIENDLY,
        a: 1.1,
        shape: S.orb,
        drag: 4,
        grav: 1.5,
        fade: 1.8,
      })
    }
    const sharp = Math.round(26 * s * q) + 6
    for (let i = 0; i < sharp; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(5, 15) * Math.sqrt(s)
      sparks.add({
        x,
        y,
        z,
        vx: Math.sin(a) * sp,
        vy: rnd(2, 9),
        vz: Math.cos(a) * sp,
        life: rnd(0.4, 1.0),
        size: rnd(0.022, 0.042),
        c: SPARK_HOT,
        c1: hostile ? EMBER : CYAN,
        a: 1.7,
        shape: S.spark,
        stretch: 0.03,
        grav: -20,
        bounce: 0.4,
        drag: 1.2,
      })
    }
    for (let i = 0; i < Math.round(8 * s * q) + 2; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(5, 10)
      sparks.add({
        x,
        y,
        z,
        vx: Math.sin(a) * sp,
        vy: rnd(2, 6),
        vz: Math.cos(a) * sp,
        life: rnd(0.5, 0.9),
        size: rnd(0.05, 0.08),
        c: hot,
        c1: tint,
        a: 1.3,
        shape: S.orb,
        grav: -12,
        bounce: 0.3,
        drag: 1.5,
      })
    }
    for (let i = 0; i < Math.round(12 * s * q) + 2; i++) {
      sparks.add({
        x: x + rnd(-0.6, 0.6) * s,
        y: y + rnd(-0.2, 0.4),
        z: z + rnd(-0.6, 0.6) * s,
        vx: rnd(-0.6, 0.6),
        vy: rnd(0.8, 2.2),
        vz: rnd(-0.6, 0.6),
        life: rnd(1, 2),
        size: rnd(0.022, 0.035),
        c: FIRE,
        c1: EMBER,
        a: 1.3,
        shape: S.orb,
        drag: 0.5,
        jitter: 0.12,
        fade: 1,
      })
    }
    for (let i = 0; i < Math.round(5 * s * q) + 1; i++) {
      smoke.add({
        x: x + rnd(-0.5, 0.5) * s,
        y: y + rnd(0, 0.5),
        z: z + rnd(-0.5, 0.5) * s,
        vx: rnd(-0.5, 0.5),
        vy: rnd(0.4, 1.1),
        vz: rnd(-0.5, 0.5),
        life: rnd(1.2, 2.1),
        size: 0.55 * s,
        size1: rnd(1.5, 2.1) * s,
        c: SMOKE,
        a: 0.6,
        shape: S.smoke,
        drag: 1.4,
        rise: 0.15,
        fade: 1.2,
      })
    }
    rings.add({ x, z, r0: 0.3, r1: 3.4 * s, life: 0.45, c: hot, a: 1.6, th: 0.1 * s })
    rings.add({ x, z, r0: 0.2, r1: 2.5 * s, life: 0.28, delay: 0.04, c: WHITE, a: 0.8, th: 0.04 * s })
    rings.add({ x, z, r0: 3.2 * s, life: 0.35, c: FIRE, a: 0.9, shape: G.pool })
    rings.add({ x, z, r0: 1.3 * s, life: 1.6, c: EMBER, a: 0.4, shape: G.pool, fade: 2 })
    rings.add({ x, z, r0: 1.4 * s, life: 7, c: SCORCH, a: 0.85, shape: G.scorch, extra: 1, fade: 0.6 })
  }

  const kill = (ev: GameEvent): void => {
    const e = nearestEnemy(ev.x, ev.z, 2.5)
    const kind = e?.kind ?? 'crawler'
    const r = e?.radius ?? 0.7
    if (kind === 'swarm' || blasts >= 6) {
      pop(ev.x, ev.z, kind === 'swarm' ? 0.55 : clamp(0.4 + r * 0.4, 0.5, 1))
      return
    }
    blasts++
    if (kind === 'boss') bossBlast = { t: now, x: ev.x, z: ev.z }
    const s = kind === 'boss' ? 2.6 : clamp(0.6 + r * 0.6, 0.7, 1.7)
    explode(ev.x, ev.z, s, true)
    if (kind === 'reaper') {
      // The reaper's shade lingers: a ghost rising out of the blast.
      sparks.add({
        x: ev.x,
        y: 0.6,
        z: ev.z,
        ax: 0,
        ay: 2.4,
        az: 0,
        life: 0.9,
        size: 0.9,
        c: WRAITH,
        c1: WRAITH_DECAY,
        a: 1.1,
        shape: S.ghost,
        tail: 0,
        fade: 1.2,
      })
    }
  }

  /** A cheap kill: one flash, a ring and a few sparks, for swarms and mass deaths. */
  const pop = (x: number, z: number, s: number): void => {
    flare(x, 0.5, z, 0.7 * s, HOSTILE, 1.8, 0.08)
    rings.add({ x, z, r0: 0.15, r1: 1.4 * s, life: 0.22, c: HOSTILE_HOT, a: 1, th: 0.05 })
    rings.add({ x, z, r0: 0.6 * s, life: 3, c: SCORCH, a: 0.6, shape: G.scorch, extra: 1, fade: 0.6 })
    for (let i = 0; i < Math.round(5 * q) + 2; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(3, 8)
      sparks.add({
        x,
        y: 0.5,
        z,
        vx: Math.sin(a) * sp,
        vy: rnd(1, 5),
        vz: Math.cos(a) * sp,
        life: rnd(0.2, 0.45),
        size: 0.025,
        c: SPARK_HOT,
        c1: EMBER,
        a: 1.5,
        shape: S.spark,
        stretch: 0.025,
        grav: -18,
        bounce: 0.3,
        drag: 2,
      })
    }
  }

  const blast = (ev: GameEvent): void => {
    const friendly = ev.playerId >= 0
    const radius = ev.value > 0 ? ev.value : 3
    const hot = friendly ? CYAN_HOT : HOSTILE_HOT
    rings.add({ x: ev.x, z: ev.z, r0: 0.3, r1: radius, life: 0.4, c: hot, a: 1.7, th: 0.16, ease: 4 })
    rings.add({
      x: ev.x,
      z: ev.z,
      r0: radius,
      life: 0.3,
      delay: 0.32,
      c: friendly ? CYAN : HOSTILE,
      a: 0.8,
      th: 0.05,
    })
    rings.add({ x: ev.x, z: ev.z, r0: radius * 1.05, life: 0.3, c: hot, a: 0.55, shape: G.pool })
    explode(ev.x, ev.z, clamp(radius * 0.35, 0.8, 2.4), !friendly)
    // Shrapnel: tumbling metal chips thrown wide, scaled by blast size and bounded.
    const chips = Math.round(clamp(radius * 3, 4, 14) * q * (blasts > 4 ? 0.4 : 1))
    for (let i = 0; i < chips; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(3, 7) * clamp(radius / 3, 0.7, 1.6)
      sparks.add({
        x: ev.x,
        y: 0.4,
        z: ev.z,
        vx: Math.sin(a) * sp,
        vy: rnd(4, 9),
        vz: Math.cos(a) * sp,
        life: rnd(0.6, 1),
        size: rnd(0.035, 0.06),
        c: CHIP,
        c1: CHIP_DARK,
        a: 0.85,
        shape: S.orb,
        grav: -22,
        bounce: 0.3,
        drag: 0.9,
      })
    }
  }

  const dash = (ev: GameEvent): void => {
    dashes.set(ev.playerId, { t: 0.3, lx: ev.x, lz: ev.z, acc: 1 })
    flare(ev.x, 0.9, ev.z, 0.7, CYAN, 1.4, 0.08)
    rings.add({ x: ev.x, z: ev.z, r0: 0.3, r1: 1.7, life: 0.3, c: CYAN_HOT, a: 1.1, th: 0.06 })
    rings.add({ x: ev.x, z: ev.z, r0: 1.2, life: 0.15, c: CYAN, a: 0.5, shape: G.pool })
  }

  const hack = (ev: GameEvent): void => {
    const r = ev.value > 0 ? ev.value : 6
    rings.add({
      x: ev.x,
      z: ev.z,
      r0: 0.4,
      r1: r,
      life: 0.55,
      c: GREEN,
      a: 1.6,
      shape: G.pulse,
      th: 0.7,
      ease: 2.5,
      fade: 1.1,
    })
    rings.add({
      x: ev.x,
      z: ev.z,
      r0: 0.3,
      r1: r * 0.94,
      life: 0.5,
      delay: 0.07,
      c: GREEN_HOT,
      a: 0.8,
      th: 0.05,
      ease: 2.5,
    })
    rings.add({ x: ev.x, z: ev.z, r0: r, life: 0.32, delay: 0.5, c: GREEN, a: 0.8, th: 0.05 })
    rings.add({ x: ev.x, z: ev.z, r0: r * 0.5, life: 0.25, c: GREEN, a: 0.6, shape: G.pool })
    flare(ev.x, 1.1, ev.z, 1.1, GREEN, 1.8, 0.12)
    const n = Math.round(26 * q) + 4
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU)
      const d = Math.sqrt(Math.random()) * r
      sparks.add({
        x: ev.x + Math.sin(a) * d,
        y: rnd(0.15, 1.4),
        z: ev.z + Math.cos(a) * d,
        vy: rnd(0.5, 2),
        life: rnd(0.25, 0.6),
        size: rnd(0.03, 0.065),
        c: GREEN_HOT,
        c1: GREEN,
        a: 1.4,
        shape: S.soft,
        jitter: 0.35,
      })
    }
  }

  const convert = (x: number, z: number): void => {
    flare(x, BULLET_Y, z, 0.5, GREEN, 1.6, 0.1)
    rings.add({ x, z, r0: 0.2, r1: 1.0, life: 0.3, c: GREEN_HOT, a: 0.9, th: 0.04 })
    for (let i = 0; i < Math.round(4 * q) + 1; i++) {
      sparks.add({
        x: x + rnd(-0.3, 0.3),
        y: BULLET_Y + rnd(-0.2, 0.3),
        z: z + rnd(-0.3, 0.3),
        vy: rnd(0.3, 1.2),
        life: rnd(0.15, 0.35),
        size: 0.04,
        c: GREEN_HOT,
        c1: GREEN,
        a: 1.4,
        shape: S.soft,
        jitter: 0.3,
      })
    }
  }

  const revive = (ev: GameEvent): void => {
    sparks.add({
      x: ev.x,
      y: 0,
      z: ev.z,
      ax: 0,
      ay: 8,
      az: 0,
      life: 0.8,
      size: 0.7,
      size1: 0.1,
      c: WHITE,
      c1: CYAN,
      a: 2.2,
      shape: S.shaft,
      tail: 1,
      fade: 1.2,
    })
    flare(ev.x, 1.3, ev.z, 1.6, CYAN, 2, 0.16)
    rings.add({ x: ev.x, z: ev.z, r0: 0.3, r1: 3.6, life: 0.6, c: CYAN_HOT, a: 1.4, th: 0.1 })
    rings.add({ x: ev.x, z: ev.z, r0: 0.3, r1: 2.4, life: 0.5, delay: 0.1, c: WHITE, a: 0.7, th: 0.04 })
    rings.add({ x: ev.x, z: ev.z, r0: 3, life: 0.5, c: CYAN, a: 0.7, shape: G.pool })
    for (let i = 0; i < Math.round(30 * q) + 4; i++) {
      const a = rnd(0, TAU)
      const d = rnd(0.2, 1.4)
      sparks.add({
        x: ev.x + Math.sin(a) * d,
        y: rnd(0, 0.6),
        z: ev.z + Math.cos(a) * d,
        vy: rnd(2, 6),
        life: rnd(0.6, 1.2),
        size: rnd(0.03, 0.06),
        c: WHITE,
        c1: CYAN,
        a: 1.4,
        shape: S.orb,
        drag: 1,
      })
    }
  }

  const graze = (ev: GameEvent, localId: number): void => {
    const k = ev.playerId === localId ? 1 : 0.5
    for (let i = 0; i < Math.round(4 * q * k) + 1; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(4, 8)
      sparks.add({
        x: ev.x,
        y: BULLET_Y,
        z: ev.z,
        vx: Math.sin(a) * sp,
        vy: rnd(0, 2),
        vz: Math.cos(a) * sp,
        life: rnd(0.1, 0.2),
        size: 0.022,
        c: WHITE,
        c1: CYAN_HOT,
        a: 1.5 * k,
        shape: S.spark,
        stretch: 0.03,
        drag: 6,
      })
    }
    rings.add({ x: ev.x, z: ev.z, r0: 0.2, r1: 0.9, life: 0.2, c: WHITE, a: 0.6 * k, th: 0.03 })
  }

  const wave = (ev: GameEvent): void => {
    rings.add({ x: ev.x, z: ev.z, r0: 1, r1: 30, life: 1.6, c: CYAN, a: 0.35, th: 0.45, ease: 2 })
    rings.add({
      x: ev.x,
      z: ev.z,
      r0: 1,
      r1: 30,
      life: 1.6,
      delay: 0.15,
      c: CYAN_HOT,
      a: 0.2,
      th: 0.08,
      ease: 2,
    })
  }

  const fizzle = (t: Track): void => {
    if (t.kind === 'cryo') shatter(t)
    else if (t.kind === 'arc') {
      for (let i = 0; i < 2; i++) {
        const a = rnd(0, TAU)
        bolt(
          t.rx,
          BULLET_Y,
          t.rz,
          t.rx + Math.sin(a) * 0.8,
          rnd(0.1, 1.2),
          t.rz + Math.cos(a) * 0.8,
          0.8,
          0.08,
        )
      }
    } else if (t.kind === 'missile') flare(t.rx, BULLET_Y, t.rz, 0.9, EXHAUST, 1.8, 0.1)
    const c = bulletColor(t.kind)
    const big =
      t.kind === 'hostile' || t.kind === 'plasma' || t.kind === 'cryo'
        ? 1.3
        : t.kind === 'minigun'
          ? 0.55
          : 0.8
    sparks.add({
      x: t.rx,
      y: BULLET_Y,
      z: t.rz,
      life: 0.07,
      size: 0.3 * big,
      size1: 0.1,
      c: WHITE,
      c1: c,
      a: 1.3,
      shape: S.flare,
      fade: 1,
    })
    for (let i = 0; i < Math.round(3 * q) + 1; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(2, 6)
      sparks.add({
        x: t.rx,
        y: BULLET_Y,
        z: t.rz,
        vx: Math.sin(a) * sp,
        vy: rnd(0, 3),
        vz: Math.cos(a) * sp,
        life: rnd(0.12, 0.25),
        size: 0.025,
        c: WHITE,
        c1: c,
        a: 1.3,
        shape: S.spark,
        stretch: 0.03,
        grav: -10,
        drag: 3,
      })
    }
  }

  /** Impact particles also play on wall hits. Only the simulation can freeze an enemy. */
  const shatter = (t: Track): void => {
    rings.add({ x: t.rx, z: t.rz, r0: 0.15, r1: 1.3, life: 0.28, c: CRYO_HOT, a: 1, th: 0.04 })
    rings.add({ x: t.rx, z: t.rz, r0: 1.1, life: 2.5, c: FROST, a: 0.35, shape: G.pool, fade: 1.5 })
    for (let i = 0; i < Math.round(8 * q) + 2; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(2, 6)
      sparks.add({
        x: t.rx,
        y: BULLET_Y,
        z: t.rz,
        vx: Math.sin(a) * sp,
        vy: rnd(1, 4),
        vz: Math.cos(a) * sp,
        life: rnd(0.3, 0.6),
        size: rnd(0.03, 0.05),
        c: WHITE,
        c1: CRYO,
        a: 1.4,
        shape: S.flare,
        grav: -16,
        bounce: 0.25,
        drag: 2,
      })
    }
  }

  // --------------------------------------------------------------- bullets

  const track = (b: Bullet, tick: number): Track => {
    const t = spare.pop() ?? {
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      tick: 0,
      kind: b.kind,
      radius: 0,
      seen: 0,
      dist: 0,
      age: 0,
      rx: 0,
      rz: 0,
      px: 0,
      pz: 0,
      seed: 0,
      acc: 0,
    }
    // Linear velocity is expressed in world units per second.
    t.x = b.x
    t.z = b.z
    t.vx = b.vx
    t.vz = b.vz
    t.tick = tick
    t.kind = b.kind
    t.radius = b.radius
    t.dist = 0
    t.age = 0
    t.rx = b.x
    t.rz = b.z
    t.px = b.x
    t.pz = b.z
    t.seed = Math.random()
    t.acc = 0
    return t
  }

  const drawBullet = (t: Track, dt: number): void => {
    const sp = Math.hypot(t.vx, t.vz)
    const inv = sp > 1e-3 ? 1 / sp : 0
    const dx = t.vx * inv
    const dz = t.vz * inv
    const x = t.rx
    const z = t.rz
    const y = BULLET_Y
    const cap = t.dist + 0.2
    const seed = t.seed
    switch (t.kind) {
      case 'hostile': {
        const pulse = 1 + 0.12 * Math.sin(now * 16 + seed * TAU)
        const hw = (0.2 + t.radius * 1.3) * pulse
        const len = Math.min(clamp(sp * 0.05, 0.35, 1.4), cap)
        glow.push(
          x,
          y,
          z,
          -dx * len,
          0,
          -dz * len,
          HOSTILE[0],
          HOSTILE[1],
          HOSTILE[2],
          1.1,
          hw * 0.6,
          S.spark,
          1,
          seed,
        )
        glow.push(x, y, z, 0, 0, 0, HOSTILE[0], HOSTILE[1], HOSTILE[2], 0.14, hw * 1.7, S.soft, 0, seed)
        glow.push(x, y, z, 0, 0, 0, HOSTILE[0], HOSTILE[1], HOSTILE[2], 1.25, hw, S.orb, 0, seed)
        ground.push(x, 0.03, z, HOSTILE[0], HOSTILE[1], HOSTILE[2], 0.12, hw * 2.15, G.pool, 0, 0)
        break
      }
      case 'rifle': {
        const len = Math.min(clamp(sp * 0.06, 0.8, 2.6), cap)
        glow.push(x, y, z, -dx * len, 0, -dz * len, CYAN[0], CYAN[1], CYAN[2], 1.8, 0.07, S.spark, 1, seed)
        glow.push(x, y, z, 0, 0, 0, CYAN_HOT[0], CYAN_HOT[1], CYAN_HOT[2], 1.4, 0.13, S.orb, 0, seed)
        ground.push(x, 0.03, z, CYAN[0], CYAN[1], CYAN[2], 0.2, 0.55, G.pool, 0, 0)
        break
      }
      case 'shotgun': {
        const len = Math.min(clamp(sp * 0.035, 0.4, 1.1), cap)
        glow.push(
          x,
          y,
          z,
          -dx * len,
          0,
          -dz * len,
          PELLET[0],
          PELLET[1],
          PELLET[2],
          1.6,
          0.055,
          S.spark,
          1,
          seed,
        )
        glow.push(x, y, z, 0, 0, 0, CYAN_HOT[0], CYAN_HOT[1], CYAN_HOT[2], 1.2, 0.1, S.orb, 0, seed)
        ground.push(x, 0.03, z, CYAN[0], CYAN[1], CYAN[2], 0.14, 0.4, G.pool, 0, 0)
        break
      }
      case 'rail': {
        const len = Math.min(clamp(sp * 0.12, 2, 6), cap)
        glow.push(x, y, z, -dx * len, 0, -dz * len, RAIL[0], RAIL[1], RAIL[2], 1.6, 0.14, S.spark, 1, seed)
        glow.push(x, y, z, -dx * len * 0.8, 0, -dz * len * 0.8, 1, 1, 1, 1.4, 0.045, S.spark, 1, seed)
        glow.push(x, y, z, 0, 0, 0, RAIL_HOT[0], RAIL_HOT[1], RAIL_HOT[2], 1.6, 0.28, S.orb, 0, seed)
        ground.push(x, 0.03, z, RAIL[0], RAIL[1], RAIL[2], 0.3, 0.9, G.pool, 0, 0)
        const mx = t.px - x
        const mz = t.pz - z
        if (mx * mx + mz * mz > 1e-4) {
          sparks.add({
            x,
            y,
            z,
            ax: mx,
            ay: 0,
            az: mz,
            life: 0.35,
            size: 0.05,
            c: RAIL_HOT,
            c1: RAIL,
            a: 1,
            shape: S.spark,
            tail: 0,
            fade: 1.2,
          })
          if (high) {
            const ph = t.dist * 5 + seed * TAU
            const o = 0.2
            sparks.add({
              x: x + dz * Math.cos(ph) * o,
              y: y + Math.sin(ph) * o,
              z: z - dx * Math.cos(ph) * o,
              life: 0.4,
              size: 0.035,
              c: WHITE,
              c1: RAIL,
              a: 1.2,
              shape: S.orb,
              fade: 1.3,
            })
          }
        }
        break
      }
      case 'plasma': {
        const wob = 1 + 0.1 * Math.sin(now * 22 + seed * 9)
        const hw = Math.max(0.34, t.radius * 2) * wob
        const len = Math.min(clamp(sp * 0.04, 0.4, 1.2), cap)
        glow.push(
          x,
          y,
          z,
          -dx * len,
          0,
          -dz * len,
          PLASMA[0],
          PLASMA[1],
          PLASMA[2],
          1,
          hw * 0.55,
          S.spark,
          1,
          seed,
        )
        glow.push(x, y, z, 0, 0, 0, PLASMA[0], PLASMA[1], PLASMA[2], 0.3, hw * 2.2, S.soft, 0, seed)
        glow.push(x, y, z, 0, 0, 0, PLASMA[0], PLASMA[1], PLASMA[2], 1.5, hw, S.orb, 0, seed)
        ground.push(x, 0.03, z, PLASMA[0], PLASMA[1], PLASMA[2], 0.35, hw * 3, G.pool, 0, 0)
        if (Math.random() < dt * 25 * q) {
          const a = rnd(0, TAU)
          const s = rnd(2, 4)
          sparks.add({
            x: x + Math.sin(a) * hw * 0.5,
            y,
            z: z + Math.cos(a) * hw * 0.5,
            vx: Math.sin(a) * s,
            vy: rnd(-1, 2),
            vz: Math.cos(a) * s,
            life: 0.09,
            size: 0.022,
            c: WHITE,
            c1: PLASMA,
            a: 1.5,
            shape: S.spark,
            stretch: 0.025,
          })
        }
        break
      }
      case 'hacked': {
        const flick = hash(Math.floor(now * 24) + seed * 100) > 0.85 ? 0.35 : 1
        const hw = 0.24 + t.radius
        const len = Math.min(clamp(sp * 0.05, 0.4, 1.2), cap)
        glow.push(
          x,
          y,
          z,
          -dx * len,
          0,
          -dz * len,
          GREEN[0],
          GREEN[1],
          GREEN[2],
          1.1,
          hw * 0.5,
          S.spark,
          1,
          seed,
        )
        glow.push(x, y, z, 0, 0, 0, GREEN[0], GREEN[1], GREEN[2], 1.18 * flick, hw * 0.82, S.orb, 0, seed)
        glow.push(
          x,
          y,
          z,
          0,
          0,
          0,
          GREEN_HOT[0],
          GREEN_HOT[1],
          GREEN_HOT[2],
          0.56,
          hw * 1.46,
          S.ring,
          0,
          seed,
        )
        ground.push(x, 0.03, z, GREEN[0], GREEN[1], GREEN[2], 0.16, hw * 2.2, G.pool, 0, 0)
        if (Math.random() < dt * 12 * q) {
          sparks.add({
            x: x + rnd(-0.25, 0.25),
            y: y + rnd(-0.2, 0.25),
            z: z + rnd(-0.25, 0.25),
            life: 0.22,
            size: 0.035,
            c: GREEN_HOT,
            c1: GREEN,
            a: 1.2,
            shape: S.soft,
            jitter: 0.2,
          })
        }
        break
      }
      case 'minigun': {
        // Thin amber tracers; every third round burns brighter.
        const tracer = seed < 0.34 ? 1.5 : 1
        const len = Math.min(clamp(sp * 0.05, 0.6, 1.8), cap)
        glow.push(
          x,
          y,
          z,
          -dx * len,
          0,
          -dz * len,
          MINIGUN[0],
          MINIGUN[1],
          MINIGUN[2],
          1.5 * tracer,
          0.045,
          S.spark,
          1,
          seed,
        )
        glow.push(
          x,
          y,
          z,
          0,
          0,
          0,
          MINIGUN_HOT[0],
          MINIGUN_HOT[1],
          MINIGUN_HOT[2],
          1.1 * tracer,
          0.08,
          S.orb,
          0,
          seed,
        )
        if (tracer > 1) ground.push(x, 0.03, z, MINIGUN[0], MINIGUN[1], MINIGUN[2], 0.14, 0.4, G.pool, 0, 0)
        break
      }
      case 'cryo': {
        // A slow-spinning ice star in a cold halo that sheds snow.
        const hw = Math.max(0.3, t.radius * 1.8)
        const len = Math.min(clamp(sp * 0.04, 0.4, 1.1), cap)
        glow.push(
          x,
          y,
          z,
          -dx * len,
          0,
          -dz * len,
          CRYO[0],
          CRYO[1],
          CRYO[2],
          0.9,
          hw * 0.5,
          S.spark,
          1,
          seed,
        )
        glow.push(x, y, z, 0, 0, 0, CRYO[0], CRYO[1], CRYO[2], 0.3, hw * 2.1, S.soft, 0, seed)
        glow.push(x, y, z, 0, 0, 0, CRYO_HOT[0], CRYO_HOT[1], CRYO_HOT[2], 1.4, hw * 0.8, S.orb, 0, seed)
        glow.push(
          x,
          y,
          z,
          0,
          0,
          0,
          CRYO_HOT[0],
          CRYO_HOT[1],
          CRYO_HOT[2],
          1.2,
          hw * 1.3,
          S.flare,
          0,
          now * 0.4 + seed,
        )
        ground.push(x, 0.03, z, CRYO[0], CRYO[1], CRYO[2], 0.3, hw * 2.6, G.pool, 0, 0)
        if (Math.random() < dt * 30 * q) {
          sparks.add({
            x: x + rnd(-hw, hw) * 0.6,
            y: y + rnd(-0.1, 0.2),
            z: z + rnd(-hw, hw) * 0.6,
            vx: rnd(-0.4, 0.4),
            vy: rnd(-0.6, 0),
            vz: rnd(-0.4, 0.4),
            life: rnd(0.4, 0.7),
            size: rnd(0.025, 0.04),
            c: WHITE,
            c1: CRYO,
            a: 1.2,
            shape: S.soft,
            grav: -2,
            jitter: 0.1,
          })
        }
        break
      }
      case 'arc': {
        // A crackling ball: a flickering core and short bolts that jump off it.
        const flick = 0.7 + 0.6 * hash(Math.floor(now * 30) + seed * 100)
        const hw = 0.22 + t.radius
        glow.push(x, y, z, 0, 0, 0, ARC[0], ARC[1], ARC[2], 0.35 * flick, hw * 2.4, S.soft, 0, seed)
        glow.push(x, y, z, 0, 0, 0, ARC_HOT[0], ARC_HOT[1], ARC_HOT[2], 1.6 * flick, hw * 0.8, S.orb, 0, seed)
        ground.push(x, 0.03, z, ARC[0], ARC[1], ARC[2], 0.3 * flick, hw * 3, G.pool, 0, 0)
        for (let i = 0; i < 2; i++) {
          const h = hash(Math.floor(now * 40) * 3 + i + seed * 50)
          const a = h * TAU
          const r = hw * (1.2 + h)
          glow.push(
            x,
            y,
            z,
            Math.sin(a) * r,
            (h - 0.5) * r,
            Math.cos(a) * r,
            ARC_HOT[0],
            ARC_HOT[1],
            ARC_HOT[2],
            1.6,
            0.03,
            S.spark,
            0,
            seed,
          )
        }
        const mx = t.px - x
        const mz = t.pz - z
        if (mx * mx + mz * mz > 1e-4 && Math.random() < dt * 20 * q) {
          bolt(x, y, z, t.px + rnd(-0.2, 0.2), y + rnd(-0.15, 0.15), t.pz + rnd(-0.2, 0.2), 0.6, 0.08)
        }
        break
      }
      case 'missile': {
        // A bright warhead, a flame tongue, and a smoke trail laid as it flies.
        const flame = 0.8 + 0.4 * Math.sin(now * 60 + seed * TAU)
        glow.push(x, y, z, -dx * 0.5, 0, -dz * 0.5, 1, 1, 1, 1.4, 0.07, S.spark, 1, seed)
        glow.push(
          x - dx * 0.45,
          y,
          z - dz * 0.45,
          -dx * 0.7 * flame,
          0,
          -dz * 0.7 * flame,
          EXHAUST[0],
          EXHAUST[1],
          EXHAUST[2],
          1.8,
          0.12,
          S.spark,
          1,
          seed,
        )
        glow.push(
          x - dx * 0.5,
          y,
          z - dz * 0.5,
          0,
          0,
          0,
          MISSILE[0],
          MISSILE[1],
          MISSILE[2],
          0.4,
          0.5 * flame,
          S.soft,
          0,
          seed,
        )
        ground.push(x, 0.03, z, MISSILE[0], MISSILE[1], MISSILE[2], 0.22, 0.8, G.pool, 0, 0)
        t.acc += dt
        const every = high ? 0.025 : 0.05
        if (t.acc >= every) {
          t.acc = 0
          smoke.add({
            x: x - dx * 0.6,
            y,
            z: z - dz * 0.6,
            vx: rnd(-0.3, 0.3),
            vy: rnd(0.1, 0.4),
            vz: rnd(-0.3, 0.3),
            life: rnd(0.6, 1.0),
            size: 0.14,
            size1: 0.55,
            c: MUZZLE_SMOKE,
            a: 0.35,
            shape: S.smoke,
            drag: 1.5,
            fade: 1,
          })
          sparks.add({
            x: x - dx * 0.55,
            y,
            z: z - dz * 0.55,
            vx: -dx * 2 + rnd(-0.8, 0.8),
            vy: rnd(-0.3, 0.6),
            vz: -dz * 2 + rnd(-0.8, 0.8),
            life: rnd(0.12, 0.25),
            size: 0.04,
            c: EXHAUST,
            c1: EMBER,
            a: 1.3,
            shape: S.orb,
            drag: 3,
          })
        }
        break
      }
    }
  }

  const updateBullets = (view: View, dt: number, ext: number): void => {
    for (const b of view.bullets) {
      let t = tracks.get(b.id)
      if (t === undefined) {
        t = track(b, view.tick)
        tracks.set(b.id, t)
        if (b.kind === 'hacked') convert(b.x, b.z)
      } else {
        if (t.tick !== view.tick) {
          const ticks = view.tick - t.tick
          const mx = b.x - t.x
          const mz = b.z - t.z
          if (ticks > 0 && ticks < 30) {
            const s = ticks / 60
            t.vx = mx / s
            t.vz = mz / s
          }
          t.dist += Math.hypot(mx, mz)
          t.tick = view.tick
          t.x = b.x
          t.z = b.z
        }
        if (t.kind !== b.kind) {
          if (b.kind === 'hacked') convert(t.rx, t.rz)
          t.kind = b.kind
        }
      }
      t.seen = frame
      t.radius = b.radius
      t.age += dt
      t.px = t.rx
      t.pz = t.rz
      t.rx = b.x + t.vx * ext
      t.rz = b.z + t.vz * ext
      drawBullet(t, dt)
    }
    let fizzles = 0
    for (const [id, t] of tracks) {
      if (t.seen === frame) continue
      if (fizzles++ < 12) fizzle(t)
      tracks.delete(id)
      spare.push(t)
    }
  }

  // --------------------------------------------------------------- enemies

  const chargeTell = (e: Enemy, dt: number): void => {
    const c = clamp(e.charge, 0, 1)
    if (c < 0.02) return
    const r = e.radius
    const blink = c > 0.8 ? (Math.sin(now * 45) > 0 ? 1 : 0.45) : 1
    const fx = Math.sin(e.yaw)
    const fz = Math.cos(e.yaw)
    const cy = chestY[e.kind]
    const cx = e.x + fx * r * 0.55
    const cz = e.z + fz * r * 0.55
    const scale = 0.6 + r * 0.5
    const seed = (e.id * 0.137) % 1
    glow.push(
      cx,
      cy,
      cz,
      0,
      0,
      0,
      HOSTILE[0],
      HOSTILE[1],
      HOSTILE[2],
      (0.6 + 1.4 * c) * blink,
      (0.18 + 0.45 * c) * scale,
      S.orb,
      0,
      seed,
    )
    glow.push(
      cx,
      cy,
      cz,
      0,
      0,
      0,
      HOSTILE[0],
      HOSTILE[1],
      HOSTILE[2],
      0.35 * c,
      (0.6 + 0.9 * c) * scale,
      S.soft,
      0,
      seed,
    )
    if (c > 0.6)
      glow.push(
        cx,
        cy,
        cz,
        0,
        0,
        0,
        HOSTILE_HOT[0],
        HOSTILE_HOT[1],
        HOSTILE_HOT[2],
        (c - 0.6) * 3.5 * blink,
        (0.5 + r * 0.4) * c * 1.4,
        S.flare,
        0,
        now * 0.3,
      )
    const rr = r * (1.15 + 2.4 * (1 - c))
    ground.push(
      e.x,
      0.035,
      e.z,
      HOSTILE[0],
      HOSTILE[1],
      HOSTILE[2],
      0.9 * c * blink,
      rr,
      G.ring,
      0.05 / rr,
      0,
    )
    ground.push(e.x, 0.03, e.z, HOSTILE[0], HOSTILE[1], HOSTILE[2], 0.25 * c, r * 1.8, G.pool, 0, 0)
    const lane = laneLength[e.kind]
    const sx = e.x + fx * r
    const sz = e.z + fz * r
    glow.push(
      sx + fx * lane,
      0.07,
      sz + fz * lane,
      -fx * lane,
      0,
      -fz * lane,
      HOSTILE[0],
      HOSTILE[1],
      HOSTILE[2],
      0.28 * c,
      0.06,
      S.spark,
      0,
      0,
    )
    const f = lane * c
    glow.push(
      sx + fx * f,
      0.07,
      sz + fz * f,
      -fx * f,
      0,
      -fz * f,
      HOSTILE_HOT[0],
      HOSTILE_HOT[1],
      HOSTILE_HOT[2],
      1.1 * c * blink,
      0.07,
      S.spark,
      0.6,
      0,
    )
    if (c > 0.15 && Math.random() < dt * (10 + 50 * c) * q) {
      const a = rnd(0, TAU)
      const u = rnd(-0.6, 0.8)
      const h = Math.sqrt(1 - u * u)
      const R = 0.9 + r
      const ux = Math.sin(a) * h
      const uz = Math.cos(a) * h
      sparks.add({
        x: cx + ux * R,
        y: cy + u * R,
        z: cz + uz * R,
        vx: (-ux * R) / 0.2,
        vy: (-u * R) / 0.2,
        vz: (-uz * R) / 0.2,
        life: 0.2,
        size: 0.03,
        c: HOSTILE_HOT,
        c1: WHITE,
        a: 1.4,
        shape: S.spark,
        stretch: 0.03,
        fade: 0.5,
      })
    }
  }

  /** Frost on enemies a cryo round stopped: an ice ring, a cold body glow, snow. */
  const frost = (view: View, dt: number): void => {
    for (const e of view.enemies) {
      if (!e.frost) continue
      const k = clamp(e.frost / 0.14, 0, 1)
      const r = e.radius
      const cy = chestY[e.kind]
      glow.push(e.x, cy, e.z, 0, 0, 0, CRYO[0], CRYO[1], CRYO[2], 0.35 * k, r * 2.2 + 0.4, S.soft, 0, 0)
      glow.push(e.x, cy, e.z, 0, 0, 0, CRYO_HOT[0], CRYO_HOT[1], CRYO_HOT[2], 0.8 * k, r + 0.3, S.ring, 0, 0)
      const rr = r * 1.3 + 0.2
      ground.push(e.x, 0.035, e.z, CRYO_HOT[0], CRYO_HOT[1], CRYO_HOT[2], 0.9 * k, rr, G.ring, 0.06 / rr, 0)
      ground.push(e.x, 0.03, e.z, FROST[0], FROST[1], FROST[2], 0.35 * k, rr * 1.4, G.pool, 0, 0)
      if (Math.random() < dt * 10 * q) {
        const a = rnd(0, TAU)
        sparks.add({
          x: e.x + Math.sin(a) * r,
          y: cy + rnd(-0.3, 0.5),
          z: e.z + Math.cos(a) * r,
          vy: rnd(-0.8, -0.2),
          life: rnd(0.4, 0.7),
          size: rnd(0.025, 0.045),
          c: WHITE,
          c1: CRYO,
          a: 1.2,
          shape: S.flare,
          fade: 1,
        })
      }
    }
  }

  /** Mortar crews mark where the round will land: a closing reticle at range. */
  const mortarMark = (e: Enemy): void => {
    const c = clamp(e.charge, 0, 1)
    if (c < 0.05) return
    const d = laneLength.mortar
    const x = e.x + Math.sin(e.yaw) * d
    const z = e.z + Math.cos(e.yaw) * d
    const blink = c > 0.8 ? (Math.sin(now * 40) > 0 ? 1 : 0.4) : 1
    const rr = 0.6 + 2.2 * (1 - c)
    ground.push(x, 0.04, z, HOSTILE[0], HOSTILE[1], HOSTILE[2], 0.9 * c * blink, rr, G.ring, 0.06 / rr, 0)
    ground.push(x, 0.035, z, HOSTILE[0], HOSTILE[1], HOSTILE[2], 0.7 * c, 2, G.sigil, 0, c)
    ground.push(x, 0.03, z, HOSTILE[0], HOSTILE[1], HOSTILE[2], 0.25 * c, 2.4, G.pool, 0, 0)
  }

  // --------------------------------------------------------------- players

  const localMarkers = (p: Player): void => {
    const flash = Math.max(hurtT / 0.45, clamp(p.flash, 0, 1))
    const r = 1
    const g = 1 - flash * 0.9
    const b = 1 - flash * 0.65
    const halo = flash > 0.05 ? HOSTILE : CYAN
    const dodge = p.dodging
    overlay.push(p.x, BULLET_Y, p.z, 0, 0, 0, r, g, b, dodge ? 0.55 : 1.4, 0.13, S.orb, 0, 0)
    overlay.push(
      p.x,
      BULLET_Y,
      p.z,
      0,
      0,
      0,
      halo[0],
      halo[1],
      halo[2],
      dodge ? 0.2 : 0.4,
      0.17,
      S.soft,
      0,
      0,
    )
    const rr = p.radius + 0.16
    const rc = flash > 0.05 ? HOSTILE_HOT : CYAN_HOT
    ground.push(p.x, 0.04, p.z, rc[0], rc[1], rc[2], dodge ? 1.2 : 0.75, rr, G.ring, 0.054 / rr, 0)
    const fx = Math.sin(p.yaw)
    const fz = Math.cos(p.yaw)
    const o = rr + 0.24
    glow.push(
      p.x + fx * o,
      0.05,
      p.z + fz * o,
      -fx * 0.2,
      0,
      -fz * 0.2,
      CYAN_HOT[0],
      CYAN_HOT[1],
      CYAN_HOT[2],
      0.9,
      0.04,
      S.spark,
      0.3,
      0,
    )
  }

  const beacon = (p: Player, dt: number): void => {
    const seed = (p.id * 7.31) % 1
    const glitch = hash(Math.floor(now * 13) + p.id * 17) > 0.88
    const ph = (now * 0.72 + seed) % 1
    // Lub-dub heartbeat.
    const thump = Math.exp(-ph * 9) + (ph > 0.18 ? 0.6 * Math.exp(-(ph - 0.18) * 11) : 0)
    const col = glitch ? HOSTILE : WRAITH
    const k = (0.5 + 0.6 * thump) * (glitch ? 1.4 : 1)
    const jx = glitch ? rnd(-0.12, 0.12) : 0
    glow.push(p.x + jx, 0, p.z, 0, 8, 0, col[0], col[1], col[2], k, 0.3 + 0.12 * thump, S.shaft, 1, seed)
    glow.push(
      p.x,
      0.2,
      p.z,
      0,
      2.6,
      0,
      WRAITH_DECAY[0],
      WRAITH_DECAY[1],
      WRAITH_DECAY[2],
      0.35 * k,
      0.85,
      S.soft,
      1,
      seed,
    )
    glow.push(
      p.x - jx,
      2.9 + 0.12 * Math.sin(now * 1.3 + seed * TAU),
      p.z,
      0,
      0,
      0,
      col[0],
      col[1],
      col[2],
      1.2 * k,
      0.55,
      S.flare,
      0,
      0.125,
    )
    const prog = clamp(p.revive, 0, 1)
    ground.push(p.x, 0.04, p.z, col[0], col[1], col[2], 0.9 * k, 2.3, G.sigil, 0, prog)
    ground.push(p.x, 0.03, p.z, WRAITH_DECAY[0], WRAITH_DECAY[1], WRAITH_DECAY[2], 0.4 * k, 3.2, G.pool, 0, 0)
    const rr = 0.3 + 3.4 * (1 - ph)
    ground.push(p.x, 0.035, p.z, col[0], col[1], col[2], 0.7 * ph, rr, G.ring, 0.04 / rr, 0)
    if (Math.random() < dt * 14 * q) {
      const a = rnd(0, TAU)
      const d = rnd(0.3, 2.2)
      const ox = Math.cos(a) * d
      const oz = Math.sin(a) * d
      sparks.add({
        x: p.x + ox,
        y: rnd(0, 0.3),
        z: p.z + oz,
        vx: -ox * 0.25,
        vy: rnd(0.6, 1.6),
        vz: -oz * 0.25,
        life: rnd(1.2, 2.2),
        size: rnd(0.025, 0.05),
        c: WRAITH,
        c1: WRAITH_DECAY,
        a: 1.2,
        shape: S.orb,
        jitter: 0.25,
        fade: 1,
        rise: 0.3,
      })
    }
  }

  const updateDashes = (view: View, dt: number): void => {
    for (const [id, d] of dashes) {
      d.t -= dt
      let p: Player | undefined
      for (const c of view.players) if (c.id === id) p = c
      if (p === undefined || d.t <= 0) {
        dashes.delete(id)
        continue
      }
      const mx = p.x - d.lx
      const mz = p.z - d.lz
      const m = Math.hypot(mx, mz)
      if (m > 0.04) {
        sparks.add({
          x: p.x,
          y: 0.12,
          z: p.z,
          ax: -mx,
          ay: 0,
          az: -mz,
          life: 0.35,
          size: 0.16,
          c: CYAN_HOT,
          c1: CYAN,
          a: 1.1,
          shape: S.spark,
          tail: 0.2,
          fade: 1.3,
        })
        d.acc += dt
        if (d.acc >= 0.028) {
          d.acc = 0
          sparks.add({
            x: p.x,
            y: 0.2,
            z: p.z,
            ax: 0,
            ay: 1.8,
            az: 0,
            life: 0.32,
            size: 0.42,
            c: CYAN_HOT,
            c1: [0.1, 0.2, 1],
            a: 0.9,
            shape: S.ghost,
            tail: 0,
            fade: 1.4,
          })
        }
        const px = -mz / m
        const pz = mx / m
        for (let i = 0; i < Math.round(2 * q) + 1; i++) {
          const o = rnd(-0.6, 0.6)
          const l = rnd(1.5, 3)
          sparks.add({
            x: p.x + px * o,
            y: rnd(0.3, 1.9),
            z: p.z + pz * o,
            ax: -mx * l,
            ay: 0,
            az: -mz * l,
            life: 0.14,
            size: 0.018,
            c: WHITE,
            c1: CYAN,
            a: 1.2,
            shape: S.spark,
            tail: 1,
            fade: 1,
          })
        }
      }
      d.lx = p.x
      d.lz = p.z
    }
  }

  const runFinale = createFinale({
    sparks,
    smoke,
    rings,
    q,
    high,
    flare,
    bolt,
    recentBlast: (x, z) => now - bossBlast.t < 0.75 && (bossBlast.x - x) ** 2 + (bossBlast.z - z) ** 2 < 16,
  })

  return {
    emit(view, localId) {
      blasts = 0
      hits = 0
      for (const ev of view.events) {
        switch (ev.kind) {
          case 'shot':
            shot(ev, localId, view)
            break
          case 'hit':
            impact(ev)
            break
          case 'hurt':
            hurt(ev, localId)
            break
          case 'kill':
            kill(ev)
            break
          case 'dash':
            dash(ev)
            break
          case 'hack':
            hack(ev)
            break
          case 'revive':
            if (!inFinale()) revive(ev)
            break
          case 'wave':
            wave(ev)
            break
          case 'lightning':
            bolt(ev.x - 2, 14, ev.z - 3, ev.x, 0.1, ev.z, 2.4, 0.31)
            bolt(ev.x + 2, 9, ev.z + 1, ev.x, 0.1, ev.z, 1.4, 0.2)
            flare(ev.x, 0.33, ev.z, 4.2, ARC_HOT, 1.8, 0.26)
            blast(ev)
            break
          case 'blast':
            blast(ev)
            break
          case 'graze':
            graze(ev, localId)
            break
          case 'arc':
            arc(ev, localId)
            break
          case 'pickup':
            pickup(ev, localId)
            break
          case 'gear':
            gear(ev, localId)
            break
        }
      }
      previousTurrets = view.expedition?.turrets
    },

    update(view, rawDt, localId) {
      const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, 0.1)
      now += dt
      uTime.value = now % 1000
      frame++
      hurtT = Math.max(0, hurtT - dt)
      sinceTick += dt
      if (view.tick !== lastTick) {
        if (lastTick >= 0 && view.tick > lastTick)
          tickGap = clamp(tickGap + (sinceTick - tickGap) * 0.2, 1 / 240, 0.1)
        lastTick = view.tick
        sinceTick = 0
      }
      const ext = view.phase === 'fight' ? Math.min(sinceTick, tickGap * 1.25) : 0

      for (const b of batches) b.begin()
      if (!inFinale()) {
        updateBullets(view, dt, ext)
        for (const e of view.enemies) {
          chargeTell(e, dt)
          if (e.kind === 'mortar') mortarMark(e)
        }
        frost(view, dt)
        for (const p of view.players) {
          if (p.hp <= 0) beacon(p, dt)
          else if (p.id === localId) localMarkers(p)
        }
        updateDashes(view, dt)
      }
      sparks.update(dt, glow)
      smoke.update(dt, smokeBatch)
      rings.update(dt, ground, scorch)
      for (const b of batches) b.flush()
      last = view
    },

    finale(won, x, z, elapsed, reduced) {
      finaleFrame = frame
      runFinale(won, x, z, elapsed, reduced)
    },

    dispose() {
      for (const b of batches) b.dispose()
      tracks.clear()
      spare.length = 0
      dashes.clear()
      last = undefined
    },
  }
}
