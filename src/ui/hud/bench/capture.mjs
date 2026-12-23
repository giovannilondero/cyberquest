// HUD screenshots at fixed game moments. The page joins a mocked co-op room
// whose authoritative clock is driven from here by the autopilot, so every
// run reaches the same ticks: mission start, combat, guardian arrival, phase
// change and low integrity.
//
//   node src/ui/hud/bench/capture.mjs http://127.0.0.1:5203 .local/shots/hud after
import { mkdir } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { getMission } from '../../../campaign.ts'
import { neutral } from '../../../game.ts'
import { encode, parseClientMessage } from '../../../net/protocol.ts'
import { createSimulation } from '../../../sim/index.ts'
import { botLoadout, expeditionBot } from '../../../../test/expedition-bot.ts'

const [base = 'http://127.0.0.1:5203', out = '.local/shots/hud', label = 'after', only = ''] =
  process.argv.slice(2)
await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  executablePath: '/usr/bin/brave',
  args: [
    '--enable-gpu',
    '--use-gl=angle',
    '--use-angle=gl',
    '--ignore-gpu-blocklist',
    '--disable-dev-shm-usage',
  ],
})
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** The lobby needs two pilots; `keep` of them stay after the first tick. */
async function session(context, keep, seed = 7) {
  const pilots = Math.max(2, keep)
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error('pageerror', e.message))
  const mission = getMission(1)
  const crew = Array.from({ length: pilots }, (_, i) => ({
    id: i + 1,
    name: ['Reboot', 'Vega', 'Nox', 'Ilio'][i],
    loadout: botLoadout,
  }))
  const run = { mission: 1, map: mission.map, seed, pilots: crew }
  const sim = createSimulation(run)
  const bots = crew.map(() => expeditionBot(mission))
  let view = sim.view()
  let socket
  let loaded
  const ready = new Promise((r) => (loaded = r))
  await page.routeWebSocket('**/coop', (ws) => {
    ws.onMessage((raw) => {
      const msg = parseClientMessage(String(raw))
      if (msg?._tag === 'join')
        ws.send(
          encode({
            _tag: 'lobby',
            id: 1,
            host: 1,
            ready: pilots,
            code: 'ABCDEF',
            map: run.map,
            mission: 1,
            pilots: crew.map((p) => ({ ...p, state: 'ready' })),
          }),
        )
      if (msg?._tag === 'start') ws.send(encode({ _tag: 'start', run, id: 1 }))
      if (msg?._tag === 'loaded') {
        socket = ws
        loaded()
      }
    })
  })
  await page.goto(base)
  const button = (name) => page.getByRole('button', { name }).first()
  await button(/impostazioni/i).click()
  await page.getByRole('combobox').selectOption('high')
  const scenes = page.getByLabel('Scene della campagna')
  if (await scenes.isChecked()) await scenes.uncheck()
  await button(/fatto/i).click()
  await button(/co-op/i).click()
  await button(/crea stanza/i).click()
  await button(/crea stanza/i).click()
  await button(/avvia missione/i).click()
  await ready
  /** Advance `n` ticks; `pace` ms between ticks lets the page draw them. */
  let removed = crew.slice(keep).map((p) => p.id)
  async function step(n, { pace = 0, idle = false, until } = {}) {
    for (let i = 0; i < n && view.phase !== 'won' && view.phase !== 'lost'; i++) {
      for (const id of removed) sim.remove(id)
      const commands = view.players.map(({ id }) =>
        idle && id === 1 ? { ...neutral, id } : bots[id - 1](view, id),
      )
      view = sim.step(commands)
      socket.send(encode({ _tag: 'frame', tick: view.tick, commands, removed }))
      removed = []
      if (until?.(view)) break
      if (pace) await wait(pace)
      else if (i % 120 === 119) await wait(5)
    }
  }
  return { page, step, view: () => view }
}
async function shot(page, name) {
  const path = `${out}/${name}-${label}.jpg`
  await page.screenshot({ path, quality: 86 })
  console.log(path)
}
const viewports = [
  { name: '1440', viewport: { width: 1440, height: 900 }, full: true },
  { name: '1920', viewport: { width: 1920, height: 1080 } },
  { name: 'phone-portrait', viewport: { width: 390, height: 844 }, mobile: true },
  { name: 'phone-landscape', viewport: { width: 844, height: 390 }, mobile: true },
]
try {
  for (const v of viewports) {
    if (only && !v.name.includes(only)) continue
    const context = await browser.newContext({
      viewport: v.viewport,
      ...(v.mobile ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}),
    })
    const { page, step, view } = await session(context, 1)
    const boss = (x) => x.enemies.some((e) => e.kind === 'boss')
    if (!v.mobile) await page.mouse.move(v.viewport.width * 0.62, v.viewport.height * 0.38)
    await step(30, { pace: 16 })
    await wait(250)
    await shot(page, v.name + '-01-start')
    // First firefight: the autopilot meets a patrol around tick 900.
    await step(860)
    await step(140, { pace: 16 })
    if (!v.mobile) await page.mouse.move(v.viewport.width * 0.6, v.viewport.height * 0.42)
    await shot(page, v.name + '-02-combat')
    await step(6000, { until: boss })
    await step(20, { pace: 16 })
    await wait(320)
    await shot(page, v.name + '-03-guardian')
    if (v.full) {
      // Let the arrival card collapse into the bar first.
      await step(130, { pace: 16 })
      await step(4000, { until: (x) => (x.enemies.find((e) => e.kind === 'boss')?.guardian?.phase ?? 1) > 1 })
      await step(14, { pace: 16 })
      await wait(120)
      await shot(page, v.name + '-04-phase')
      // Stand still under fire until integrity is critical.
      await step(3000, { idle: true, pace: 1, until: (x) => x.players[0].hp < x.players[0].maxHp * 0.22 })
      await wait(200)
      await shot(page, v.name + '-05-critical')
    }
    await context.close()
    void view
  }
  if (!only || only === 'coop') {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const { page, step } = await session(context, 3)
    await page.mouse.move(900, 380)
    await step(1100)
    await step(80, { pace: 16 })
    await shot(page, '1440-06-coop')
    await context.close()
  }
} finally {
  await browser.close()
}
