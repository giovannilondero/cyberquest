import assert from 'node:assert/strict'
import {test} from 'node:test'
import {neutral, standard} from '../src/game.ts'
import {
  encode,
  mergeControls,
  normalizeControls,
  parseClientMessage,
  parseCode,
  parseName,
  parseServerMessage,
  settle,
  version,
} from '../src/net/protocol.ts'

test('room codes are normalized and checked against the alphabet', () => {
  assert.equal(parseCode(''), '')
  assert.equal(parseCode('  '), '')
  assert.equal(parseCode('ab-c d23'), 'ABCD23')
  assert.equal(parseCode('ABCD2'), undefined)
  assert.equal(parseCode('ABCDE0'), undefined, 'ambiguous 0 is not in the alphabet')
  assert.equal(parseCode('ABCDEFG'), undefined)
})

test('pilot names lose control characters and are capped', () => {
  assert.equal(parseName('  Neo  '), 'Neo')
  assert.equal(parseName('a\u0000b\u202Ec\n d'), 'abc d')
  assert.equal(parseName('\u0007 \t'), undefined)
  assert.equal(parseName('x'.repeat(40)), 'x'.repeat(16))
  assert.equal(parseName('🙂'.repeat(20)), '🙂'.repeat(16), 'never splits a surrogate pair')
})

test('one-tick actions survive merging, continuous input takes the newest value', () => {
  const pressed = {...neutral, x: 1, dash: true, choice: 2}
  const merged = mergeControls(pressed, {...neutral, x: -0.5, hack: true})
  assert.deepEqual(merged, {...neutral, x: -0.5, dash: true, hack: true, choice: 2})
  assert.deepEqual(settle(merged), {...neutral, x: -0.5})
  assert.equal(mergeControls({...neutral, choice: 0}, {...neutral, choice: 1}).choice, 1)
})

test('negative zero is normalized because it does not survive JSON', () => {
  const controls = normalizeControls({...neutral, x: -0, z: -0, yaw: -0})
  assert.ok(Object.is(controls.x, 0) && Object.is(controls.z, 0) && Object.is(controls.yaw, 0))
  const extra = normalizeControls({...neutral, extra: 1} as typeof neutral)
  assert.deepEqual(Object.keys(extra).sort(), Object.keys(neutral).sort())
})

test('client messages are validated by schema', () => {
  const join = {_tag: 'join', version, code: '', map: 'lava', name: 'Neo', loadout: standard}
  assert.deepEqual(parseClientMessage(JSON.stringify(join)), join)
  assert.deepEqual(parseClientMessage(encode({_tag: 'input', controls: neutral})), {_tag: 'input', controls: neutral})
  const invalid = [
    'not json',
    '{}',
    JSON.stringify({...join, map: 'moon'}),
    JSON.stringify({...join, loadout: {...standard, role: 'wizard'}}),
    JSON.stringify({...join, name: 'x'.repeat(65)}),
    JSON.stringify({_tag: 'input', controls: {...neutral, x: 1.5}}),
    JSON.stringify({_tag: 'input', controls: {...neutral, choice: 3}}),
    JSON.stringify({_tag: 'input', controls: {...neutral, weapon: 0.5}}),
    JSON.stringify({_tag: 'input', controls: {...neutral, fire: 'yes'}}),
    '{"_tag":"input","controls":{"x":0,"z":0,"yaw":1e999,"fire":false,"weapon":0,"dash":false,"hack":false,"choice":-1}}',
  ]
  for (const text of invalid) assert.equal(parseClientMessage(text), undefined, text)
})

test('server messages are validated by schema', () => {
  const frame = {_tag: 'frame', tick: 1, commands: [{...neutral, id: 1}], removed: [2]} as const
  assert.deepEqual(parseServerMessage(JSON.stringify(frame)), frame)
  const commands = Array.from({length: 5}, (_, id) => ({...neutral, id}))
  assert.equal(parseServerMessage(JSON.stringify({...frame, commands})), undefined, 'at most four pilots')
  assert.equal(parseServerMessage(JSON.stringify({_tag: 'error'})), undefined)
})
