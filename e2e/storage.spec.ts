import { expect, test, type Page } from '@playwright/test'

const key = 'cyberquest.pilot.v1'
const veteran = {
  name: 'Veteran',
  loadout: { guns: [2], role: 'ghost', armor: 'heavy', legs: 'tracks', chip: 'none' },
  map: 'abyss',
  weapon: 0,
  music: 0.1,
  sfx: 0.2,
  muted: false,
  quality: 'low',
  shake: false,
  kills: 321,
  wins: 4,
  runs: 23,
  best: 3,
}
type Watched = Window & { writes: string[]; blocked: boolean }

/**
 * Seeds the profile on the first document of the tab, and records every write to its key.
 * `failures` reads of the key throw on that first document; reloads read normally.
 */
async function prepare(page: Page, seed: object | null, failures = 0) {
  await page.addInitScript(
    ({ key, seed, failures }) => {
      const w = window as unknown as Watched
      const { getItem, setItem } = Storage.prototype
      const first = !sessionStorage.getItem('seeded')
      if (first && seed) localStorage.setItem(key, seed)
      sessionStorage.setItem('seeded', '1')
      w.writes = []
      let left = first ? failures : 0
      Storage.prototype.getItem = function (name) {
        if (name === key && left-- > 0) throw new DOMException('Denied', 'SecurityError')
        return getItem.call(this, name)
      }
      Storage.prototype.setItem = function (name, value) {
        if (name === key) {
          if (w.blocked) throw new DOMException('Full', 'QuotaExceededError')
          w.writes.push(value)
        }
        setItem.call(this, name, value)
      }
    },
    { key, seed: seed && JSON.stringify(seed), failures },
  )
  await page.goto('/')
  await expect(page.locator('#solo')).toBeVisible()
}
const writes = (page: Page) => page.evaluate(() => (window as unknown as Watched).writes.length)
const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key)

test('a profile that could not be read is never overwritten, and a reload recovers it', async ({ page }) => {
  await prepare(page, veteran, 1)
  const message = page.locator('#message')
  await expect.soft(message).toContainText('non leggibile')

  await page.locator('#sound').click()
  await expect(page.locator('#sound')).toHaveAttribute('aria-label', 'Attiva audio')
  expect(await stored(page)).toEqual(veteran)
  expect(await writes(page)).toBe(0)
  await expect(message).toContainText('Ricarica')

  // Leaving a menu saves too, more than once.
  await page.locator('#settings').click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(await writes(page)).toBe(0)

  await page.reload()
  await expect(page.locator('#alias')).toHaveText('Veteran')
  await page.locator('#sound').click()
  expect(await stored(page)).toMatchObject({ name: 'Veteran', runs: 23, muted: true })
})

test('without a stored profile a new one is saved, with no warning', async ({ page }) => {
  await prepare(page, null)
  await page.locator('#sound').click()
  expect(await writes(page)).toBe(1)
  expect(await stored(page)).toMatchObject({ runs: 0, muted: true })
  await expect(page.locator('#message')).toBeHidden()
  await page.reload()
  await expect(page.locator('#sound')).toHaveAttribute('aria-label', 'Attiva audio')
})

test('returning to the page retries the read and saves what was pending', async ({ page }) => {
  await prepare(page, null, 2)
  await expect(page.locator('#message')).toContainText('non leggibile')
  await page.locator('#sound').click()
  expect(await writes(page)).toBe(0)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  expect(await stored(page)).toMatchObject({ muted: true })
})

test('a full storage warns once per outage', async ({ page }) => {
  await prepare(page, veteran)
  const message = page.locator('#message')
  const block = (blocked: boolean) =>
    page.evaluate((blocked) => {
      ;(window as unknown as Watched).blocked = blocked
    }, blocked)
  await block(true)
  await page.locator('#sound').click()
  await expect(message).toHaveText('Salvataggio locale non disponibile.')
  await expect(message).toBeHidden()
  await page.locator('#sound').click()
  expect(await message.isVisible()).toBe(false)
  await block(false)
  await page.locator('#sound').click()
  expect(await stored(page)).toMatchObject({ runs: 23, muted: true })
  await block(true)
  await page.locator('#sound').click()
  await expect(message).toBeVisible()
})
