/**
 * Quality governor of the `auto` profile.
 *
 * It watches the measured interval between frames and moves along a ladder of
 * settings: render scale (a fraction of the resolution `renderSize` picks) and
 * shadow quality. Resolution moves in small steps; shadows step down from full
 * to half-rate updates, to a coarser map, to off, interleaved with the scale.
 *
 * - Overloaded (the median frame of a window is slower than ~51 fps): step down,
 *   several levels at once when far behind, so a very slow device reaches a usable
 *   setting within a few frames.
 * - A step down must pay off. With vsync a GPU-bound frame shows the same interval
 *   until it fits the next refresh, so a step that is not clearly faster is followed
 *   once by the lowest step. If even that is not faster, the frame rate is capped by
 *   something else (a 30 Hz display, the CPU): the earlier step comes back and
 *   further steps down wait until frames get fast again.
 * - Headroom (several fast windows in a row): try one level up. If that makes the
 *   game slow again the step is undone, and the next try waits twice as long, so
 *   quality never visibly flips back and forth.
 *
 * Pure logic: `frame(ms)` is fed real frame intervals, unit tests feed traces.
 */

export type ShadowQuality = 'full' | 'half-rate' | 'coarse' | 'off'

export interface QualityStep {
  /** Multiplies the resolution `renderSize` would pick. */
  readonly scale: number
  /**
   * `half-rate` renders the shadow map every other frame, `coarse` also halves its
   * texel density, `off` fades shadows out and stops rendering the map.
   */
  readonly shadows: ShadowQuality
}

export const LADDER: readonly QualityStep[] = [
  { scale: 1, shadows: 'full' },
  { scale: 0.95, shadows: 'full' },
  { scale: 0.9, shadows: 'full' },
  { scale: 0.9, shadows: 'half-rate' },
  { scale: 0.85, shadows: 'half-rate' },
  { scale: 0.8, shadows: 'half-rate' },
  { scale: 0.8, shadows: 'coarse' },
  { scale: 0.75, shadows: 'coarse' },
  { scale: 0.7, shadows: 'coarse' },
  { scale: 0.7, shadows: 'off' },
  { scale: 0.65, shadows: 'off' },
  { scale: 0.6, shadows: 'off' },
  { scale: 0.55, shadows: 'off' },
  { scale: 0.5, shadows: 'off' },
]

/** Median frame slower than this (ms, ~51 fps): overloaded. */
export const SLOW_MS = 19.5
/** Median frame faster than this (ms): headroom. A 60 Hz display delivers 16.7. */
export const FAST_MS = 17.5
/** A step down must make frames at least this much faster to be kept. */
const PAYOFF = 0.93
/** Frames faster than this mean the display is not capped at 30 Hz (any more). */
const UNCAPPED_MS = 24
/** Fast windows in a row before trying a level up. */
const CALM = 3
/** Longest wait between failed tries up, in windows (about four minutes at 60 Hz). */
const MAX_BACKOFF = 1024
/** Each window holds at least this many frames over at least this long... */
const WINDOW_FRAMES = 12
const WINDOW_MS = 250
/** ...unless frames are this slow: then a few are enough to act on. */
const SLOW_WINDOW_FRAMES = 3
const SLOW_WINDOW_MS = 1000
/** Intervals beyond this are pauses (tab switch, breakpoint), not frames. */
const PAUSE_MS = 2000

export class Governor {
  /** Index into LADDER: 0 is full quality. */
  level = 0
  private readonly window: number[] = []
  private elapsed = 0
  /** Median before the last step down, while waiting to see whether it paid off. */
  private downFrom = 0
  /** Level before that step down. */
  private before = 0
  /** The step down did not pay off and the lowest step is being tried. */
  private probing = false
  /** Level before the last step up, while waiting to see whether it held. */
  private upFrom = -1
  /** Steps down are pointless: the frame rate is capped elsewhere. */
  private capped = false
  private calm = 0
  private wait = 0
  private backoff = CALM

  get step(): QualityStep {
    return LADDER[this.level]!
  }

  /** Feeds the interval since the previous frame; true when the step changed. */
  frame(ms: number): boolean {
    if (!(ms > 0) || ms > PAUSE_MS) return false
    this.window.push(ms)
    this.elapsed += ms
    const n = this.window.length
    const full = n >= WINDOW_FRAMES && this.elapsed >= WINDOW_MS
    const slow = n >= SLOW_WINDOW_FRAMES && this.elapsed >= SLOW_WINDOW_MS
    if (!full && !slow) return false
    const median = this.median()
    this.window.length = 0
    this.elapsed = 0
    return this.decide(median)
  }

  /** Forgets the current window and pending checks (after a resize, say); keeps the level. */
  reset() {
    this.window.length = 0
    this.elapsed = 0
    this.downFrom = 0
    this.probing = false
    this.upFrom = -1
    this.calm = 0
  }

  private decide(median: number): boolean {
    if (median < UNCAPPED_MS) this.capped = false
    const lowest = LADDER.length - 1
    if (this.downFrom) {
      const paid = median < this.downFrom * PAYOFF
      if (!paid && !this.probing && this.level < lowest) {
        this.probing = true
        this.level = lowest
        return true
      }
      this.downFrom = 0
      this.probing = false
      if (!paid) {
        this.level = this.before
        this.capped = true
        return true
      }
    }
    if (this.upFrom >= 0) {
      const from = this.upFrom
      this.upFrom = -1
      if (median > SLOW_MS) {
        this.level = from
        this.backoff = Math.min(MAX_BACKOFF, this.backoff * 2)
        this.wait = this.backoff
        this.calm = 0
        return true
      }
      this.backoff = Math.max(CALM, this.backoff / 2)
    }
    if (median > SLOW_MS) {
      this.calm = 0
      if (this.capped || this.level === lowest) return false
      // About one level per 10% over budget.
      const behind = Math.max(1, Math.round(Math.log(median / SLOW_MS) / Math.log(1.1)))
      this.downFrom = median
      this.before = this.level
      this.level = Math.min(lowest, this.level + behind)
      return true
    }
    if (this.wait > 0) this.wait--
    if (median >= FAST_MS) {
      this.calm = 0
      return false
    }
    if (++this.calm < CALM || this.wait > 0 || this.level === 0) return false
    this.calm = 0
    this.upFrom = this.level
    this.level--
    return true
  }

  private median() {
    const w = this.window.sort((a, b) => a - b)
    const mid = w.length >> 1
    return w.length & 1 ? w[mid]! : (w[mid - 1]! + w[mid]!) / 2
  }
}
