import { expect, test, type Page } from '@playwright/test'

// The rest of the suite blocks service workers (playwright.config.ts); this spec proves the
// installed worker: one online visit, then the title, hangar, a campaign mission and an arena
// run without the network, and co-op reporting the missing server.
test.use({ serviceWorkers: 'allow' })

const action = (page: Page, name: string | RegExp) => page.getByRole('button', { name })

function errors(page: Page) {
  const messages: string[] = []
  page.on('pageerror', (e) => messages.push(e.message))
  return messages
}

async function leave(page: Page) {
  await page.keyboard.press('Escape')
  await action(page, /abbandona partita/i).click()
  await expect(page.locator('#solo')).toBeVisible()
}

test('after one online visit the game installs and plays solo offline', async ({ page, context }) => {
  const messages = errors(page)
  const manifest = await (await page.request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({ name: 'Cyberquest', display: 'fullscreen' })

  await page.goto('/')
  await expect(page.locator('#solo')).toBeVisible()
  // Registered after the title is interactive; ready resolves once the precache is complete.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#solo')).toBeVisible()
  expect(await page.evaluate(() => navigator.onLine)).toBe(false)

  // Settings stay local: low quality and no campaign scenes keep the software renderer quick.
  await action(page, /impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await page.getByLabel('Scene della campagna').uncheck()
  await action(page, /Fatto/i).click()

  await action(page, /hangar/i).click()
  await expect(page.locator('.showcase canvas')).toBeVisible()
  await action(page, /conferma/i).click()
  // The Bloodshot models came from the cache: no fallback notice.
  await expect(page.locator('#message')).not.toContainText('modelli originali')

  await action(page, /gioca in solo/i).click()
  await action(page, /avvia missione/i).click()
  await expect(page.locator('#hud')).toBeVisible()
  await expect(page.locator('.radar-map')).toBeVisible()
  await leave(page)

  await action(page, /gioca in solo/i).click()
  await page.getByRole('tab', { name: 'Arena' }).click()
  await action(page, /caldera/i).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^avvia/i })
    .first()
    .click()
  await expect(page.locator('#hud')).toBeVisible()
  await expect(page.locator('#world')).toBeVisible()
  await expect(page.locator('.status')).toBeVisible()
  await leave(page)

  await action(page, /co-op/i).click()
  await action(page, /crea stanza/i).click()
  await action(page, /crea stanza/i).click()
  await expect(page.locator('#message')).toContainText('Impossibile connettersi al server')
  await expect(action(page, /crea stanza/i)).toBeVisible()
  expect(messages).toEqual([])
})

test('the worker caches exactly the current build', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#solo')).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  // Every cached entry belongs to the current build (old revisions are pruned on activate).
  const cached = await page.evaluate(async () => {
    const cache = await caches.open('cyberquest')
    return (await cache.keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search)
  })
  const script = await (await page.request.get('/sw.js')).text()
  const build = JSON.parse(script.match(/const build = (\{.*?\});/)![1]!) as {
    files: Record<string, string>
    precache: string[]
  }
  expect(build.precache.filter((path) => path.endsWith('.glb')).sort()).toEqual(
    ['bosses', 'cyborg', 'enemies', 'weapons'].map((name) => '/models/bloodshot/' + name + '.glb'),
  )
  for (const path of build.precache)
    expect(cached).toContain(path.startsWith('/assets/') ? path : `${path}?rev=${build.files[path]}`)
  const known = new Set(
    Object.entries(build.files).map(([p, r]) => (p.startsWith('/assets/') ? p : `${p}?rev=${r}`)),
  )
  expect(cached.filter((key) => !known.has(key))).toEqual([])
})
