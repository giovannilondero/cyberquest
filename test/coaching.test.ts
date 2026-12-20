import { test } from 'node:test'
import assert from 'node:assert/strict'
import { neutral, standard } from '../src/game.ts'
import { HZ } from '../src/sim/catalog.ts'
import { createSimulation } from '../src/sim/index.ts'
import { coach, convertibleShots } from '../src/ui/coaching.ts'

function opening(mission = 1, count = 1, seed = 42) {
  const pilots = Array.from({ length: count }, (_, i) => ({ id: i + 1, name: 'P', loadout: standard }))
  const sim = createSimulation({ mission, map: 'rain', seed, pilots })
  let v = sim.view()
  return (tick: number, hack = false) => {
    while (v.tick < tick) v = sim.step([{ ...neutral, id: 1, hack: hack && v.tick === tick - 1 }])
    return v
  }
}

test('the first burst in Portovecchio can be turned back before lightning and pursuit', () => {
  const step = opening()
  assert.equal(step(2.5 * HZ - 1).enemies.length, 0)
  assert.deepEqual(
    step(2.5 * HZ).enemies.map((e) => e.kind),
    ['spitter'],
  )
  const volley = step(288)
  assert.ok(volley.bullets.some((b) => b.kind === 'hostile'))
  const count = convertibleShots(volley, volley.players[0]!)
  assert.equal(count, 3)
  const reflected = step(289, true)
  assert.equal(reflected.bullets.filter((b) => b.kind === 'hacked').length, count)
  assert.equal(convertibleShots(reflected, reflected.players[0]!), 0)
  const storm = step(6 * HZ)
  assert.equal(storm.players[0]!.hp, storm.players[0]!.maxHp)
  assert.equal(storm.expedition?.hazards[0]?.kind, 'storm')
  assert.equal(step(8 * HZ - 1).enemies.filter((e) => e.kind === 'crawler').length, 0)
  assert.equal(step(8 * HZ).enemies.filter((e) => e.kind === 'crawler').length, 2)
})

test('the opening scales with pilot count and later missions retain the early ambush', () => {
  const duo = opening(1, 2)
  assert.deepEqual(
    duo(2.5 * HZ).enemies.map((e) => e.kind),
    ['spitter', 'spitter'],
  )
  assert.equal(duo(8 * HZ).enemies.filter((e) => e.kind === 'crawler').length, 3)
  assert.equal(opening(2)(90).enemies.length, 3)
})

test('contextual hints respect the current controls, prior actions, hazards and cooldowns', () => {
  const tip = coach(),
    step = opening()
  const v = step(1)
  assert.match(tip(v, v.players[0]!, 'keyboard', false, false, false), /WASD/)
  assert.equal(tip(v, v.players[0]!, 'keyboard', true, true, false), '')
  const volley = step(240)
  const p = volley.players[0]!
  assert.equal(tip(volley, p, 'gamepad', true, true, true), '')
  assert.match(tip(volley, p, 'gamepad', true, true, false), /RT \/ R2/)
  assert.match(tip(volley, p, 'touch', true, true, false), /^Breccia/)
  assert.equal(tip(volley, { ...p, breach: 0 }, 'touch', true, true, false), '')
  const next = { ...volley, tick: volley.tick + 3 * HZ }
  assert.equal(tip(next, { ...p, dash: 0 }, 'touch', true, true, false), '')
  assert.match(tip(next, p, 'keyboard', true, true, false), /^Spazio/)
  assert.equal(tip(next, { ...p, echoes: 1 }, 'keyboard', true, true, false), '')
  assert.equal(coach()({ ...next, tick: 60 * HZ }, p, 'touch', false, false, false), '')
})

test('the first full volley stays in range for at least 0.4 seconds before impact', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const step = opening(1, 1, seed)
    let available = 0
    for (let i = 1; i < 6 * HZ; i++) {
      const v = step(i)
      const p = v.players[0]!
      if (p.hp < p.maxHp) break
      available = convertibleShots(v, p) === 3 ? available + 1 : 0
    }
    assert.ok(available >= 0.4 * HZ, 'seed ' + seed + ' had ' + available + ' ticks')
  }
})
