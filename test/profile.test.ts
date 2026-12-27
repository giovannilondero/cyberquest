import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { onPersistence, openProfile, persistence, readProfile, resume, save } from '../src/profile.ts'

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

test('persist the loadout and local records independently of the defaults', () => {
  storage(null)
  const profile = readProfile()
  profile.loadout.legs = 'spider'
  assert.equal(profile.weapon, 0)
  profile.scenes = false
  profile.introduced = [1, 4]
  profile.recordings = [6, 1]
  profile.zoom = 125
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
test('fresh profiles start the campaign at mission 1 with the default weapons', () => {
  storage(null)
  const profile = readProfile()
  assert.equal(profile.mission, 1)
  assert.equal(profile.completed.length, 0)
  assert.deepEqual(profile.loadout.guns, [0])
  assert.equal(profile.weapon, 0)
  profile.mission = 0
  profile.completed.push(1, 4)
  profile.loadout.guns = [7]
  assert.equal(save(profile), true)
  assert.deepEqual(readProfile(), profile)
})
test('profiles saved before the campaign migrate without losing anything', () => {
  const old = {
    name: 'Veteran',
    loadout: { role: 'ghost', armor: 'heavy', legs: 'tracks' },
    map: 'abyss',
    weapon: 2,
    music: 0.1,
    sfx: 0.2,
    muted: true,
    quality: 'low',
    shake: false,
    kills: 321,
    wins: 4,
    runs: 9,
    best: 3,
  }
  storage(JSON.stringify(old))
  assert.deepEqual(readProfile(), {
    ...old,
    weapon: 0,
    zoom: 110,
    scenes: true,
    introduced: [],
    recordings: [],
    loadout: { ...old.loadout, guns: [2], chip: 'none' },
    mission: 1,
    completed: [],
  })
  storage(JSON.stringify({ ...old, mission: 0 }))
  assert.equal(readProfile().mission, 0, 'classic mode is a valid choice')
  storage(JSON.stringify({ ...old, completed: [30, 2] }))
  assert.deepEqual(readProfile().completed, [30, 2])
})
test('old four-gun profiles keep the gun of their selected slot as the single starter', () => {
  storage(null)
  const fresh = readProfile()
  for (const [weapon, guns, starter] of [
    [0, [7, 0, 5, 2], 7],
    [1, [7, 0, 5, 2], 0],
    [3, [7, 0, 5, 2], 2],
    [3, undefined, 3],
    [1, undefined, 1],
    [2, [4], 4],
  ] as const) {
    const loadout = guns ? { ...fresh.loadout, guns } : { ...fresh.loadout, guns: undefined }
    storage(JSON.stringify({ ...fresh, kills: 77, completed: [1, 2], weapon, loadout }))
    const profile = readProfile()
    assert.deepEqual(profile.loadout.guns, [starter], JSON.stringify({ weapon, guns }))
    assert.equal(profile.weapon, 0)
    assert.equal(profile.kills, 77, 'records survive the migration')
    assert.deepEqual(profile.completed, [1, 2])
  }
})
test('invalid campaign fields are rejected like any other corrupt value', () => {
  storage(null)
  const fresh = readProfile()
  for (const value of [
    { ...fresh, mission: 31 },
    { ...fresh, mission: -1 },
    { ...fresh, mission: 1.5 },
    { ...fresh, mission: '2' },
    { ...fresh, completed: [0] },
    { ...fresh, completed: [31] },
    { ...fresh, completed: [3, 3] },
    { ...fresh, completed: [2.5] },
    { ...fresh, completed: 'all' },
    { ...fresh, recordings: [1, 1] },
    { ...fresh, recordings: [7] },
    { ...fresh, loadout: { ...fresh.loadout, guns: [] } },
    { ...fresh, loadout: { ...fresh.loadout, guns: [8] } },
    { ...fresh, loadout: { ...fresh.loadout, guns: [-1] } },
    { ...fresh, loadout: { ...fresh.loadout, guns: [1.5] } },
    { ...fresh, loadout: { ...fresh.loadout, guns: [0, 1] } },
    { ...fresh, loadout: { ...fresh.loadout, guns: [0, 1, 2] } },
    { ...fresh, loadout: { ...fresh.loadout, guns: [0, 1, 2, 2] } },
    { ...fresh, loadout: { ...fresh.loadout, guns: [0, 1, 2, 8] } },
    { ...fresh, loadout: { ...fresh.loadout, guns: [0, 1, 2, 3, 4] } },
    { ...fresh, weapon: 4 },
  ]) {
    storage(JSON.stringify(value))
    assert.deepEqual(readProfile(), fresh, JSON.stringify(value))
  }
})
test('a read profile never shares state with the defaults', () => {
  storage(null)
  const first = readProfile()
  first.loadout.guns[0] = 6
  first.completed.push(5)
  storage(null)
  const second = readProfile()
  assert.deepEqual(second.loadout.guns, [0])
  assert.deepEqual(second.completed, [])
})

/** A storage whose accesses throw on demand, with the bytes and the writes in view. */
function flaky(value: string | null) {
  const disk = { value, writes: 0, getter: false, read: false, write: false }
  const local = {
    getItem: () => {
      if (disk.read) throw new Error('Read denied')
      return disk.value
    },
    setItem: (_key: string, record: string) => {
      if (disk.write) throw new Error('Quota exceeded')
      disk.writes++
      disk.value = record
    },
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      if (disk.getter) throw new Error('Storage disabled')
      return local
    },
  })
  return disk
}
function veteran() {
  storage(null)
  return JSON.stringify({ ...readProfile(), name: 'Veteran', runs: 23 })
}
for (const failure of ['getter', 'read'] as const)
  test(`a profile hidden by one failed ${failure} is never overwritten, and a reload recovers it`, () => {
    const seed = veteran()
    const disk = flaky(seed)
    disk[failure] = true
    const { found, profile } = openProfile()
    assert.equal(found, 'inaccessible')
    assert.equal(persistence(), 'unreadable')
    assert.equal(profile.runs, 0, 'the game stays playable')
    assert.equal(save(profile), false)
    assert.equal(persistence(), 'unreadable')

    disk[failure] = false
    assert.equal(save(profile), false)
    assert.equal(persistence(), 'conflict')
    resume()
    assert.equal(save(profile), false)
    assert.equal(disk.writes, 0)
    assert.equal(disk.value, seed)

    const reloaded = openProfile()
    assert.equal(reloaded.found, 'present')
    assert.equal(reloaded.profile.runs, 23)
    assert.equal(persistence(), 'ready')
    assert.equal(save(reloaded.profile), true)
  })
test('a retry that finds no save allows saving, and keeps the changes made meanwhile', () => {
  const disk = flaky(null)
  disk.read = true
  const { profile } = openProfile()
  profile.runs = 1
  assert.equal(save(profile), false)
  resume()
  assert.equal(persistence(), 'unreadable')
  disk.read = false
  resume()
  assert.equal(persistence(), 'ready')
  assert.equal(readProfile().runs, 1)
})
test('a retry without local changes writes nothing', () => {
  const disk = flaky(null)
  disk.read = true
  const { profile } = openProfile()
  disk.read = false
  resume()
  assert.equal(persistence(), 'ready')
  assert.equal(disk.writes, 0)
  assert.equal(save(profile), true)
})
test('an invalid save found by a retry keeps its bytes', () => {
  const disk = flaky('{')
  disk.read = true
  const { profile } = openProfile()
  disk.read = false
  assert.equal(save(profile), false)
  assert.equal(persistence(), 'conflict')
  assert.equal(disk.value, '{')
})
test('opening tells an absent profile from an invalid one, and both can be saved over', () => {
  for (const [value, found] of [
    [null, 'absent'],
    ['{', 'invalid'],
  ] as const) {
    const disk = flaky(value)
    const opened = openProfile()
    assert.equal(opened.found, found)
    assert.equal(persistence(), 'ready')
    assert.equal(save(opened.profile), true)
    assert.equal(disk.writes, 1)
  }
})
test('a failed write is reported once per outage and the next save tries again', () => {
  const disk = flaky(null)
  const { profile } = openProfile()
  const seen: string[] = []
  const stop = onPersistence((state) => seen.push(state))
  disk.write = true
  assert.equal(save(profile), false)
  assert.equal(save(profile), false)
  disk.write = false
  assert.equal(save(profile), true)
  disk.write = true
  assert.equal(save(profile), false)
  stop()
  disk.write = false
  assert.equal(save(profile), true)
  assert.deepEqual(seen, ['unwritable', 'ready', 'unwritable'])
})
test('a read-only caller never unlocks saving', () => {
  const seed = veteran()
  const disk = flaky(seed)
  disk.read = true
  const { profile } = openProfile()
  disk.read = false
  assert.equal(readProfile().runs, 23)
  assert.equal(save(profile), false)
  assert.equal(disk.value, seed)
})
