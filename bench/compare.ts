// Before/after table of two benchmark results.
//
//   pnpm bench:compare <before.json> <after.json> [--md] [--headline] [--changed]
//
// --headline  only the headline metrics of each scenario
// --changed   only rows marked ▼/▲ (see `marker`)
// Always exits 0: it reports, it does not gate.
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import type { Stat } from './lib/stats.ts'

export interface Result {
  label: string
  env: {
    shortCommit: string
    dirty: boolean
    gpu: string
    date: string
    loadAverageStart?: number
    runId?: string
    pairedWith?: string
  }
  options: { quick: boolean }
  scenarios: Record<string, { metrics: Record<string, Stat>; headline: string[] }>
}

const fmt = (value: number | null) =>
  value === null
    ? '–'
    : Math.abs(value) >= 100
      ? Math.round(value).toLocaleString('en-US')
      : String(Number(value.toPrecision(3)))

const range = (s: Stat | undefined) =>
  !s || s.median === null
    ? '–'
    : s.min === s.max
      ? fmt(s.median)
      : `${fmt(s.median)} (${fmt(s.min)}–${fmt(s.max)})`

/** Smallest median change marked for a metric that varies between repetitions. */
const MIN_CHANGE = 0.05

/**
 * ▼ better or ▲ worse. A metric without spread on either side (counts, bytes) is
 * marked on any change. A timing is marked when the two min–max ranges do not
 * overlap and the medians differ by at least 5%: with three repetitions, ranges of
 * identical builds still fail to overlap about one time in ten. A single repetition
 * says nothing about noise and is never marked.
 */
function marker(a: Stat | undefined, b: Stat | undefined) {
  if (!a || !b || a.min === null || a.max === null || b.min === null || b.max === null) return ''
  if (a.n < 2 || b.n < 2 || a.median === null || b.median === null) return ''
  const exact = a.min === a.max && b.min === b.max
  const change = Math.abs(b.median - a.median) / Math.max(Math.abs(a.median), 1e-9)
  if (!exact && change < MIN_CHANGE) return ''
  if (b.max < a.min) return '▼'
  if (b.min > a.max) return '▲'
  return ''
}

function delta(a: number | null | undefined, b: number | null | undefined) {
  if (a === null || a === undefined || b === null || b === undefined) return '–'
  if (a === 0) return b === 0 ? '0%' : 'new'
  const d = ((b - a) / Math.abs(a)) * 100
  return `${d > 0 ? '+' : ''}${d.toFixed(1)}%`
}

export interface Options {
  /** Only the headline metrics of each scenario. */
  headline?: boolean
  /** Only rows outside the noise band. */
  changed?: boolean
}

/** Markdown before/after tables, one per scenario. */
export function compare(a: Result, b: Result, options: Options = {}): string {
  const describe = (r: Result) =>
    `\`${r.label}\` (${r.env.shortCommit}${r.env.dirty ? ' dirty' : ''}, ${r.env.date.slice(0, 16).replace('T', ' ')}${r.options.quick ? ', quick' : ''}${r.env.loadAverageStart !== undefined ? `, load ${r.env.loadAverageStart}` : ''})`
  const lines = [
    `# Benchmark: ${describe(a)} → ${describe(b)}`,
    '',
    'Lower is better for every metric. Values: median (min–max) over the repetitions.',
    'Δ compares the medians, Δ min the best repetitions (interference from other work only adds time).',
    '▼ better / ▲ worse: exact metrics on any change; timings when the min–max ranges do not overlap and the medians differ by 5% or more.',
  ]
  if (a.env.pairedWith && a.env.pairedWith === b.env.runId)
    lines.push('Paired run: both builds were measured alternately in the same session.')
  if (a.env.gpu !== b.env.gpu) lines.push('', `**Different GPUs:** ${a.env.gpu} vs ${b.env.gpu}`)
  for (const name of new Set([...Object.keys(a.scenarios), ...Object.keys(b.scenarios)])) {
    const before = a.scenarios[name],
      after = b.scenarios[name]
    let keys = [...new Set([...Object.keys(before?.metrics ?? {}), ...Object.keys(after?.metrics ?? {})])]
    if (options.headline) {
      const headline = new Set([...(before?.headline ?? []), ...(after?.headline ?? [])])
      keys = keys.filter((k) => headline.has(k))
    }
    const rows = keys
      .map((key) => {
        const x = before?.metrics[key],
          y = after?.metrics[key]
        return { key, x, y, mark: marker(x, y) }
      })
      .filter((row) => !options.changed || row.mark)
    lines.push('', `## ${name}`, '')
    if (!before || !after) lines.push(`Only in ${before ? 'before' : 'after'}.`, '')
    if (!rows.length) {
      lines.push('No rows.')
      continue
    }
    lines.push('| metric | before | after | Δ | Δ min | |', '|---|--:|--:|--:|--:|:-:|')
    for (const { key, x, y, mark } of rows)
      lines.push(
        `| ${key} | ${range(x)} | ${range(y)} | ${delta(x?.median, y?.median)} | ${delta(x?.min, y?.min)} | ${mark} |`,
      )
  }
  return lines.join('\n')
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        md: { type: 'boolean', default: true },
        headline: { type: 'boolean', default: false },
        changed: { type: 'boolean', default: false },
      },
    })
    if (positionals.length !== 2)
      console.log('usage: pnpm bench:compare <before.json> <after.json> [--headline] [--changed]')
    else {
      const [a, b] = positionals.map((path) => JSON.parse(readFileSync(path, 'utf8')) as Result)
      console.log(compare(a!, b!, values))
    }
  } catch (error) {
    console.log(`bench:compare failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  process.exitCode = 0
}
