import { neutral, type View, type Command, type Player } from '../src/game.ts'

// Black-box playthrough: the bot sees exactly what the renderer sees. It ranks
// sixteen directions by projecting shots and measuring clearance from enemies.
export function pilot(state: View, p: Player): Command {
  const nearest = state.enemies
    .map((enemy) => ({ enemy, d: Math.hypot(enemy.x - p.x, enemy.z - p.z) - enemy.radius }))
    .sort((a, b) => a.d - b.d)
  const loot = p.loadout.guns?.includes(-1)
    ? p.weaponDrops?.toSorted(
        (a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z),
      )[0]
    : undefined
  const first = nearest[0]
  if (!first) {
    const best = ['gemella', 'sifone', 'calibro', 'nanoriparazione', 'overclock', 'fase', 'piastre']
      .map((id) => p.options.indexOf(id))
      .find((i) => i >= 0)
    const length = loot ? Math.hypot(loot.x - p.x, loot.z - p.z) || 1 : 1
    return {
      ...neutral,
      id: p.id,
      choice: best ?? 0,
      x: loot ? (loot.x - p.x) / length : 0,
      z: loot ? (loot.z - p.z) / length : 0,
    }
  }
  const { enemy, d } = first
  const near = state.bullets.filter((b) => b.kind === 'hostile' && Math.hypot(b.x - p.x, b.z - p.z) < 7)
  const threats = nearest.slice(0, 8)
  let x = 0,
    z = 0,
    min = Infinity
  for (let i = 0; i < 16; i++) {
    const mx = Math.sin((i * Math.PI) / 8),
      mz = Math.cos((i * Math.PI) / 8)
    let cost = 0
    for (const t of [0.18, 0.4, 0.7]) {
      const px = p.x + mx * t * p.speed,
        pz = p.z + mz * t * p.speed
      cost += Math.max(0, Math.abs(px) - 18) ** 2 + Math.max(0, Math.abs(pz) - 12) ** 2
      for (const { enemy: mob } of threats) {
        const range = Math.hypot(mob.x - px, mob.z - pz) - mob.radius
        cost += Math.max(0, 5 - range) ** 2 * 2
      }
      for (const b of near) {
        const range = Math.hypot(b.x + b.vx * t - px, b.z + b.vz * t - pz) - b.radius
        cost += Math.max(0, 2 - range) ** 2 * 28
      }
      if (loot) cost += Math.hypot(loot.x - px, loot.z - pz) * 1.8
      cost += Math.abs(Math.hypot(enemy.x - px, enemy.z - pz) - enemy.radius - 7)
    }
    if (cost < min) {
      min = cost
      x = mx
      z = mz
    }
  }
  const hack = p.breach >= 1 && (near.length >= 6 || d < 3.6 || nearest.filter((t) => t.d < 6).length >= 4)
  const danger = d < 1.6 || near.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 1.9)
  return {
    ...neutral,
    id: p.id,
    fire: true,
    yaw: Math.atan2(enemy.x - p.x, enemy.z - p.z),
    x,
    z,
    hack,
    dash: !hack && p.dash >= 1 && danger,
  }
}
