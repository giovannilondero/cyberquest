import type { Decals, Sprites } from './batch.ts'
import { G } from './batch.ts'

export type Rgb = readonly [number, number, number]

/** Spawn description; every omitted field takes a neutral default. */
export interface Spark {
  x: number
  y: number
  z: number
  vx?: number
  vy?: number
  vz?: number
  life: number
  size: number
  size1?: number
  c: Rgb
  c1?: Rgb
  a?: number
  shape?: number
  drag?: number
  grav?: number
  /** Tail length in seconds of velocity (velocity streak). */
  stretch?: number
  /** Fixed tail axis instead of velocity streak. */
  ax?: number
  ay?: number
  az?: number
  tail?: number
  bounce?: number
  jitter?: number
  /** Intensity falloff exponent over life. */
  fade?: number
  /** Fade-in seconds. */
  rise?: number
}

class Particle {
  x = 0
  y = 0
  z = 0
  vx = 0
  vy = 0
  vz = 0
  age = 0
  life = 0
  s0 = 0
  s1 = 0
  r0 = 0
  g0 = 0
  b0 = 0
  r1 = 0
  g1 = 0
  b1 = 0
  a = 0
  shape = 0
  drag = 0
  grav = 0
  stretch = 0
  ax = 0
  ay = 0
  az = 0
  fixed = false
  tail = 0
  bounce = 0
  jitter = 0
  fade = 1.5
  rise = 0
  seed = 0
}

export class Particles {
  private readonly pool: Particle[] = []
  private readonly free: number[] = []
  private cursor = 0
  /** One past the highest slot that may be live: free slots are reused lowest first, so this stays low. */
  private end = 0
  alive = 0

  constructor(capacity: number) {
    for (let i = 0; i < capacity; i++) {
      this.pool.push(new Particle())
      this.free.push(capacity - 1 - i)
    }
  }

  add(s: Spark): void {
    const n = this.pool.length
    if (n === 0) return
    const slot = this.free.pop()
    let index: number
    if (slot !== undefined) {
      index = slot
      this.alive++
    } else {
      // Saturated: recycle the slot under the cursor (roughly the oldest).
      index = this.cursor
      this.cursor = (this.cursor + 1) % n
    }
    const p = this.pool[index]
    if (p === undefined) return
    if (index >= this.end) this.end = index + 1
    const c1 = s.c1 ?? s.c
    p.x = s.x
    p.y = s.y
    p.z = s.z
    p.vx = s.vx ?? 0
    p.vy = s.vy ?? 0
    p.vz = s.vz ?? 0
    p.age = 0
    p.life = Math.max(s.life, 0.001)
    p.s0 = s.size
    p.s1 = s.size1 ?? s.size
    p.r0 = s.c[0]
    p.g0 = s.c[1]
    p.b0 = s.c[2]
    p.r1 = c1[0]
    p.g1 = c1[1]
    p.b1 = c1[2]
    p.a = s.a ?? 1
    p.shape = s.shape ?? 1
    p.drag = s.drag ?? 0
    p.grav = s.grav ?? 0
    p.stretch = s.stretch ?? 0
    p.ax = s.ax ?? 0
    p.ay = s.ay ?? 0
    p.az = s.az ?? 0
    p.fixed = s.ax !== undefined || s.ay !== undefined || s.az !== undefined
    p.tail = s.tail ?? (p.stretch > 0 || p.fixed ? 1 : 0)
    p.bounce = s.bounce ?? 0
    p.jitter = s.jitter ?? 0
    p.fade = s.fade ?? 1.5
    p.rise = s.rise ?? 0
    p.seed = Math.random()
  }

  update(dt: number, out: Sprites): void {
    if (this.alive === 0) return
    let alive = 0
    let end = 0
    const pool = this.pool
    for (let i = 0; i < this.end; i++) {
      const p = pool[i]
      if (p === undefined || p.age >= p.life) continue
      p.age += dt
      if (p.age >= p.life) {
        this.free.push(i)
        continue
      }
      alive++
      end = i + 1
      if (p.drag > 0) {
        const k = Math.exp(-p.drag * dt)
        p.vx *= k
        p.vy *= k
        p.vz *= k
      }
      p.vy += p.grav * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      if (p.bounce > 0 && p.y < 0.03 && p.vy < 0) {
        p.y = 0.03
        p.vy = -p.vy * p.bounce
        p.vx *= 0.55
        p.vz *= 0.55
      }
      if (p.jitter > 0 && Math.random() < dt * 9) {
        p.x += (Math.random() - 0.5) * p.jitter
        p.z += (Math.random() - 0.5) * p.jitter
        p.y += (Math.random() - 0.5) * p.jitter * 0.5
      }
      const t = p.age / p.life
      let k = p.a * Math.pow(1 - t, p.fade)
      if (p.rise > 0 && p.age < p.rise) k *= p.age / p.rise
      const r = p.r0 + (p.r1 - p.r0) * t
      const g = p.g0 + (p.g1 - p.g0) * t
      const b = p.b0 + (p.b1 - p.b0) * t
      const size = p.s0 + (p.s1 - p.s0) * t
      let ax = p.ax,
        ay = p.ay,
        az = p.az
      if (!p.fixed && p.stretch > 0) {
        ax = -p.vx * p.stretch
        ay = -p.vy * p.stretch
        az = -p.vz * p.stretch
      }
      out.push(p.x, p.y, p.z, ax, ay, az, r, g, b, k, size, p.shape, p.tail, p.seed)
    }
    this.alive = alive
    this.end = end
  }
}

/** Expanding/static ground decal description. */
export interface Wave {
  x: number
  z: number
  r0: number
  r1?: number
  life: number
  delay?: number
  c: Rgb
  a?: number
  shape?: number
  /** Ring thickness in world units. */
  th?: number
  extra?: number
  /** Ease-out power of the radius growth. */
  ease?: number
  fade?: number
  y?: number
}

class Ring {
  x = 0
  z = 0
  y = 0.03
  r0 = 0
  r1 = 0
  age = 0
  life = 0
  delay = 0
  r = 0
  g = 0
  b = 0
  a = 0
  shape = 0
  th = 0
  extra = 0
  ease = 3
  fade = 1.4
}

export class Rings {
  private readonly pool: Ring[] = []
  private cursor = 0

  constructor(capacity: number) {
    for (let i = 0; i < capacity; i++) this.pool.push(new Ring())
  }

  add(w: Wave): void {
    const n = this.pool.length
    let p: Ring | undefined
    for (let k = 0; k < n; k++) {
      const q = this.pool[(this.cursor + k) % n]
      if (q !== undefined && q.age >= q.delay + q.life) {
        p = q
        this.cursor = (this.cursor + k + 1) % n
        break
      }
    }
    if (p === undefined) {
      p = this.pool[this.cursor]
      this.cursor = (this.cursor + 1) % n
      if (p === undefined) return
    }
    p.x = w.x
    p.z = w.z
    p.y = w.y ?? 0.03
    p.r0 = w.r0
    p.r1 = w.r1 ?? w.r0
    p.age = 0
    p.life = Math.max(w.life, 0.001)
    p.delay = w.delay ?? 0
    p.r = w.c[0]
    p.g = w.c[1]
    p.b = w.c[2]
    p.a = w.a ?? 1
    p.shape = w.shape ?? G.ring
    p.th = w.th ?? 0.08
    p.extra = w.extra ?? Math.random()
    p.ease = w.ease ?? 3
    p.fade = w.fade ?? 1.4
  }

  update(dt: number, glow: Decals, dark: Decals): void {
    for (const p of this.pool) {
      if (p.age >= p.delay + p.life) continue
      p.age += dt
      if (p.age < p.delay || p.age >= p.delay + p.life) continue
      const t = (p.age - p.delay) / p.life
      const e = 1 - Math.pow(1 - t, p.ease)
      const radius = p.r0 + (p.r1 - p.r0) * e
      const k = p.a * Math.pow(1 - t, p.fade)
      if (p.shape === G.scorch)
        dark.push(
          p.x,
          p.y - 0.01,
          p.z,
          p.r,
          p.g,
          p.b,
          k,
          radius,
          p.shape,
          0,
          p.extra * Math.max(0, 1 - t * 6),
        )
      else glow.push(p.x, p.y, p.z, p.r, p.g, p.b, k, radius, p.shape, p.th / Math.max(radius, 0.01), p.extra)
    }
  }
}
