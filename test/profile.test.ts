import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { readProfile, save } from '../src/profile.ts'

const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
function storage(value: string | null) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => value,
      setItem: (_key: string, record: string) => {
        value = record
      },
    },
  })
}
afterEach(() => {
  if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

test('persist the loadout, weapon and local records independently of the defaults', () => {
  storage(null)
  const profile = readProfile()
  profile.loadout.legs = 'spider'
  profile.weapon = 3
  profile.wins = 2
  assert.equal(save(profile), true)
  assert.deepEqual(readProfile(), profile)
  storage(null)
  assert.equal(readProfile().loadout.legs, 'biped')
})
test('ignore malformed or out-of-range stored profiles', () => {
  storage(null)
  const fresh = readProfile()
  for (const value of [
    '{',
    'null',
    JSON.stringify({ ...fresh, music: 2 }),
    JSON.stringify({ ...fresh, weapon: 4 }),
    JSON.stringify({ ...fresh, wins: -1 }),
  ]) {
    storage(value)
    assert.deepEqual(readProfile(), fresh)
  }
})
test('private storage failures leave the game playable and signal an unsaved change', () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('Storage disabled')
    },
  })
  const p = readProfile()
  assert.equal(p.runs, 0)
  assert.equal(save(p), false)
})
