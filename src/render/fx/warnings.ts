import { getMission } from '../../campaign.ts'
import type { Biome, Enemy, Player, View } from '../../game.ts'
import type { Mission } from '../../mission.ts'
import { HZ } from '../../sim/catalog.ts'
import { barrage } from '../../sim/guardians.ts'
import { Terrain } from '../../sim/terrain.ts'
import { G, type Decals } from './batch.ts'

// Yaw follows velocity for most mobs, even while retreating or strafing.
// Only the sniper commits to a sight line at the start of its wind-up.
function aim(e: Enemy, players: Player[]) {
  let nearest: Player | undefined
  let best = Infinity
  for (const p of players) {
    if (p.hp <= 0) continue
    const d = (p.x - e.x) ** 2 + (p.z - e.z) ** 2
    if (d >= best) continue
    nearest = p
    best = d
  }
  return nearest ? Math.atan2(nearest.x - e.x, nearest.z - e.z) : e.yaw
}

/** Draw the attack's footprint or its initial heading, never a speculative
 * impact point. The monster rig already supplies the general charge ring. */
export function createWarnings(ground: Decals, arena?: Biome) {
  let mission: Mission | undefined
  let terrain: Terrain | undefined
  const end = { x: 0, z: 0 }

  function lane(e: Enemy, yaw: number, length: number, radius: number, shape: number) {
    if (terrain) {
      // Clip at the first wall or closed gate. Only obstructed lanes need refinement.
      const dx = Math.sin(yaw),
        dz = Math.cos(yaw)
      let low = 0,
        high = length
      for (let i = 0; i < 8; i++) {
        const d = i ? (low + high) / 2 : length
        end.x = e.x + dx * d
        end.z = e.z + dz * d
        if (terrain.clear(e, end, radius)) low = d
        else high = d
        if (low === high) break
      }
      length = low
    }
    if (length <= e.radius) return
    ground.push(e.x, 0.055, e.z, 1, 0.05, 0.3, 0.6 + 0.65 * e.charge, length, shape, yaw, e.charge)
  }

  return (view: View) => {
    const exp = view.expedition
    if (exp?.mission !== mission?.id) {
      mission = exp && getMission(exp.mission)
      terrain = mission && new Terrain(mission)
    }
    if (terrain && exp) {
      // The view preserves terrain gate order, including destroyed gates.
      for (const [i, gate] of terrain.gates.entries()) gate.hp = exp.gates[i]!.hp
    }
    const biome = mission?.map ?? arena
    const speed = mission?.element === 'dark' ? 1.25 : mission?.element === 'gravity' ? 0.85 : 1
    for (const e of view.enemies) {
      if (e.guardian?.opening) {
        const { kind, angle, release } = e.guardian.opening
        // Keep these local to the guardian. The gaps between rays are real at
        // launch, but later shots may sweep across them. Step zero has charge 0.
        barrage(kind, e.guardian.phase, release, angle, (yaw, _speed, radius) => {
          lane(e, yaw, 8, radius, G.lane)
        })
        continue
      }
      if (e.charge <= 0 || e.frost) continue
      if (e.kind === 'sniper') {
        lane(e, e.yaw, 22, 0.23, G.lane)
      } else if (e.kind === 'mortar') {
        // Three waves of five rounds share these five launch angles.
        const yaw = aim(e, view.players)
        for (let i = -2; i <= 2; i++) lane(e, yaw + (i * 1.1) / 4, 7, 0.42, G.lane)
      } else if (e.kind === 'reaper' || (e.kind === 'brute' && biome === 'rain')) {
        // Movement begins on the release tick, before dashLeft counts down.
        const range = e.kind === 'reaper' ? (22 * 23) / HZ : (17 * 28) / HZ
        lane(e, aim(e, view.players), range * speed, e.radius, G.rush)
      } else if (e.kind === 'brute' && (biome === 'lava' || biome === 'abyss')) {
        // The bright edge of a ring sits one thickness inside its quad.
        // Keep the boundary fixed. A thinner second line meets it on release.
        const radius = biome === 'lava' ? 3.2 : 2.6
        const progress = e.radius + (radius - e.radius) * e.charge
        ground.push(e.x, 0.04, e.z, 1, 0.05, 0.3, 0.92, radius + 0.09, G.ring, 0.09 / (radius + 0.09), 0)
        ground.push(
          e.x,
          0.04,
          e.z,
          1,
          0.35,
          0.4,
          e.charge,
          progress + 0.05,
          G.ring,
          0.05 / (progress + 0.05),
          0,
        )
      }
    }
  }
}
