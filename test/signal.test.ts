import { test } from 'node:test'
import assert from 'node:assert/strict'
import { maxPerTick, plan } from '../src/audio/plan.ts'
import { score } from '../src/audio/signal.ts'
import { chapters, duration } from '../src/story.ts'
import type { GameEvent } from '../src/game.ts'

const listener = { x: 0, z: 0, known: true }
const echo: GameEvent = { kind: 'echo', x: 0, z: 0, playerId: 7, value: 3 }

test('a perfect dash is local, supersedes grazing and keeps the automatic pulse audible', () => {
  const pulse: GameEvent = { ...echo, kind: 'hack', value: 6 }
  const graze: GameEvent = { ...echo, kind: 'graze' }
  const events = [pulse, echo, graze]
  const local = plan(events, 7, listener)
  assert.equal(local.echo, 3)
  assert.deepEqual(
    local.cues.map((c) => c.sfx),
    ['hack'],
  )
  assert.ok(local.cues[0]!.gain > 0 && local.cues[0]!.gain < plan([pulse], 7, listener).cues[0]!.gain)
  assert.deepEqual(plan(events, 8, listener), plan([pulse], 8, listener))
  assert.equal(plan([{ ...echo, value: 4 }], 7, listener).echo, 0)
})

test('the dash response counts against the tick budget without masking a warning', () => {
  const crowd: GameEvent[] = Array.from({ length: 20 }, (_, x) => ({ ...echo, x, kind: 'kill' }))
  const mix = plan([...crowd, echo, { ...echo, kind: 'hurt' }], 7, listener)
  assert.equal(mix.echo, 3)
  assert.equal(mix.cues.length + 1, maxPerTick)
  assert.ok(mix.cues.some((c) => c.sfx === 'warn'))
})

test('the first two pitches resolve into three taps with Ada’s cadence', () => {
  const refrain = score(3)
  assert.deepEqual(
    score(1).map((s) => s.pitch),
    [refrain[0]!.pitch],
  )
  assert.deepEqual(
    score(2).map((s) => s.pitch),
    [refrain[1]!.pitch],
  )
  assert.equal(refrain.length, 3)
  assert.ok(refrain[2]!.at - refrain[1]!.at > 3 * (refrain[1]!.at - refrain[0]!.at))
  assert.deepEqual(
    score('knocks').map((s) => s.at),
    score('door').map((s) => s.at),
  )
  assert.notDeepEqual(score('knocks')[0]!.tones, score('door')[0]!.tones)
  assert.equal(score('reply').length, 7)
  for (const chapter of chapters) {
    for (const beat of [...chapter.intro, ...chapter.victory]) {
      if (!beat[3]) continue
      for (const hit of score(beat[3])) assert.ok(1000 * hit.at < duration(beat))
    }
  }
})
