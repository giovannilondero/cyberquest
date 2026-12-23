import { existsSync } from 'node:fs'
import { chromium, type Browser, type CDPSession, type Page } from '@playwright/test'
import type { Biome } from '../../src/game.ts'

export type Gpu = 'hardware' | 'software'

export const executable =
  process.env.CQ_BROWSER ?? (existsSync('/usr/bin/brave') ? '/usr/bin/brave' : undefined)

const hardware = ['--enable-gpu', '--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist']
const software = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']

/**
 * A fresh browser with an empty profile directory, so the browser's GPU program
 * cache is cold. The driver's own shader cache is disabled too (Mesa), so every
 * run compiles its shaders like a first-time player.
 *
 * `unlocked` frees animation frames from vsync, for the lab only: there a frame
 * interval measures the real cost of a frame instead of 16.7 ms. The real app keeps
 * vsync, or its menu animations would spin at thousands of frames per second.
 */
export function launch(gpu: Gpu = 'hardware', { unlocked = false } = {}): Promise<Browser> {
  return chromium.launch({
    ...(executable ? { executablePath: executable } : {}),
    args: [
      ...(gpu === 'hardware' ? hardware : software),
      '--disable-dev-shm-usage',
      ...(unlocked ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []),
      '--enable-precise-memory-info',
      '--autoplay-policy=user-gesture-required',
    ],
    env: { ...process.env, MESA_SHADER_CACHE_DISABLE: 'true', MESA_GLSL_CACHE_DISABLE: 'true' },
  })
}

export interface Viewport {
  width: number
  height: number
}
export const fullHd: Viewport = { width: 1920, height: 1080 }

/**
 * Page-side instrumentation installed before any game script:
 * - `Math.random` and `crypto.getRandomValues` become a seeded PRNG (mulberry32),
 *   so effects, props and the solo run seed repeat exactly;
 * - long tasks are buffered in `__bench.long`;
 * - `__bench.bootedAt` records when the title screen becomes interactive (`html.booted`).
 */
function instrument(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  Math.random = next
  crypto.getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
    if (array) {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
      for (let i = 0; i < bytes.length; i++) bytes[i] = (next() * 256) | 0
    }
    return array
  }
  performance.setResourceTimingBufferSize(2000)
  const bench = {
    long: [] as { start: number; ms: number }[],
    bootedAt: 0,
  }
  Object.assign(window, { __bench: bench })
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) bench.long.push({ start: e.startTime, ms: e.duration })
  }).observe({ type: 'longtask', buffered: true })
  // The document element may not exist yet: watch the whole document.
  new MutationObserver((_, observer) => {
    if (!document.documentElement?.classList.contains('booted')) return
    bench.bootedAt = performance.now()
    observer.disconnect()
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] })
}

export interface PageOptions {
  viewport?: Viewport
  /** Seed for `Math.random` in the page. */
  seed?: number
  /** Stored pilot profile to put in localStorage before the game boots. */
  profile?: Record<string, unknown>
}

export interface Guarded {
  page: Page
  cdp: CDPSession
  /** Throws if the page reported an uncaught error or a console error so far. */
  check(): void
  close(): Promise<void>
}

/** A page in a fresh context, instrumented and guarded against page errors. */
export async function open(browser: Browser, options: PageOptions = {}): Promise<Guarded> {
  const context = await browser.newContext({ viewport: options.viewport ?? fullHd, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    // Failed requests are reported below with their URL.
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
      errors.push(`console.error: ${m.text()}`)
  })
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`HTTP ${r.status()} ${r.url()}`)
  })
  page.on('requestfailed', (r) => {
    // Navigating away aborts pending requests: not an error.
    if (r.failure()?.errorText !== 'net::ERR_ABORTED')
      errors.push(`request failed: ${r.url()} ${r.failure()?.errorText}`)
  })
  page.on('crash', () => errors.push('page crashed'))
  await page.addInitScript(instrument, options.seed ?? 7)
  if (options.profile)
    await page.addInitScript((stored) => {
      if (!sessionStorage.getItem('bench.seeded')) {
        localStorage.setItem('cyberquest.pilot.v1', stored)
        sessionStorage.setItem('bench.seeded', '1')
      }
    }, JSON.stringify(options.profile))
  const cdp = await context.newCDPSession(page)
  return {
    page,
    cdp,
    check() {
      if (errors.length) throw new Error(`page reported errors:\n${errors.join('\n')}`)
    },
    close: () => context.close(),
  }
}

export const throttle = (cdp: CDPSession, rate: number) =>
  cdp.send('Emulation.setCPUThrottlingRate', { rate })

/** The WebGL renderer string and browser version, for the environment record. */
export async function gpuInfo(browser: Browser) {
  const { page, close } = await open(browser, { viewport: { width: 64, height: 64 } })
  try {
    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      if (!gl) return 'no webgl2'
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      return String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
    })
    return { renderer, browser: `${executable ?? 'chromium'} ${browser.version()}` }
  } finally {
    await close()
  }
}

/** A valid stored profile: every mission won and introduced, no story scenes, audio muted. */
export function benchProfile(overrides: {
  quality: 'auto' | 'high' | 'low'
  mission: number
  map: Biome
}): Record<string, unknown> {
  const all = Array.from({ length: 30 }, (_, i) => i + 1)
  return {
    name: 'Bench',
    loadout: { role: 'engineer', armor: 'heavy', legs: 'tracks', guns: [0], chip: 'none' },
    completed: all,
    introduced: all,
    recordings: [],
    weapon: 0,
    music: 0.35,
    sfx: 0.55,
    muted: true,
    zoom: 110,
    shake: false,
    scenes: false,
    kills: 500,
    wins: 30,
    runs: 30,
    best: 40,
    ...overrides,
  }
}
