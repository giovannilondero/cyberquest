import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  flush,
  onPersistence,
  openProfile,
  persistence,
  readProfile,
  recovery,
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

const recoveryKey = 'cyberquest.pilot.v1.recovery'
/**
 * A storage whose accesses throw on demand, with the bytes and the writes in view. `value` is the
 * profile, `copies` are the other keys, and `full` refuses only those.
 */
function flaky(value: string | null) {
  const copies = new Map<string, string>()
  const disk = { value, copies, writes: 0, getter: false, read: false, write: false, full: false }
  const local = {
    getItem: (name: string) => {
      if (disk.read) throw new Error('Read denied')
      return name === 'cyberquest.pilot.v1' ? disk.value : (copies.get(name) ?? null)
    },
    setItem: (name: string, record: string) => {
      const copy = name !== 'cyberquest.pilot.v1'
      if (copy ? disk.full : disk.write) throw new Error('Quota exceeded')
      if (copy) return void copies.set(name, record)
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
storage(null)
const seed = JSON.stringify({ ...readProfile(), name: 'Veteran', runs: 23 })
const veteran = () => seed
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
test('an invalid value is copied byte for byte before it is replaced, whenever it is found', async () => {
  const wrong = JSON.stringify({ ...JSON.parse(veteran()), wins: -1 }, null, 1)
  for (const hidden of [true, false])
    for (const bytes of ['{', 'null', '', '[]', wrong]) {
      const disk = flaky(bytes)
      disk.read = hidden
      const { found, profile } = openProfile()
      assert.equal(found, hidden ? 'inaccessible' : 'invalid')
      disk.read = false
      assert.equal(profile.name, 'Hacker_01')
      assert.equal(disk.value, bytes, 'reading replaces nothing')
      assert.equal(disk.copies.size, 0)
      profile.runs++
      assert.equal(await save(), true)
      assert.equal(persistence(), 'recovered')
      assert.equal(recovery(), recoveryKey)
      assert.deepEqual([...disk.copies], [[recoveryKey, bytes]])
      assert.equal(readProfile().runs, 1)
      profile.runs++
      assert.equal(await save(), true)
      assert.equal(persistence(), 'recovered')
      assert.equal(readProfile().runs, 2)
      assert.equal(disk.copies.size, 1)
    }
})
test('an invalid value is not replaced while it cannot be copied', async () => {
  const disk = flaky('{')
  disk.full = true
  const { profile } = openProfile()
  profile.runs++
  assert.equal(await save(), false)
  assert.equal(persistence(), 'conflict')
  assert.equal(recovery(), undefined)
  resume()
  refresh()
  flush()
  assert.equal(persistence(), 'conflict')
  assert.deepEqual([disk.value, disk.writes, disk.copies.size], ['{', 0, 0])
  disk.full = false
  resume()
  assert.equal(persistence(), 'recovered')
  assert.equal(disk.copies.get(recoveryKey), '{')
  assert.equal(readProfile().runs, 1)
})
test('a copy whose replacement failed is used again', async () => {
  const disk = flaky('{')
  const { profile } = openProfile()
  disk.write = true
  profile.runs++
  assert.equal(await save(), false)
  assert.equal(persistence(), 'unwritable')
  assert.equal(disk.value, '{')
  disk.write = false
  assert.equal(await save(), true)
  assert.deepEqual([...disk.copies], [[recoveryKey, '{']])
})
test('later damage gets its own copy, and never replaces an earlier one', async () => {
  const disk = flaky('{')
  disk.copies.set(recoveryKey, 'older')
  const { profile } = openProfile()
  const seen: string[] = []
  const stop = onPersistence((state) => seen.push(state + ' ' + recovery()))
  assert.equal(await save(), true)
  disk.value = '['
  profile.muted = true
  assert.equal(await save(), true)
  stop()
  assert.deepEqual(
    [...disk.copies],
    [
      [recoveryKey, 'older'],
      [recoveryKey + '.2', '{'],
      [recoveryKey + '.3', '['],
    ],
  )
  assert.equal(seen.at(-1), `recovered ${recoveryKey}.3`)
})
test('damage found during the visit does not cost what the page already knows', async () => {
  const disk = flaky(veteran())
  const { profile } = openProfile()
  profile.runs++
  disk.value = '{'
  assert.equal(await save(), true)
  assert.equal(disk.copies.get(recoveryKey), '{')
  assert.deepEqual([readProfile().name, readProfile().runs, profile.runs], ['Veteran', 24, 24])
})

/** The stored veteran with keys this build does not know. */
const extended = (extra: object = {}) => {
  const profile = JSON.parse(veteran())
  return { ...profile, future: 42, loadout: { ...profile.loadout, extra: 3 }, ...extra }
}
test('a newer or senseless version is played but never written', async () => {
  for (const version of [2, 9, 1e300, 0, -1, 1.5, '1', null, [1]]) {
    const text = JSON.stringify(extended({ version }))
    const disk = flaky(text)
    const { found, profile } = openProfile()
    assert.equal(found, 'foreign')
    assert.equal(persistence(), 'foreign')
    assert.deepEqual([profile.name, profile.runs], ['Veteran', 23])
    profile.muted = true
    assert.equal(await save(), false)
    resume()
    refresh()
    flush()
    assert.equal(persistence(), 'foreign')
    assert.deepEqual([disk.value, disk.writes, disk.copies.size], [text, 0, 0])
  }
  const disk = flaky(JSON.stringify(extended({ version: 2, map: 'moon' })))
  const text = disk.value
  const { found, profile } = openProfile()
  assert.deepEqual([found, profile.name], ['foreign', 'Hacker_01'], 'unknown content is not damage')
  assert.equal(await save(), false)
  assert.equal(disk.value, text)
})
test('a newer version that arrives during the visit stops the saves', async () => {
  const disk = flaky(veteran())
  const { profile } = openProfile()
  profile.runs++
  const text = JSON.stringify(extended({ version: 2 }))
  disk.value = text
  refresh()
  assert.equal(persistence(), 'foreign')
  assert.equal(await save(), false)
  assert.equal(disk.value, text)
})
test('what a rewrite would alter is not written', async () => {
  const start = veteran().slice(0, -1)
  for (const extra of ['"id":9007199254740993', '"id":1e999', '"id":0.12345678901234567890', '"a":1,"a":2']) {
    const text = `${start},${extra}}`
    const disk = flaky(text)
    openProfile().profile.muted = true
    assert.equal(await save(), false, extra)
    assert.equal(persistence(), 'foreign')
    assert.equal(disk.value, text)
  }
})
test('unknown keys and the version survive a save', async () => {
  const start = veteran().slice(0, -1)
  // Other spellings of a value, and names that are special in JavaScript.
  const disk = flaky(
    `${start},"a":1.50,"b":15E-1,"c":100,"d":"\\u00e8 \\"1.0\\"","__proto__":{"x":[1,null]},"0":{}}`,
  )
  openProfile().profile.muted = true
  assert.equal(await save(), true)
  const { a, b, c, d, muted, version, ...rest } = JSON.parse(disk.value!)
  assert.deepEqual([a, b, c, d, muted, version], [1.5, 1.5, 100, 'è "1.0"', true, 1])
  assert.deepEqual(Object.getOwnPropertyDescriptor(rest, '__proto__')?.value, { x: [1, null] })
  assert.deepEqual(rest[0], {})

  const nested = extended({ version: 1, plan: { b: [{ c: null }] } })
  disk.value = JSON.stringify(nested)
  const { profile } = openProfile()
  assert.equal('future' in profile, false)
  profile.loadout.role = 'ghost'
  assert.equal(await save(), true)
  assert.deepEqual(JSON.parse(disk.value), { ...nested, loadout: { ...nested.loadout, role: 'ghost' } })
})
test('a chip of another build stays stored until the player chooses one', async () => {
  const seed = extended({ completed: [1, 2] })
  const disk = flaky(JSON.stringify({ ...seed, loadout: { ...seed.loadout, chip: 'laser' } }))
  const { profile } = openProfile()
  assert.equal(profile.loadout.chip, 'none')
  profile.muted = true
  await save()
  assert.equal(JSON.parse(disk.value!).loadout.chip, 'laser')
  profile.loadout.chip = 'reserve'
  await save()
  assert.equal(JSON.parse(disk.value!).loadout.chip, 'reserve')
})
test('an old four-gun save is rewritten with one gun, its version and its unknown keys', async () => {
  const seed = extended({ weapon: 2 })
  const disk = flaky(JSON.stringify({ ...seed, loadout: { ...seed.loadout, guns: [7, 0, 5, 2] } }))
  openProfile().profile.runs++
  assert.equal(await save(), true)
  const { version, weapon, runs, future, loadout } = JSON.parse(disk.value!)
  assert.deepEqual([version, weapon, runs, future], [1, 0, 24, 42])
  assert.deepEqual([loadout.guns, loadout.extra], [[5], 3])
  assert.deepEqual(readProfile().loadout.guns, [5])
})
test('a full counter stays full after another match', async () => {
  const most = Number.MAX_SAFE_INTEGER
  const full = { runs: most, wins: most, kills: most - 1, best: most }
  const disk = flaky(JSON.stringify(extended(full)))
  const { profile } = openProfile()
  profile.runs++
  profile.wins++
  profile.kills += 5
  profile.best = most + 1
  assert.equal(await save(), true)
  const saved = readProfile()
  assert.deepEqual(
    [saved.name, saved.runs, saved.wins, saved.kills, saved.best],
    ['Veteran', most, most, most, most],
  )
  assert.deepEqual([profile.runs, disk.copies.size], [most, 0])
})
test('a value this build would not read back is never written', async () => {
  const disk = flaky(veteran())
  const text = disk.value
  const { profile } = openProfile()
  profile.music = NaN
  assert.equal(await save(), false)
  assert.equal(persistence(), 'unwritable')
  assert.equal(disk.value, text)
  profile.music = 0.5
  assert.equal(await save(), true)
  assert.equal(readProfile().music, 0.5)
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
test('unknown keys come from the value under the lock, not from the start of the visit', async () => {
  const disk = flaky(JSON.stringify(extended()))
  const pages = [await tab(), await tab()] as const
  // A third writer changes the unknown keys while both pages are open.
  const seed = extended({ future: 43, added: true })
  disk.value = JSON.stringify({ ...seed, loadout: { ...seed.loadout, extra: { deep: [4] } } })
  const open = barrier()
  win(pages[0].profile, 3, 10)
  pages[1].profile.loadout.armor = 'heavy'
  const saves = pages.map((page) => page.save())
  open()
  assert.deepEqual(await Promise.all(saves), [true, true])
  const saved = JSON.parse(disk.value)
  assert.deepEqual([saved.future, saved.added, saved.runs], [43, true, 24])
  assert.deepEqual([saved.loadout.extra, saved.loadout.armor], [{ deep: [4] }, 'heavy'])
})
test('two tabs that fill a counter leave it at the maximum', async () => {
  flaky(JSON.stringify(extended({ kills: Number.MAX_SAFE_INTEGER - 3 })))
  const pages = [await tab(), await tab()] as const
  for (const page of pages) {
    win(page.profile, 1, 2)
    assert.equal(await page.save(), true)
  }
  assert.deepEqual([readProfile().kills, readProfile().runs], [Number.MAX_SAFE_INTEGER, 25])
})
test('two tabs opened on the same damage make one copy and both save', async () => {
  const disk = flaky('{')
  const pages = [await tab(), await tab()] as const
  for (const page of pages) page.profile.runs++
  assert.deepEqual(await Promise.all(pages.map((page) => page.save())), [true, true])
  assert.deepEqual([...disk.copies], [[recoveryKey, '{']])
  assert.deepEqual([pages[0].persistence(), pages[1].persistence()], ['recovered', 'ready'])
  assert.equal(readProfile().runs, 2)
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
