import { expect, test, type WebSocketRoute } from '@playwright/test'
import { getMission } from '../src/campaign.ts'
import { neutral, type Run } from '../src/game.ts'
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

// Replay real 60 Hz commands through the browser client. Hold the server clock
// on each side of the announcement to exercise input carried across the modal.
test('a dash cannot buy a module or skip the defeat sequence', async ({ page }) => {
  const mission = getMission(1)
  const pilots = [1, 2].map((id) => ({ id, name: 'Bot ' + id, loadout: botLoadout }))
  const run: Run = { mission: 1, map: mission.map, seed: 7, pilots }
  const sim = createSimulation(run)
  const bots = pilots.map(() => expeditionBot(mission))
  let view = sim.view()
  const ready = deferred<WebSocketRoute>()
  const choices: number[] = []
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
            mission: 1,
            pilots: pilots.map((p) => ({ ...p, state: 'ready' })),
          }),
        )
      }
      if (msg?._tag === 'start') socket.send(encode({ _tag: 'start', run, id: 1 }))
      if (msg?._tag === 'loaded') ready.resolve(socket)
      if (msg?._tag === 'input' && msg.controls.choice >= 0) choices.push(msg.controls.choice)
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
  const socket = await ready.promise
  function step(playing = false, choice = -1) {
    const commands = pilots.map(({ id }, i) => (playing ? bots[i]!(view, id) : { ...neutral, id, choice }))
    view = sim.step(commands)
    socket.send(encode({ _tag: 'frame', tick: view.tick, commands, removed: [] }))
  }
  await page.keyboard.down('Space')
  for (let i = 0; i < 2400 && view.phase === 'fight'; i++) step(true)
  expect(view.phase).toBe('draft')
  const cue = page.locator('.interlude')
  await expect(cue).toContainText('Livello 2')
  await expect(page.getByRole('dialog')).toBeHidden()
  for (let i = 0; i < 60; i++) step()
  const first = page.locator('.upgrade').first()
  await expect(first).toBeVisible()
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
  for (let i = 0; i < 4000 && view.phase !== 'lost'; i++) step(false, 0)
  expect(view.phase).toBe('lost')
  socket.send(encode({ _tag: 'end' }))
  await expect(cue).toContainText('Sconfitta')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Sconfitta' })).toBeFocused()
  await page.keyboard.up('Space')
  await page.keyboard.press('Space')
  await expect(button(/Rivincita/i)).toBeVisible()
})
