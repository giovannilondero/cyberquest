import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { chipInfo, chipsUnlockedBy, clampChip, nextChip, unlockedChips } from '../src/chips.ts'
import { chips } from '../src/game.ts'
import { readProfile } from '../src/profile.ts'
import { encode, parseClientMessage, version } from '../src/net/protocol.ts'
import { standard } from '../src/game.ts'

const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
function storage(value: string | null) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => value, setItem: () => {} },
  })
}
afterEach(() => {
  if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

test('chips unlock at 1/3/6/10/15/20/25/30 unique completed missions', () => {
  assert.deepEqual(
    chips.map((chip) => chipInfo[chip].required),
    [0, 1, 3, 6, 10, 15, 20, 25, 30],
  )
  assert.deepEqual(unlockedChips(0), ['none'])
  assert.deepEqual(unlockedChips(6), ['none', 'reserve', 'hull', 'sprint'])
  assert.equal(nextChip(6), 'pulse')
  assert.equal(nextChip(30), undefined)
  assert.deepEqual(chipsUnlockedBy(2, 6), ['hull', 'sprint'])
  assert.equal(clampChip('phoenix', 29), 'none')
  assert.equal(clampChip('phoenix', 30), 'phoenix')
  assert.equal(clampChip('wizard', 30), 'none')
})
test('profiles migrate to no chip and drop chips they have not unlocked', () => {
  storage(null)
  const fresh = readProfile()
  assert.equal(fresh.loadout.chip, 'none')
  const { chip: _, ...old } = fresh.loadout
  storage(JSON.stringify({ ...fresh, loadout: old }))
  assert.equal(readProfile().loadout.chip, 'none')
  storage(JSON.stringify({ ...fresh, completed: [1, 2], loadout: { ...old, chip: 'hull' } }))
  assert.equal(readProfile().loadout.chip, 'none')
  storage(JSON.stringify({ ...fresh, completed: [1, 2, 3], loadout: { ...old, chip: 'hull' } }))
  assert.equal(readProfile().loadout.chip, 'hull')
  storage(JSON.stringify({ ...fresh, completed: [1, 2, 3], loadout: { ...old, chip: 'wizard' } }))
  assert.deepEqual(readProfile(), { ...fresh, completed: [1, 2, 3] })
})
test('the wire accepts known chip ids only', () => {
  assert.equal(version, 11)
  const join = { _tag: 'join', version, code: '', map: 'lava', name: 'Neo', loadout: standard } as const
  assert.ok(parseClientMessage(encode({ ...join, loadout: { ...standard, chip: 'phoenix' } })))
  assert.ok(parseClientMessage(encode(join)))
  assert.equal(
    parseClientMessage(JSON.stringify({ ...join, loadout: { ...standard, chip: 'wizard' } })),
    undefined,
  )
})
