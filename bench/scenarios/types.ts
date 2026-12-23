import type { Stat } from '../lib/stats.ts'

/** One build under test: the current checkout, or the `--against` reference. */
export interface Variant {
  /** `head` (the checkout) or `base` (the reference). */
  name: string
  /** The production build of the game, served by the real server. */
  gameUrl: string
  gameDir: string
  /** The gameplay lab page (`bench/lab`) built against the same game code. */
  labUrl: string
}

export interface Context {
  /** One variant, or `[base, head]` for a paired comparison. */
  variants: Variant[]
  quick: boolean
  /** Overrides every scenario's number of repetitions (`--reps`). */
  reps?: number
  log: (message: string) => void
}

export interface ScenarioResult {
  /** Every metric is "lower is better" and summarised over the repetitions. */
  metrics: Record<string, Stat>
  /** Metric names worth a line in the docs and in the repeatability report. */
  headline: string[]
  /** Anything else worth keeping in the JSON (settings, raw notes). Not compared. */
  info?: Record<string, unknown>
}

export interface Scenario {
  name: string
  description: string
  /** Part of a plain `pnpm bench` run (otherwise only with `--only=<name>`). */
  default: boolean
  /** One result per variant, in the order of `context.variants`. */
  run(context: Context): Promise<ScenarioResult[]>
}
