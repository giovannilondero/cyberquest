import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { neutral, standard, type Run } from '../src/game.ts'
import { encode, parseClientMessage } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'

const key = 'cyberquest.pilot.v1'
const veteran = {
  name: 'Veteran',
  loadout: { ...standard, guns: [0], chip: 'none' as const },
  map: 'rain',
  weapon: 0,
  music: 0.1,
  sfx: 0.2,
  muted: false,
  quality: 'low',
  scenes: false,
  shake: false,
  kills: 321,
  wins: 4,
  runs: 23,
  best: 3,
}
type Watched = Window & { blocked?: boolean }
async function prepare(page: Page, seed: string | null, failures = 0, blocked = false) {
  await page.addInitScript(
    ({ key, seed, failures, blocked }) => {
      if (seed) localStorage.setItem(key, seed)
      const w = window as Watched
      w.blocked = blocked
      const { getItem, setItem } = Storage.prototype
      Storage.prototype.getItem = function (name) {
        if (name === key && failures-- > 0) throw new DOMException('Denied', 'SecurityError')
        return getItem.call(this, name)
      }
      Storage.prototype.setItem = function (name, value) {
        if (name.startsWith(key) && w.blocked) throw new DOMException('Full', 'QuotaExceededError')
        setItem.call(this, name, value)
      }
    },
    { key, seed, failures, blocked },
  )
  await page.goto('/')
  await expect(page.locator('#solo')).toBeVisible()
}

const retry = (page: Page) =>
  page.evaluate(() => {
    ;(window as Watched).blocked = false
    document.dispatchEvent(new Event('visibilitychange'))
  })
const notice = (page: Page) => page.locator('#home').getByRole('status')

test.use({ viewport: { width: 360, height: 640 }, reducedMotion: 'reduce' })

test('a read failure stays on the title after the toast until a successful retry', async ({ page }) => {
  await prepare(page, null, 1)
  await expect(page.locator('#message')).toContainText('non leggibile')
  await expect(page.locator('#message')).toBeHidden()
  await expect(notice(page)).toContainText('non leggibile')
  await page.locator('#sound').click()
  await expect(notice(page)).toBeHidden()
})

test('the newer version warning stays visible and accessible on a phone', async ({ page }) => {
  await prepare(page, JSON.stringify({ ...veteran, version: 9 }))
  await expect(notice(page)).toContainText('versione più recente')
  await page.locator('#sound').click()
  await expect(page.locator('#message')).toBeHidden()
  await expect(notice(page)).toBeInViewport({ ratio: 1 })
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations).toEqual([])
})

test('a copied save names its recovery key and stays dismissed after a save', async ({ page }) => {
  await prepare(page, '{"name":')
  await expect(notice(page)).toContainText('copia conservata')
  await expect(notice(page)).toContainText(key + '.recovery')
  await expect(notice(page)).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'Chiudi avviso' }).click()
  await expect(notice(page)).toBeHidden()
  await page.locator('#sound').click()
  await expect
    .poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).muted, key))
    .toBe(true)
  await expect(notice(page)).toBeHidden()
})

test('a retry restores the recovery notice immediately after a later outage', async ({ page }) => {
  await prepare(page, 'null')
  await expect(notice(page)).toContainText(key + '.recovery')
  await page.evaluate(() => {
    ;(window as Watched).blocked = true
  })
  await page.locator('#sound').click()
  await expect(notice(page)).toContainText('non disponibile')
  await retry(page)
  await expect
    .poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).muted, key))
    .toBe(true)
  await expect(notice(page)).toContainText(key + '.recovery', { timeout: 1000 })
})

test('a failed copy warns until recovery, then leaving the title clears the confirmation', async ({
  page,
}) => {
  await prepare(page, 'null', 0, true)
  await expect(notice(page)).toContainText('Non è stato possibile farne una copia')
  await retry(page)
  await expect(notice(page)).toContainText(key + '.recovery')
  await page.locator('#profile').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(notice(page)).toBeHidden()
})

test('a quota warning clears without moving the title or focus', async ({ page }) => {
  await prepare(page, JSON.stringify(veteran), 0, true)
  const sound = page.locator('#sound')
  const logo = page.locator('#home h1')
  const before = await logo.boundingBox()
  await sound.click()
  await expect(notice(page)).toHaveText('Salvataggio locale non disponibile.')
  await expect(sound).toBeFocused()
  expect(await logo.boundingBox()).toEqual(before)
  await retry(page)
  await expect(notice(page)).toBeHidden()
  expect(await logo.boundingBox()).toEqual(before)
})

// Replay idle pilots to defeat without waiting for a real-time match.
async function defeat(page: Page, blocked: boolean, hold = false) {
  const pilots = [1, 2].map((id) => ({ id, name: 'Bot ' + id, loadout: veteran.loadout }))
  const run: Run = { map: 'rain', seed: 7, pilots }
  const commands = pilots.map(({ id }) => ({ ...neutral, id }))
  const sim = createSimulation(run)
  let view = sim.view()
  while (view.phase === 'fight' && view.tick < 4000) view = sim.step(commands)
  expect(view.phase).toBe('lost')
  await page.routeWebSocket('**/coop', (socket) => {
    socket.onMessage((raw) => {
      const msg = parseClientMessage(String(raw))
      if (msg?._tag === 'join') {
        socket.send(
          encode({
            _tag: 'lobby',
            id: 1,
            host: 1,
            ready: 2,
            code: 'ABCDEF',
            map: run.map,
            pilots: pilots.map((p) => ({ ...p, state: 'ready' })),
          }),
        )
      }
      if (msg?._tag === 'start') socket.send(encode({ _tag: 'start', run, id: 1 }))
      if (msg?._tag === 'loaded') {
        for (let tick = 1; tick <= view.tick; tick++) {
          socket.send(encode({ _tag: 'frame', tick, commands, removed: [] }))
        }
        socket.send(encode({ _tag: 'end' }))
      }
    })
  })
  await prepare(page, JSON.stringify({ ...veteran, mission: 0 }), 0, blocked)
  const button = (name: RegExp) => page.getByRole('button', { name })
  await button(/co-op/i).click()
  await button(/crea stanza/i).click()
  await button(/crea stanza/i).click()
  if (hold) {
    await page.evaluate(
      (key) =>
        new Promise<void>((held) => {
          void navigator.locks.request(
            key,
            () =>
              new Promise<void>((release) => {
                Object.assign(window, { release })
                held()
              }),
          )
        }),
      key,
    )
  }
  await button(/avvia missione/i).click()
  await expect(page.locator('.report.lost')).toBeVisible({ timeout: 45000 })
}

test('the report marks an unsaved result until the retry succeeds', async ({ page }) => {
  await defeat(page, true)
  const line = page.locator('.report').getByRole('status')
  await expect(line).toContainText('Risultato non salvato')
  await expect(line).toContainText('non disponibile')
  await expect(line).toBeInViewport({ ratio: 1 })
  expect(await page.getByRole('dialog').evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await retry(page)
  await expect(line).toBeHidden()
  await expect(page.locator('.report')).toBeVisible()
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).runs, key)).toBe(24)
})

test('a normally saved result has no warning on the report', async ({ page }) => {
  await defeat(page, false)
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).runs, key)).toBe(24)
  await expect(page.locator('.report')).not.toContainText('Risultato non salvato')
})

test('a queued result only gets a warning once the write fails', async ({ page }) => {
  await defeat(page, true, true)
  const report = page.locator('.report')
  await expect(report).not.toContainText('Risultato non salvato')
  await page.evaluate(() => (window as unknown as { release: () => void }).release())
  await expect(report.getByRole('status')).toContainText('Risultato non salvato')
})
