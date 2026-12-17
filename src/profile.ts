import { Effect, Schema } from 'effect'
import { classes, armors, legs, standard, maps } from './game.ts'

const key = 'cyberquest.pilot.v1'
const volume = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))
const record = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const Profile = Schema.Struct({
  name: Schema.String.check(Schema.isBetweenLength(1, 16)),
  loadout: Schema.Struct({
    role: Schema.Literals(classes),
    armor: Schema.Literals(armors),
    legs: Schema.Literals(legs),
  }),
  map: Schema.Literals(maps),
  weapon: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 })),
  music: volume,
  sfx: volume,
  muted: Schema.Boolean,
  quality: Schema.Literals(['auto', 'high', 'low']),
  shake: Schema.Boolean,
  kills: record,
  wins: record,
  runs: record,
  best: record,
})
type Mutable<T> = { -readonly [K in keyof T]: T[K] extends object ? Mutable<T[K]> : T[K] }
export type Profile = Mutable<typeof Profile.Type>
const fresh = (): Profile => ({
  name: 'Hacker_01',
  loadout: { ...standard },
  map: 'rain',
  weapon: 0,
  music: 0.35,
  sfx: 0.55,
  muted: false,
  quality: 'auto',
  shake: !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  kills: 0,
  wins: 0,
  runs: 0,
  best: 0,
})
const decode = Schema.decodeUnknownSync(Profile)
export function readProfile(): Profile {
  return Effect.runSync(
    Effect.try(() => decode(JSON.parse(localStorage.getItem(key) ?? 'null'))).pipe(
      Effect.orElseSucceed(fresh),
    ),
  )
}
export function save(profile: Profile) {
  return Effect.runSync(
    Effect.try(() => localStorage.setItem(key, JSON.stringify(profile))).pipe(Effect.isSuccess),
  )
}
