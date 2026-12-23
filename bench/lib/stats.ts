// Summaries shared by the runner, the scenarios and the compare tool.

/** One metric over the repetitions of a measurement: lower is always better. */
export interface Stat {
  median: number | null
  min: number | null
  max: number | null
  /** Repetitions that produced a value. */
  n: number
}

/** One repetition: metric name to value (`null` when the metric is unavailable, e.g. no GPU timer). */
export type Sample = Record<string, number | null>

const round = (value: number) => Number(value.toPrecision(6))

/** Nearest-rank percentile of an ascending array. */
export function percentile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return Number.NaN
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]!
}

export function mean(values: readonly number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : Number.NaN
}

export function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** p50/p95/p99/max/mean of a per-frame series, flattened under `prefix`. */
export function distribution(
  prefix: string,
  values: readonly number[],
  keys = ['p50', 'p95', 'p99', 'max', 'mean'],
) {
  const sorted = values.toSorted((a, b) => a - b)
  const all: Record<string, number> = {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted.at(-1) ?? Number.NaN,
    mean: mean(sorted),
  }
  const out: Sample = {}
  for (const key of keys) out[`${prefix}.${key}`] = values.length ? round(all[key]!) : null
  return out
}

/** Median, min and max of every metric over the repetitions. */
export function aggregate(samples: readonly Sample[]): Record<string, Stat> {
  const keys = [...new Set(samples.flatMap((s) => Object.keys(s)))]
  const out: Record<string, Stat> = {}
  for (const key of keys) {
    const values = samples
      .map((s) => s[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    out[key] = values.length
      ? {
          median: round(median(values)),
          min: round(Math.min(...values)),
          max: round(Math.max(...values)),
          n: values.length,
        }
      : { median: null, min: null, max: null, n: 0 }
  }
  return out
}
