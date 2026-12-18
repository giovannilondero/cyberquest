import type { Enemy, View } from '../game.ts'
import { kinds } from '../sim/catalog.ts'

export const FINALE_SECONDS = 2.6
export interface Finale {
  won: boolean
  x: number
  z: number
  reduced: boolean
  elapsed: number
}

/** Resolve the point of impact before discarding the penultimate simulation
 * frame. In co-op the last pilot to fall may be across the map. */
export function finale(previous: View, view: View, localId: number, reduced: boolean): Finale {
  const won = view.phase === 'won'
  const local = view.players.find((p) => p.id === localId)!
  const fallen = view.players.filter(
    (p) => p.hp <= 0 && previous.players.some((q) => p.id === q.id && q.hp > 0),
  )
  const focus = won
    ? (view.events.find((e) => e.kind === 'kill' && kinds[e.value] === 'boss') ??
      previous.enemies.find((e) => e.kind === 'boss'))
    : (fallen.find((p) => p.id === localId) ?? fallen[0])
  const { x, z } = focus ?? local
  return { won, x, z, reduced, elapsed: 0 }
}

/** The collapsing reactor pushes attackers away from the hull. Render-only:
 * the authoritative final tick and its checksum must stay unchanged. */
export function blastOffset(enemy: Enemy, end: Finale): Enemy {
  const dx = enemy.x - end.x,
    dz = enemy.z - end.z
  const distance = Math.hypot(dx, dz)
  const reach = 2.1 + enemy.radius
  if (distance > reach || end.reduced) return enemy
  const push = 1 - (1 - Math.min(1, end.elapsed / 0.55)) ** 3
  const offset = (reach - distance) * push
  return {
    ...enemy,
    charge: 0,
    x: enemy.x + offset * (distance ? dx / distance : 1),
    z: enemy.z + offset * (distance ? dz / distance : 0),
  }
}
