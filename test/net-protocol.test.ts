import assert from 'node:assert/strict'
import { test } from 'node:test'
import { neutral, standard } from '../src/game.ts'
import { checksum } from '../src/net/checksum.ts'
import {
  encode,
  hasActions,
  mergeControls,
  normalizeControls,
  parseClientMessage,
  parseCode,
  parseName,
  parseServerMessage,
  settle,
  version,
} from '../src/net/protocol.ts'

/** Neutral controls as the server relays them: `gear` is always a boolean. */
const idle = { ...neutral, gear: false }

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
  assert.deepEqual(merged, { ...idle, x: -0.5, dash: true, hack: true, choice: 2 })
  assert.deepEqual(settle(merged), { ...idle, x: -0.5 })
  assert.equal(mergeControls({ ...neutral, choice: 0 }, { ...neutral, choice: 1 }).choice, 1)
})

test('negative zero is normalized because it does not survive JSON', () => {
  const controls = normalizeControls({ ...neutral, x: -0, z: -0, yaw: -0 })
  assert.ok(Object.is(controls.x, 0) && Object.is(controls.z, 0) && Object.is(controls.yaw, 0))
  const extra = normalizeControls({ ...neutral, extra: 1 } as typeof neutral)
  assert.deepEqual(Object.keys(extra).sort(), Object.keys(idle).sort())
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

test('campaign missions, weapon sets and the gear action are part of the contract', () => {
  const join = { _tag: 'join', version, code: '', map: 'lava', name: 'Neo', loadout: standard }
  const campaign = { ...join, mission: 30, loadout: { ...standard, guns: [7] } }
  assert.deepEqual(parseClientMessage(JSON.stringify(campaign)), campaign)
  for (const gun of [0, 3, 7]) {
    const single = { ...join, loadout: { ...standard, guns: [gun] } }
    assert.deepEqual(parseClientMessage(JSON.stringify(single)), single)
  }
  assert.deepEqual(parseClientMessage(JSON.stringify({ ...join, mission: 1 })), { ...join, mission: 1 })
  const geared = { _tag: 'input', controls: { ...neutral, gear: true } }
  assert.deepEqual(parseClientMessage(JSON.stringify(geared)), geared)
  const invalid = [
    { ...join, mission: 0 },
    { ...join, mission: 31 },
    { ...join, mission: 2.5 },
    { ...join, mission: '3' },
    { ...join, mission: null },
    { ...join, loadout: { ...standard, guns: [] } },
    { ...join, loadout: { ...standard, guns: [8] } },
    { ...join, loadout: { ...standard, guns: [-1] } },
    { ...join, loadout: { ...standard, guns: [3.5] } },
    { ...join, loadout: { ...standard, guns: [0, 1] } },
    { ...join, loadout: { ...standard, guns: [0, 1, 2] } },
    { ...join, loadout: { ...standard, guns: [0, 1, 2, 3] } },
    { ...join, loadout: { ...standard, guns: [0, 1, 2, 3, 4] } },
    { ...join, loadout: { ...standard, guns: 3 } },
    { ...join, loadout: { ...standard, guns: 'all' } },
    { _tag: 'input', controls: { ...neutral, gear: 1 } },
  ]
  for (const message of invalid) assert.equal(parseClientMessage(JSON.stringify(message)), undefined)

  const lobby = {
    _tag: 'lobby',
    code: 'ABCDEF',
    id: 1,
    host: 1,
    map: 'rain',
    mission: 12,
    pilots: [],
    ready: 0,
  }
  assert.deepEqual(parseServerMessage(JSON.stringify(lobby)), lobby)
  assert.equal(parseServerMessage(JSON.stringify({ ...lobby, mission: 31 })), undefined)
  const run = { seed: 7, map: 'abyss', mission: 5, pilots: [{ id: 1, name: 'Neo', loadout: standard }] }
  assert.deepEqual(parseServerMessage(JSON.stringify({ _tag: 'start', run, id: 1 })), {
    _tag: 'start',
    run,
    id: 1,
  })
  const classic = { seed: 7, map: 'abyss', pilots: [] }
  assert.deepEqual(parseServerMessage(JSON.stringify({ _tag: 'start', run: classic, id: 1 }))?._tag, 'start')
  assert.equal(
    parseServerMessage(JSON.stringify({ _tag: 'start', run: { ...run, mission: 0 }, id: 1 })),
    undefined,
  )
})

test('gear is a one-tick action like dash and hack', () => {
  assert.equal(mergeControls({ ...neutral, gear: true }, { ...neutral, x: 1 }).gear, true)
  assert.equal(mergeControls(neutral, { ...neutral, gear: true }).gear, true)
  assert.equal(mergeControls(neutral, neutral).gear, false)
  assert.equal(settle({ ...neutral, gear: true }).gear, false)
  assert.equal(hasActions({ ...neutral, gear: true }), true)
  assert.equal(hasActions(neutral), false)
  assert.equal(normalizeControls(neutral).gear, false, 'absent gear is relayed as false')
  assert.equal(normalizeControls({ ...neutral, gear: true }).gear, true)
})

test('swap is an optional one-tick action that keeps its destination slot', () => {
  const swapped = { _tag: 'input', controls: { ...neutral, weapon: 2, swap: 0 } }
  assert.deepEqual(parseClientMessage(JSON.stringify(swapped)), swapped, 'gun 0 is a valid swap')
  const seven = { _tag: 'input', controls: { ...neutral, weapon: 3, swap: 7 } }
  assert.deepEqual(parseClientMessage(JSON.stringify(seven)), seven)
  const legacy = { _tag: 'input', controls: neutral }
  assert.deepEqual(parseClientMessage(JSON.stringify(legacy)), legacy, 'inputs without swap still parse')
  for (const swap of [-1, 8, 1.5, '2', null, true])
    assert.equal(
      parseClientMessage(JSON.stringify({ _tag: 'input', controls: { ...neutral, swap } })),
      undefined,
      JSON.stringify(swap),
    )
  const frame = { _tag: 'frame', tick: 1, commands: [{ ...idle, weapon: 1, swap: 4, id: 1 }], removed: [] }
  assert.deepEqual(parseServerMessage(JSON.stringify(frame)), frame)
  assert.equal(
    parseServerMessage(JSON.stringify({ ...frame, commands: [{ ...idle, swap: 8, id: 1 }] })),
    undefined,
  )

  assert.equal('swap' in normalizeControls(neutral), false, 'absent swap stays absent')
  assert.equal(normalizeControls({ ...neutral, swap: 0 }).swap, 0)
  assert.equal(hasActions({ ...neutral, swap: 0 }), true)
  assert.equal(hasActions(neutral), false)
  assert.equal('swap' in settle({ ...neutral, weapon: 2, swap: 5 }), false)
  assert.equal(settle({ ...neutral, weapon: 2, swap: 5 }).weapon, 2, 'settling keeps the selected slot')

  // A newer input without a swap keeps the pending one and the slot it targets.
  const kept = mergeControls({ ...neutral, weapon: 2, swap: 0 }, { ...neutral, weapon: 1, x: 1 })
  assert.equal(kept.swap, 0)
  assert.equal(kept.weapon, 2)
  assert.equal(kept.x, 1)
  // A newer swap replaces the older one together with its slot.
  const replaced = mergeControls({ ...neutral, weapon: 2, swap: 0 }, { ...neutral, weapon: 3, swap: 6 })
  assert.equal(replaced.swap, 6)
  assert.equal(replaced.weapon, 3)
  assert.equal('swap' in mergeControls(neutral, { ...neutral, weapon: 1 }), false)
})

test('equipment changes use the same schema as joining and support cancellation', () => {
  const change = { _tag: 'equip', loadout: { ...standard, guns: [7] } }
  for (const message of [change, { _tag: 'edit' }, { _tag: 'equip' }])
    assert.deepEqual(parseClientMessage(JSON.stringify(message)), message)
  for (const loadout of [
    null,
    {},
    { ...standard, guns: [1, 2] },
    { ...standard, guns: [1, 2, 3] },
    { ...standard, guns: [0, 1, 2, 7] },
    { ...standard, role: 'pilot' },
  ]) {
    assert.equal(parseClientMessage(JSON.stringify({ ...change, loadout })), undefined)
  }
})
