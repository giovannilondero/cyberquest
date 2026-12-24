// Prepares the next mission's world while the player is still in the menus:
// textures in a Worker, terrain and models in idle-priority time slices, then
// asynchronous shader compilation. When "Avvia missione" is pressed,
// `createWorld` claims the staged world instead of building one, so the first
// frame follows the click almost immediately. Nothing here blocks the menu: the
// work yields every few milliseconds and stops when the selection changes.
import { getMission } from '../campaign.ts'
import type { Profile } from '../profile.ts'
import type { Models } from './baku.ts'
import { cancelPrewarm, highQuality, prewarmWorld, type Phase, type Progress } from './world.ts'

export type { Phase, Progress }
export { cancelPrewarm }

let timer: ReturnType<typeof setTimeout> | undefined

/**
 * Stages the world for the mission (or arena sector) currently selected in
 * `profile`, for a solo start with the current loadout. Repeated calls within
 * `delay` ms coalesce, so it can be called on every selection change.
 * `onProgress` reports the staged world's preparation (see `Phase`).
 */
export function prewarm(
  profile: Profile,
  models: Models | undefined,
  { delay = 300, onProgress }: { delay?: number; onProgress?: Progress } = {},
) {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const canvas = document.getElementById('world')
    if (!(canvas instanceof HTMLCanvasElement)) return
    const mission = profile.mission || undefined
    const stage = prewarmWorld(
      canvas,
      {
        map: mission ? getMission(mission).map : profile.map,
        ...(mission ? { mission } : {}),
        pilots: [{ id: 1, name: profile.name, loadout: profile.loadout }],
      },
      highQuality(profile),
      models,
    )
    if (onProgress) {
      stage.listeners.add(onProgress)
      onProgress(stage.fraction, stage.phase)
    }
  }, delay)
}
