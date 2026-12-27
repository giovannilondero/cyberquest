import { expect, test } from '@playwright/test'

const most = Number.MAX_SAFE_INTEGER
for (const [width, height] of [
  [360, 640],
  [844, 390],
] as const) {
  for (const maximum of [false, true]) {
    test(`profile counters fit at ${width}×${height} with ${maximum ? 'maximum' : 'normal'} values`, async ({
      page,
    }) => {
      const totals = maximum
        ? { runs: most, wins: most, kills: most, best: most }
        : { runs: 23, wins: 4, kills: 321, best: 3 }
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.addInitScript((totals) => {
        localStorage.setItem(
          'cyberquest.pilot.v1',
          JSON.stringify({
            name: 'Veteran',
            loadout: { guns: [2], role: 'ghost', armor: 'heavy', legs: 'tracks', chip: 'none' },
            map: 'abyss',
            weapon: 0,
            music: 0.1,
            sfx: 0.2,
            muted: false,
            quality: 'low',
            shake: false,
            ...totals,
          }),
        )
      }, totals)
      await page.goto('/')
      await page.locator('#profile').click()
      const panel = page.getByRole('dialog')
      await expect(panel.locator('.summary strong')).toHaveText(Object.values(totals).map(String))
      await page.evaluate(() => document.fonts.ready)
      const bounds = await panel.locator('.summary > div').evaluateAll((cells) =>
        cells.map((cell) => {
          const { left, right, top, bottom } = cell.getBoundingClientRect()
          return { left, right, top, bottom }
        }),
      )
      expect(bounds).toHaveLength(4)
      for (const { left, right, top, bottom } of bounds) {
        expect(left).toBeGreaterThanOrEqual(0)
        expect(right).toBeLessThanOrEqual(width)
        expect(top).toBeGreaterThanOrEqual(0)
        expect(bottom).toBeLessThanOrEqual(height)
      }
      if (!maximum) expect(new Set(bounds.map((cell) => cell.top)).size).toBe(1)
      expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
    })
  }
}
