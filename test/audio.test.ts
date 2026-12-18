import { test } from 'node:test'
import assert from 'node:assert/strict'
import { follow, maxPerTick, place, plan, specs, Voices } from '../src/audio/plan.ts'
import type { GameEvent } from '../src/game.ts'

const shot: GameEvent = { kind: 'shot', playerId: 1, x: 4, z: 8, value: 0 }
const listener = { x: 4, z: 8, known: true }

test('weapon slots match the sound bank and hostile shots have a separate cue', () => {
  const events = [0, 1, 2, 3].map((value) => ({ ...shot, value }))
  events.push({ ...shot, playerId: -1 })
  assert.deepEqual(
    plan(events, 1, listener)
      .cues.map((c) => c.sfx)
      .sort(),
    ['hostile', 'plasma', 'rail', 'rifle', 'shotgun'],
  )
})
test('follow the local pilot and attenuate distant sounds on the correct side', () => {
  const l = { x: 0, z: 0, known: false }
  follow(l, [shot, { ...shot, playerId: 2, x: -1 }], 1)
  assert.deepEqual(l, listener)
  assert.equal(place(l, 20, 8).gain, 0.5)
  assert.ok(place(l, -20, 8).pan < 0)
  assert.ok(place(l, 20, 8).pan > 0)
})
test('collapse pellet hits and keep damage warnings audible during a swarm', () => {
  const hit: GameEvent = { ...shot, kind: 'hit' }
  const burst = plan(Array(10).fill(hit), 1, listener)
  assert.deepEqual(
    burst.cues.map((c) => c.sfx),
    ['confirm', 'hit'],
  )
  const swarm: GameEvent[] = Array.from({ length: 40 }, (_, x) => ({ ...shot, kind: 'kill', x }))
  swarm.push({ ...shot, kind: 'hurt' })
  const mix = plan(swarm, 1, listener)
  assert.equal(mix.cues.length, maxPerTick)
  assert.ok(mix.cues.some((c) => c.sfx === 'warn'))
  assert.ok(mix.duck > 0)
})
test('rapid shots respect voice gaps, release the oldest and expire', () => {
  const voices = new Voices()
  const cue = plan([shot], 1, listener).cues[0]!
  const { max, gap } = specs.rifle
  for (let i = 0; i < max; i++) {
    assert.ok(voices.admit(cue, i * gap).ok)
    voices.started('rifle', i, i * gap, 1000)
    assert.ok(!voices.admit(cue, i * gap + 1).ok)
  }
  assert.deepEqual(
    voices.admit(cue, max * gap).cut.map((v) => v.id),
    [0],
  )
  assert.ok(voices.admit(cue, 2000).ok)
  assert.equal(voices.active.length, 0)
})
test('a simultaneous four-barrel salvo shares its gain without affecting a distant opponent', () => {
  const single = plan([shot], 1, listener).cues[0]!
  const salvo = plan(
    [0, 1, 2, 3].map((value) => ({ ...shot, value })).concat([{ ...shot, playerId: 2, x: 12 }]),
    1,
    listener,
  )
  assert.equal(salvo.cues.find((c) => c.sfx === 'rifle' && c.source === 'local')!.gain, single.gain / 2)
  assert.equal(salvo.cues.find((c) => c.source === 'p2')!.gain, 0.5 * place(listener, 12, 8).gain)
})
