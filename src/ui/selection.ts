import { getMission, missions } from '../campaign.ts'
import type { Profile } from '../profile.ts'

/** Each pane keeps its own choice for this visit. Only the active one goes into the profile. */
export function missionSelection(profile: Pick<Profile, 'mission' | 'map' | 'completed'>) {
  const done = new Set(profile.completed)
  const next = missions.find((m) => !done.has(m.id))?.id ?? missions.at(-1)!.id
  const selection = {
    done,
    next,
    mission: profile.mission || next,
    sector: profile.map,
    arena: profile.mission === 0,
    apply() {
      profile.mission = selection.arena ? 0 : selection.mission
      profile.map = selection.arena ? selection.sector : getMission(selection.mission).map
    },
  }
  return selection
}

export type MissionSelection = ReturnType<typeof missionSelection>
