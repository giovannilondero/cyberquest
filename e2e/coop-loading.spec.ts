import { expect, test, type Page } from '@playwright/test'
import { checksumInterval, encode, type ServerMessage } from '../src/net/protocol.ts'
import { readManifest, readTape } from '../test/tape.ts'

const folder = 'test/tapes'
const tape = readTape(
  folder,
  readManifest(folder).find(({ name }) => name === 'squad-12.tape')!,
)

/** Ticks `from`..`to` of the recorded squad run; the one at `wrong` carries a bad checksum. */
const frames = (from: number, to: number, wrong?: number): ServerMessage[] =>
  tape.ticks.slice(from - 1, to).map(({ commands, leaves, checksum }, i) => {
    const tick = from + i
    const hash = tick === wrong ? (checksum ^ 1) >>> 0 : checksum
    return {
      _tag: 'frame',
      tick,
      commands: commands.map((command) => ({ ...command, gear: command.gear === true })),
      removed: leaves,
      ...(tick % checksumInterval === 0 ? { hash } : {}),
    }
  })

/** Delivers every message in one task of the page, so it cannot load anything between them. */
const say = (page: Page, list: ServerMessage[]) =>
  page.evaluate(
    (texts) => {
      const { coopSocket } = window as unknown as { coopSocket: WebSocket }
      for (const data of texts) coopSocket.onmessage?.(new MessageEvent('message', { data }))
    },
    list.map((message) => encode(message)),
  )

/** Opens a room on a scripted socket and starts the recorded run with `early` frames right behind. */
async function launch(page: Page, early: ServerMessage[]) {
  await page.addInitScript(() => {
    class ScriptedSocket {
      static readonly OPEN = 1
      readyState = 1
      onopen?: () => void
      constructor() {
        Object.assign(window, { coopSocket: this })
        setTimeout(() => this.onopen?.())
      }
      send() {}
      close() {
        this.readyState = 3
      }
    }
    Object.assign(window, { WebSocket: ScriptedSocket })
  })
  await page.goto('/')
  const button = (name: RegExp) => page.getByRole('button', { name })
  await button(/impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await button(/fatto/i).click()
  await button(/co-op/i).click()
  await button(/crea stanza/i).click()
  await button(/crea stanza/i).click()
  await page.waitForFunction(() => 'coopSocket' in window)
  const { run } = tape
  const pilots = run.pilots.map((pilot) => ({ ...pilot, state: 'ready' as const }))
  const id = pilots[0]!.id
  await say(page, [
    { _tag: 'lobby', code: 'ABCDEF', id, host: id, map: run.map, mission: run.mission!, pilots, ready: 4 },
  ])
  await expect(button(/avvia missione/i)).toBeVisible()
  await say(page, [{ _tag: 'start', run, id }, ...early])
}

const desync = (page: Page) => page.getByText('Partita desincronizzata', { exact: false })

test('a wrong checksum received while the mission loads closes the room', async ({ page }) => {
  await launch(page, frames(1, 45, 30))
  await expect(desync(page)).toBeVisible()
  await expect(page.getByRole('button', { name: /crea stanza/i })).toBeVisible()
})

test('a valid backlog opens play and later checksums are still verified', async ({ page }) => {
  await launch(page, frames(1, 45))
  await expect(page.locator('.slot').first()).toBeVisible()
  await say(page, frames(46, 60))
  await expect(desync(page)).toHaveCount(0)
  await expect(page.locator('.slot').first()).toBeVisible()
  await say(page, frames(61, 90, 90))
  await expect(desync(page)).toBeVisible()
})
