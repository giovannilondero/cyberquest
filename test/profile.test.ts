import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  flush,
  onPersistence,
  openProfile,
  persistence,
  readProfile,
  refresh,
  resume,
  save,
} from '../src/profile.ts'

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
/** Replaces the lock API that Node also has; `undefined` is a browser without it. */
const useLocks = (locks: Pick<LockManager, 'request'> | undefined) =>
  Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: locks })
beforeEach(() => void useLocks(undefined))

test('persist the loadout and local records independently of the defaults', async () => {
  storage(null)
  const { profile } = openProfile()
  profile.loadout.legs = 'spider'
  assert.equal(profile.weapon, 0)
  profile.scenes = false
  profile.introduced = [1, 4]
  profile.recordings = [6, 1]
  profile.zoom = 125
  profile.wins = 2
  assert.equal(await save(), true)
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
test('private storage failures leave the game playable and signal an unsaved change', async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('Storage disabled')
    },
  })
  const p = openProfile().profile
  assert.equal(p.runs, 0)
  assert.equal(await save(), false)
})
test('fresh profiles start the campaign at mission 1 with the default weapons', async () => {
  storage(null)
  const { profile } = openProfile()
  assert.equal(profile.mission, 1)
  assert.equal(profile.completed.length, 0)
  assert.deepEqual(profile.loadout.guns, [0])
  assert.equal(profile.weapon, 0)
  profile.mission = 0
  profile.completed.push(1, 4)
  profile.loadout.guns = [7]
  assert.equal(await save(), true)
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
  test(`changes made while a failed ${failure} hid the profile are added to it`, async () => {
    const disk = flaky(veteran())
    disk[failure] = true
    const { found, profile } = openProfile()
    assert.equal(found, 'inaccessible')
    assert.equal(persistence(), 'unreadable')
    assert.equal(profile.runs, 0, 'the game stays playable')
    profile.runs++
    profile.muted = true
    assert.equal(await save(), false)
    assert.equal(persistence(), 'unreadable')
    assert.equal(disk.writes, 0)

    disk[failure] = false
    resume()
    assert.equal(persistence(), 'ready')
    const saved = readProfile()
    assert.deepEqual([saved.name, saved.runs, saved.muted], ['Veteran', 24, true])
    assert.equal(profile.runs, 24)
  })
test('a retry that finds no save allows saving, and keeps the changes made meanwhile', async () => {
  const disk = flaky(null)
  disk.read = true
  const { profile } = openProfile()
  profile.runs = 1
  assert.equal(await save(), false)
  resume()
  assert.equal(persistence(), 'unreadable')
  disk.read = false
  resume()
  assert.equal(persistence(), 'ready')
  assert.equal(readProfile().runs, 1)
})
test('a retry without local changes writes nothing', async () => {
  const disk = flaky(null)
  disk.read = true
  openProfile()
  disk.read = false
  resume()
  assert.equal(persistence(), 'ready')
  assert.equal(disk.writes, 0)
  assert.equal(await save(), true)
})
test('an invalid save keeps its bytes, whenever it is found', async () => {
  for (const hidden of [true, false]) {
    const disk = flaky('{')
    disk.read = hidden
    assert.equal(openProfile().found, hidden ? 'inaccessible' : 'invalid')
    disk.read = false
    assert.equal(await save(), false)
    assert.equal(persistence(), 'conflict')
    resume()
    refresh()
    flush()
    assert.equal(disk.value, '{')
  }
  const disk = flaky(veteran())
  const { profile } = openProfile()
  profile.runs++
  const seed = disk.value
  disk.value = '{'
  assert.equal(await save(), false)
  assert.equal(disk.value, '{')
  disk.value = seed
  resume()
  assert.equal(persistence(), 'ready', 'a repaired save is merged again')
  assert.equal(readProfile().runs, 24)
})
test('an absent profile is written by the first save', async () => {
  const disk = flaky(null)
  assert.equal(openProfile().found, 'absent')
  assert.equal(persistence(), 'ready')
  assert.equal(await save(), true)
  assert.equal(disk.writes, 1)
})
test('a save that changes nothing does not write', async () => {
  const disk = flaky(veteran())
  const { profile } = openProfile()
  assert.equal(await save(), true)
  profile.muted = true
  assert.equal(await save(), true)
  assert.equal(await save(), true)
  assert.equal(disk.writes, 1)
})
test('a failed write is reported once per outage and the next save tries again', async () => {
  const disk = flaky(null)
  const { profile } = openProfile()
  const seen: string[] = []
  const stop = onPersistence((state) => seen.push(state))
  disk.write = true
  profile.runs++
  assert.equal(await save(), false)
  assert.equal(await save(), false)
  disk.write = false
  assert.equal(await save(), true)
  assert.equal(readProfile().runs, 1)
  disk.write = true
  profile.wins++
  assert.equal(await save(), false)
  disk.write = false
  resume()
  stop()
  assert.deepEqual(seen, ['unwritable', 'ready', 'unwritable', 'ready'])
  assert.deepEqual([readProfile().runs, readProfile().wins], [1, 1])
})

type Tab = typeof import('../src/profile.ts')
let tabs = 0
/** A page of its own: the module with separate state, on the shared storage. */
async function tab() {
  const url = '../src/profile.ts?tab=' + ++tabs
  const page = (await import(url)) as Tab
  return { ...page, ...page.openProfile() }
}
/** An exclusive lock that grants nothing until `open`, in the order of the requests. */
function barrier() {
  let open!: () => void
  let tail: Promise<unknown> = new Promise<void>((resolve) => {
    open = resolve
  })
  useLocks({
    request: (_name: string, turn: unknown) => {
      const run = tail.then(() => (turn as LockGrantedCallback<unknown>)(null))
      tail = run.catch(() => {})
      return run
    },
  } as Pick<LockManager, 'request'>)
  return open
}
function win(profile: ReturnType<typeof readProfile>, mission: number, kills: number) {
  if (!profile.completed.includes(mission)) profile.completed.push(mission)
  profile.runs++
  profile.wins++
  profile.kills += kills
  profile.best = Math.max(profile.best, kills)
}

test('a stale tab that changes a preference keeps the runs of another', async () => {
  const seed = veteran()
  const disk = flaky(null)
  const stale = await tab()
  disk.value = seed
  stale.profile.muted = true
  assert.equal(await stale.save(), true)
  const saved = readProfile()
  assert.deepEqual([saved.name, saved.runs, saved.muted], ['Veteran', 23, true])
})
for (const reversed of [false, true])
  test(`two wins saved together both count${reversed ? ', in the other order' : ''}`, async () => {
    flaky(veteran())
    const pages = [await tab(), await tab()] as const
    const open = barrier()
    win(pages[0].profile, 3, 10)
    win(pages[1].profile, 3, 7)
    const saves = (reversed ? [...pages].reverse() : pages).map((page) => page.save())
    assert.equal(readProfile().runs, 23)
    assert.equal(pages[0].persistence(), 'saving')
    open()
    assert.deepEqual(await Promise.all(saves), [true, true])
    const saved = readProfile()
    assert.deepEqual([saved.runs, saved.wins, saved.kills, saved.best], [25, 2, 17, 10])
    assert.deepEqual(saved.completed, [3])
    assert.equal(pages[0].persistence(), 'ready')
    assert.deepEqual((await tab()).profile, saved, 'a third page opens on both')
  })
test('independent choices of two tabs both survive, and the mission keeps its map', async () => {
  flaky(veteran())
  const a = await tab()
  const b = await tab()
  a.profile.name = 'Ada'
  a.profile.loadout.role = 'ghost'
  a.profile.mission = 0
  a.profile.map = 'abyss'
  a.profile.introduced.push(1)
  a.profile.numbers = false
  await a.save()
  b.profile.zoom = 125
  b.profile.loadout.guns = [5]
  b.profile.introduced.push(2)
  b.profile.recordings.push(4)
  await b.save()
  let saved = readProfile()
  assert.deepEqual([saved.name, saved.zoom, saved.numbers], ['Ada', 125, false])
  assert.deepEqual([saved.loadout.role, saved.loadout.guns], ['ghost', [5]])
  assert.deepEqual([saved.mission, saved.map], [0, 'abyss'])
  assert.deepEqual([saved.introduced, saved.recordings], [[1, 2], [4]])
  // This page only changes the mission, and its map goes with it.
  b.profile.mission = 2
  await b.save()
  saved = readProfile()
  assert.deepEqual([saved.mission, saved.map], [2, 'rain'])
})
test('repeated saves add a result once, and changes made in the queue are not lost', async () => {
  const disk = flaky(veteran())
  const page = await tab()
  const open = barrier()
  win(page.profile, 1, 5)
  const saves = [page.save(), page.save()]
  page.profile.muted = true
  open()
  await Promise.all(saves)
  await page.save()
  const saved = readProfile()
  assert.deepEqual([saved.runs, saved.kills, saved.muted], [24, 5, true])
  assert.equal(disk.writes, 1)
})
test('a queued save is written when the page is hidden, and only once', async () => {
  const disk = flaky(veteran())
  const page = await tab()
  const open = barrier()
  page.profile.runs++
  const queued = page.save()
  assert.equal(disk.writes, 0)
  page.flush()
  assert.equal(readProfile().runs, 24)
  assert.equal(page.persistence(), 'ready')
  open()
  assert.equal(await queued, true)
  assert.equal(readProfile().runs, 24)
  page.profile.runs++
  page.flush()
  assert.equal(disk.writes, 1, 'nothing is written unless a save was requested')
})
test('a refused lock falls back to a direct merge', async () => {
  flaky(veteran())
  const page = await tab()
  useLocks({ request: () => Promise.reject(new Error('SecurityError')) })
  page.profile.runs++
  assert.equal(await page.save(), true)
  assert.equal(readProfile().runs, 24)
})
test('a stale tab does not bring back a deleted profile', async () => {
  const disk = flaky(veteran())
  const { profile, save } = await tab()
  disk.value = null
  win(profile, 2, 4)
  await save()
  const saved = readProfile()
  assert.deepEqual([saved.name, saved.runs, saved.wins, saved.kills], ['Hacker_01', 1, 1, 4])
  assert.deepEqual(saved.completed, [2])
  assert.equal(profile.runs, 1)
})
test('a save adopts results but never the preferences or the loadout of a live run', async () => {
  flaky(veteran())
  const a = await tab()
  const b = await tab()
  const { loadout } = a.profile
  const before = structuredClone(loadout)
  win(b.profile, 2, 9)
  b.profile.name = 'Bianca'
  b.profile.loadout.armor = 'heavy'
  b.profile.zoom = 90
  await b.save()

  a.profile.runs++
  await a.save()
  assert.deepEqual([a.profile.runs, a.profile.completed], [25, [2]])
  assert.deepEqual([a.profile.name, a.profile.zoom], ['Veteran', 110])
  assert.equal(a.profile.loadout, loadout)
  assert.deepEqual(readProfile().name, 'Bianca', 'not adopting is not a change')

  a.profile.muted = true
  a.refresh()
  assert.deepEqual([a.profile.name, a.profile.zoom, a.profile.muted], ['Bianca', 90, true])
  assert.equal(a.profile.loadout.armor, 'heavy')
  assert.deepEqual(loadout, before, 'the object a run may hold is replaced, not mutated')
  await a.save()
  assert.deepEqual(readProfile(), a.profile)
})
test('a collection entry adopted while it was being added is stored once', async () => {
  flaky(veteran())
  const a = await tab()
  const b = await tab()
  b.profile.introduced.push(3)
  await b.save()
  await a.save()
  a.profile.introduced.push(3)
  await a.save()
  assert.deepEqual(readProfile().introduced, [3])
})
test('a read-only caller changes nothing for the page that saves', async () => {
  const seed = veteran()
  const disk = flaky(seed)
  disk.read = true
  const { profile } = openProfile()
  disk.read = false
  readProfile().runs = 99
  assert.equal(profile.runs, 0)
  assert.equal(persistence(), 'unreadable')
  assert.equal(disk.value, seed)
})
