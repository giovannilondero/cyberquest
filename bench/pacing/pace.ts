import type { Bullet, Player, View } from '../../src/game.ts'
import { cameraScale } from '../../src/render/framing.ts'
import { createPresenter, SNAP_DISTANCE } from '../../src/render/interpolate.ts'
import { FixedStep, FrameTimer, Playout, presentAt, SnapshotRing } from '../../src/render/playout.ts'
import { HZ } from '../../src/sim/catalog.ts'
import type { Trace } from './record.ts'

// Virtual-clock frame pacing. Both presenters are driven through the production clocks
// (FixedStep, Playout, SnapshotRing, presentAt from src/render/playout.ts). "base" is the
// renderer before interpolation: the newest tick each frame, with bullets extrapolated by
// src/render/fx.ts (re-implemented below, since fx.ts needs three.js).

const TICK_MS = 1000 / HZ
const LOCAL = 1
/** Frames ignored at the start while clocks settle. */
const WARMUP = 30

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** World units → pixels on a 1920×1080 screen at the default zoom (src/render/world.ts sizeBuffers). */
export function pixelsPerUnit(boss: boolean) {
  const aspect = 16 / 9
  const width = Math.max(22.7, Math.min(35, 29 / aspect)) * cameraScale(110, boss) * aspect
  return 1920 / width
}

export interface Display {
  name: string
  hz: number
  /** ± ms of uniform noise on rAF timestamps (presentation still happens on vsync). */
  jitter: number
}
export const displays: Display[] = [
  { name: '59.94 Hz', hz: 59.94, jitter: 0 },
  { name: '60 Hz ±1 ms', hz: 60, jitter: 1 },
  { name: '75 Hz', hz: 75, jitter: 0 },
  { name: '120 Hz', hz: 120, jitter: 0 },
  { name: '144 Hz', hz: 144, jitter: 0 },
  { name: '165 Hz', hz: 165, jitter: 0 },
  { name: '240 Hz', hz: 240, jitter: 0 },
]

export interface Network {
  name: string
  /** One-way latency mean and ± uniform jitter, ms. */
  latency: number
  jitter: number
  /** Chance per tick that delivery stalls for `stall` ms, then everything arrives in a burst. */
  stallChance: number
  stall: number
}
export const networks: Network[] = [
  { name: 'LAN 2±1 ms', latency: 2, jitter: 1, stallChance: 0, stall: 0 },
  { name: 'Wi-Fi 20±8 ms', latency: 20, jitter: 8, stallChance: 0, stall: 0 },
  { name: 'bad 60±25 ms + 120 ms bursts', latency: 60, jitter: 25, stallChance: 0.004, stall: 120 },
]

/** Arrival time (ms) of each trace index at the client; in-order delivery like a WebSocket. */
export function arrivals(count: number, net: Network, seed: number) {
  const random = mulberry32(seed)
  const out = new Float64Array(count)
  let stallEnd = -Infinity,
    previous = -Infinity
  for (let k = 0; k < count; k++) {
    const sent = k * TICK_MS
    if (net.stallChance && sent >= stallEnd && random() < net.stallChance) stallEnd = sent + net.stall
    let at = sent + net.latency + (random() * 2 - 1) * net.jitter
    if (sent < stallEnd) at = Math.max(at, stallEnd + net.latency)
    previous = out[k] = Math.max(previous, at)
  }
  return out
}

interface Group {
  sumSq: number
  sumStep: number
  samples: number
  moving: number
  duplicate: number
  double: number
  worst: number
}
const group = (): Group => ({
  sumSq: 0,
  sumStep: 0,
  samples: 0,
  moving: 0,
  duplicate: 0,
  double: 0,
  worst: 0,
})

export interface Metrics {
  /** RMS of the per-frame displacement error against ideal smooth motion. */
  judderPx: number
  judderPct: number
  /** Moving frames where the entity did not move on screen / moved ≥1.75× the ideal step. */
  duplicatePct: number
  doublePct: number
  /** Largest on-screen step over ideal step among moving frames. */
  worstRatio: number
  samples: number
}
export interface Result {
  trace: string
  display: string
  network?: string
  method: 'base' | 'interp'
  frames: number
  player: Metrics
  bullets: Metrics
  /** Presentation time behind the newest simulated tick, ms. */
  latencyMeanMs: number
  latencyP95Ms: number
  /** Frames where the co-op clock had to hold on the newest tick. */
  holdPct: number
  /** Game pace versus the wall clock over the run, % (0 = real time). */
  pacePct: number
  /** Mean cost of building the presentation view, µs per frame (interp only). */
  presentUs: number
}

function finish(g: Group, px: number): Metrics {
  const rms = g.samples ? Math.sqrt(g.sumSq / g.samples) : 0
  const mean = g.samples ? g.sumStep / g.samples : 0
  return {
    judderPx: rms * px,
    judderPct: mean ? (100 * rms) / mean : 0,
    duplicatePct: g.moving ? (100 * g.duplicate) / g.moving : 0,
    doublePct: g.moving ? (100 * g.double) / g.moving : 0,
    worstRatio: g.worst,
    samples: g.samples,
  }
}

/** Same as src/render/fx.ts: bullets drawn ahead of the newest tick by the time since it arrived. */
class FxExtrapolation {
  #tracks = new Map<number, { x: number; z: number; vx: number; vz: number; tick: number }>()
  #lastTick = -1
  #sinceTick = 0
  #tickGap = 1 / 60
  frame(view: View, rawDt: number, out: Map<number, { x: number; z: number }>) {
    const dt = Math.min(0.1, Math.max(0, rawDt))
    this.#sinceTick += dt
    if (view.tick !== this.#lastTick) {
      if (this.#lastTick >= 0 && view.tick > this.#lastTick)
        this.#tickGap = Math.min(
          0.1,
          Math.max(1 / 240, this.#tickGap + (this.#sinceTick - this.#tickGap) * 0.2),
        )
      this.#lastTick = view.tick
      this.#sinceTick = 0
    }
    const ext = Math.min(this.#sinceTick, this.#tickGap * 1.25)
    out.clear()
    const seen = new Set<number>()
    for (const b of view.bullets) {
      let t = this.#tracks.get(b.id)
      if (!t) this.#tracks.set(b.id, (t = { x: b.x, z: b.z, vx: b.vx, vz: b.vz, tick: view.tick }))
      else if (t.tick !== view.tick) {
        const ticks = view.tick - t.tick
        if (ticks > 0 && ticks < 30) {
          t.vx = (b.x - t.x) / (ticks / 60)
          t.vz = (b.z - t.z) / (ticks / 60)
        }
        t.tick = view.tick
        t.x = b.x
        t.z = b.z
      }
      seen.add(b.id)
      out.set(b.id, { x: b.x + t.vx * ext, z: b.z + t.vz * ext })
    }
    for (const id of this.#tracks.keys()) if (!seen.has(id)) this.#tracks.delete(id)
  }
}

/** Ideal (continuous) trajectory of the recorded ticks. */
class Ideal {
  readonly #views: View[]
  readonly #bullets: Map<number, Bullet>[]
  constructor(views: View[]) {
    this.#views = views
    this.#bullets = views.map((v) => new Map(v.bullets.map((b) => [b.id, b])))
  }
  #at(tau: number) {
    const i = Math.max(0, Math.min(this.#views.length - 2, Math.floor(tau)))
    return { i, f: Math.max(0, Math.min(1, tau - i)) }
  }
  player(tau: number) {
    const { i, f } = this.#at(tau)
    const a = local(this.#views[i]!),
      b = local(this.#views[i + 1]!)
    if ((b.x - a.x) ** 2 + (b.z - a.z) ** 2 > SNAP_DISTANCE ** 2) return undefined
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }
  }
  bullet(tau: number, id: number) {
    const { i, f } = this.#at(tau)
    const a = this.#bullets[i]!.get(id),
      b = this.#bullets[i + 1]!.get(id)
    if (!a || !b) return undefined
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }
  }
}

const local = (view: View) => view.players.find((p) => p.id === LOCAL) as Player

interface Frame {
  /** Vsync time (ms) and the trace index shown (fractional), newest index available. */
  vsync: number
  shown: number
  newest: number
  held: boolean
  player: { x: number; z: number }
  bullets: Map<number, { x: number; z: number }>
}

/** Runs one presenter over the trace and records what each frame shows. */
function play(
  trace: Trace,
  display: Display,
  method: 'base' | 'interp',
  seed: number,
  net?: Network,
): { frames: Frame[]; presentUs: number } {
  const views = trace.views
  const random = mulberry32(seed)
  const period = 1000 / display.hz
  const arrive = net ? arrivals(views.length, net, seed ^ 0x5eed) : undefined
  const clock = new FixedStep()
  const playout = new Playout()
  const ring = new SnapshotRing()
  const presenter = createPresenter()
  const timer = new FrameTimer()
  const fx = new FxExtrapolation()
  const frames: Frame[] = []
  let index = 0,
    delivered = 0,
    last = 0,
    presentMs = 0
  ring.put(views[0]!)
  if (net) playout.arrive(views[0]!.tick, arrive![0]!)
  const start = net ? arrive![0]! : 0
  for (let f = 0; ; f++) {
    const vsync = start + f * period
    const stamp = vsync + (random() * 2 - 1) * display.jitter
    // Same as src/session.ts render(): raw rAF deltas before, the smoothed clock with interpolation.
    const now = method === 'interp' ? timer.frame(stamp) : stamp
    const dt = !last
      ? 0
      : method === 'interp'
        ? Math.min(0.1, timer.dt)
        : Math.min(0.1, (stamp - last) / 1000)
    last = stamp
    if (net) {
      // Frames arrive between animation frames; each one is simulated (and timed) on arrival.
      while (delivered + 1 < views.length && arrive![delivered + 1]! <= now) {
        delivered++
        index = delivered
        ring.put(views[index]!)
        playout.arrive(views[index]!.tick, arrive![index]!)
      }
      if (delivered + 1 >= views.length) break
    } else {
      clock.accumulate(dt)
      clock.drain(() => {
        index++
        ring.put(views[index]!)
        return true
      })
      if (method === 'interp') clock.settle()
      if (index + 1 >= views.length) break
    }
    const newest = views[index]!
    const t0 = views[0]!.tick
    if (method === 'base') {
      const bullets = new Map<number, { x: number; z: number }>()
      fx.frame(newest, dt, bullets)
      const p = local(newest)
      frames.push({ vsync, shown: index, newest: index, held: false, player: { x: p.x, z: p.z }, bullets })
      continue
    }
    const begin = performance.now()
    const position = net
      ? playout.frame(now, dt, newest.tick, newest.tick - ring.size + 2)
      : newest.tick - 1 + clock.alpha
    const shown = presentAt(presenter, ring, newest, position)
    presentMs += performance.now() - begin
    const p = local(shown)
    const bullets = new Map<number, { x: number; z: number }>()
    for (const b of shown.bullets) bullets.set(b.id, { x: b.x, z: b.z })
    frames.push({
      vsync,
      shown: Math.min(position, newest.tick) - t0,
      newest: index,
      held: !!net && position >= newest.tick,
      player: { x: p.x, z: p.z },
      bullets,
    })
  }
  return { frames, presentUs: frames.length ? (presentMs * 1000) / frames.length : 0 }
}

export function measure(
  trace: Trace,
  display: Display,
  method: 'base' | 'interp',
  seed: number,
  net?: Network,
): Result {
  const { frames, presentUs } = play(trace, display, method, seed, net)
  const ideal = new Ideal(trace.views)
  const used = frames.slice(WARMUP)
  // Constant delay and a constant pace (the solo phase lock runs a 59.94 Hz display at 59.94
  // ticks per second) are not judder: the ideal clock is the least-squares line through the
  // shown times, so judder is uneven motion only.
  const n = used.length
  const mx = used.reduce((s, f) => s + f.vsync, 0) / n
  const my = used.reduce((s, f) => s + f.shown, 0) / n
  let sxy = 0,
    sxx = 0
  for (const f of used) {
    sxy += (f.vsync - mx) * (f.shown - my)
    sxx += (f.vsync - mx) ** 2
  }
  const rate = sxy / sxx
  const tau = (f: Frame) => my + (f.vsync - mx) * rate
  const player = group(),
    bullets = group()
  const moving = 0.75 / display.hz
  const sample = (g: Group, sx: number, sz: number, ix: number, iz: number) => {
    const step = Math.hypot(ix, iz)
    const shown = Math.hypot(sx, sz)
    g.sumSq += (sx - ix) ** 2 + (sz - iz) ** 2
    g.sumStep += step
    g.samples++
    if (step < moving) return
    g.moving++
    const ratio = shown / step
    if (ratio < 0.1) g.duplicate++
    if (ratio >= 1.75) g.double++
    g.worst = Math.max(g.worst, ratio)
  }
  for (let i = 1; i < used.length; i++) {
    const f = used[i]!,
      e = used[i - 1]!
    const a = ideal.player(tau(e)),
      b = ideal.player(tau(f))
    if (a && b) sample(player, f.player.x - e.player.x, f.player.z - e.player.z, b.x - a.x, b.z - a.z)
    for (const [id, now] of f.bullets) {
      const before = e.bullets.get(id)
      if (!before) continue
      const p = ideal.bullet(tau(e), id),
        q = ideal.bullet(tau(f), id)
      if (p && q) sample(bullets, now.x - before.x, now.z - before.z, q.x - p.x, q.z - p.z)
    }
  }
  const latency = used.map((f) => (f.newest - f.shown) * TICK_MS).sort((x, y) => x - y)
  const px = pixelsPerUnit(trace.boss)
  return {
    trace: trace.name,
    display: display.name,
    ...(net ? { network: net.name } : {}),
    method,
    frames: used.length,
    player: finish(player, px),
    bullets: finish(bullets, px),
    latencyMeanMs: latency.reduce((s, x) => s + x, 0) / latency.length,
    latencyP95Ms: latency[Math.floor(latency.length * 0.95)] ?? 0,
    holdPct: (100 * used.filter((f) => f.held).length) / used.length,
    pacePct: (rate * TICK_MS - 1) * 100,
    presentUs,
  }
}
