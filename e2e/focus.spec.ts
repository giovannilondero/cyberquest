import { expect, test, type Page } from '@playwright/test'
import { getMission } from '../src/campaign.ts'
import { neutral, type Command, type Controls, type Run } from '../src/game.ts'
import { checksum } from '../src/net/checksum.ts'
import { checksumInterval, encode, type ClientMessage, type ServerMessage } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'
import { botLoadout, expeditionBot } from '../test/expedition-bot.ts'
import { installAttention, type Move } from './support/attention.ts'
import { installPad } from './support/pad.ts'

declare global {
  interface Window {
    /** Solo: every command the simulation received. */
    ticks: Command[]
    /** Solo: opens a draft at the next tick. */
    wantDraft: boolean
    /** How many times the pause dialog was opened. */
    pauses: number
    /** Co-op: everything the page wrote on its socket. */
    wire: ClientMessage[]
    socket: { onopen?: () => void; onmessage?: (event: { data: string }) => void }
  }
}

const action = (page: Page, name: RegExp) => page.getByRole('button', { name })
const paused = (page: Page) => page.getByRole('heading', { name: 'In pausa' })

async function open(page: Page) {
  const pad = await installPad(page)
  const attention = await installAttention(page)
  await page.addInitScript(() => {
    window.pauses = 0
    document.addEventListener('DOMContentLoaded', () => {
      new MutationObserver((records) => {
        for (const { addedNodes } of records)
          for (const node of addedNodes)
            if (node instanceof Element && node.querySelector('h2')?.textContent === 'In pausa')
              window.pauses++
      }).observe(document.getElementById('panel')!, { childList: true })
    })
  })
  await page.goto('/')
  await action(page, /impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await page.getByLabel('Scene della campagna').uncheck()
  await action(page, /fatto/i).click()
  return { pad, attention }
}

// ------------------------------------------------------------------ solo

/** A solo mission, with `ticks` recorded where the simulation takes its commands. */
async function solo(page: Page) {
  await page.route(/\/assets\/session-[\w-]+\.js$/, async (route) => {
    const response = await route.fetch()
    const source = await response.text()
    const body = source
      .replace(/\bcommand\((\w+)\)\s*\{/, '$&(window.ticks ??= []).push({...$1});')
      .replace(
        /\bdirector\((\w+)\)\s*\{/,
        '$&if(window.wantDraft){window.wantDraft=false;this.openDraft($1)}',
      )
    expect(body).toContain('window.ticks')
    expect(body).toContain('window.wantDraft')
    await route.fulfill({ response, body })
  })
  const tools = await open(page)
  await action(page, /gioca in solo/i).click()
  return { ...tools, launch: () => action(page, /avvia missione/i).click() }
}
async function soloFight(page: Page) {
  const tools = await solo(page)
  await tools.launch()
  await expect(page.locator('.ability.ready')).toHaveCount(2)
  await ran(page)
  return tools
}
const count = (page: Page) => page.evaluate(() => window.ticks?.length ?? 0)
/** Waits for a few more ticks and returns them. */
async function ran(page: Page, more = 3) {
  const from = await count(page)
  await page.waitForFunction((end) => (window.ticks?.length ?? 0) >= end, from + more)
  return page.evaluate((from) => window.ticks.slice(from), from)
}
/** No tick runs for a while. */
async function still(page: Page) {
  const from = await count(page)
  await page.waitForTimeout(250)
  expect(await count(page)).toBe(from)
}

for (const viewport of [
  { width: 844, height: 390 },
  { width: 360, height: 640 },
])
  test(`a page hidden without a blur pauses a solo fight at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    const { attention } = await soloFight(page)
    await attention('hide')
    await expect(paused(page)).toBeVisible()
    await attention('show')
    await still(page)
    await expect(paused(page)).toBeVisible()
    expect(await page.evaluate(() => window.pauses)).toBe(1)
  })

for (const [away, back] of [
  [
    ['blur', 'hide'],
    ['show', 'focus'],
  ],
  [
    ['hide', 'blur'],
    ['focus', 'show'],
  ],
] satisfies [Move[], Move[]][])
  test(`${away.join(' then ')} pauses solo once and the return never resumes it`, async ({ page }) => {
    const { attention } = await soloFight(page)
    await attention(...away)
    await expect(paused(page)).toBeVisible()
    await page.waitForTimeout(400)
    await attention(...back)
    await still(page)
    expect(await page.evaluate(() => window.pauses)).toBe(1)
    // The time spent away is not simulated in a burst.
    const burst = await page.evaluate(async () => {
      const from = window.ticks.length
      const began = performance.now()
      const resume = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Riprendi')!
      resume.click()
      while (window.ticks.length === from) await new Promise(requestAnimationFrame)
      return window.ticks.length - from - ((performance.now() - began) * 60) / 1000
    })
    expect(burst).toBeLessThan(3)
    await ran(page)
  })

test('a trigger held on return does nothing until it is pressed again, a stick moves at once', async ({
  page,
}) => {
  const { pad, attention } = await soloFight(page)
  await attention('blur')
  await expect(paused(page)).toBeVisible()
  await pad.hold('leftTrigger', 'rightTrigger')
  await pad.tilt('left', 1, 0)
  await attention('focus')
  await action(page, /^Riprendi$/).click()
  const held = await ran(page, 10)
  expect(held.filter((c) => c.dash || c.hack)).toEqual([])
  expect(held.at(-1)!.x).toBe(1)
  await pad.release('leftTrigger', 'rightTrigger')
  await ran(page)
  const from = await count(page)
  await pad.hold('leftTrigger')
  await ran(page)
  expect(await page.evaluate((from) => window.ticks.slice(from).filter((c) => c.dash).length, from)).toBe(1)
})

test('a key held through the absence moves again on return but does not dash', async ({ page }) => {
  const { attention } = await soloFight(page)
  await page.keyboard.down('d')
  await expect.poll(async () => (await ran(page)).at(-1)!.x).toBe(1)
  await attention('hide', 'show')
  await expect(paused(page)).toBeVisible()
  await action(page, /^Riprendi$/).click()
  // Its release could have gone unseen: nothing moves until the key reports itself again.
  expect((await ran(page)).at(-1)!.x).toBe(0)
  await page.evaluate(() => {
    for (const [key, code] of [
      ['d', 'KeyD'],
      [' ', 'Space'],
    ])
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: key!, code: code!, repeat: true, bubbles: true }),
      )
  })
  const held = await ran(page, 10)
  expect(held.at(-1)!.x).toBe(1)
  expect(held.filter((c) => c.dash)).toEqual([])
})

for (const moves of [['blur'], ['hide']] satisfies Move[][])
  test(`a solo mission that loads after ${moves[0]} starts paused behind its first frame`, async ({
    page,
  }) => {
    const { attention, launch } = await solo(page)
    await launch()
    await attention(...moves)
    if (moves[0] === 'blur') {
      await expect(paused(page)).toBeVisible({ timeout: 30000 })
      // The world is drawn and the loading card leaves although the fight is paused.
      await expect(page.locator('.deploy')).toHaveCount(0, { timeout: 8000 })
      await expect(page.locator('#hud')).toBeVisible()
      await attention('focus')
    } else {
      await expect.poll(() => page.evaluate(() => window.pauses), { timeout: 30000 }).toBe(1)
      await attention('show')
      await expect(page.locator('.deploy')).toHaveCount(0, { timeout: 8000 })
    }
    expect(await count(page)).toBe(0)
    expect(await page.evaluate(() => window.pauses)).toBe(1)
    await action(page, /^Riprendi$/).click()
    await ran(page)
  })

test('the inventory stays open while away and ignores the pad until a fresh press', async ({ page }) => {
  const { pad, attention } = await soloFight(page)
  await page.keyboard.press('i')
  const bag = page.locator('.inventory-set').first()
  await expect(bag).toBeVisible()
  const slots = page.locator('.inventory-set').first().locator('button')
  await expect(slots.first()).toHaveAttribute('aria-pressed', 'true')
  await attention('blur')
  await pad.hold('rightBumper')
  await page.waitForTimeout(150)
  await expect(slots.first()).toHaveAttribute('aria-pressed', 'true')
  await pad.release('rightBumper')
  await pad.hold('east')
  await attention('hide', 'show', 'focus')
  await page.waitForTimeout(150)
  await expect(bag).toBeVisible()
  expect(await page.evaluate(() => window.pauses)).toBe(0)
  await pad.release('east')
  await page.waitForTimeout(100)
  await pad.hold('east')
  await expect(bag).toBeHidden()
  await ran(page)
})

for (const [away, back] of [
  ['hide', 'show'],
  ['blur', 'focus'],
] as const)
  test(`a module chosen just before ${away} is installed in solo`, async ({ page }) => {
    const { attention } = await soloFight(page)
    await page.evaluate(() => {
      window.wantDraft = true
    })
    await expect(page.locator('.upgrade').first()).toBeVisible()
    await page.waitForTimeout(400)
    const from = await count(page)
    await page.evaluate((away) => {
      document.querySelector<HTMLButtonElement>('.upgrade')!.click()
      window.attention(away)
    }, away)
    if (away === 'blur') {
      // The visible page installs it, then the fight that follows waits for the player.
      await expect(paused(page)).toBeVisible()
      await still(page)
      await attention(back)
    } else {
      await still(page)
      await attention(back)
      await ran(page)
    }
    const choices = await page.evaluate(
      (from) => window.ticks.slice(from).flatMap((c) => (c.choice >= 0 ? [c.choice] : [])),
      from,
    )
    expect(choices).toEqual([0])
    // The fight is on again: behind the pause dialog, or with no dialog at all.
    if (away === 'hide') await expect(page.getByRole('dialog')).toBeHidden()
  })

test('leaving a mission removes its focus listeners, and the next one has its own', async ({ page }) => {
  const { attention, launch } = await solo(page)
  const listeners = () => page.evaluate(() => window.attentionListeners())
  await launch()
  await ran(page)
  const playing = await listeners()
  await page.keyboard.press('Escape')
  await action(page, /abbandona partita/i).click()
  await expect(page.locator('#solo')).toBeVisible()
  const home = await listeners()
  expect(home).toBeLessThan(playing)
  await page.evaluate(() => {
    window.pauses = 0
  })
  await attention('blur', 'hide', 'show', 'focus')
  expect(await page.evaluate(() => window.pauses)).toBe(0)
  await action(page, /gioca in solo/i).click()
  await launch()
  await ran(page)
  expect(await listeners()).toBe(playing)
  await attention('hide', 'blur')
  await expect.poll(() => page.evaluate(() => window.pauses)).toBe(1)
})

// ---------------------------------------------------------------- co-op

const still0 = { x: 0, z: 0, fire: false, dash: false, hack: false, gear: false, choice: -1 }

/** A squad match on a scripted socket: the test is the server, the page records what it writes. */
async function squad(page: Page) {
  const tools = await open(page)
  const mission = getMission(1)
  const pilots = [1, 2].map((id) => ({ id, name: 'Bot ' + id, loadout: botLoadout }))
  const run: Run = { mission: 1, map: mission.map, seed: 7, pilots }
  let simulation = createSimulation(run)
  let bots = pilots.map(() => expeditionBot(mission))
  let view = simulation.view()
  await page.evaluate(() => {
    window.wire = []
    class ScriptedSocket {
      static readonly OPEN = 1
      readyState = 1
      onopen?: () => void
      onmessage?: (event: { data: string }) => void
      constructor() {
        window.socket = this
        setTimeout(() => this.onopen?.())
      }
      send(text: string) {
        window.wire.push(JSON.parse(text))
      }
      close() {
        this.readyState = 3
      }
    }
    Object.assign(window, { WebSocket: ScriptedSocket })
  })
  const say = (...list: ServerMessage[]) =>
    page.evaluate((texts) => {
      for (const data of texts) window.socket.onmessage?.({ data })
    }, list.map(encode))
  const step = (ticks: number, playing = false, choice = -1) => {
    const frames: ServerMessage[] = []
    for (let i = 0; i < ticks; i++) {
      const commands = pilots.map(({ id }, n) => ({
        ...(playing ? bots[n]!(view, id) : { ...neutral, choice }),
        gear: false,
        id,
      }))
      view = simulation.step(commands)
      frames.push({
        _tag: 'frame',
        tick: view.tick,
        commands,
        removed: [],
        ...(view.tick % checksumInterval ? {} : { hash: checksum(view) }),
      })
      if (view.phase === 'lost') {
        frames.push({ _tag: 'end' })
        break
      }
      // The bots would choose at once and play on.
      if (playing && view.phase === 'draft') break
    }
    return say(...frames)
  }
  const room = () =>
    say({
      _tag: 'lobby',
      code: 'ABCDEF',
      id: 1,
      host: 1,
      map: run.map,
      mission: 1,
      pilots: pilots.map((pilot) => ({ ...pilot, state: 'ready' })),
      ready: 2,
    })
  const start = () => {
    simulation = createSimulation(run)
    bots = pilots.map(() => expeditionBot(mission))
    view = simulation.view()
    return say({ _tag: 'start', run, id: 1 })
  }
  await action(page, /co-op/i).click()
  await action(page, /crea stanza/i).click()
  await action(page, /crea stanza/i).click()
  await page.waitForFunction(() => window.wire.some((m) => m._tag === 'join'))
  await room()
  await expect(action(page, /avvia missione/i)).toBeEnabled()
  const loaded = () => page.waitForFunction(() => window.wire.some((m) => m._tag === 'loaded'))
  return { ...tools, step, room, start, loaded, view: () => view }
}
async function squadFight(page: Page) {
  const match = await squad(page)
  await match.start()
  await match.loaded()
  await match.step(5)
  await expect(page.locator('.ability.ready')).toHaveCount(2)
  return match
}
const mark = (page: Page) => page.evaluate(() => window.wire.length)
const inputs = (page: Page, from: number): Promise<Controls[]> =>
  page.evaluate(
    (from) => window.wire.slice(from).flatMap((m) => (m._tag === 'input' ? [m.controls] : [])),
    from,
  )
/** Runs the moves and returns the inputs written before the task ended. */
const during = (page: Page, ...moves: Move[]) =>
  page.evaluate((moves) => {
    const from = window.wire.length
    window.attention(...moves)
    return window.wire.slice(from).flatMap((m) => (m._tag === 'input' ? [m.controls] : []))
  }, moves)

test('a held stick stops on the wire when a visible squad page loses focus', async ({ page }) => {
  const { pad, attention, step } = await squadFight(page)
  await pad.tilt('left', 1, 0)
  await expect.poll(async () => (await inputs(page, 0)).at(-1)?.x).toBe(1)
  const from = await mark(page)
  await attention('blur')
  await page.waitForTimeout(150)
  await step(5)
  await pad.hold('leftTrigger')
  await page.waitForTimeout(150)
  const sent = (await inputs(page, from)).map(({ x, fire, dash }) => ({ x, fire, dash }))
  // The packets still in flight when the page lost focus carry the movement: none may follow the neutral one.
  const neutralAt = sent.findIndex(({ x }) => x === 0)
  expect(sent.slice(neutralAt)).toEqual([{ x: 0, fire: false, dash: false }])

  const back = await mark(page)
  await attention('focus')
  await expect.poll(async () => (await inputs(page, back)).at(-1)?.x).toBe(1)
  await page.waitForTimeout(150)
  expect((await inputs(page, back)).filter(({ dash }) => dash)).toEqual([])
  await pad.release('leftTrigger')
  await page.waitForTimeout(100)
  await pad.hold('leftTrigger')
  await expect.poll(async () => (await inputs(page, back)).filter(({ dash }) => dash).length).toBe(1)
})

for (const away of [['hide'], ['blur', 'hide'], ['hide', 'blur']] satisfies Move[][])
  test(`${away.join(' then ')} writes one neutral input at once while the squad plays on`, async ({
    page,
  }) => {
    const { pad, attention, step } = await squadFight(page)
    await pad.tilt('left', 1, 0)
    await pad.tilt('right', 1, 0)
    await expect.poll(async () => (await inputs(page, 0)).at(-1)).toMatchObject({ x: 1, fire: true })
    const from = await mark(page)
    // Before the task ends: no frame and no timer has run yet.
    const written = await during(page, ...away)
    expect(written).toHaveLength(1)
    expect(written[0]).toMatchObject(still0)
    const after = from + (await inputs(page, from)).length
    // Every message is applied and verified while no frame is drawn.
    await step(130)
    await page.waitForTimeout(200)
    expect(await mark(page)).toBe(after)
    await attention('show', 'focus')
    await expect(page.locator('.zone .meta')).toHaveText('00:02')
    await expect.poll(async () => (await inputs(page, after)).at(-1)).toMatchObject({ x: 1, fire: true })
    await expect(page.getByRole('dialog')).toBeHidden()
  })

test('the squad inventory and map ignore the pad while away', async ({ page }) => {
  const { pad, attention, step } = await squadFight(page)
  for (const [key, panel] of [
    ['i', '.inventory-set'],
    ['m', '.tactical'],
  ] as const) {
    await page.keyboard.press(key)
    const sheet = page.locator(panel).first()
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(50)
    const written = await during(page, 'blur')
    expect(written).toHaveLength(1)
    expect(written[0]).toMatchObject(still0)
    const from = await mark(page)
    await pad.tilt('left', 1, 0)
    await pad.hold('east')
    await step(5)
    await page.waitForTimeout(150)
    await expect(sheet).toBeVisible()
    expect(await mark(page)).toBe(from)
    await attention('focus')
    await page.waitForTimeout(100)
    await expect(sheet).toBeVisible()
    await pad.release('east')
    await pad.tilt('left', 0, 0)
    await page.waitForTimeout(100)
    await pad.hold('east')
    await expect(sheet).toBeHidden()
    await pad.release('east')
  }
})

test('a squad match that starts while the page is away sends one neutral input and no movement', async ({
  page,
}) => {
  const { pad, attention, start, loaded, step } = await squad(page)
  await pad.tilt('left', 1, 0)
  await start()
  await attention('blur')
  await loaded()
  await step(5)
  await page.waitForTimeout(200)
  await step(5)
  await page.waitForTimeout(100)
  const sent = await inputs(page, 0)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject(still0)
  await attention('focus')
  await expect.poll(async () => (await inputs(page, 0)).at(-1)?.x).toBe(1)
})

test('a module chosen just before the page is hidden reaches the squad at once', async ({ page }) => {
  test.slow()
  const { attention, step, view } = await squadFight(page)
  while (view().phase === 'fight') await step(200, true)
  expect(view().phase).toBe('draft')
  await step(60)
  await expect(page.locator('.upgrade').first()).toBeVisible()
  await page.waitForTimeout(400)
  const written = await page.evaluate(() => {
    const from = window.wire.length
    document.querySelector<HTMLButtonElement>('.upgrade')!.click()
    window.attention('hide')
    return window.wire.slice(from).flatMap((m) => (m._tag === 'input' ? [m.controls] : []))
  })
  expect(written).toHaveLength(1)
  expect(written[0]).toMatchObject({ ...still0, choice: 0 })
  await attention('show')
  await page.waitForTimeout(100)
  expect((await inputs(page, 0)).filter(({ choice }) => choice >= 0)).toHaveLength(1)
})

test('after a rematch only the new match answers the loss of focus', async ({ page }) => {
  test.slow()
  const { pad, attention, step, room, start, view } = await squadFight(page)
  while (view().phase === 'fight') await step(200)
  expect(view().phase).toBe('lost')
  const over = await mark(page)
  await attention('blur', 'focus')
  expect(await mark(page)).toBe(over)
  await action(page, /rivincita/i).click()
  await room()
  await expect(action(page, /avvia missione/i)).toBeEnabled()
  await start()
  await page.waitForFunction(() => window.wire.filter((m) => m._tag === 'loaded').length === 2)
  await step(5)
  await pad.tilt('left', 1, 0)
  await expect.poll(async () => (await inputs(page, over)).at(-1)?.x).toBe(1)
  expect(await during(page, 'hide', 'blur')).toHaveLength(1)
})
