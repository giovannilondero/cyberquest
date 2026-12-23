import type { View } from '../game.ts'
import { HZ } from '../sim/catalog.ts'
import type { Presenter } from './interpolate.ts'

// Frame pacing clocks shared by the session loop and bench/pacing.
// Both are pure: time comes in as arguments (milliseconds, the rAF/performance clock).

/**
 * Solo fixed timestep. The accumulator counts simulation ticks owed to the wall clock;
 * whole ticks are drained by the session, the remainder is the presentation fraction.
 */
export class FixedStep {
  /** Ticks owed, including the fraction not simulated yet. */
  elapsed = 0
  #phase = 0.5
  reset() {
    this.elapsed = 0
  }
  /** Adds `dt` seconds of wall time. */
  accumulate(dt: number) {
    this.elapsed += dt * HZ
  }
  get due() {
    return this.elapsed >= 1
  }
  /** Runs every whole tick owed. `step` returns false to stop early (it may reset the clock). */
  drain(step: () => boolean) {
    let ticks = 0
    while (this.elapsed >= 1) {
      this.elapsed--
      ticks++
      if (!step()) break
    }
    return ticks
  }
  /** Fraction of the next tick already elapsed: show `lerp(previous, current, alpha)`. */
  get alpha() {
    return this.elapsed < 0 ? 0 : this.elapsed > 1 ? 1 : this.elapsed
  }
  /**
   * Interpolation shows `alpha` of the way from the previous to the newest tick, so it trails
   * the newest by `1 − alpha` ticks. When the display runs in step with the simulation (60 Hz)
   * the remainder locks wherever it started, often near 0: a full tick late. Call once per
   * drawn frame: it shifts the tick phase so the remainder averages one half, at most 0.2% of
   * a tick per frame (an imperceptible change of pace). The average of the remainders is 0.5
   * at some phase for every refresh rate, so the nudge never accumulates into a speed change.
   */
  settle() {
    this.#phase += (this.alpha - this.#phase) * 0.05
    this.elapsed += Math.max(-0.002, Math.min(0.002, (0.5 - this.#phase) * 0.05))
  }
}

/**
 * rAF timestamps carry scheduling noise, and interpolation would show it as uneven motion.
 * Frames that arrive on the display's cadence (one or a few refresh periods, within 2 ms)
 * advance by exactly that many periods; the smoothed clock is then bled towards the real one
 * (at most 0.25 ms per frame) so it never drifts. Other frames use the raw time.
 */
export class FrameTimer {
  #time = Number.NaN
  #last = Number.NaN
  #period = Number.NaN
  #misses = 0
  /** Seconds between the last two smoothed times (raw after a gap, 0 on the first frame). */
  dt = 0
  reset() {
    this.#time = this.#last = this.#period = Number.NaN
    this.#misses = 0
    this.dt = 0
  }
  /** Smoothed time (ms) for the rAF timestamp `now` (ms). */
  frame(now: number) {
    if (!Number.isFinite(this.#last) || now - this.#last > 250 || now < this.#last) {
      this.dt = Number.isFinite(this.#last) ? Math.max(0, now - this.#last) / 1000 : 0
      this.#last = this.#time = now
      return now
    }
    const raw = now - this.#last
    this.#last = now
    let period = this.#period
    if (!Number.isFinite(period)) period = this.#period = raw > 2 ? raw : Number.NaN
    const n = Math.round(raw / period)
    let step = raw
    if (n >= 1 && n <= 4 && Math.abs(raw - n * period) < Math.min(2, period * 0.15)) {
      this.#period = period += (raw / n - period) * 0.02
      step = n * period
      this.#misses = 0
    } else if (++this.#misses > 8 && raw > 2) {
      // The refresh rate changed (another monitor, a power mode): learn it again.
      this.#period = raw
      this.#misses = 0
    }
    const drift = now - (this.#time + step)
    const time =
      Math.abs(drift) > 20 ? now : this.#time + step + Math.max(-0.25, Math.min(0.25, drift * 0.05))
    this.dt = Math.max(0, time - this.#time) / 1000
    return (this.#time = time)
  }
}

/** The last few simulated ticks, addressed by tick number. */
export class SnapshotRing {
  readonly #views: (View | undefined)[]
  constructor(size = 32) {
    this.#views = Array.from({ length: size }, () => undefined)
  }
  put(view: View) {
    this.#views[view.tick % this.#views.length] = view
  }
  get(tick: number): View | undefined {
    if (tick < 0) return undefined
    const view = this.#views[tick % this.#views.length]
    return view?.tick === tick ? view : undefined
  }
  clear() {
    this.#views.fill(undefined)
  }
  get size() {
    return this.#views.length
  }
}

export interface PlayoutOptions {
  /** Lowest and highest delay behind the stream's on-time line, in ticks. One tick is the interpolation itself. */
  minDelay?: number
  maxDelay?: number
  /** Extra headroom over the measured spread, in ticks. */
  margin?: number
  /** Share of arrivals allowed to come later than the delay covers. */
  lateShare?: number
  /** Largest speed change while catching up or falling back (0.1 = ±10%). */
  slew?: number
  /** Jump instead of slewing when this far from the target (ticks): a tab switch, a long stall. */
  snap?: number
  /** Arrivals remembered for the jitter estimate. */
  window?: number
}

/**
 * Co-op playout clock. Authoritative ticks arrive in bursts; the render clock advances at
 * 60 ticks per second of wall time and slews gently towards a target a small adaptive
 * delay behind the stream, so motion stays even while the simulation itself is stepped
 * on arrival.
 *
 * Every arrival gives a sample `tick − now·HZ`: the stream's offset to the wall clock. The
 * highest recent sample is the on-time line (the fastest delivery seen); the spread down to
 * a low quantile is the jitter to absorb. Target = on-time line − (1 + spread + margin),
 * clamped to [minDelay, maxDelay]. The clock never passes the newest tick (it holds instead).
 */
export class Playout {
  readonly minDelay: number
  readonly maxDelay: number
  readonly margin: number
  readonly lateShare: number
  readonly slew: number
  readonly snap: number
  readonly #samples: Float64Array
  readonly #sorted: Float64Array
  #count = 0
  #next = 0
  #lead = 0
  /** Target delay behind the on-time line, in ticks. */
  delay: number
  /** Presentation time in ticks (fractional). NaN until the first frame after an arrival. */
  position = Number.NaN
  #newest = -1

  constructor(options: PlayoutOptions = {}) {
    this.minDelay = options.minDelay ?? 1
    this.maxDelay = options.maxDelay ?? 3
    this.margin = options.margin ?? 0.25
    this.lateShare = options.lateShare ?? 0.05
    this.slew = options.slew ?? 0.1
    this.snap = options.snap ?? 8
    const window = options.window ?? 120
    this.#samples = new Float64Array(window)
    this.#sorted = new Float64Array(window)
    this.delay = this.minDelay
  }

  /** Forget timing and position (a new stream, or a resume after the clock was meaningless). */
  reset() {
    this.#count = this.#next = 0
    this.delay = this.minDelay
    this.position = Number.NaN
    this.#newest = -1
  }

  /** Records that `tick` became available at `now` (ms). */
  arrive(tick: number, now: number) {
    this.#newest = Math.max(this.#newest, tick)
    const samples = this.#samples
    samples[this.#next] = tick - (now * HZ) / 1000
    this.#next = (this.#next + 1) % samples.length
    this.#count = Math.min(this.#count + 1, samples.length)
    const n = this.#count
    const sorted = this.#sorted
    sorted.set(samples)
    sorted.fill(Infinity, n)
    sorted.sort()
    this.#lead = sorted[n - 1]!
    const low = sorted[Math.min(n - 1, Math.floor(n * this.lateShare))]!
    const wanted = 1 + this.#lead - low + this.margin
    this.delay = Math.min(this.maxDelay, Math.max(this.minDelay, wanted))
  }

  /** Where the clock wants to be at `now` (ms), in ticks. */
  target(now: number) {
    return (now * HZ) / 1000 + this.#lead - this.delay
  }

  /**
   * Advances by `dt` seconds of wall time at `now` (ms) and returns the presentation time in
   * ticks, never beyond `newest` (the last simulated tick) nor before `oldest` (the oldest kept).
   */
  frame(now: number, dt: number, newest: number, oldest = newest - 30) {
    if (this.#count === 0) return (this.position = newest)
    const target = this.target(now)
    let position = this.position
    if (!Number.isFinite(position) || Math.abs(target - position) > this.snap) position = target
    else {
      const step = dt * HZ
      const limit = step * this.slew
      position += step
      // Close the gap with a quarter-second time constant, within the speed limit.
      const correction = (target - position) * (1 - Math.exp(-dt / 0.25))
      position += Math.max(-limit, Math.min(limit, correction))
    }
    position = Math.min(newest, Math.max(oldest, position))
    return (this.position = position)
  }

  get newest() {
    return this.#newest
  }
}

/**
 * The view to draw at `position` (fractional ticks, at most `newest.tick`): bodies between the
 * two kept ticks around it, every other field from `newest`. Solo passes `tick − 1 + alpha`,
 * co-op the playout clock. Falls back to `newest` when the needed tick is no longer kept.
 */
export function presentAt(presenter: Presenter, ring: SnapshotRing, newest: View, position: number): View {
  const base = Math.min(Math.floor(position), newest.tick - 1)
  const to = base + 1 >= newest.tick ? newest : ring.get(base + 1)
  if (!to) return newest
  return presenter.present(ring.get(base), to, position - base, newest)
}
