import { test, expect } from '@playwright/test'
import { build } from 'vite'
import { maps, type Run, type Command } from '../src/game.ts'
import { createSimulation } from '../src/sim/index.ts'
import { checksum } from '../src/net/checksum.ts'
import { checksumInterval } from '../src/net/protocol.ts'
import { pilot } from '../test/pilot.ts'

declare const peer: typeof import('./replay.ts')

test('a browser replays four full Node runs with matching server checksums', async ({ page }) => {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: { write: false, lib: { entry: 'e2e/replay.ts', formats: ['iife'], name: 'peer' } },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw new Error('No replay bundle')
  await page.addScriptTag({ content: bundle.output[0].code })
  for (const map of maps) {
    const run: Run = {
      map,
      seed: 17,
      pilots: [{ id: 1, name: 'Test', loadout: { role: 'engineer', legs: 'spider', armor: 'heavy' } }],
    }
    const sim = createSimulation(run)
    const log: Command[] = []
    const expected: number[] = []
    let view = sim.view()
    while (view.tick < 14400 && view.phase !== 'lost' && view.phase !== 'won') {
      const cmd = pilot(view, view.players[0]!)
      log.push(cmd)
      view = sim.step([cmd])
      if (view.tick % checksumInterval === 0 || view.phase === 'won') expected.push(checksum(view))
    }
    expect(view.phase, map).toBe('won')
    const hashes = await page.evaluate(({ run, log, interval }) => peer.replay(run, log, interval), {
      run,
      log,
      interval: checksumInterval,
    })
    expect(hashes, map).toEqual(expected)
  }
})
