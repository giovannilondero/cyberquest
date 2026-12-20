import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'
import { getMission } from '../src/campaign.ts'
import { neutral, type Controls, type Run } from '../src/game.ts'
import { encode, parseClientMessage } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'
import { botLoadout, expeditionBot } from '../test/expedition-bot.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { resolve, promise }
}

const entry = /\/(?:assets\/main-[\w-]+\.js|src\/main\.ts)(?:\?.*)?$/
test('the first paint is branded while the app module is stalled', async ({ page }) => {
  const gate = deferred<void>()
  await page.route(entry, async (route) => {
    await gate.promise
    await route.continue()
  })
  await page.goto('/', { waitUntil: 'commit' })
  try {
    await expect(page.locator('#boot-status')).toBeVisible()
    await expect(page.locator('#boot img')).toBeVisible()
    await expect(page.locator('#home')).toBeHidden()
    expect(await page.locator('#boot').evaluate((n) => getComputedStyle(n).position)).toBe('fixed')
  } finally {
    gate.resolve()
  }
  await expect(page.locator('#home')).toBeVisible()
  await expect(page.locator('#boot')).toHaveCount(0)
  expect(await page.locator('#solo').evaluate((n) => getComputedStyle(n).textTransform)).toBe('uppercase')
})

test('a failed download offers a working retry even before the UI mounts', async ({ page }) => {
  await page.route(entry, (route) => route.abort())
  await page.goto('/')
  await expect(page.locator('#home')).toBeHidden()
  await expect(page.locator('#boot-retry')).toBeVisible()
  await page.unroute(entry)
  await page.getByRole('button', { name: 'Riprova' }).click()
  await expect(page.locator('#solo')).toBeVisible()
})

// Replay real commands through a browser while controlling the server clock.
async function replay(page: Page, missionId: number, seed: number, early = false) {
  const mission = getMission(missionId)
  const pilots = [1, 2].map((id) => ({ id, name: 'Bot ' + id, loadout: botLoadout }))
  const run: Run = { mission: missionId, map: mission.map, seed, pilots }
  const sim = createSimulation(run)
  const bots = pilots.map(() => expeditionBot(mission))
  let view = sim.view()
  const ready = deferred<WebSocketRoute>()
  const choices: number[] = []
  const swaps: Controls[] = []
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
            mission: missionId,
            pilots: pilots.map((p) => ({ ...p, state: 'ready' })),
          }),
        )
      }
      if (msg?._tag === 'start') {
        socket.send(encode({ _tag: 'start', run, id: 1 }))
        if (early) ready.resolve(socket)
      }
      if (msg?._tag === 'loaded') ready.resolve(socket)
      if (msg?._tag === 'input') {
        if (msg.controls.choice >= 0) choices.push(msg.controls.choice)
        if (msg.controls.swap !== undefined) swaps.push(msg.controls)
      }
    })
  })
  await page.goto('/')
  const button = (name: RegExp) => page.getByRole('button', { name })
  await button(/impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await button(/fatto/i).click()
  await button(/co-op/i).click()
  await button(/crea stanza/i).click()
  await button(/crea stanza/i).click()
  await button(/avvia missione/i).click()
  await expect(page.locator('.story')).toBeVisible()
  if (!early) await button(/Salta scena/).click()
  const socket = await ready.promise
  function step(playing = false, choice = -1, input?: Controls) {
    const commands = pilots.map(({ id }, i) => (playing ? bots[i]!(view, id) : { ...neutral, id, choice }))
    if (input) commands[0] = { ...input, id: 1 }
    view = sim.step(commands)
    socket.send(encode({ _tag: 'frame', tick: view.tick, commands, removed: [] }))
  }
  return { step, choices, swaps, socket, button, view: () => view }
}

test('the fifth weapon goes to reserve and can replace a mounted gun without losing it', async ({ page }) => {
  const { step, swaps, view, button } = await replay(page, 24, 13)
  await expect(page.locator('.slot.empty')).toHaveCount(3)
  for (let i = 0; i < 3000 && !view().players[0]!.reserve?.length; i++) step(true)
  expect(view().players[0]!.reserve).toEqual([5])
  await expect(page.locator('.bag b')).toHaveText('1')
  await expect(page.locator('.slot.empty')).toHaveCount(0)
  await page.keyboard.press('i')
  await expect(button(/^Riserva 1 · Criocannone/)).toBeVisible()
  await page.keyboard.press('3')
  await expect(button(/^Monta Criocannone nello slot 3/)).toBeVisible()
  await page.keyboard.press('Escape')
  expect(swaps).toHaveLength(0)
  await page.keyboard.press('i')
  await button(/^Slot 3 · Railgun/).click()
  await button(/^Monta Criocannone nello slot 3/).click()
  await expect.poll(() => swaps.length).toBe(1)
  expect(swaps[0]).toMatchObject({ weapon: 2, swap: 5 })
  step(false, -1, swaps[0])
  await expect(page.locator('.slot').nth(2)).toContainText('Criocannone')
  await page.keyboard.press('i')
  await expect(button(/^Riserva 1 · Railgun/)).toBeVisible()
})

test('a dash cannot buy a module or skip the defeat sequence', async ({ page }) => {
  const { step, choices, socket, button, view } = await replay(page, 1, 7)
  await page.keyboard.down('Space')
  for (let i = 0; i < 2400 && view().phase === 'fight'; i++) step(true)
  expect(view().phase).toBe('draft')
  const cue = page.locator('.interlude')
  await expect(cue).toContainText('Livello 2')
  await expect(page.getByRole('dialog')).toBeHidden()
  for (let i = 0; i < 60; i++) step()
  const first = page.locator('.upgrade').first()
  await expect(first).toBeVisible()
  await expect(first.locator('.cost')).toHaveText('Gratuito')
  await expect(page.locator('.upgrade').nth(1).locator('.cost')).toHaveText(/20 CR · (Saldo|Mancano) \d+ CR/)
  await expect(page.locator('#heading')).toBeFocused()
  await page.keyboard.up('Space')
  await page.keyboard.press('Tab')
  await expect(first).toBeFocused()
  await first.evaluate(async (n) => {
    await Promise.all(n.getAnimations({ subtree: true }).map((a) => a.finished))
    await Promise.all(
      n
        .closest('.sheet')!
        .getAnimations()
        .map((a) => a.finished),
    )
  })
  await page.keyboard.press('Space')
  await expect(first).toBeEnabled()
  expect(choices).toEqual([])
  await page.keyboard.press('1')
  await expect.poll(() => choices).toEqual([0])
  step(false, 0)
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.keyboard.down('Space')
  for (let i = 0; i < 4000 && view().phase !== 'lost'; i++) step(false, 0)
  expect(view().phase).toBe('lost')
  socket.send(encode({ _tag: 'end' }))
  await expect(cue).toContainText('Sconfitta')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Sconfitta' })).toBeFocused()
  await page.keyboard.up('Space')
  await page.keyboard.press('Space')
  await expect(button(/Rivincita/i)).toBeVisible()
})

test('an authoritative frame interrupts a late introduction without losing its tick', async ({ page }) => {
  const { step } = await replay(page, 1, 7, true)
  step(true)
  await expect(page.locator('.story')).toHaveCount(0)
  await expect(page.locator('.story-wait')).toHaveCount(0)
  await expect(page.locator('.radar-map')).toBeVisible()
  for (let i = 0; i < 65; i++) step(true)
  await expect(page.locator('.zone .meta')).toHaveText('00:01')
})

test('the last guardian unlocks the ending after the explosion and before the report', async ({ page }) => {
  test.setTimeout(90000)
  const { step, view, socket, button } = await replay(page, 30, 7)
  // Stop the authoritative clock on the third reflection and at the
  // guardian's entrance, even if the browser renders several ticks together.
  for (let i = 0; i < 3000 && (view().players[0]!.echoes ?? 0) < 3; i++) step(true)
  await expect(page.locator('.echo-feedback')).toContainText('Breccia gratuita')
  await expect(page.locator('.echo-meter .lit')).toHaveCount(3)
  for (let i = 0; i < 20000 && !view().enemies.some((e) => e.kind === 'boss'); i++) step(true)
  await expect(page.locator('.boss.shielded')).toContainText('Scudo', { timeout: 45000 })
  await expect(page.locator('.boss-head')).toContainText('Eclisse')
  for (let i = 0; i < 30000 && view().phase !== 'lost' && view().phase !== 'won'; i++) step(true)
  expect(view().phase).toBe('won')
  socket.send(encode({ _tag: 'end' }))
  await expect(page.locator('.interlude')).toContainText('Vittoria', { timeout: 45000 })
  const scene = page.locator('.story')
  await expect(scene).toContainText('Cessato allarme')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('cyberquest.pilot.v1')!))
  expect(stored.completed).toEqual([30])
  expect(stored.wins).toBe(1)
  await expect(page.locator('.report')).toHaveCount(0)
  await button(/^Pausa scena/).click()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await expect(scene).toContainText('Ho portato i semi')
  await button(/^Risultati$/).click()
  await expect(page.locator('.report.won')).toBeVisible()
  const pulses = Math.floor(view().players[0]!.echoes! / 3)
  expect(pulses).toBeGreaterThan(0)
  await expect(page.locator('.echo-result')).toContainText(
    pulses === 1 ? '1 Breccia gratuita' : pulses + ' Brecce gratuite',
  )
  await expect(button(/^Prossima missione/)).toHaveCount(0)
})

test('opening a vault recovers the transmission for the squad before the mission ends', async ({ page }) => {
  // The vault is visible from the first pilot’s spawn on this seed.
  const { step, view } = await replay(page, 1, 35)
  const vault = () => view().expedition!.props!.find((p) => p.kind === 'vault')!
  const pilot = view().players[0]!
  const yaw = Math.atan2(vault().x - pilot.x, vault().z - pilot.z)
  for (let i = 0; i < 160 && vault().hp > 0; i++) step(false, -1, { ...neutral, fire: true, yaw })
  expect(vault().hp).toBe(0)
  expect(view().phase).toBe('fight')
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('cyberquest.pilot.v1')!).recordings))
    .toEqual([1])
})

test('the Breccia counter matches the shots reflected by the local pilot in co-op', async ({ page }) => {
  const { step, view } = await replay(page, 1, 42)
  for (let i = 0; i < 282; i++) step()
  const counter = page.locator('.pulse-count')
  await expect(counter).toBeVisible()
  await expect(page.locator('.tips')).toContainText('Breccia')
  await expect(counter).toHaveText('6')
  step(false, -1, { ...neutral, hack: true })
  const reflected = view().bullets.filter((b) => b.kind === 'hacked').length
  expect(reflected).toBe(6)
  await expect(counter).toBeHidden()
})
