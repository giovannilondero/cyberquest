import type { Page } from '@playwright/test'
import { benchProfile, launch, open, throttle } from '../lib/browser.ts'
import { inflight } from '../lib/network.ts'
import { collect, repeat } from '../lib/repeat.ts'
import type { Sample } from '../lib/stats.ts'
import type { Biome } from '../../src/game.ts'
import type { Scenario, Variant } from './types.ts'

/** Mission 1 plus one campaign mission per other biome, and the classic arena "Caldera". */
export const targets: Record<string, { mission: number; map: Biome }> = {
  m1: { mission: 1, map: 'rain' },
  'm2-lava': { mission: 2, map: 'lava' },
  'm3-forest': { mission: 3, map: 'forest' },
  'm5-abyss': { mission: 5, map: 'abyss' },
  'arena-lava': { mission: 0, map: 'lava' },
}

/**
 * The mission screen stays open at least this long, and until no request has been
 * in flight for `QUIET_MS`, so background loading (models, chunks) has settled.
 */
const SETTLE_MS = 1500
const QUIET_MS = 500

/** Watches the click on "Avvia missione" until the HUD is shown plus two animation frames. */
function watchEntry() {
  const entry = { click: 0, hud: 0, done: 0 }
  Object.assign(window, { __entry: entry })
  document.addEventListener(
    'click',
    () => {
      entry.click = performance.now()
    },
    { capture: true, once: true },
  )
  const hud = document.getElementById('hud')!
  new MutationObserver((_, observer) => {
    if (hud.hidden) return
    observer.disconnect()
    entry.hud = performance.now()
    requestAnimationFrame(() => requestAnimationFrame(() => (entry.done = performance.now())))
  }).observe(hud, { attributes: true, attributeFilter: ['hidden'] })
}

/** Long-task summary between two page timestamps. */
export async function longTasksBetween(page: Page, from: number, to: number) {
  const tasks = await page.evaluate(
    ([a, b]) =>
      (window as unknown as { __bench: { long: { start: number; ms: number }[] } }).__bench.long
        .filter((t) => t.start >= a! - 1 && t.start <= b!)
        .map((t) => t.ms),
    [from, to],
  )
  return {
    longestTaskMs: tasks.length ? Math.round(Math.max(...tasks)) : 0,
    totalBlockingMs: Math.round(tasks.reduce((sum, ms) => sum + Math.max(0, ms - 50), 0)),
    longTasks: tasks.length,
  }
}

/** The title screen is interactive and the seeded profile was accepted. */
export async function waitForMenu(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __bench: { bootedAt: number } }).__bench.bootedAt > 0,
    null,
    {
      timeout: 120_000,
    },
  )
  await page.locator('#solo').waitFor({ state: 'visible' })
}

/** Clicks "Avvia missione" (CPU throttled at `cpu`) and returns the in-page timings of the entry. */
export async function enterMission(page: Page, start: () => Promise<void>) {
  await page.evaluate(watchEntry)
  await start()
  await page.waitForFunction(
    () => (window as unknown as { __entry: { done: number } }).__entry.done > 0,
    null,
    {
      timeout: 180_000,
      polling: 50,
    },
  )
  const entry = await page.evaluate(
    () => (window as unknown as { __entry: { click: number; hud: number; done: number } }).__entry,
  )
  if (!entry.click) throw new Error('the click on "Avvia missione" was not seen')
  return { ...entry, ...(await longTasksBetween(page, entry.click, entry.done)) }
}

type Case = { name: string; target: string; quality: 'high' | 'low'; cpu: number }

export const entry: Scenario = {
  name: 'entry',
  description: 'Mission-entry freeze in the real app: click on "Avvia missione" until the first frames',
  default: true,
  async run(context) {
    const reps = context.reps ?? (context.quick ? 2 : 5)
    // Every target at native speed; throttled, mission 1 in both quality profiles.
    const cases: Case[] = context.quick
      ? [
          { name: 'm1/high-x1', target: 'm1', quality: 'high', cpu: 1 },
          { name: 'm1/high-x6', target: 'm1', quality: 'high', cpu: 6 },
        ]
      : [
          ...Object.keys(targets).map((target): Case => ({
            name: `${target}/high-x1`,
            target,
            quality: 'high',
            cpu: 1,
          })),
          { name: 'm1/high-x6', target: 'm1', quality: 'high', cpu: 6 },
          { name: 'm1/low-x6', target: 'm1', quality: 'low', cpu: 6 },
        ]
    const results = await repeat(
      context,
      cases,
      reps,
      (variant, c) => measure(variant, targets[c.target]!, c.quality, c.cpu),
      (s) => `${s.entryMs} ms, longest task ${s.longestTaskMs} ms`,
    )
    return results.map((samples) => ({
      metrics: collect(samples),
      headline: cases.flatMap((c) => [`${c.name}/entryMs`, `${c.name}/longestTaskMs`]),
      info: { reps, settle: { minMs: SETTLE_MS, quietMs: QUIET_MS }, targets, cases },
    }))
  },
}

async function measure(
  variant: Variant,
  target: { mission: number; map: Biome },
  quality: 'high' | 'low',
  cpu: number,
): Promise<Sample> {
  const browser = await launch()
  try {
    const guarded = await open(browser, { profile: benchProfile({ quality, ...target }) })
    const { page, cdp } = guarded
    await cdp.send('Network.enable')
    const requests = inflight(cdp, QUIET_MS)
    await page.goto(variant.gameUrl)
    await waitForMenu(page)
    if ((await page.locator('#alias').textContent()) !== 'Bench')
      throw new Error('the seeded profile was rejected')
    await page.locator('#solo').click()
    const start = page.getByRole('dialog').getByRole('button', { name: 'Avvia missione' })
    await start.waitFor()
    // Background loading (models, chunks) must be over before the click.
    await Promise.all([page.waitForTimeout(SETTLE_MS), requests.idle()])
    if (cpu !== 1) await throttle(cdp, cpu)
    const result = await enterMission(page, () => start.click())
    guarded.check()
    return {
      entryMs: Math.round(result.done - result.click),
      longestTaskMs: result.longestTaskMs,
      totalBlockingMs: result.totalBlockingMs,
      longTasks: result.longTasks,
    }
  } finally {
    await browser.close()
  }
}
