import { Effect, Schema } from 'effect'
import { classes, armors, legs, standard, maps, defaultGuns, type Chip } from './game.ts'
import { recordings } from './recordings.ts'
import { clampChip } from './chips.ts'
import { merge } from './profile-merge.ts'
import { GunSchema, GunsSchema, MissionSchema, missionCount } from './net/protocol.ts'

const key = 'cyberquest.pilot.v1'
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
const decode = Schema.decodeUnknownSync(Stored)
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
/** What a read of the storage found. `invalid` data plays as a fresh profile, and is never replaced. */
type Found = 'present' | 'absent' | 'invalid' | 'inaccessible'
function load(): { found: Found; profile: Profile } {
  return Effect.runSync(
    Effect.try(() => localStorage.getItem(key)).pipe(
      Effect.match({
        onFailure: () => ({ found: 'inaccessible' as const, profile: fresh() }),
        onSuccess: parse,
      }),
    ),
  )
}
function parse(text: string | null): { found: Found; profile: Profile } {
  if (text === null) return { found: 'absent', profile: fresh() }
  return Effect.runSync(
    Effect.try(() => migrate(decode(JSON.parse(text)))).pipe(
      Effect.match({
        onFailure: () => ({ found: 'invalid' as const, profile: fresh() }),
        onSuccess: (profile) => ({ found: 'present' as const, profile }),
      }),
    ),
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
 * - `saving`: a requested save has not been written yet. Only follows `ready`: after a failure the
 *   state stays what it was until a write succeeds;
 * - `unreadable`: the last read failed, so nothing is written;
 * - `conflict`: the stored value is not a valid profile, so it is left alone;
 * - `unwritable`: the storage was read but the last write failed.
 *
 * After a failure the changes stay pending, and the next `save` or `resume` tries again.
 */
export type Persistence = 'ready' | 'saving' | 'unreadable' | 'conflict' | 'unwritable'
const outcome = {
  present: 'ready',
  absent: 'ready',
  invalid: 'conflict',
  inaccessible: 'unreadable',
} as const satisfies Record<Found, Persistence>
let state: Persistence = 'unreadable'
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
  become(outcome[found])
  return { found, profile }
}
/** Reads, merges and writes in one task. The only way to the storage. */
function commit() {
  const { found, profile: latest } = load()
  if (outcome[found] !== 'ready') {
    become(outcome[found])
    return false
  }
  // A profile deleted by the player reads as a fresh one: the old totals are not brought back.
  const merged = merge(latest, base, live)
  const text = JSON.stringify(merged)
  if (found === 'absent' || text !== JSON.stringify(merge(latest, base, base))) {
    const saved = Effect.runSync(Effect.try(() => localStorage.setItem(key, text)).pipe(Effect.isSuccess))
    if (!saved) {
      become('unwritable')
      return false
    }
    wrote = performance.now()
  }
  const { runs, wins, kills, best, completed, introduced, recordings } = merged
  Object.assign(live, { runs, wins, kills, best, completed, introduced, recordings })
  base = structuredClone(live)
  requested = false
  become('ready')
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
  if (state === 'ready') become('saving')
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
  else if (state !== 'ready') become(outcome[load().found])
}
/**
 * Adopts everything other pages saved, preferences included, and keeps this page's unsaved
 * changes. Only for a moment when no match or menu is using the profile.
 */
export function refresh() {
  const { found, profile: latest } = load()
  if (outcome[found] !== 'ready') return
  const merged = merge(latest, base, live)
  if (merged.numbers === undefined) delete live.numbers
  Object.assign(live, merged)
  base = latest
}
