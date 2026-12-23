import { aggregate, type Sample, type Stat } from './stats.ts'
import type { Context, Variant } from '../scenarios/types.ts'

/**
 * Measures every case `reps` times on every variant (one build, or base and head
 * with `--against`). Repetitions are the outer loop, so slow drift of the machine
 * spreads over all cases; inside, the variants run back to back in alternating
 * order (A B, then B A), so interference from other work hits both builds alike.
 * Returns, per variant, the samples of each case.
 */
export async function repeat<C extends { name: string }>(
  context: Context,
  cases: readonly C[],
  reps: number,
  measure: (variant: Variant, c: C) => Promise<Sample>,
  describe: (sample: Sample) => string,
): Promise<Map<string, Sample[]>[]> {
  const results = context.variants.map(() => new Map<string, Sample[]>())
  for (let rep = 0; rep < reps; rep++) {
    for (const c of cases) {
      const order = context.variants.map((_, i) => i)
      if (rep % 2) order.reverse()
      for (const i of order) {
        const variant = context.variants[i]!
        const sample = await measure(variant, c)
        results[i]!.set(c.name, [...(results[i]!.get(c.name) ?? []), sample])
        const tag = context.variants.length > 1 ? ` [${variant.name}]` : ''
        context.log(`${c.name || 'run'} #${rep + 1}${tag}: ${describe(sample)}`)
      }
    }
  }
  return results
}

/** `<case>/<metric>` statistics of every case (just `<metric>` for an unnamed case). */
export function collect(samples: Map<string, Sample[]>): Record<string, Stat> {
  const metrics: Record<string, Stat> = {}
  for (const [name, list] of samples)
    for (const [metric, stat] of Object.entries(aggregate(list)))
      metrics[name ? `${name}/${metric}` : metric] = stat
  return metrics
}
