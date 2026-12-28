import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import { serveStatic } from '../src/net/static.ts'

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

/** Loads the title and waits until its worker controls the page. */
async function install(page: Page, url = '/') {
  await page.goto(url)
  await expect(page.locator('#solo')).toBeVisible()
  // Registered after the title is interactive; ready resolves once the precache is complete.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
}

/** Paths, with their revision, of every cached file. */
const cachedFiles = (page: Page) =>
  page.evaluate(async () => {
    const cache = await caches.open('cyberquest')
    return (await cache.keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search)
  })

/** Deletes the cached files whose path matches and returns their keys. */
const forget = (page: Page, pattern: RegExp) =>
  page.evaluate(async (source) => {
    const cache = await caches.open('cyberquest')
    const found = (await cache.keys()).filter((r) => new RegExp(source).test(new URL(r.url).pathname))
    for (const request of found) await cache.delete(request)
    return found.map((r) => new URL(r.url).pathname + new URL(r.url).search)
  }, pattern.source)

async function leave(page: Page) {
  await page.keyboard.press('Escape')
  await action(page, /abbandona partita/i).click()
  await expect(page.locator('#solo')).toBeVisible()
}

test('after one online visit the game installs and plays solo offline', async ({ page, context }) => {
  const messages = errors(page)
  const manifest = await (await page.request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({ name: 'Cyberquest', display: 'fullscreen' })

  await install(page)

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
  const cached = await cachedFiles(page)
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

// Playwright cannot intercept what a worker fetches: this server plays the failures on 127.0.0.1.
type Failure = '503' | '404' | 'drop' | 'stall headers' | 'stall body'
const port = 5330 + (Number(process.env.CQ_PORT ?? 0) % 10)
const failing = `http://127.0.0.1:${port}/`
const dist = fileURLToPath(new URL('../dist', import.meta.url))
let failure: Failure | undefined
/** Navigations that reached the failing server. */
let failed = 0
/** Navigations the browser gave up on before the answer was complete. */
let abandoned = 0

function fail(response: ServerResponse) {
  failed++
  response.on('close', () => (abandoned += response.writableFinished ? 0 : 1))
  if (failure === 'drop') return void response.destroy()
  if (failure === 'stall headers') return
  if (failure === 'stall body') {
    response.writeHead(200, { 'Content-Type': 'text/html', 'Content-Length': 6000 })
    return void response.write('<!doctype html><title>Stalled</title>')
  }
  response.writeHead(Number(failure), { 'Content-Type': 'text/plain', 'X-Failure': failure })
  response.end('failure ' + failure)
}

const server = createServer(async (request, response) => {
  const path = request.url!.split('?')[0]!
  if (failure && path === '/') return fail(response)
  // Cloudflare's assets redirect /index.html to / (html_handling: auto-trailing-slash).
  if (path === '/index.html') return void response.writeHead(307, { Location: '/' }).end()
  if (path === '/sw.js') {
    // A switch for a CacheStorage that stops working after the install.
    const broken = `addEventListener('message', (event) => {
      if (event.data === 'break caches') caches.open = () => Promise.reject(new Error('broken'))
    });`
    response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' })
    return void response.end(broken + (await readFile(dist + path, 'utf8')))
  }
  await serveStatic(dist, request, response)
})

test.describe('a failing server', () => {
  test.beforeAll(() => new Promise<void>((done) => server.listen(port, '127.0.0.1', done)))
  test.afterAll(
    () =>
      new Promise<void>((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  )
  test.beforeEach(() => {
    failure = undefined
    failed = abandoned = 0
  })

  for (const preload of [true, false])
    test(`the cached page replaces it, navigation preload ${preload ? 'on' : 'off'}`, async ({ page }) => {
      await install(page, failing)
      await page.evaluate(async (on) => {
        const { navigationPreload } = await navigator.serviceWorker.ready
        await (on ? navigationPreload.enable() : navigationPreload.disable())
      }, preload)

      for (failure of ['503', 'drop', 'stall headers', 'stall body'] as const) {
        failed = abandoned = 0
        const start = Date.now()
        // One URL per case: the browser's HTTP cache queues requests for a URL that is still stalled.
        const response = await page.goto(`${failing}?${failure.replace(' ', '-')}`)
        expect(failed, failure).toBeGreaterThan(0)
        expect(response!.status(), failure).toBe(200)
        await expect(page.locator('#solo'), failure).toBeVisible()
        // Four seconds of waiting plus the boot; the server never completes a stalled answer.
        if (failure.startsWith('stall')) expect(Date.now() - start, failure).toBeLessThan(9000)
        if (failure === 'stall body') await expect.poll(() => abandoned, failure).toBe(1)
      }

      failure = '404'
      expect((await page.goto(failing))!.status()).toBe(404)
      // Not the game, so nothing repairs the page deleted here.
      expect(await forget(page, /^\/index\.html$/)).toHaveLength(1)
      failure = '503'
      const response = await page.goto(failing)
      expect(response!.status()).toBe(503)
      expect(response!.headers()['x-failure']).toBe('503')
      expect(await response!.text()).toBe('failure 503')
    })

  test('a CacheStorage that rejects does not stop an online visit', async ({ page }) => {
    await install(page, failing)
    await page.evaluate(() => navigator.serviceWorker.controller!.postMessage('break caches'))
    expect((await page.goto(failing))!.status()).toBe(200)
    await expect(page.locator('#solo')).toBeVisible()
  })

  test('activation removes old game caches and keeps the others', async ({ page }) => {
    failure = '404'
    await page.goto(failing)
    await page.evaluate(() => Promise.all(['cyberquest-v1', 'sentinel'].map((name) => caches.open(name))))
    failure = undefined
    await install(page, failing)
    expect((await page.evaluate(() => caches.keys())).sort()).toEqual(['cyberquest', 'sentinel'])
  })

  test('an online visit restores lost files for the next offline launch', async ({ page, context }) => {
    await install(page, failing)
    // Files the title never asks for by itself, unlike the models.
    const lost = await forget(page, /^\/(index\.html|assets\/lobby-.*\.js)$/)
    expect(lost).toHaveLength(2)

    await page.addInitScript(() => {
      if (location.search === '?save-data')
        Object.defineProperty(navigator, 'connection', { value: { saveData: true } })
    })
    await page.goto(failing + '?save-data')
    await expect(page.locator('#solo')).toBeVisible()
    // Longer than the repair below takes: nothing may be fetched for a player who saves data.
    await page.waitForTimeout(2000)
    for (const file of lost) expect(await cachedFiles(page)).not.toContain(file)

    await page.goto(failing)
    await expect(page.locator('#solo')).toBeVisible()
    await expect.poll(() => cachedFiles(page)).toEqual(expect.arrayContaining(lost))

    await context.setOffline(true)
    await page.reload()
    await expect(page.locator('#solo')).toBeVisible()
    await action(page, /co-op/i).click()
    await expect(action(page, /crea stanza/i)).toBeVisible()
  })
})
