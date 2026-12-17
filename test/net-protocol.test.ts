import assert from 'node:assert/strict'
import { test } from 'node:test'
import { neutral, standard } from '../src/game.ts'
import { checksum } from '../src/net/checksum.ts'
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
  const pressed = { ...neutral, x: 1, dash: true, choice: 2 }
  const merged = mergeControls(pressed, { ...neutral, x: -0.5, hack: true })
  assert.deepEqual(merged, { ...neutral, x: -0.5, dash: true, hack: true, choice: 2 })
  assert.deepEqual(settle(merged), { ...neutral, x: -0.5 })
  assert.equal(mergeControls({ ...neutral, choice: 0 }, { ...neutral, choice: 1 }).choice, 1)
})

test('negative zero is normalized because it does not survive JSON', () => {
  const controls = normalizeControls({ ...neutral, x: -0, z: -0, yaw: -0 })
  assert.ok(Object.is(controls.x, 0) && Object.is(controls.z, 0) && Object.is(controls.yaw, 0))
  const extra = normalizeControls({ ...neutral, extra: 1 } as typeof neutral)
  assert.deepEqual(Object.keys(extra).sort(), Object.keys(neutral).sort())
})

test('client messages are validated by schema', () => {
  const join = { _tag: 'join', version, code: '', map: 'lava', name: 'Neo', loadout: standard }
  assert.deepEqual(parseClientMessage(JSON.stringify(join)), join)
  assert.deepEqual(parseClientMessage(encode({ _tag: 'input', controls: neutral })), {
    _tag: 'input',
    controls: neutral,
  })
  const invalid = [
    'not json',
    '{}',
    JSON.stringify({ ...join, map: 'moon' }),
    JSON.stringify({ ...join, loadout: { ...standard, role: 'wizard' } }),
    JSON.stringify({ ...join, name: 'x'.repeat(65) }),
    JSON.stringify({ _tag: 'input', controls: { ...neutral, x: 1.5 } }),
    JSON.stringify({ _tag: 'input', controls: { ...neutral, choice: 3 } }),
    JSON.stringify({ _tag: 'input', controls: { ...neutral, weapon: 0.5 } }),
    JSON.stringify({ _tag: 'input', controls: { ...neutral, fire: 'yes' } }),
    '{"_tag":"input","controls":{"x":0,"z":0,"yaw":1e999,"fire":false,"weapon":0,"dash":false,"hack":false,"choice":-1}}',
  ]
  for (const text of invalid) assert.equal(parseClientMessage(text), undefined, text)
})

test('the checksum is deterministic, order-insensitive for keys and bit-exact for numbers', () => {
  const view = {
    tick: 30,
    players: [{ id: 1, x: 0.1 + 0.2, hp: 99.5, name: 'Neo', dodging: false }],
    bullets: [{ x: -0 }],
  }
  const hash = checksum(view)
  assert.ok(Number.isInteger(hash) && hash >= 0 && hash <= 0xffff_ffff)
  assert.equal(checksum(structuredClone(view)), hash)
  assert.equal(checksum(JSON.parse(JSON.stringify(view))), hash, 'survives JSON, -0 included')
  const reordered = {
    bullets: [{ x: 0 }],
    players: [{ name: 'Neo', hp: 99.5, dodging: false, x: 0.1 + 0.2, id: 1 }],
    tick: 30,
  }
  assert.equal(checksum(reordered), hash)
  assert.equal(checksum({ ...view, extra: undefined }), hash, 'undefined fields are skipped like in JSON')
  assert.notEqual(
    checksum({ ...view, players: [{ ...view.players[0], x: 0.3 }] }),
    hash,
    'a one-ulp difference shows',
  )
  assert.notEqual(checksum({ ...view, players: [{ ...view.players[0], dodging: true }] }), hash)
  assert.notEqual(checksum({ ...view, bullets: [] }), hash)
  assert.notEqual(checksum({ ...view, tick: 31 }), hash)
  assert.notEqual(checksum([1, 2]), checksum([2, 1]))
  assert.notEqual(checksum(['a']), checksum('a'))
  assert.notEqual(checksum({ a: 1, b: 2 }), checksum({ a: 2, b: 1 }))
  assert.equal(checksum(Number.NaN), checksum(-Number.NaN))
})

test('server messages are validated by schema', () => {
  const frame = { _tag: 'frame', tick: 1, commands: [{ ...neutral, id: 1 }], removed: [2] } as const
  assert.deepEqual(parseServerMessage(JSON.stringify(frame)), frame)
  const commands = Array.from({ length: 5 }, (_, id) => ({ ...neutral, id }))
  assert.equal(parseServerMessage(JSON.stringify({ ...frame, commands })), undefined, 'at most four pilots')
  assert.equal(parseServerMessage(JSON.stringify({ _tag: 'error' })), undefined)
  const hashed = { ...frame, hash: 0xffff_ffff }
  assert.deepEqual(parseServerMessage(JSON.stringify(hashed)), hashed)
  assert.equal(parseServerMessage(JSON.stringify({ ...frame, hash: -1 })), undefined)
  assert.equal(parseServerMessage(JSON.stringify({ ...frame, hash: 1.5 })), undefined)
  const lobby = { _tag: 'lobby', code: 'ABCDEF', id: 1, host: 1, map: 'rain', pilots: [], ready: 0 }
  assert.deepEqual(parseServerMessage(JSON.stringify(lobby)), lobby)
  assert.equal(parseServerMessage(JSON.stringify({ ...lobby, ready: undefined })), undefined)
  assert.deepEqual(parseClientMessage(encode({ _tag: 'rematch' })), { _tag: 'rematch' })
})
