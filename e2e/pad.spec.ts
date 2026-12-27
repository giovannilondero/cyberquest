import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'
import { getMission } from '../src/campaign.ts'
import { neutral, type Command, type Run } from '../src/game.ts'
import { encode, parseClientMessage } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'
import { upgrades, type UpgradeId } from '../src/sim/catalog.ts'
import { botLoadout, expeditionBot } from '../test/expedition-bot.ts'
import { installAttention } from './support/attention.ts'
import { installPad, type PadButton } from './support/pad.ts'

declare global {
  interface Window {
    padTicks: Command[]
    draftCredits?: number
    installed: UpgradeId[]
  }
}

const action = (page: Page, name: RegExp) => page.getByRole('button', { name })
const paused = (page: Page) => page.getByRole('heading', { name: 'In pausa' })
const cards = (page: Page) => page.locator('.draft .upgrade')

async function open(page: Page) {
  const pad = await installPad(page)
  const attention = await installAttention(page)
  await page.goto('/')
  await action(page, /impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await page.getByLabel('Scene della campagna').uncheck()
  await action(page, /fatto/i).click()
  async function press(...keys: PadButton[]) {
    await pad.hold(...keys)
    await frames(page)
    await pad.release(...keys)
    await frames(page)
  }
  return { pad, attention, press }
}

// Stage a solo draft at the next tick and observe commands and grants in the real simulation.
async function fight(page: Page) {
  await page.route(/\/assets\/session-[\w-]+\.js$/, async (route) => {
    const response = await route.fetch()
    const source = await response.text()
    const body = source
      .replace(/\bcommand\((\w+)\)\s*\{/, '$&(window.padTicks ??= []).push({...$1});')
      .replace(/\bgrant\(\w+,(\w+)\)\s*\{/, '$&(window.installed ??= []).push($1);')
      .replace(
        /\bdirector\((\w+)\)\s*\{/,
        `$&if(window.draftCredits !== undefined){
          this.players[0].credits = window.draftCredits
          delete window.draftCredits
          this.openDraft($1)
        }`,
      )
    expect(body).toContain('window.padTicks')
    expect(body).toContain('window.draftCredits')
    expect(body).toContain('window.installed')
    await route.fulfill({ response, body })
  })
  const tools = await open(page)
  await action(page, /gioca in solo/i).click()
  await action(page, /avvia missione/i).click()
  await expect(page.locator('.ability.ready')).toHaveCount(2)
  await page.waitForFunction(() => window.padTicks?.length > 0)
  return tools
}

async function frames(page: Page) {
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
  })
}

async function draft(page: Page, credits = 0) {
  await page.evaluate((credits) => {
    window.draftCredits = credits
  }, credits)
  await expect(cards(page).first()).toBeVisible()
  await page.waitForTimeout(400)
}

const choices = (page: Page) =>
  page.evaluate(() => window.padTicks.flatMap((c) => (c.choice >= 0 ? [c.choice] : [])))

for (const key of ['east', 'start'] as const)
  test(`Start pauses and ${key} resumes the fight`, async ({ page }) => {
    const { pad } = await fight(page)
    await pad.hold('start')
    await expect(paused(page)).toBeVisible()
    await pad.release('start')
    await frames(page)
    const from = await page.evaluate(() => window.padTicks.length)
    await pad.hold(key)
    await frames(page)
    await expect(paused(page)).toBeHidden()
    await page.waitForFunction((from) => window.padTicks.length > from, from)
  })

test('D-pad then A sends the selected card once to the solo simulation', async ({ page }) => {
  const { pad } = await fight(page)
  await pad.hold('south')
  await page.waitForFunction(() => window.padTicks.some((c) => c.dash))
  await draft(page)
  const name = await cards(page).first().locator('h3').textContent()
  await pad.hold('dpadRight')
  await frames(page)
  await expect(cards(page).first()).toHaveAttribute('aria-current', 'true')
  expect(await choices(page)).toEqual([])
  await pad.release('south', 'dpadRight')
  await frames(page)
  await pad.hold('south')
  await expect.poll(() => choices(page)).toEqual([0])
  await expect(page.getByRole('dialog')).toBeHidden()
  await frames(page)
  expect(await choices(page)).toEqual([0])
  expect(await page.evaluate(() => window.padTicks.filter((c) => c.dash))).toHaveLength(1)
  expect((await page.evaluate(() => window.installed)).map((id) => upgrades[id].name)).toEqual([name])
})

test('A never activates the focused Quit button, even alongside Start or B', async ({ page }) => {
  const { pad, press } = await fight(page)
  for (const close of ['start', 'east'] as const) {
    await press('start')
    await expect(paused(page)).toBeVisible()
    const quit = action(page, /abbandona partita/i)
    await quit.focus()
    const from = await page.evaluate(() => window.padTicks.length)
    await press('south')
    await expect(quit).toBeFocused()
    expect(await page.evaluate(() => window.padTicks.length)).toBe(from)
    await pad.hold(close, 'south')
    await expect(page.getByRole('dialog')).toBeHidden()
    await page.waitForFunction((from) => window.padTicks?.length >= from + 5, from)
    expect(await page.evaluate((from) => window.padTicks.slice(from).some((c) => c.dash), from)).toBe(false)
    await pad.release(close, 'south')
    await frames(page)
  }
})

test('only the top pause panel goes back and Start held across focus cannot resume', async ({ page }) => {
  const { pad, attention, press } = await fight(page)
  await page.keyboard.press('Escape')
  await action(page, /^Comandi$/).click()
  await press('east', 'south')
  await expect(paused(page)).toBeVisible()
  await action(page, /^Impostazioni$/).click()
  await press('start')
  await expect(paused(page)).toBeVisible()
  await attention('blur')
  await pad.hold('start')
  await frames(page)
  await expect(paused(page)).toBeVisible()
  await attention('focus')
  await frames(page)
  await expect(paused(page)).toBeVisible()
  await pad.release('start')
  await frames(page)
  await press('start')
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('only a fresh A buys the highlighted, affordable card in a stacked draft', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const { pad, attention, press } = await fight(page)
  await draft(page, 20)
  const current = page.locator('.draft [aria-current=true]')
  await press('south')
  await expect(current).toHaveCount(0)
  await press('dpadUp')
  await expect(current).toBeDisabled()
  await expect(current).toHaveCSS('outline-style', 'solid')
  await expect(current).toBeInViewport()
  await press('south')
  await press('dpadDown', 'south')
  await expect(cards(page).first()).toHaveAttribute('aria-current', 'true')
  await press('dpadDown', 'south')
  await expect(cards(page).nth(1)).toHaveAttribute('aria-current', 'true')
  await expect(current).toBeEnabled()
  await expect(current).toBeInViewport()
  await press('east', 'south')
  await press('start', 'south')
  await attention('hide')
  await pad.hold('south')
  await attention('show')
  await frames(page)
  expect(await choices(page)).toEqual([])
  await pad.release('south')
  await frames(page)
  await press('south')
  await expect.poll(() => choices(page)).toEqual([1])
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('the reveal guard rejects early A and a mouse click can choose another card', async ({ page }) => {
  const { press } = await fight(page)
  // Hold the reveal clock still even if a single software-rendered frame takes over 240 ms.
  await page.evaluate(() => {
    const now = performance.now()
    performance.now = () => now
  })
  await draft(page, 20)
  await press('dpadRight')
  await press('south')
  await expect(cards(page).first()).toHaveAttribute('aria-current', 'true')
  expect(await choices(page)).toEqual([])
  await page.evaluate(() => Reflect.deleteProperty(performance, 'now'))
  await cards(page).nth(1).click()
  await expect.poll(() => choices(page)).toEqual([1])
})

test('disconnecting in pause and draft leaves mouse and keyboard in control', async ({ page }) => {
  const { press } = await fight(page)
  const connect = (connected: boolean) =>
    page.evaluate((connected) => {
      Object.assign(window.virtualPad, { connected })
    }, connected)
  await press('start')
  await connect(false)
  await frames(page)
  await action(page, /^Riprendi$/).click()
  await connect(true)
  await draft(page, 20)
  await press('dpadLeft')
  await press('dpadLeft')
  await expect(cards(page).nth(1)).toHaveAttribute('aria-current', 'true')
  await connect(false)
  await frames(page)
  await expect(page.locator('.draft [aria-current=true]')).toHaveCount(0)
  expect(await choices(page)).toEqual([])
  await page.keyboard.press('Tab')
  await expect(cards(page).first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => choices(page)).toEqual([0])
})

// A scripted squad server. Stop the clock at the draft so the timeout cannot choose for us.
test('a co-op rematch still resumes and sends the selected module exactly once', async ({ page }) => {
  test.slow()
  const mission = getMission(1)
  const pilots = [1, 2].map((id) => ({ id, name: 'Bot ' + id, loadout: botLoadout }))
  const run: Run = { mission: 1, map: mission.map, seed: 7, pilots }
  const sent: number[] = []
  let loaded = 0
  let server: WebSocketRoute
  await page.routeWebSocket('**/coop', (socket) => {
    server = socket
    socket.onMessage((raw) => {
      const msg = parseClientMessage(String(raw))
      if (msg?._tag === 'join' || msg?._tag === 'rematch') {
        socket.send(
          encode({
            _tag: 'lobby',
            id: 1,
            host: 1,
            ready: 2,
            code: 'ABCDEF',
            map: run.map,
            mission: 1,
            pilots: pilots.map((p) => ({ ...p, state: 'ready' })),
          }),
        )
      }
      if (msg?._tag === 'start') socket.send(encode({ _tag: 'start', run, id: 1 }))
      if (msg?._tag === 'loaded') loaded++
      if (msg?._tag === 'input' && msg.controls.choice >= 0) sent.push(msg.controls.choice)
    })
  })
  const { press } = await open(page)
  await action(page, /co-op/i).click()
  await action(page, /crea stanza/i).click()
  await action(page, /crea stanza/i).click()
  for (const match of [1, 2]) {
    if (match === 2) await action(page, /rivincita/i).click()
    await action(page, /avvia missione/i).click()
    await expect.poll(() => loaded).toBe(match)
    const sim = createSimulation(run)
    const bots = pilots.map(() => expeditionBot(mission))
    let view = sim.view()
    function step(active = false) {
      const commands = pilots.map(({ id }, i) => (active ? bots[i]!(view, id) : { ...neutral, id }))
      view = sim.step(commands)
      server.send(encode({ _tag: 'frame', tick: view.tick, commands, removed: [] }))
    }
    step()
    await expect(page.locator('.ability.ready')).toHaveCount(2)
    await press('start')
    await expect(page.getByRole('heading', { name: 'Menu squadra' })).toBeVisible()
    await press('east')
    await expect(page.getByRole('dialog')).toBeHidden()
    // Lose the first match, then let the bots reach level two in the rematch.
    while (view.phase === 'fight' && view.tick < 2400) step(match === 2)
    if (match === 1) {
      expect(view.phase).toBe('lost')
      server!.send(encode({ _tag: 'end' }))
    } else {
      expect(view.phase).toBe('draft')
      for (let i = 0; i < 60; i++) step()
    }
  }
  await expect(cards(page).nth(1)).toBeEnabled()
  await page.waitForTimeout(400)
  await press('dpadRight')
  await press('dpadRight')
  await press('south')
  await expect.poll(() => sent).toEqual([1])
  await expect(cards(page).nth(1)).toHaveClass(/picked/)
  await press('south')
  expect(sent).toEqual([1])
})
