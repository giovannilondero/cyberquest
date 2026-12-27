import type { Page } from '@playwright/test'
import { buildSizes } from '../lib/build.ts'
import { benchProfile, launch, open, throttle } from '../lib/browser.ts'
import { IDLE_MS, inflight } from '../lib/network.ts'
import { collect, repeat } from '../lib/repeat.ts'
import { aggregate, type Sample } from '../lib/stats.ts'
import { enterMission, waitForMenu } from './entry.ts'
import type { Scenario, Variant } from './types.ts'

/** A fixed "fast 4G" link and a mid-range phone CPU. The only place these numbers live. */
export const network = {
  downloadKbit: 9000,
  uploadKbit: 1500,
  latencyMs: 60,
  cpu: 4,
}
/** Resource Timing totals of the current document, optionally only for responses finished by `until`. */
function transferred(page: Page, until = Infinity) {
  return page.evaluate((limit) => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
    const resources = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(
      (r) => r.responseEnd <= limit,
    )
    return {
      requests: 1 + resources.length,
      bytes: nav.transferSize + resources.reduce((sum, r) => sum + r.transferSize, 0),
      lastResponse: Math.max(nav.responseEnd, ...resources.map((r) => r.responseEnd)),
    }
  }, until)
}

const bootedAt = (page: Page) =>
  page.evaluate(() => (window as unknown as { __bench: { bootedAt: number } }).__bench.bootedAt)

export const load: Scenario = {
  name: 'load',
  description: 'Cold start of the real app on a throttled network and CPU, then a repeat visit',
  default: true,
  async run(context) {
    const reps = context.reps ?? (context.quick ? 1 : 3)
    const results = await repeat(
      context,
      [{ name: '' }],
      reps,
      (variant) => coldStart(variant),
      (s) =>
        `menu ${s.menuInteractiveMs} ms (${s['menu.kB']} kB), idle ${s['idle.kB']} kB, cold entry ${s.coldEntryMs} ms`,
    )
    return Promise.all(
      results.map(async (samples, i) => {
        const sizes = await buildSizes(context.variants[i]!.gameDir)
        return {
          metrics: { ...collect(samples), ...aggregate([sizes.metrics]) },
          // First contentful paint stays in the metrics but jumps between ~130 and ~310 ms
          // from run to run on the same build: too bimodal for a headline.
          headline: [
            'menuInteractiveMs',
            'menu.kB',
            'idle.kB',
            'idle.requests',
            'coldEntryMs',
            'repeat.menuInteractiveMs',
            'build.js.gzip',
            'build.total.raw',
          ],
          info: {
            reps,
            network,
            idleMs: IDLE_MS,
            quality: 'auto',
            build: { groups: sizes.groups, largest: sizes.largest },
          },
        }
      }),
    )
  },
}

async function coldStart(variant: Variant): Promise<Sample> {
  const browser = await launch()
  try {
    // A fresh context starts with an empty HTTP cache; the repeat visit reuses it.
    const guarded = await open(browser, {
      profile: benchProfile({ quality: 'auto', mission: 1, map: 'rain' }),
    })
    const { page, cdp } = guarded
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: network.latencyMs,
      downloadThroughput: (network.downloadKbit * 1000) / 8,
      uploadThroughput: (network.uploadKbit * 1000) / 8,
    })
    await throttle(cdp, network.cpu)
    const requests = inflight(cdp)

    await page.goto(variant.gameUrl, { waitUntil: 'commit' })
    await waitForMenu(page)
    const interactive = await bootedAt(page)
    const fcp = await page.evaluate(
      () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
    )
    const toMenu = await transferred(page, interactive)
    await requests.idle()
    const all = await transferred(page)

    await page.locator('#solo').click()
    const start = page.getByRole('dialog').getByRole('button', { name: 'Avvia missione' })
    await start.waitFor({ timeout: 60_000 })
    const cold = await enterMission(page, () => start.click())

    requests.reset()
    await page.reload({ waitUntil: 'commit' })
    await waitForMenu(page)
    const again = await bootedAt(page)
    const repeatToMenu = await transferred(page, again)
    await requests.idle()
    const repeatAll = await transferred(page)
    guarded.check()

    const sample: Sample = {
      fcpMs: fcp === null ? null : Math.round(fcp),
      menuInteractiveMs: Math.round(interactive),
      'menu.requests': toMenu.requests,
      'menu.kB': Math.round(toMenu.bytes / 1000),
      'idle.requests': all.requests,
      'idle.kB': Math.round(all.bytes / 1000),
      networkIdleMs: Math.round(all.lastResponse),
      coldEntryMs: Math.round(cold.done - cold.click),
      coldEntryLongestTaskMs: cold.longestTaskMs,
      'repeat.menuInteractiveMs': Math.round(again),
      'repeat.menu.kB': Math.round(repeatToMenu.bytes / 1000),
      'repeat.idle.kB': Math.round(repeatAll.bytes / 1000),
    }
    return sample
  } finally {
    await browser.close()
  }
}
