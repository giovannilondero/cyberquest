import { Effect, Option, Schema } from 'effect'
import { classes, armors, legs, standard, maps, defaultGuns, type Chip } from './game.ts'
import { recordings } from './recordings.ts'
import { clampChip, isChip } from './chips.ts'
import { merge } from './profile-merge.ts'
import { GunSchema, GunsSchema, MissionSchema, missionCount } from './net/protocol.ts'

const key = 'cyberquest.pilot.v1'
/** Where damaged bytes are kept; further damage goes to `….recovery.2`, `….recovery.3` and so on. */
const recoveryKey = key + '.recovery'
/**
 * The payload version this build writes. Profiles without one came before it and are accepted.
 * Raise it only for a change that older builds must not write over: they keep unknown keys, and
 * leave a newer version alone.
 */
const version = 1
const volume = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))
const record = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
/** Before the single starter, profiles stored four distinct guns plus the selected slot. */
const LegacyGuns = Schema.mutable(Schema.Array(GunSchema)).check(
  Schema.isBetweenLength(4, 4),
  Schema.isUnique(),
)
/** The four guns every old profile without a stored set had equipped. */
const legacyGuns = [0, 1, 2, 3] as const
// Fields added after the first release are optional in storage, so older
// profiles keep their records and get the defaults; present but invalid
// values still discard the whole profile.
const Stored = Schema.Struct({
  name: Schema.String.check(Schema.isBetweenLength(1, 16)),
  loadout: Schema.Struct({
    guns: Schema.optionalKey(Schema.Union([GunsSchema, LegacyGuns])),
    role: Schema.Literals(classes),
    armor: Schema.Literals(armors),
    legs: Schema.Literals(legs),
    chip: Schema.optionalKey(Schema.String),
  }),
  map: Schema.Literals(maps),
  /** Selected campaign mission, 0 for the classic mode. */
  mission: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: missionCount }))),
  /** Missions won at least once. */
  completed: Schema.optionalKey(Schema.mutable(Schema.Array(MissionSchema)).check(Schema.isUnique())),
  /** Legacy selected slot (0..3), only read to migrate old gun sets: always 0 now. */
  weapon: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 })),
  music: volume,
  sfx: volume,
  muted: Schema.Boolean,
  zoom: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 90, maximum: 130 }))),
  quality: Schema.Literals(['auto', 'high', 'low']),
  shake: Schema.Boolean,
  /** Floating damage numbers in the HUD ("Numeri di danno"); absent means on. */
  numbers: Schema.optionalKey(Schema.Boolean),
  scenes: Schema.optionalKey(Schema.Boolean),
  introduced: Schema.optionalKey(Schema.mutable(Schema.Array(MissionSchema)).check(Schema.isUnique())),
  recordings: Schema.optionalKey(
    Schema.mutable(
      Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: recordings.length }))),
    ).check(Schema.isUnique()),
  ),
  kills: record,
  wins: record,
  runs: record,
  best: record,
})
type Mutable<T> = {
  -readonly [K in keyof T]-?: Exclude<T[K], undefined> extends readonly (infer I)[]
    ? I[]
    : Exclude<T[K], undefined> extends object
      ? Mutable<Exclude<T[K], undefined>>
      : Exclude<T[K], undefined>
}
type StoredProfile = Mutable<typeof Stored.Type>
export type Profile = Omit<StoredProfile, 'numbers'> & { numbers?: boolean; loadout: { chip: Chip } }
const fresh = (): Profile => ({
  name: 'Hacker_01',
  loadout: { ...standard, guns: [defaultGuns[0]], chip: 'none' },
  map: 'rain',
  mission: 1,
  completed: [],
  weapon: 0,
  music: 0.35,
  sfx: 0.55,
  muted: false,
  zoom: 110,
  quality: 'auto',
  scenes: true,
  introduced: [],
  recordings: [],
  shake: !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  kills: 0,
  wins: 0,
  runs: 0,
  best: 0,
})
const decode = Schema.decodeUnknownOption(Stored)
/** The single starter: an old four-gun set (or none) keeps the gun of its selected slot. */
const starter = (guns: readonly number[] | undefined, weapon: number): number =>
  guns?.length === 1 ? guns[0]! : (guns ?? legacyGuns)[weapon]!
/** Fills in the fields that older profiles lack. */
function migrate(stored: typeof Stored.Type): Profile {
  const { loadout, mission, completed, weapon, ...rest } = stored
  return {
    ...rest,
    weapon: 0,
    scenes: stored.scenes ?? true,
    introduced: [...(stored.introduced ?? [])],
    recordings: [...(stored.recordings ?? [])],
    zoom: stored.zoom ?? 110,
    loadout: {
      ...loadout,
      guns: [starter(loadout.guns, weapon)],
      chip: clampChip(loadout.chip, new Set(completed).size),
    },
    mission: mission ?? 1,
    completed: [...(completed ?? [])],
  }
}
/**
 * What a read of the storage found:
 * - `invalid`: a damaged value. It plays as a fresh profile, and is replaced only once copied;
 * - `foreign`: a value this build must never write, because its version is newer or makes no sense,
 *   or because it holds something that would not survive a rewrite. The known fields still play.
 */
type Found = 'present' | 'absent' | 'invalid' | 'foreign' | 'inaccessible'
/** The stored object as it is, with the keys this build does not know. */
type Raw = { [key: string]: unknown; loadout?: { [key: string]: unknown } }
type Entry = { found: Found; profile: Profile; raw: Raw }
const entry = (found: Found, profile = fresh(), raw: Raw = {}): Entry => ({ found, profile, raw })

/** The value of a JSON number in one spelling: `1.50`, `15e-1` and `1.5` are the same. */
function decimal(token: string) {
  const [, sign, whole, fraction = '', exponent = '0'] = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(
    token,
  )!
  const digits = (whole + fraction).replace(/^0+/, '')
  const significant = digits.replace(/0+$/, '')
  const power = Number(exponent) - fraction.length + digits.length - significant.length
  return sign + (significant ? significant + 'e' + power : '0')
}
const scalars = (text: string) =>
  (text.match(/"(?:[^"\\]+|\\.)*"|-?\d[\d.eE+-]*/g) ?? [])
    .map((token) => (token.startsWith('"') ? JSON.stringify(JSON.parse(token)) : decimal(token)))
    .sort()
    .join()
/** Whether a parsed text can be written back whole: repeated keys and very long numbers cannot. */
const faithful = (text: string, raw: unknown) => scalars(text) === scalars(JSON.stringify(raw))

function load(): Entry & { text: string | null } {
  return Effect.runSync(
    Effect.try(() => localStorage.getItem(key)).pipe(
      Effect.match({
        onFailure: () => ({ ...entry('inaccessible'), text: null }),
        onSuccess: (text) => ({ ...(text === null ? entry('absent') : parse(text)), text }),
      }),
    ),
  )
}
function parse(text: string): Entry {
  return Effect.runSync(
    Effect.try(() => {
      const raw: unknown = JSON.parse(text)
      const profile = Option.getOrUndefined(Option.map(decode(raw), migrate))
      if (typeof raw === 'object' && raw !== null && 'version' in raw) {
        const known = Number.isInteger(raw.version) && Number(raw.version) >= 1
        if (!known || Number(raw.version) > version) return entry('foreign', profile)
      }
      if (!profile) return entry('invalid')
      return faithful(text, raw) ? entry('present', profile, raw as Raw) : entry('foreign', profile)
    }).pipe(Effect.orElseSucceed(() => entry('invalid'))),
  )
}
/** The stored object with the known fields of `profile`, and every other key as it was. */
function patch(raw: Raw, profile: Profile) {
  const { loadout } = profile
  const stored = raw.loadout?.chip
  // A chip this build does not have plays as none, but stays stored until another is chosen.
  const chip =
    loadout.chip === 'none' && typeof stored === 'string' && !isChip(stored) ? stored : loadout.chip
  return {
    ...raw,
    ...profile,
    // Absent means on, so it must also be able to go away.
    numbers: profile.numbers,
    version,
    loadout: { ...raw.loadout, ...loadout, chip },
  }
}
/** Copies damaged bytes to the first free recovery key, unless one has them. Returns that key. */
function preserve(text: string): string | undefined {
  return Effect.runSync(
    Effect.try(() => {
      for (let copy = 1; ; copy++) {
        const slot = copy === 1 ? recoveryKey : recoveryKey + '.' + copy
        const kept = localStorage.getItem(slot)
        if (kept === text) return slot
        if (kept !== null) continue
        localStorage.setItem(slot, text)
        return localStorage.getItem(slot) === text ? slot : undefined
      }
    }).pipe(Effect.orElseSucceed(() => undefined)),
  )
}
/** The stored profile or a fresh one, for read-only callers: it never changes what `save` may do. */
export const readProfile = (): Profile => load().profile

/*
 * Several pages of this origin can play at once, so no page owns the stored profile. Each one
 * saves only what it changed: the difference between the live profile, which the game mutates
 * in place, and `base`, a copy of it from the last time the two were level with the storage.
 *
 * Values saved by other pages enter the live profile at two moments:
 * - results and collections after every save, even during a match, which only adds to them;
 * - name, preferences, loadout and mission in `refresh`, which the caller runs only on the idle
 *   title. `base` keeps the live value until then, so not having adopted one is not a change.
 *
 * Neither ever mutates the loadout object, which a running match may hold.
 */

/**
 * Whether this page's changes reach the storage:
 * - `ready`: the storage was read and nothing is waiting to be written;
 * - `recovered`: as `ready`, after this page replaced a damaged value. `recovery()` has its copy;
 * - `saving`: a requested save has not been written yet. Only follows `ready` and
 *   `recovered`: after a failure the state stays what it was until a write succeeds;
 * - `unreadable`: the last read failed, so nothing is written;
 * - `foreign`: the stored value belongs to a newer or unknown version, so it is left alone;
 * - `conflict`: the stored value is damaged and could not be copied, so it is left alone;
 * - `unwritable`: the storage was read but the last write failed, or was refused because this build
 *   would not read the result back.
 *
 * After a failure the changes stay pending, and the next `save` or `resume` tries again.
 */
export type Persistence =
  | 'ready'
  | 'recovered'
  | 'saving'
  | 'unreadable'
  | 'foreign'
  | 'conflict'
  | 'unwritable'
let state: Persistence = 'unreadable'
/** The state when all is well. */
let settled: 'ready' | 'recovered' = 'ready'
let copy: string | undefined
/** A damaged value counts as well: like an absent one, the next save replaces it or says why not. */
const outcome = (found: Found): Persistence =>
  found === 'inaccessible' ? 'unreadable' : found === 'foreign' ? 'foreign' : settled
let live = fresh()
let base = structuredClone(live)
/** A save was requested and has not succeeded yet. */
let requested = false
/** The save waiting for the lock. It writes the changes made until its turn, so one is enough. */
let queued: Promise<boolean> | undefined
/** This page has the lock. */
let holding = false
let wrote = -Infinity
/**
 * How long the lock outlives a write, in ms. Browsers with one process per tab copy the storage
 * between them asynchronously: without a pause the next page can get the lock and still read the
 * old value. In Chromium, 3 pages saving at once lost a write in 73 rounds of 100, and with a
 * pause of 10 ms in none.
 */
const propagation = 50

const listeners = new Set<(state: Persistence) => void>()
function become(next: Persistence) {
  if (next === state) return
  state = next
  for (const listener of listeners) listener(next)
}
export const persistence = () => state
/** The storage key with the copy of the damaged value this page replaced last. */
export const recovery = () => copy
/** Calls back on every change of `persistence()`; returns the unsubscribe function. */
export function onPersistence(listener: (state: Persistence) => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
/** Reads the profile this page plays with. `save` writes the changes made to this object. */
export function openProfile() {
  const { found, profile } = load()
  live = profile
  base = structuredClone(live)
  requested = false
  settled = 'ready'
  copy = undefined
  become(outcome(found))
  return { found, profile }
}
/** Reads, merges and writes in one task. The only way to the storage. */
function commit() {
  const { found, profile, raw, text } = load()
  if (found === 'foreign' || found === 'inaccessible') {
    become(outcome(found))
    return false
  }
  const damaged = found === 'invalid'
  const kept = damaged ? preserve(text!) : undefined
  if (damaged && !kept) {
    become('conflict')
    return false
  }
  // Listeners hear of every replacement, also when the state was `recovered` already.
  if (damaged && state === settled) become('saving')
  // A profile deleted by the player reads as a fresh one: the old totals are not brought back.
  // Damage is not a choice, so there the last good values this page knows are.
  const latest = damaged ? base : profile
  const merged = merge(latest, base, live)
  if (found !== 'present' || JSON.stringify(merged) !== JSON.stringify(merge(latest, base, base))) {
    const next = JSON.stringify(patch(raw, merged))
    const saved =
      parse(next).found === 'present' &&
      Effect.runSync(Effect.try(() => localStorage.setItem(key, next)).pipe(Effect.isSuccess))
    if (!saved) {
      become('unwritable')
      return false
    }
    wrote = performance.now()
  }
  if (damaged) {
    settled = 'recovered'
    copy = kept
  }
  const { runs, wins, kills, best, completed, introduced, recordings } = merged
  Object.assign(live, { runs, wins, kills, best, completed, introduced, recordings })
  base = structuredClone(live)
  requested = false
  become(settled)
  return true
}
/** Holds the lock until the other pages can read the last write. */
async function propagated() {
  for (;;) {
    const left = wrote + propagation - performance.now()
    if (left <= 0) return
    await new Promise((resolve) => setTimeout(resolve, left))
  }
}
/**
 * Saves the changes made to the open profile, when no other page is saving. Resolves to false
 * when they were not written; `persistence()` says why.
 */
export function save(): Promise<boolean> {
  requested = true
  const locks = globalThis.navigator?.locks as LockManager | undefined
  // Without locks (plain HTTP, old browsers) merging in one task still covers all but simultaneous saves.
  if (holding || !locks) return Promise.resolve(commit())
  if (state === settled) become('saving')
  queued ??= new Promise((resolve) => {
    let done = false
    const run = () => {
      done = true
      queued = undefined
      // `flush` may have been faster.
      resolve(requested ? commit() : true)
    }
    const turn = async () => {
      holding = true
      try {
        run()
        await propagated()
      } finally {
        holding = false
      }
    }
    locks.request(key, turn).catch((error: unknown) => {
      if (done) console.error(error)
      else run()
    })
  })
  return queued
}
/**
 * Writes a requested save at once, for a page about to be hidden or closed: it may never get the
 * lock. Merging without it can only lose to a page that writes at the same instant.
 */
export function flush() {
  if (requested) commit()
}
/** Tries again what failed, when the page returns to the foreground. */
export function resume() {
  if (requested) void save()
  else if (state !== settled) become(outcome(load().found))
}
/**
 * Adopts everything other pages saved, preferences included, and keeps this page's unsaved
 * changes. Only for a moment when no match or menu is using the profile.
 */
export function refresh() {
  const { found, profile: latest } = load()
  if (found === 'foreign') become('foreign')
  if (found !== 'present' && found !== 'absent') return
  const merged = merge(latest, base, live)
  if (merged.numbers === undefined) delete live.numbers
  Object.assign(live, merged)
  base = latest
}
