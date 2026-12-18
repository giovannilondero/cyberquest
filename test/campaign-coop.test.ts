import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getMission } from '../src/campaign.ts'
import type { Simulation } from '../src/game.ts'
import { Room, type Seat } from '../src/net/room.ts'
import { tickMs } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'
import { expeditionBot, botLoadout } from './expedition-bot.ts'

// Advance the authoritative room with a virtual clock. Network serialization,
// the simulation and the four pilots' inputs are the same as in an online run.
test('a squad completes three missions without a new code, resetting its mounts and wallets', () => {
  let active: Simulation | undefined
  const room = new Room({
    code: 'ABCDEF',
    mission: 1,
    map: 'rain',
    seed: () => 7,
    onClose: () => assert.fail('unexpected disconnection'),
    createSimulation(run) {
      active = createSimulation(run)
      return active
    },
  })
  const seats: Seat[] = []
  for (let i = 1; i <= 4; i++) {
    const seat = room.join('Pilot ' + i, botLoadout, { send() {}, fail: (message) => assert.fail(message) })
    assert.ok(typeof seat !== 'string')
    seats.push(seat)
  }
  for (let id = 1; id <= 3; id++) {
    const start = id * 1_000_000
    assert.equal(room.mission, id)
    const mission = getMission(id)
    const bots = seats.map(() => expeditionBot(mission))
    assert.ok(room.start(seats[0]!, start))
    assert.ok(active)
    let view = active.view()
    for (const p of view.players) {
      assert.deepEqual(p.loadout.guns, [0, -1, -1, -1])
      assert.deepEqual(p.reserve, [])
      assert.equal(p.credits, 0)
      assert.deepEqual(p.upgrades, [])
    }
    for (let tick = 1; room.phase === 'playing' && tick <= 36000; tick++) {
      seats.forEach((s, i) => room.input(s, bots[i]!(view, s.pilot.id)))
      room.advance(start + (tick + 0.5) * tickMs)
      view = active.view()
    }
    assert.equal(view.phase, 'won', mission.name)
    assert.ok(view.players.every((p) => p.upgrades.length > 0))
    assert.ok(view.players.every((p) => p.loadout.guns!.filter((gun) => gun >= 0).length > 1))
    assert.equal(room.code, 'ABCDEF')
    for (const seat of seats) assert.ok(room.rematch(seat))
  }
})
