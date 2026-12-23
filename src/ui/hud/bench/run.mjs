// HUD micro-benchmark: replays fixed sequences of real simulation views through
// `hud()`'s display callback in a real browser at 6× CPU throttling.
//
//   flock /tmp/cyberquest-bench.lock node src/ui/hud/bench/run.mjs [--root DIR ...] [--rounds N]
//
// Each --root is a checkout (or an extracted `git archive` of one) whose HUD is
// measured with the same views and harness; entry.ts is copied into it. With
// several roots the rounds alternate between them, so a busy machine slows all
// of them alike. Reported per scenario:
// - displayMs: the `display(view, p)` call itself;
// - totalMs: display plus the style and layout work it queued (forced right
//   after with offsetWidth). Canvas `ctx.font` resolves styles synchronously,
//   so only the total compares fairly across versions;
// - mutationsPerFrame (MutationObserver records) and clearedPxPerFrame (area
//   passed to clearRect on the full-screen overlay).
// --alloc samples the JS heap during the steady state and lists the HUD
// functions that allocate (the stub camera's own allocations are excluded).
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'vite'
import { chromium } from '@playwright/test'
import { getMission } from '../../../campaign.ts'
import { createSimulation } from '../../../sim/index.ts'
import { expeditionBot, botLoadout } from '../../../../test/expedition-bot.ts'

const here = dirname(fileURLToPath(import.meta.url))
const { values } = parseArgs({
  options: {
    root: { type: 'string', multiple: true, default: [resolve(here, '../../../..')] },
    out: { type: 'string', default: '.local/hud-bench.json' },
    throttle: { type: 'string', default: '6' },
    rounds: { type: 'string', default: '3' },
    width: { type: 'string', default: '1920' },
    height: { type: 'string', default: '1080' },
    only: { type: 'string', default: '' },
    css: { type: 'string', default: '' },
    variant: { type: 'string', multiple: true, default: [] },
    alloc: { type: 'boolean', default: false },
    profile: { type: 'boolean', default: false },
    verbose: { type: 'boolean', default: false },
  },
})
const roots = values.root.map((r) => resolve(r))

/** Mission 1, seed 7, driven by the autopilot: consecutive fight ticks in [from, to). */
function capture(pilots, from, to) {
  const mission = getMission(1)
  const crew = Array.from({ length: pilots }, (_, i) => ({
    id: i + 1,
    name: 'Bot ' + (i + 1),
    loadout: botLoadout,
  }))
  const run = { mission: mission.id, map: mission.map, seed: 7, pilots: crew }
  const sim = createSimulation(run)
  const bots = crew.map(() => expeditionBot(mission))
  let view = sim.view()
  const views = []
  while (view.tick < to && view.phase !== 'won' && view.phase !== 'lost') {
    view = sim.step(crew.map((p, i) => bots[i](view, p.id)))
    if (view.tick >= from && view.phase === 'fight') views.push(structuredClone(view))
  }
  if (views.length < (to - from) * 0.9) throw new Error('Replay window missing: ' + views.length)
  return { run, views }
}
const scenarios = [
  { name: 'solo boss fight', ...capture(1, 4840, 5140) },
  { name: '4 pilots, combat', ...capture(4, 2550, 2850) },
].filter((s) => !values.only || s.name.includes(values.only))
for (const s of scenarios) {
  const bullets = s.views.map((v) => v.bullets.length)
  const mean = Math.round(bullets.reduce((a, b) => a + b) / bullets.length)
  console.log(s.name + ':', s.views.length, 'views, bullets mean', mean, 'max', Math.max(...bullets))
}

async function bundle(root) {
  const entry = resolve(root, 'src/ui/hud/bench/entry.ts')
  if (resolve(here, 'entry.ts') !== entry) {
    await mkdir(dirname(entry), { recursive: true })
    await copyFile(resolve(here, 'entry.ts'), entry)
  }
  const output = await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      minify: !values.alloc && !values.profile,
      cssCodeSplit: false,
      lib: { entry, formats: ['iife'], name: 'HudBenchBundle' },
    },
  })
  const chunks = [output].flat()[0].output
  return {
    code: chunks.find((c) => c.type === 'chunk' && c.isEntry).code,
    css: chunks
      .filter((c) => c.type === 'asset' && c.fileName.endsWith('.css'))
      .map((c) => String(c.source))
      .join('\n'),
  }
}

const executablePath =
  process.env.CQ_BROWSER || ['/usr/bin/brave', '/usr/bin/chromium'].find((p) => existsSync(p))
const browser = await chromium.launch({
  executablePath,
  args: [
    '--enable-gpu',
    '--use-gl=angle',
    '--use-angle=gl',
    '--ignore-gpu-blocklist',
    '--disable-dev-shm-usage',
  ],
})
const stats = (list) => {
  const sorted = [...list].sort((a, b) => a - b)
  const mean = list.reduce((a, b) => a + b, 0) / list.length
  const at = (q) => +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(3)
  return { mean: +mean.toFixed(3), p50: at(0.5), p95: at(0.95) }
}
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]

async function open(root, extra = values.css) {
  const { code, css } = await bundle(root)
  const page = await browser.newPage({
    viewport: { width: Number(values.width), height: Number(values.height) },
  })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  if (values.verbose) page.on('console', (msg) => console.log('page:', msg.text()))
  await page.route('**/*', (route) => {
    // Cross-origin isolation gives performance.now() 5 µs resolution instead of 100 µs.
    if (new URL(route.request().url()).pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
        },
        body: '<!doctype html><html lang="it"><title>HUD bench</title><body></body></html>',
      })
    return route.abort()
  })
  await page.goto('http://localhost/')
  await page.addStyleTag({ content: css + extra })
  await page.addScriptTag({ content: code })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(values.throttle) })
  return { root, extra, page, cdp, errors, isolated: await page.evaluate(() => crossOriginIsolated) }
}

const report = {
  throttle: Number(values.throttle),
  viewport: [Number(values.width), Number(values.height)],
  rounds: Number(values.rounds),
  browser: browser.version(),
  results: [],
}
try {
  const targets = []
  // Variants: the first root again with extra CSS, to isolate a style cost.
  if (values.variant.length) for (const css of values.variant) targets.push(await open(roots[0], css))
  else for (const root of roots) targets.push(await open(root))
  // samples[target][scenario] accumulates every round.
  const samples = targets.map(() => scenarios.map(() => []))
  const roundMeans = targets.map(() => scenarios.map(() => []))
  const cpu = targets.map(() => scenarios.map(() => []))
  const cpuRounds = targets.map(() => scenarios.map(() => []))
  for (let round = 0; round < Number(values.rounds); round++)
    for (const [t, target] of targets.entries())
      for (const [k, s] of scenarios.entries()) {
        await browser.startTracing(target.page, { categories: ['blink.user_timing'] })
        const list = await target.page.evaluate(
          ({ run, views, verbose }) => window.HudBench.replay(run, views, 1, 2, false, verbose),
          { run: s.run, views: s.views, verbose: values.verbose },
        )
        const events = JSON.parse(String(await browser.stopTracing())).traceEvents
        // Thread time between each pair of marks: display plus the style and layout it forced.
        const before = cpu[t][k].length
        let start
        for (const e of events
          .filter((x) => x.name === 'hud-a' || x.name === 'hud-b')
          .sort((a, b) => a.ts - b.ts)) {
          if (e.tts === undefined) continue
          if (e.name === 'hud-a') start = e.tts
          else if (start !== undefined) {
            cpu[t][k].push((e.tts - start) / 1000)
            start = undefined
          }
        }
        const round = cpu[t][k].slice(before)
        if (round.length) cpuRounds[t][k].push(round.reduce((a, b) => a + b, 0) / round.length)
        if (target.errors.length) throw new Error(target.errors.join('\n'))
        samples[t][k].push(...list)
        roundMeans[t][k].push(list.reduce((a, x) => a + x.display + x.layout, 0) / list.length)
      }
  for (const [t, target] of targets.entries())
    for (const [k, s] of scenarios.entries()) {
      const list = samples[t][k]
      const row = {
        root: (basename(target.root) || target.root) + (target.extra ? ' + ' + target.extra : ''),
        scenario: s.name,
        frames: list.length,
        ambientMs: stats(list.map((x) => x.ambient)),
        displayMs: stats(list.map((x) => x.display)),
        totalMs: stats(list.map((x) => x.display + x.layout)),
        totalMedianOfRoundMeans: +median(roundMeans[t][k]).toFixed(3),
        cpuMs: cpu[t][k].length ? stats(cpu[t][k]) : undefined,
        cpuRoundMeans: cpuRounds[t][k].map((x) => +x.toFixed(3)),
        mutationsPerFrame: +(list.reduce((a, x) => a + x.mutations, 0) / list.length).toFixed(2),
        clearedPxPerFrame: Math.round(list.reduce((a, x) => a + x.cleared, 0) / list.length),
        isolated: target.isolated,
      }
      report.results.push(row)
      console.log(JSON.stringify(row))
    }
  // Paired comparison: each round measured the first and the last root back to back.
  if (targets.length > 1)
    for (const [k, s] of scenarios.entries()) {
      const a = cpuRounds[0][k],
        b = cpuRounds[targets.length - 1][k]
      const ratios = a.map((x, i) => b[i] / x).filter((x) => Number.isFinite(x))
      if (!ratios.length) continue
      const row = {
        scenario: s.name,
        pairedCpuRatio: +median(ratios).toFixed(3),
        min: +Math.min(...ratios).toFixed(3),
        max: +Math.max(...ratios).toFixed(3),
        rounds: ratios.length,
      }
      report.results.push(row)
      console.log(JSON.stringify(row))
    }
  if (values.profile)
    for (const target of targets) {
      const { cdp, page } = target
      const s = scenarios[0]
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.setSamplingInterval', { interval: 50 })
      await cdp.send('Profiler.start')
      await page.evaluate(({ run, views }) => window.HudBench.replay(run, views, 1, 2), {
        run: s.run,
        views: s.views,
      })
      const { profile } = await cdp.send('Profiler.stop')
      const self = new Map()
      const byId = new Map(profile.nodes.map((n) => [n.id, n]))
      profile.samples.forEach((id, i) => {
        const n = byId.get(id)
        const key = (n.callFrame.functionName || '(anonymous)') + ':' + (n.callFrame.lineNumber + 1)
        self.set(key, (self.get(key) ?? 0) + (profile.timeDeltas[i] ?? 0))
      })
      console.log(basename(target.root), 'top self time (ms, whole replay incl. idle)')
      for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 30))
        if (!/idle|program/.test(k)) console.log('   ', (v / 1000).toFixed(1).padStart(8), k)
    }
  if (values.alloc)
    for (const target of targets) {
      const { cdp, page } = target
      const s = scenarios[0]
      // Warm-up pass, then sample every allocation of 64 bytes or more on average.
      await page.evaluate(({ run, views }) => window.HudBench.replay(run, views, 1, 1), {
        run: s.run,
        views: s.views,
      })
      await cdp.send('HeapProfiler.enable')
      await cdp.send('HeapProfiler.collectGarbage')
      await cdp.send('HeapProfiler.startSampling', { samplingInterval: 64 })
      await page.evaluate(({ run, views }) => window.HudBench.replay(run, views, 1, 2, true), {
        run: s.run,
        views: s.views,
      })
      const { profile } = await cdp.send('HeapProfiler.stopSampling')
      const self = new Map()
      const walk = (node) => {
        const f = node.callFrame
        const key = (f.functionName || '(anonymous)') + ':' + (f.lineNumber + 1)
        if (node.selfSize) self.set(key, (self.get(key) ?? 0) + node.selfSize)
        for (const child of node.children) walk(child)
      }
      walk(profile.head)
      const skip =
        /^(benchProject|replay|frame|describe|\(root\)|\(anonymous\):0|parseEvaluationResultValue|\(V8 API\)|\(BYTECODE_COMPILER\)|\(program\))/
      const rows = [...self].filter(([k]) => !skip.test(k)).sort((a, b) => b[1] - a[1])
      const total = rows.reduce((a, [, v]) => a + v, 0)
      console.log(
        basename(target.root),
        'sampled bytes allocated per frame in HUD code ≈',
        Math.round(total / (s.views.length * 2)),
      )
      for (const [k, v] of rows.slice(0, 12))
        console.log('   ', String(Math.round(v / (s.views.length * 2))).padStart(7), 'B/frame', k)
    }
  await mkdir(dirname(resolve(values.out)), { recursive: true })
  await writeFile(values.out, JSON.stringify(report, null, 2))
  console.log('written', values.out)
} finally {
  await browser.close()
}
