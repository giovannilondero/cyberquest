import { Effect, Schema } from 'effect'
import { classes, armors, legs, standard, maps, defaultGuns, type Chip } from './game.ts'
import { recordings } from './recordings.ts'
import { clampChip } from './chips.ts'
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
export function readProfile(): Profile {
  return Effect.runSync(
    Effect.try(() => migrate(decode(JSON.parse(localStorage.getItem(key) ?? 'null')))).pipe(
      Effect.orElseSucceed(fresh),
    ),
  )
}
export function save(profile: Profile) {
  return Effect.runSync(
    Effect.try(() => localStorage.setItem(key, JSON.stringify(profile))).pipe(Effect.isSuccess),
  )
}
