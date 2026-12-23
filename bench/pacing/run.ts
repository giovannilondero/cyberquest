// Frame pacing benchmark: node bench/pacing/run.ts [--out file.json] [--quick]
// Deterministic (seeded jitter, recorded autopilot snapshots), no browser. JSON goes to
// stdout, or to --out with the table on stdout; otherwise the table goes to stderr.
import { writeFileSync } from 'node:fs'
import { displays, measure, networks, type Result } from './pace.ts'
import { traces } from './record.ts'

const args = process.argv.slice(2)
const outIndex = args.indexOf('--out')
const out = outIndex >= 0 ? args[outIndex + 1] : undefined
const quick = args.includes('--quick')
const SEED = 7

const recorded = traces()
const results: Result[] = []
const solo = quick ? displays.filter((d) => d.hz === 60 || d.hz === 144) : displays
for (const trace of recorded)
  for (const display of solo)
    for (const method of ['base', 'interp'] as const) results.push(measure(trace, display, method, SEED))
const squad = recorded.find((t) => t.name === 'm30-squad')!
const coopDisplays = displays.filter((d) => d.hz === 60 || d.hz === 144)
for (const net of networks)
  for (const display of coopDisplays)
    for (const method of ['base', 'interp'] as const) results.push(measure(squad, display, method, SEED, net))

const lines: string[] = []
const f = (n: number, digits = 2) => n.toFixed(digits)
const arrow = (a: string, b: string) => `${a} → ${b}`
function table(title: string, rows: { key: string; base: Result; interp: Result }[]) {
  lines.push('', title)
  const head = [
    'display',
    'player judder px (% step)',
    'bullet judder px (% step)',
    'player dup %',
    'player 2× %',
    'bullet dup %',
    'worst step',
    'added ms mean/p95',
    'hold %',
  ]
  const body = rows.map(({ key, base, interp }) => [
    key,
    arrow(
      `${f(base.player.judderPx)} (${f(base.player.judderPct, 0)}%)`,
      `${f(interp.player.judderPx)} (${f(interp.player.judderPct, 0)}%)`,
    ),
    arrow(
      `${f(base.bullets.judderPx)} (${f(base.bullets.judderPct, 0)}%)`,
      `${f(interp.bullets.judderPx)} (${f(interp.bullets.judderPct, 0)}%)`,
    ),
    arrow(f(base.player.duplicatePct, 1), f(interp.player.duplicatePct, 1)),
    arrow(f(base.player.doublePct, 1), f(interp.player.doublePct, 1)),
    arrow(f(base.bullets.duplicatePct, 1), f(interp.bullets.duplicatePct, 1)),
    arrow(f(base.player.worstRatio), f(interp.player.worstRatio)),
    `${f(interp.latencyMeanMs, 1)}/${f(interp.latencyP95Ms, 1)}`,
    f(interp.holdPct, 1),
  ])
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((r) => r[i]!.length)))
  const row = (r: string[]) => '| ' + r.map((c, i) => c.padEnd(widths[i]!)).join(' | ') + ' |'
  lines.push(row(head), '|' + widths.map((w) => '-'.repeat(w + 2)).join('|') + '|', ...body.map(row))
}
const pick = (trace: string, display: string, network?: string) => {
  const match = (m: 'base' | 'interp') =>
    results.find(
      (r) => r.trace === trace && r.display === display && r.network === network && r.method === m,
    )!
  return { base: match('base'), interp: match('interp') }
}
for (const trace of recorded)
  table(
    `Solo · ${trace.label} · base → interpolated`,
    solo.map((d) => ({ key: d.name, ...pick(trace.name, d.name) })),
  )
table(
  `Co-op · ${squad.label} · base → playout`,
  networks.flatMap((n) =>
    coopDisplays.map((d) => ({ key: `${n.name} @ ${d.name}`, ...pick(squad.name, d.name, n.name) })),
  ),
)
const cost = results.filter((r) => r.method === 'interp' && r.trace === 'm1-boss')
lines.push(
  '',
  `Presenter cost (m1-boss, up to 177 bullets): ${f(Math.max(...cost.map((r) => r.presentUs)), 1)} µs/frame worst config, ` +
    `${f(cost.reduce((s, r) => s + r.presentUs, 0) / cost.length, 1)} µs mean`,
)
const json = JSON.stringify(
  {
    seed: SEED,
    traces: recorded.map((t) => ({ name: t.name, label: t.label, ticks: t.views.length })),
    results,
  },
  null,
  2,
)
if (out) {
  writeFileSync(out, json + '\n')
  console.log(lines.join('\n'))
} else {
  console.error(lines.join('\n'))
  console.log(json)
}
