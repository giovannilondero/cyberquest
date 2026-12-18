/** Canvas and post-processing targets share physical pixels, including at fractional OS scales. */
export function renderSize(
  width: number,
  height: number,
  dpr: number,
  high: boolean,
  scale: number,
  limit: number,
) {
  const budget = high ? 5_760_000 : 2_073_600
  const ratio =
    Math.min(dpr, 2, Math.sqrt(budget / (width * height)), limit / Math.max(width, height)) * scale
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) }
}

const levels = [1, 0.875, 0.75] as const

/** Only keep a resolution cut when it actually helps. A display capped at
 * 30 Hz has the same frame interval at every resolution. */
export class AutoResolution {
  private level = 0
  private samples = 0
  private elapsed = 0
  private trial = 0
  private fastWindows = 0
  private blocked = false

  get scale() {
    return levels[this.level]!
  }

  update(dt: number) {
    if (dt <= 0 || dt >= 0.1) return false
    this.elapsed += dt
    if (++this.samples < 60) return false
    const average = this.elapsed / this.samples
    this.elapsed = this.samples = 0
    if (this.trial) {
      const improved = average < this.trial * 0.93
      this.trial = 0
      if (!improved) {
        this.level--
        this.blocked = true
        return true
      }
    }
    if (average < 0.024) this.blocked = false
    this.fastWindows = average < 0.019 ? this.fastWindows + 1 : 0
    if (this.fastWindows >= 3 && this.level > 0) {
      this.level--
      this.fastWindows = 0
      return true
    }
    if (average > 0.027 && !this.blocked && this.level < levels.length - 1) {
      this.trial = average
      this.level++
      return true
    }
    return false
  }
}
