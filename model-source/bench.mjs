// Bundle the same rig code used in the gallery, serve only local GLBs via
// Playwright routes. No game server, external pages or CI needed.
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { build } from 'vite'
import { chromium } from '@playwright/test'
import { getMission } from '../src/campaign.ts'
import { createSimulation } from '../src/sim/index.ts'
import { expeditionBot, botLoadout } from '../test/expedition-bot.ts'

function capture() {
  const mission = getMission(1)
  const run = {
    mission: mission.id,
    map: mission.map,
    seed: 7,
    pilots: [{ id: 1, name: 'Bot', loadout: botLoadout }],
  }
  const bot = expeditionBot(mission),
    sim = createSimulation(run)
  let view = sim.view(),
    bossTick
  const views = []
  while (view.tick < 36000 && view.phase !== 'lost' && view.phase !== 'won' && views.length < 264) {
    view = sim.step([bot(view, 1)])
    if (!bossTick && view.enemies.some((e) => e.kind === 'boss')) bossTick = view.tick
    if (bossTick && view.tick >= bossTick + 800) views.push(structuredClone(view))
  }
  if (views.length !== 264) throw new Error('Mission 1 replay window missing')
  return { run, views }
}

const samples = Number(process.env.SAMPLES ?? 120)
if (!Number.isInteger(samples) || samples < 10 || samples > 2000)
  throw new Error('SAMPLES must be in [10,2000]')
const script = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    write: false,
    lib: { entry: 'src/lab/benchmark.ts', formats: ['iife'], name: 'Lab' },
  },
})
const bundle = [script].flat()[0].output.find((chunk) => chunk.isEntry).code
const executablePath =
  process.env.CQ_BROWSER ||
  ['/usr/bin/brave', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((path) => existsSync(path))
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
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Lab</title>' })
    if (/^\/models\/(cyborg|weapons|bosses|enemies)\.glb$/.test(url.pathname))
      return route.fulfill({ path: resolve('public' + url.pathname) })
    return route.abort()
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: bundle })
  const runs = []
  for (const high of [true, false]) {
    const run = await page.evaluate(([high, samples]) => window.Lab.benchmark(high, samples), [high, samples])
    if (errors.length) throw new Error(errors.join('\n'))
    runs.push(run)
    console.log(run.gpu, high ? 'High' : 'Low', run.samples, 'samples per variant')
    if (run.assemblyMs) console.log('CPU assembly in ms', run.assemblyMs)
    console.table(
      run.rows.map(({ label, original: a, baku: b }) => ({
        label,
        triA: a.triangles,
        triB: b.triangles,
        callsA: a.calls,
        callsB: b.calls,
        p50A: a.gpuMs.p50,
        p50B: b.gpuMs.p50,
        p95A: a.gpuMs.p95,
        p95B: b.gpuMs.p95,
      })),
    )
  }
  const { run, views } = capture()
  for (const entry of runs) {
    entry.mission = await page.evaluate(({ run, views, high }) => window.Lab.replay(run, views, high), {
      run,
      views,
      high: entry.high,
    })
    console.log(
      'Mission 1, sync latency in ms',
      entry.high,
      entry.mission.original.latencyMs,
      entry.mission.baku.latencyMs,
    )
    if (errors.length) throw new Error(errors.join('\n'))
  }
  await mkdir('.local', { recursive: true })
  await writeFile('.local/benchmark.json', JSON.stringify({ browser: browser.version(), runs }, null, 2))
} finally {
  await browser.close()
}
