import { test } from 'node:test'
import assert from 'node:assert/strict'
import { maps } from '../src/game.ts'
import { pilot } from './pilot.ts'
import { createSimulation } from '../src/sim/index.ts'
import { HZ, MAX_BULLETS } from '../src/sim/catalog.ts'

for (const map of maps)
  test('a full run can be won through normal inputs in ' + map, () => {
    const sim = createSimulation({
      seed: 17,
      map,
      pilots: [{ id: 1, name: 'Test', loadout: { role: 'engineer', legs: 'spider', armor: 'heavy' } }],
    })
    let state = sim.view()
    let peak = 0,
      hacks = 0
    while (state.tick < 240 * HZ && state.phase !== 'lost' && state.phase !== 'won') {
      state = sim.step([pilot(state, state.players[0]!)])
      peak = Math.max(peak, state.bullets.length)
      hacks += state.events.filter((e) => e.kind === 'hack').length
    }
    assert.equal(state.phase, 'won')
    assert.equal(state.players[0]?.upgrades.length, 3)
    assert.ok(hacks > 0)
    assert.ok(peak >= 100 && peak <= MAX_BULLETS)
  })
