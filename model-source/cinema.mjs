// Before/after lab for the in-game image treatment.
//
//   node model-source/cinema.mjs bench <baseRoot>   GPU/CPU per frame, mission 1 boss fight, 1920x1080
//   node model-source/cinema.mjs shots <baseRoot> [outDir]   stills of every biome, base and head
//
// <baseRoot> is a source tree of the base commit, for example
//   git archive d33ef41 src | tar -x -C .local/base && cp src/lab/cinema.ts .local/base/src/lab/
// Both trees are bundled into one page and replay identical simulation views.
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { build } from 'vite'
import { chromium } from '@playwright/test'
import { getMission } from '../src/campaign.ts'
import { createSimulation } from '../src/sim/index.ts'
import { neutral } from '../src/game.ts'
import { expeditionBot, botLoadout, pickUpgrade } from '../test/expedition-bot.ts'

const [mode = 'bench', baseRoot = '.local/base', outDir = '.local/shots/cinema'] = process.argv.slice(2)
const W = 1920,
  H = 1080

function mission(id, from, count, until = (v) => v.enemies.some((e) => e.kind === 'boss')) {
  const m = getMission(id)
  const run = { mission: m.id, map: m.map, seed: 7, pilots: [{ id: 1, name: 'Bot', loadout: botLoadout }] }
  const bot = expeditionBot(m),
    sim = createSimulation(run)
  let view = sim.view(),
    start
  const views = []
  while (view.tick < 40000 && view.phase !== 'lost' && view.phase !== 'won' && views.length < count) {
    view = sim.step([bot(view, 1)])
    if (start === undefined && until(view)) start = view.tick
    if (start !== undefined && view.tick >= start + from) views.push(structuredClone(view))
  }
  if (views.length !== count) throw new Error('replay window missing for mission ' + id)
  return { run, views }
}

/** Arena autopilot: orbit, shoot the nearest hostile, take the first draft card. */
function arena(map, ticks, count) {
  const run = { map, seed: 11, pilots: [{ id: 1, name: 'Bot', loadout: botLoadout }] }
  const sim = createSimulation(run)
  let view = sim.view()
  const views = []
  while (view.tick < ticks + count) {
    const me = view.players[0]
    const target = view.enemies.reduce(
      (best, e) =>
        !best || (e.x - me.x) ** 2 + (e.z - me.z) ** 2 < (best.x - me.x) ** 2 + (best.z - me.z) ** 2
          ? e
          : best,
      undefined,
    )
    const a = view.tick / 140
    const cmd = {
      ...neutral,
      id: 1,
      x: Math.cos(a) * 0.8 - me.x * 0.04,
      z: Math.sin(a) * 0.8 - me.z * 0.04,
      yaw: target ? Math.atan2(target.x - me.x, target.z - me.z) : 0,
      fire: !!target,
      choice: view.phase === 'draft' ? pickUpgrade(me) : -1,
    }
    view = sim.step([cmd])
    if (view.tick >= ticks) views.push(structuredClone(view))
  }
  return { run, views }
}

async function bundle(root, name) {
  const out = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: { write: false, lib: { entry: resolve(root, 'src/lab/cinema.ts'), formats: ['iife'], name } },
  })
  return [out].flat()[0].output.find((chunk) => chunk.isEntry).code
}

const executablePath = ['/usr/bin/brave', '/usr/bin/chromium'].find((p) => existsSync(p))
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
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        // Cross-origin isolation gives performance.now() microsecond resolution.
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
        },
        body: '<!doctype html><title>Lab</title>',
      })
    if (/^\/models\/(cyborg|weapons|bosses|enemies)\.glb$/.test(url.pathname))
      return route.fulfill({ path: resolve('public' + url.pathname) })
    return route.abort()
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: await bundle(baseRoot, 'Base') })
  await page.addScriptTag({ content: await bundle('.', 'Head') })
  await page.evaluate(async () => {
    window.pack = await window.Head.models()
  })

  if (mode === 'bench') {
    const { run, views } = mission(1, 500, 264)
    const passes = Number(process.env.PASSES ?? 3)
    const result = await page.evaluate(
      async ({ run, views, passes }) => {
        const a = window.Base.make(run, true, window.pack)
        const b = window.Head.make(run, true, window.pack)
        try {
          for (let p = 0; p < passes; p++) {
            for (const [i, view] of views.entries()) {
              const record = p > 0 || i >= 24
              for (const w of i % 2 ? [a, b] : [b, a]) w.frame(view, record)
              if (i % 16 === 15) await Promise.all([a.drain(), b.drain()])
            }
            await Promise.all([a.drain(), b.drain()])
          }
          return { base: a.result(), head: b.result() }
        } finally {
          a.dispose()
          b.dispose()
        }
      },
      { run, views, passes },
    )
    if (errors.length) throw new Error(errors.join('\n'))
    const stat = (xs) => {
      const s = xs.slice().sort((x, y) => x - y)
      const q = (n) => s[Math.min(s.length - 1, Math.floor(n * s.length))]
      return {
        n: s.length,
        p50: +q(0.5).toFixed(4),
        p95: +q(0.95).toFixed(4),
        mean: +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(4),
      }
    }
    const report = {
      size: `${result.head.width}x${result.head.height}`,
      gpuMs: { base: stat(result.base.gpu), head: stat(result.head.gpu) },
      cpuMs: { base: stat(result.base.cpu), head: stat(result.head.cpu) },
    }
    report.gpuDelta = +((report.gpuMs.head.p50 / report.gpuMs.base.p50 - 1) * 100).toFixed(2) + '%'
    report.cpuDeltaMs = +(report.cpuMs.head.p50 - report.cpuMs.base.p50).toFixed(4)
    console.log(JSON.stringify(report, null, 2))
    await mkdir('.local', { recursive: true })
    await writeFile('.local/cinema-bench.json', JSON.stringify(report, null, 2))
  } else {
    await mkdir(outDir, { recursive: true })
    const only = process.env.ONLY?.split(',')
    const boss = mission(1, 560, 120)
    const scenes = [
      { name: 'boss-rain', ...boss, at: 110 },
      { name: 'campaign-lava', ...mission(2, 30, 70, (v) => v.tick > 1500), at: 60 },
      { name: 'campaign-forest', ...mission(3, 30, 70, (v) => v.tick > 1500), at: 60 },
      { name: 'campaign-abyss', ...mission(5, 30, 70, (v) => v.tick > 1500), at: 60 },
      { name: 'arena-rain', ...arena('rain', 900, 60), at: 55 },
      { name: 'arena-lava', ...arena('lava', 900, 60), at: 55 },
      { name: 'arena-forest', ...arena('forest', 900, 60), at: 55 },
      { name: 'arena-abyss', ...arena('abyss', 900, 60), at: 55 },
      // Breccia pulse injected at the pilot, captured mid-expansion.
      { name: 'shockwave', ...boss, at: 66, inject: { at: 50, kind: 'hack', value: 7 } },
      // Low integrity with a fresh hit.
      { name: 'low-health', ...boss, at: 100, hp: 0.2, inject: { at: 92, kind: 'hurt', value: 14 } },
      { name: 'low-health-calm', ...boss, at: 60, hp: 0.2 },
    ].filter((s) => !only || only.includes(s.name))
    for (const high of [true, false]) {
      for (const s of scenes) {
        const views = s.views.slice(0, s.at + 1).map((v, i) => {
          const view = structuredClone(v)
          if (s.hp) view.players[0].hp = Math.round(view.players[0].maxHp * s.hp)
          if (s.inject && i === s.inject.at) {
            const p = view.players[0]
            view.events.push({ kind: s.inject.kind, x: p.x, z: p.z, value: s.inject.value, playerId: p.id })
          }
          return view
        })
        const shots = await page.evaluate(
          ({ run, views, high }) => {
            const out = {}
            for (const [key, lib] of [
              ['before', window.Base],
              ['after', window.Head],
            ]) {
              const w = lib.make(run, high, window.pack)
              try {
                for (const [i, view] of views.entries()) {
                  w.frame(view, false)
                  if (i === views.length - 1) out[key] = w.still()
                }
              } finally {
                w.dispose()
              }
            }
            return out
          },
          { run: s.run, views, high },
        )
        for (const [key, url] of Object.entries(shots)) {
          const path = `${outDir}/${s.name}${high ? '' : '-low'}-${key}.jpg`
          await writeFile(path, Buffer.from(url.split(',')[1], 'base64'))
        }
        console.log(s.name, high ? 'high' : 'low')
      }
      if (process.env.HIGH_ONLY) break
    }
    if (errors.length) throw new Error(errors.join('\n'))
  }
} finally {
  await browser.close()
}
