import type { Profile } from './profile.ts'

const choice = <T>(latest: T, base: T, live: T) => (live === base ? latest : live)
/** The largest total the stored format accepts: counters stop there. */
const most = Number.MAX_SAFE_INTEGER
const sum = (latest: number, base: number, live: number) => Math.min(most, latest + Math.max(0, live - base))
const highest = (latest: number, base: number, live: number) =>
  live > base ? Math.min(most, Math.max(latest, live)) : latest
const union = (latest: readonly number[], base: readonly number[], live: readonly number[]) => [
  ...new Set([...latest, ...live.filter((id) => !base.includes(id))]),
]

/**
 * `latest` plus what this page changed, which is the difference between `base` and `live`:
 * - results add up, the best score is the highest, and collections are joined; no number passes the
 *   largest safe integer;
 * - a preference, the name or a part of the loadout is written only if it changed here;
 * - the mission and its map are one choice.
 *
 * The result shares no object with the arguments.
 */
export function merge(latest: Profile, base: Profile, live: Profile): Profile {
  const route = live.mission === base.mission && live.map === base.map ? latest : live
  const guns = live.loadout.guns.join() === base.loadout.guns.join() ? latest.loadout.guns : live.loadout.guns
  const numbers = choice(latest.numbers, base.numbers, live.numbers)
  return {
    name: choice(latest.name, base.name, live.name),
    loadout: {
      guns: [...guns],
      role: choice(latest.loadout.role, base.loadout.role, live.loadout.role),
      armor: choice(latest.loadout.armor, base.loadout.armor, live.loadout.armor),
      legs: choice(latest.loadout.legs, base.loadout.legs, live.loadout.legs),
      chip: choice(latest.loadout.chip, base.loadout.chip, live.loadout.chip),
    },
    map: route.map,
    mission: route.mission,
    completed: union(latest.completed, base.completed, live.completed),
    weapon: choice(latest.weapon, base.weapon, live.weapon),
    music: choice(latest.music, base.music, live.music),
    sfx: choice(latest.sfx, base.sfx, live.sfx),
    muted: choice(latest.muted, base.muted, live.muted),
    zoom: choice(latest.zoom, base.zoom, live.zoom),
    quality: choice(latest.quality, base.quality, live.quality),
    shake: choice(latest.shake, base.shake, live.shake),
    ...(numbers === undefined ? {} : { numbers }),
    scenes: choice(latest.scenes, base.scenes, live.scenes),
    introduced: union(latest.introduced, base.introduced, live.introduced),
    recordings: union(latest.recordings, base.recordings, live.recordings),
    kills: sum(latest.kills, base.kills, live.kills),
    wins: sum(latest.wins, base.wins, live.wins),
    runs: sum(latest.runs, base.runs, live.runs),
    best: highest(latest.best, base.best, live.best),
  }
}
