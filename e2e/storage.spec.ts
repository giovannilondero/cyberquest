import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { getMission } from '../src/campaign.ts'
import type { Command, Run } from '../src/game.ts'
import { encode, parseClientMessage } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'
import { botLoadout, expeditionBot } from '../test/expedition-bot.ts'

const key = 'cyberquest.pilot.v1'
const recoveryKey = key + '.recovery'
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
type Watched = Window & { writes: string[]; blocked: boolean; read?: () => string | null }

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
      // The test's own look at the storage must not use up a failure meant for the game.
      w.read = () => getItem.call(localStorage, key)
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
const stored = (page: Page) =>
  page.evaluate((key) => {
    const { read } = window as unknown as Watched
    return JSON.parse((read ? read() : localStorage.getItem(key))!)
  }, key)

test('changes made before the profile could be read are added to it', async ({ page }) => {
  await prepare(page, veteran, 2)
  await expect(page.locator('#message')).toContainText('non leggibile')
  await page.locator('#sound').click()
  await expect(page.locator('#sound')).toHaveAttribute('aria-label', 'Attiva audio')
  expect(await stored(page)).toEqual(veteran)
  expect(await writes(page)).toBe(0)

  // Leaving a menu saves again, and this time the profile is there.
  await page.locator('#settings').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('#alias')).toHaveText('Veteran')
  await expect.poll(() => stored(page)).toMatchObject({ ...veteran, muted: true })
  await page.reload()
  await expect(page.locator('#alias')).toHaveText('Veteran')
  await expect(page.locator('#sound')).toHaveAttribute('aria-label', 'Attiva audio')
})

test('a damaged profile is copied, reported once and replaced, and saving works again', async ({ page }) => {
  for (const bytes of ['{"name": "Vet', 'null', JSON.stringify({ ...veteran, wins: -1 }, null, 1)]) {
    await page.goto('/favicon.svg')
    await page.evaluate(
      ([key, bytes]) => {
        localStorage.clear()
        localStorage.setItem(key, bytes)
      },
      [key, bytes] as const,
    )
    await page.goto('/')
    const message = page.locator('#message')
    await expect(message).toContainText('danneggiato')
    await expect(message).toContainText(recoveryKey)
    await page.locator('#sound').click()
    await expect.poll(() => stored(page)).toMatchObject({ version: 1, name: 'Hacker_01', muted: true })
    await page.reload()
    await expect(page.locator('#sound')).toHaveAttribute('aria-label', 'Attiva audio')
    await expect(message).toBeHidden()
    expect(await page.evaluate((key) => localStorage.getItem(key), recoveryKey)).toBe(bytes)
  }
})

test('a damaged profile that cannot be copied is left alone, with a warning', async ({ page }) => {
  await page.addInitScript((key) => {
    const { setItem } = Storage.prototype
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('Full', 'QuotaExceededError')
      setItem.call(this, name, value)
    }
  }, recoveryKey)
  await prepare(page, { ...veteran, wins: -1 })
  await expect(page.locator('#message')).toContainText('Non è stato possibile farne una copia')
  await page.locator('#sound').click()
  await page.reload()
  await expect(page.locator('#solo')).toBeVisible()
  expect(await stored(page)).toEqual({ ...veteran, wins: -1 })
})

test('a profile of a newer version is played, reported and never written', async ({ page }) => {
  const newer = { ...veteran, version: 9, future: 42, loadout: { ...veteran.loadout, extra: 3 } }
  await prepare(page, newer)
  await expect(page.locator('#message')).toContainText('versione più recente')
  await expect(page.locator('#alias')).toHaveText('Veteran')
  await page.locator('#sound').click()
  await expect(page.locator('#sound')).toHaveAttribute('aria-label', 'Attiva audio')
  expect(await writes(page)).toBe(0)
  await page.reload()
  await expect(page.locator('#alias')).toHaveText('Veteran')
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(JSON.stringify(newer))
})

test('keys of another build survive the saves of two tabs', async ({ context }) => {
  const seed = { ...veteran, future: { deep: [1] }, loadout: { ...veteran.loadout, extra: 3 } }
  const a = await open(context, seed)
  const b = await open(context)
  await b.locator('#settings').click()
  await b.getByLabel('Vibrazione camera').click()
  await a.locator('#sound').click()
  const both = { version: 1, runs: 23, shake: true, muted: true, future: { deep: [1] } }
  await expect.poll(() => stored(a)).toMatchObject({ ...both, loadout: seed.loadout })
})

test('without a stored profile a new one is saved, with no warning', async ({ page }) => {
  await prepare(page, null)
  await expect.poll(() => writes(page)).toBe(1)
  expect(await stored(page)).toMatchObject({ runs: 0, muted: false })
  await page.locator('#sound').click()
  await expect.poll(() => writes(page)).toBe(2)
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
  await expect.poll(() => stored(page)).toMatchObject({ muted: true })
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
  await expect.poll(() => stored(page)).toMatchObject({ runs: 23, muted: true })
  await block(true)
  await page.locator('#sound').click()
  await expect(message).toBeVisible()
})

/** Opens another page of the same browser. `seed` replaces the stored profile first. */
async function open(context: BrowserContext, seed?: object) {
  const page = await context.newPage()
  if (seed) {
    // A document of the origin that does not run the game.
    await page.goto('/favicon.svg')
    await write(page, seed)
  }
  await page.goto('/')
  await expect(page.locator('#solo')).toBeVisible()
  return page
}
const write = (page: Page, profile: object) =>
  page.evaluate(([key, text]) => localStorage.setItem(key, text), [key, JSON.stringify(profile)] as const)
/** Takes the lock that saving needs; every save waits until the returned function runs. */
async function hold(page: Page) {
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
  return () => page.evaluate(() => (window as unknown as { release: () => void }).release())
}

test('a stale tab keeps the runs saved by another tab', async ({ context }) => {
  const stale = await open(context)
  await write(stale, veteran)
  const other = await open(context)
  await other.locator('#settings').click()
  await other.getByLabel('Vibrazione camera').click()
  await expect.poll(() => stored(other)).toMatchObject({ runs: 23, shake: true })

  await stale.locator('#sound').click()
  await expect(stale.locator('#sound')).toHaveAttribute('aria-label', 'Attiva audio')
  const merged = { name: 'Veteran', runs: 23, shake: true, muted: true }
  await expect.poll(() => stored(other)).toMatchObject(merged)
})

test('simultaneous changes in two tabs both survive, round after round', async ({ context }) => {
  const a = await open(context, veteran)
  const b = await open(context)
  const gate = await open(context)
  await b.locator('#settings').click()
  const shake = b.getByLabel('Vibrazione camera')
  let muted = false
  for (let round = 0; round < 12; round++) {
    const release = await hold(gate)
    muted = !muted
    const clicks = [() => a.locator('#sound').click(), () => shake.click()]
    for (const click of round % 2 ? clicks.reverse() : clicks) await click()
    expect(await stored(gate)).toMatchObject({ muted: !muted, shake: !muted })
    await release()
    await expect.poll(() => stored(gate), 'round ' + round).toMatchObject({ muted, shake: muted })
  }
  expect(await stored(gate)).toMatchObject({ name: 'Veteran', runs: 23 })
})

test('a save still waiting for its turn is written when the page is left or closed', async ({ context }) => {
  const gate = await open(context, veteran)
  const page = await open(context)
  const release = await hold(gate)
  await page.locator('#sound').click()
  expect(await stored(gate)).toMatchObject({ muted: false })
  await page.reload()
  await expect(page.locator('#sound')).toHaveAttribute('aria-label', 'Attiva audio')
  await page.locator('#sound').click()
  await expect(page.locator('#sound')).toHaveAttribute('aria-label', 'Disattiva audio')
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => stored(gate)).toMatchObject({ runs: 23, muted: false })
  await release()
})

test('without the lock API a stale tab still merges', async ({ context }) => {
  await context.addInitScript(() => Reflect.deleteProperty(Navigator.prototype, 'locks'))
  const stale = await open(context)
  expect(await stale.evaluate(() => 'locks' in navigator)).toBe(false)
  await write(stale, veteran)
  await stale.locator('#sound').click()
  expect(await stored(stale)).toMatchObject({ name: 'Veteran', runs: 23, muted: true })
})

test('a tab left open does not bring back a cleared profile', async ({ context }) => {
  const stale = await open(context, veteran)
  await stale.locator('#settings').click()
  const other = await open(context)
  await other.evaluate(() => localStorage.clear())
  await stale.getByLabel('Vibrazione camera').click()
  const name = 'Hacker_01'
  await expect.poll(() => stored(other)).toMatchObject({ name, runs: 0, wins: 0, shake: true })
})

test('the title shows what another tab saved, an open menu does not change', async ({ context }) => {
  const title = await open(context)
  const menu = await open(context)
  await menu.locator('#profile').click()
  await expect(menu.getByRole('dialog')).toBeVisible()
  await write(await open(context), { ...veteran, muted: true })
  await expect(title.locator('#alias')).toHaveText('Veteran')
  await expect(title.locator('#sound')).toHaveAttribute('aria-label', 'Attiva audio')
  await expect(menu.locator('#alias')).toHaveText('Hacker_01')
  await menu.keyboard.press('Escape')
  await expect(menu.locator('#alias')).toHaveText('Veteran')
})

test('a value written from outside survives the save of a navigation', async ({ page }) => {
  await prepare(page, veteran)
  await page.locator('#settings').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await write(page, { ...veteran, recordings: [1, 6] })
  await page.keyboard.press('Escape')
  await page.reload()
  expect(await stored(page)).toMatchObject({ ...veteran, recordings: [1, 6] })
})

/** Mission 1 won by one bot: the run and the commands of every tick. */
function victory() {
  const mission = getMission(1)
  const run: Run = {
    mission: 1,
    map: mission.map,
    seed: 7,
    pilots: [1, 2].map((id) => ({ id, name: 'Bot ' + id, loadout: botLoadout })),
  }
  const sim = createSimulation(run)
  const bots = run.pilots.map(() => expeditionBot(mission))
  const frames: { tick: number; commands: Command[] }[] = []
  let view = sim.view()
  while (view.phase !== 'won' && view.phase !== 'lost' && frames.length < 30000) {
    const commands = run.pilots.map(({ id }, i) => bots[i]!(view, id))
    view = sim.step(commands)
    frames.push({ tick: view.tick, commands })
  }
  return { run, frames, view }
}
test('two tabs that win the same match together count both, up to the largest number', async ({
  context,
}) => {
  test.setTimeout(process.env.CI ? 240000 : 120000)
  const { run, frames, view } = victory()
  expect(view.phase).toBe('won')
  const finish: (() => void)[] = []
  await context.routeWebSocket('**/coop', (socket) => {
    const send = (batch: typeof frames) => {
      for (const frame of batch) socket.send(encode({ _tag: 'frame', ...frame, removed: [] }))
    }
    socket.onMessage((raw) => {
      const msg = parseClientMessage(String(raw))
      if (msg?._tag === 'join') {
        const pilots = run.pilots.map((p) => ({ ...p, state: 'ready' as const }))
        socket.send(
          encode({
            _tag: 'lobby',
            id: 1,
            host: 1,
            ready: 2,
            code: 'ABCDEF',
            map: run.map,
            mission: 1,
            pilots,
          }),
        )
      }
      if (msg?._tag === 'start') socket.send(encode({ _tag: 'start', run, id: 1 }))
      if (msg?._tag === 'loaded') {
        send(frames.slice(0, -1))
        finish.push(() => send(frames.slice(-1)))
      }
    })
  })
  const most = Number.MAX_SAFE_INTEGER
  const seed = { ...veteran, map: run.map, mission: 1, scenes: false, best: most, wins: most }
  const pages = [await open(context, seed), await open(context)]
  for (const page of pages) {
    const button = (name: RegExp) => page.getByRole('button', { name })
    await button(/co-op/i).click()
    await button(/crea stanza/i).click()
    await button(/crea stanza/i).click()
    await button(/avvia missione/i).click()
  }
  await expect.poll(() => finish.length, { timeout: 60000 }).toBe(2)
  expect(await stored(pages[0]!)).toMatchObject({ runs: 23 })
  for (const done of finish) done()

  const kills = view.players[0]!.kills
  const total = {
    runs: 25,
    wins: most,
    kills: 321 + 2 * kills,
    best: most,
    completed: [1],
    mission: 2,
  }
  await expect.poll(() => stored(pages[0]!), { timeout: 60000 }).toMatchObject(total)
  // Leaving the match saves twice more, and adds nothing.
  for (const page of pages) await page.reload()
  const third = await open(context)
  expect(await stored(third)).toMatchObject(total)
  await third.locator('#profile').click()
  await expect(third.locator('.summary')).toContainText('25')
})
