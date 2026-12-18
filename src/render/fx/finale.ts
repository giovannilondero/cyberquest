import { G, S } from './batch.ts'
import type { Particles, Rings, Rgb } from './pools.ts'

/**
 * Timed death sequences for the frozen end-of-run view: a boss coming apart on
 * a win, the local pilot's frame failing on a defeat. Driven by real elapsed
 * seconds (0..~2.6) so it stays on schedule at any frame rate; one-shot beats
 * fire when `elapsed` crosses them and continuous emission is rate based.
 *
 * Art direction: energy gathers and stutters on the body, collapses inward,
 * then releases low and wide along the ground so the dying model stays readable.
 * Big light is short-lived; lingering elements sit at the feet or rise thinly.
 */

export interface FinaleDeps {
  sparks: Particles
  smoke: Particles
  rings: Rings
  /** Particle quality scale (1 high, 0.5 low). */
  q: number
  high: boolean
  flare(x: number, y: number, z: number, size: number, c: Rgb, a: number, life: number): void
  bolt(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, a: number, life: number): void
  /** True when a regular kill explosion already went off here moments ago. */
  recentBlast(x: number, z: number): boolean
}

const TAU = Math.PI * 2
const WHITE: Rgb = [1, 1, 1]
const SPARK_HOT: Rgb = [1.0, 0.93, 0.78]
const FIRE: Rgb = [1.0, 0.6, 0.24]
const EMBER: Rgb = [0.9, 0.12, 0.05]
const HOSTILE: Rgb = [1.0, 0.05, 0.3]
const HOSTILE_HOT: Rgb = [1.0, 0.4, 0.66]
const ASH_HOSTILE: Rgb = [0.6, 0.02, 0.22]
const CYAN: Rgb = [0.06, 0.62, 1.0]
const CYAN_HOT: Rgb = [0.55, 0.92, 1.0]
const DECAY: Rgb = [0.35, 0.08, 0.75]
const SMOKE: Rgb = [0.045, 0.04, 0.05]
const SCORCH: Rgb = [0.014, 0.012, 0.016]
const CHIP: Rgb = [0.62, 0.66, 0.74]
const CHIP_DARK: Rgb = [0.12, 0.12, 0.15]

const rnd = (a: number, b: number): number => a + Math.random() * (b - a)
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

interface Palette {
  core: Rgb
  hot: Rgb
  tint: Rgb
  ash: Rgb
}
const BOSS: Palette = { core: HOSTILE, hot: HOSTILE_HOT, tint: FIRE, ash: ASH_HOSTILE }
const PILOT: Palette = { core: CYAN, hot: CYAN_HOT, tint: CYAN, ash: DECAY }

export function createFinale(
  d: FinaleDeps,
): (won: boolean, x: number, z: number, t: number, reduced: boolean) => void {
  const { sparks, smoke, rings, q, high, flare, bolt } = d
  let prev = -1
  let seed = 0
  let acc = 0
  let skipOpen = false

  /** Body-local anchor for secondary pops: deterministic per run. */
  const anchor = (i: number, r: number, h: number): [number, number, number] => {
    const a = (seed * 7.1 + i * 2.39996) % TAU
    const rr = r * (0.35 + 0.55 * (((seed + i * 0.618) * 13.37) % 1))
    const y = h * (0.45 + 0.55 * (((seed + i * 0.382) * 9.71) % 1))
    return [Math.sin(a) * rr, y, Math.cos(a) * rr]
  }

  const spray = (
    x: number,
    y: number,
    z: number,
    n: number,
    speed: number,
    p: Palette,
    life: number,
    up = 4,
  ): void => {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(0.4, 1) * speed
      sparks.add({
        x,
        y,
        z,
        vx: Math.sin(a) * sp,
        vy: rnd(0.5, 1) * up,
        vz: Math.cos(a) * sp,
        life: rnd(0.5, 1) * life,
        size: rnd(0.02, 0.038),
        c: SPARK_HOT,
        c1: p === BOSS ? EMBER : p.core,
        a: 1.6,
        shape: S.spark,
        stretch: 0.03,
        grav: -18,
        bounce: 0.35,
        drag: 1.4,
      })
    }
  }

  const debris = (x: number, y: number, z: number, n: number, speed: number, up: number): void => {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(0.45, 1) * speed
      sparks.add({
        x: x + Math.sin(a) * 0.3,
        y,
        z: z + Math.cos(a) * 0.3,
        vx: Math.sin(a) * sp,
        vy: rnd(0.5, 1) * up,
        vz: Math.cos(a) * sp,
        life: rnd(0.9, 1.5),
        size: rnd(0.04, 0.085),
        c: CHIP,
        c1: CHIP_DARK,
        a: 0.9,
        shape: S.orb,
        grav: -22,
        bounce: 0.3,
        drag: 0.8,
      })
    }
  }

  /** Low, wide smoke that rolls out along the floor and leaves the body clear. */
  const groundSmoke = (x: number, z: number, n: number, r: number, size: number): void => {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU)
      const sp = rnd(1.2, 2.6) * r
      smoke.add({
        x: x + Math.sin(a) * r * 0.5,
        y: rnd(0.15, 0.45),
        z: z + Math.cos(a) * r * 0.5,
        vx: Math.sin(a) * sp,
        vy: rnd(0.1, 0.45),
        vz: Math.cos(a) * sp,
        life: rnd(1.4, 2.2),
        size: 0.5 * size,
        size1: rnd(1.4, 2) * size,
        c: SMOKE,
        a: 0.5,
        shape: S.smoke,
        drag: 1.8,
        rise: 0.2,
        fade: 1.2,
      })
    }
  }

  // ---------------------------------------------------------------- boss

  const bossBeat = (i: number, x: number, z: number, m: number, reduced: boolean): void => {
    const R = 2.2 // body radius
    const H = 4.2 // body height
    const cy = 2.6
    switch (i) {
      case 0: {
        // The killing blow: a ground shock even if the kill explosion already flashed.
        rings.add({ x, z, r0: 1, r1: 7, life: 0.7, c: HOSTILE_HOT, a: 1.1, th: 0.12, ease: 3.5 })
        rings.add({ x, z, r0: 3, life: 1.1, c: HOSTILE, a: 0.45, shape: G.pool, fade: 2 })
        if (!skipOpen && !reduced) {
          flare(x, cy, z, 2.4, HOSTILE_HOT, 1.6, 0.12)
          spray(x, cy, z, Math.round(30 * m), 11, BOSS, 0.9, 7)
        }
        break
      }
      case 1:
      case 2:
      case 3:
      case 4:
      case 5: {
        // Stuttering secondary ruptures across the hull, each a little stronger.
        const [ox, oy, oz] = anchor(i, R, H)
        const k = 0.6 + 0.15 * i
        const px = x + ox
        const pz = z + oz
        flare(px, oy, pz, (reduced ? 0.6 : 0.9) * k, FIRE, reduced ? 0.9 : 1.7, 0.1)
        spray(px, oy, pz, Math.round(14 * k * m) + 2, 8, BOSS, 0.7, 5)
        debris(px, oy, pz, Math.round(4 * k * m) + 1, 5, 6)
        rings.add({ x: px, z: pz, r0: 0.2, r1: 1.8 * k, life: 0.3, c: FIRE, a: 0.8, th: 0.05 })
        if (!reduced && high) bolt(px, oy, pz, x + rnd(-0.6, 0.6), cy, z + rnd(-0.6, 0.6), 0.7, 0.1)
        break
      }
      case 6: {
        // Implosion: a ground ring closes on the core while light pulls inward.
        rings.add({ x, z, r0: 6, r1: 0.6, life: 0.32, c: HOSTILE_HOT, a: 1.2, th: 0.1, ease: 2, fade: 0.6 })
        rings.add({ x, z, r0: 4.5, r1: 0.4, life: 0.32, c: WHITE, a: 0.5, th: 0.04, ease: 2, fade: 0.6 })
        sparks.add({
          x,
          y: cy,
          z,
          life: 0.32,
          size: 0.4,
          size1: 1.3,
          c: HOSTILE,
          c1: WHITE,
          a: reduced ? 0.8 : 1.5,
          shape: S.orb,
          rise: 0.25,
          fade: 0.5,
        })
        break
      }
      case 7: {
        // Release: brief core flash, thin skyward shaft, wide low shockwaves.
        flare(x, cy, z, reduced ? 2 : 3.2, HOSTILE_HOT, reduced ? 1 : 2, 0.14)
        sparks.add({
          x,
          y: 0,
          z,
          ax: 0,
          ay: 14,
          az: 0,
          life: reduced ? 0.5 : 0.7,
          size: 0.9,
          size1: 0.15,
          c: WHITE,
          c1: HOSTILE,
          a: reduced ? 1 : 2,
          shape: S.shaft,
          tail: 1,
          fade: 1.4,
        })
        rings.add({ x, z, r0: 0.8, r1: 11, life: 0.8, c: HOSTILE_HOT, a: 1.6, th: 0.22, ease: 4 })
        rings.add({ x, z, r0: 0.5, r1: 8, life: 0.6, delay: 0.08, c: WHITE, a: 0.7, th: 0.06, ease: 4 })
        rings.add({ x, z, r0: 12, life: 0.45, delay: 0.75, c: HOSTILE, a: 0.5, th: 0.05 })
        rings.add({ x, z, r0: 5.5, life: 0.5, c: FIRE, a: 0.9, shape: G.pool })
        rings.add({ x, z, r0: 3.2, life: 2.4, c: EMBER, a: 0.5, shape: G.pool, fade: 1.6 })
        rings.add({ x, z, r0: 3.6, life: 12, c: SCORCH, a: 0.9, shape: G.scorch, extra: 1, fade: 0.5 })
        spray(x, cy * 0.7, z, Math.round(70 * m) + 8, 16, BOSS, 1.1, 9)
        debris(x, 1.2, z, Math.round(26 * m) + 4, 9, 10)
        // Hot globs that arc out and smoulder where they land.
        for (let j = 0; j < Math.round(14 * m) + 3; j++) {
          const a = rnd(0, TAU)
          const sp = rnd(4, 9)
          sparks.add({
            x,
            y: cy * 0.6,
            z,
            vx: Math.sin(a) * sp,
            vy: rnd(3, 8),
            vz: Math.cos(a) * sp,
            life: rnd(1.2, 1.9),
            size: rnd(0.06, 0.1),
            size1: 0.02,
            c: FIRE,
            c1: EMBER,
            a: 1.4,
            shape: S.orb,
            grav: -14,
            bounce: 0.2,
            drag: 1,
          })
        }
        groundSmoke(x, z, Math.round(10 * m) + 3, 2.4, 1.6)
        break
      }
    }
  }

  const BOSS_BEATS = [0, 0.28, 0.52, 0.74, 0.92, 1.08, 1.32, 1.62] as const

  const bossFlow = (x: number, z: number, t: number, dt: number, m: number, reduced: boolean): void => {
    const cy = 2.6
    if (t < 1.62) {
      // Gathering: motes spiral in from the hull toward the core, accelerating.
      const ramp = clamp(t / 1.5, 0, 1)
      acc += dt * (reduced ? 14 : 46) * m * (0.4 + ramp)
      while (acc >= 1) {
        acc -= 1
        const a = rnd(0, TAU)
        const r = rnd(1.8, 3.4)
        const y = rnd(0.6, 4.2)
        const inv = 1 / rnd(0.35, 0.6)
        sparks.add({
          x: x + Math.sin(a) * r,
          y,
          z: z + Math.cos(a) * r,
          vx: (-Math.sin(a) * r + Math.cos(a) * 1.2) * inv,
          vy: (cy - y) * inv,
          vz: (-Math.cos(a) * r - Math.sin(a) * 1.2) * inv,
          life: 1 / inv,
          size: rnd(0.03, 0.05),
          size1: 0.012,
          c: HOSTILE_HOT,
          c1: WHITE,
          a: 1.3,
          shape: S.spark,
          stretch: 0.04,
          rise: 0.08,
        })
      }
      // Crackle over the body, sparse and short.
      if (!reduced && Math.random() < dt * 7 * ramp) {
        const a = rnd(0, TAU)
        bolt(x + Math.sin(a) * 2, rnd(0.8, 4), z + Math.cos(a) * 2, x, cy, z, 0.6, 0.08)
      }
    } else {
      // Aftermath: thin embers lift off the wreck; heat shimmer on the floor.
      const fall = clamp(1 - (t - 1.62) / 1, 0, 1)
      acc += dt * (reduced ? 8 : 22) * m * fall
      while (acc >= 1) {
        acc -= 1
        const a = rnd(0, TAU)
        const r = rnd(0, 2.6)
        sparks.add({
          x: x + Math.sin(a) * r,
          y: rnd(0.2, 2.4),
          z: z + Math.cos(a) * r,
          vx: rnd(-0.4, 0.4),
          vy: rnd(1, 2.6),
          vz: rnd(-0.4, 0.4),
          life: rnd(0.9, 1.6),
          size: rnd(0.022, 0.036),
          c: FIRE,
          c1: EMBER,
          a: 1.2,
          shape: S.orb,
          drag: 0.6,
          jitter: reduced ? 0 : 0.1,
          fade: 1,
        })
      }
    }
  }

  // ---------------------------------------------------------------- pilot

  const pilotBeat = (i: number, x: number, z: number, m: number, reduced: boolean): void => {
    const cy = 1.1
    switch (i) {
      case 0: {
        // Critical hit: armour sheds, a red warning ring under the frame.
        rings.add({ x, z, r0: 0.4, r1: 3, life: 0.45, c: HOSTILE, a: 1.1, th: 0.07 })
        rings.add({ x, z, r0: 1.6, life: 0.9, c: HOSTILE, a: 0.35, shape: G.pool, fade: 2 })
        if (!reduced) flare(x, cy, z, 0.9, HOSTILE, 1.6, 0.1)
        spray(x, cy, z, Math.round(16 * m) + 3, 8, PILOT, 0.6, 5)
        debris(x, cy, z, Math.round(5 * m) + 1, 4, 5)
        break
      }
      case 1:
      case 2:
      case 3: {
        // Systems short one by one: small pops at joints with a dying flicker.
        const [ox, oy, oz] = anchor(i, 0.7, 1.8)
        const px = x + ox
        const pz = z + oz
        flare(px, oy, pz, reduced ? 0.35 : 0.5, i === 3 ? FIRE : CYAN_HOT, reduced ? 0.8 : 1.5, 0.08)
        spray(px, oy, pz, Math.round(9 * m) + 2, 6, PILOT, 0.55, 4)
        if (!reduced) {
          const a = rnd(0, TAU)
          bolt(px, oy, pz, px + Math.sin(a) * 1.1, 0.05, pz + Math.cos(a) * 1.1, 0.7, 0.09)
        }
        break
      }
      case 4: {
        // Reactor breach: compact blast, debris, shock along the floor.
        flare(x, cy, z, reduced ? 1.2 : 1.8, CYAN_HOT, reduced ? 1 : 2, 0.12)
        sparks.add({
          x,
          y: cy,
          z,
          life: 0.26,
          size: 0.7,
          size1: 1.4,
          c: [1.0, 0.85, 0.7],
          c1: CYAN,
          a: reduced ? 0.8 : 1.3,
          shape: S.orb,
          fade: 2,
        })
        rings.add({ x, z, r0: 0.4, r1: 5.5, life: 0.6, c: CYAN_HOT, a: 1.4, th: 0.13, ease: 4 })
        rings.add({ x, z, r0: 0.3, r1: 3.8, life: 0.45, delay: 0.06, c: WHITE, a: 0.6, th: 0.04 })
        rings.add({ x, z, r0: 2.4, life: 0.4, c: FIRE, a: 0.7, shape: G.pool })
        rings.add({ x, z, r0: 1.6, life: 1.8, c: EMBER, a: 0.4, shape: G.pool, fade: 1.8 })
        rings.add({ x, z, r0: 1.8, life: 10, c: SCORCH, a: 0.85, shape: G.scorch, extra: 1, fade: 0.5 })
        spray(x, cy, z, Math.round(36 * m) + 6, 12, PILOT, 0.9, 7)
        debris(x, cy, z, Math.round(14 * m) + 3, 7, 8)
        groundSmoke(x, z, Math.round(6 * m) + 2, 1.2, 1)
        break
      }
      case 5: {
        // Signal lost: one last faint pulse leaves the frame and fades out.
        rings.add({ x, z, r0: 0.3, r1: 2.6, life: 0.7, c: DECAY, a: 0.7, th: 0.05, ease: 2 })
        sparks.add({
          x,
          y: cy + 0.3,
          z,
          life: 0.5,
          size: 0.35,
          size1: 0.05,
          c: CYAN_HOT,
          c1: DECAY,
          a: 1,
          shape: S.flare,
          fade: 1.5,
        })
        break
      }
    }
  }

  const PILOT_BEATS = [0, 0.3, 0.55, 0.78, 1.05, 1.9] as const

  const pilotFlow = (x: number, z: number, t: number, dt: number, m: number, reduced: boolean): void => {
    if (t < 1.05) {
      // Energy drains out of the frame and sinks into the floor.
      acc += dt * (reduced ? 10 : 30) * m
      while (acc >= 1) {
        acc -= 1
        const a = rnd(0, TAU)
        const r = rnd(0.15, 0.8)
        sparks.add({
          x: x + Math.sin(a) * r,
          y: rnd(0.6, 1.9),
          z: z + Math.cos(a) * r,
          vx: Math.sin(a) * 0.4,
          vy: rnd(-2.2, -1),
          vz: Math.cos(a) * 0.4,
          life: rnd(0.35, 0.6),
          size: rnd(0.025, 0.04),
          c: CYAN_HOT,
          c1: DECAY,
          a: 1.2,
          shape: S.soft,
          fade: 1,
        })
      }
      if (!reduced && Math.random() < dt * 5) {
        const a = rnd(0, TAU)
        bolt(x, rnd(0.6, 1.6), z, x + Math.sin(a) * 0.9, rnd(0.2, 1.8), z + Math.cos(a) * 0.9, 0.55, 0.07)
      }
    } else {
      // Wreck smoulders: a thin smoke thread and slow embers.
      const fall = clamp(1 - (t - 1.05) / 1.5, 0, 1)
      acc += dt * (reduced ? 5 : 12) * m * fall
      while (acc >= 1) {
        acc -= 1
        if (Math.random() < 0.3)
          smoke.add({
            x: x + rnd(-0.3, 0.3),
            y: rnd(0.6, 1.2),
            z: z + rnd(-0.3, 0.3),
            vx: rnd(-0.2, 0.2),
            vy: rnd(0.8, 1.4),
            vz: rnd(-0.2, 0.2),
            life: rnd(1.2, 1.8),
            size: 0.25,
            size1: rnd(0.8, 1.2),
            c: SMOKE,
            a: 0.4,
            shape: S.smoke,
            drag: 0.8,
            rise: 0.2,
          })
        else
          sparks.add({
            x: x + rnd(-0.6, 0.6),
            y: rnd(0.3, 1.4),
            z: z + rnd(-0.6, 0.6),
            vx: rnd(-0.3, 0.3),
            vy: rnd(0.6, 1.6),
            vz: rnd(-0.3, 0.3),
            life: rnd(0.8, 1.3),
            size: rnd(0.02, 0.03),
            c: FIRE,
            c1: EMBER,
            a: 1.1,
            shape: S.orb,
            drag: 0.6,
            fade: 1,
          })
      }
    }
  }

  return (won, x, z, elapsed, reduced) => {
    if (!Number.isFinite(elapsed) || !Number.isFinite(x) || !Number.isFinite(z)) return
    const t = Math.max(0, elapsed)
    if (prev < 0 || t < prev) {
      // A new sequence.
      prev = -1e-6
      acc = 0
      seed = Math.random()
      skipOpen = won && d.recentBlast(x, z)
    }
    // Spawn budget: quality scale, trimmed for reduced motion.
    const m = q * (reduced ? 0.4 : 1)
    const beats = won ? BOSS_BEATS : PILOT_BEATS
    const beat = won ? bossBeat : pilotBeat
    for (let i = 0; i < beats.length; i++) {
      const b = beats[i] ?? 0
      if (b > prev && b <= t) beat(i, x, z, m, reduced)
    }
    // Continuous emission covers the elapsed real time, capped so a long stall
    // doesn't dump a burst of stale particles.
    const dt = Math.min(Math.max(0, t - Math.max(prev, 0)), 0.1)
    if (dt > 0) (won ? bossFlow : pilotFlow)(x, z, t, dt, m, reduced)
    prev = t
  }
}
