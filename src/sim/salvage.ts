import { Random } from '@typeonce/ritmo'
import { TILE, type Incident, type Mission, type Point, type Prop } from '../mission.ts'
import type { Battle } from './battle.ts'
import type { Terrain } from './terrain.ts'
import { HZ } from './catalog.ts'

type Place = Point & { walls: number }
const distance2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2

/** Independent substream. Decorating new maps never consumes combat rolls.
 * Props are waist-high, destructible by weapons, and traversable by the mech. */
export function scatter(mission: Mission, seed: number, start: Point, boss: Point) {
  const random = Random.make((seed ^ (mission.id * 65537) ^ 0x1743bc7d) >>> 0)
  const cells: Place[] = []
  mission.grid.forEach((row, j) =>
    [...row].forEach((symbol, i) => {
      if (symbol !== '.') return
      const point = { x: i * TILE, z: j * TILE }
      if (distance2(point, boss) < 20 ** 2 || distance2(point, start) < 8 ** 2) return
      const edges = [row[i - 1], row[i + 1], mission.grid[j - 1]?.[i], mission.grid[j + 1]?.[i]]
      if (edges.includes('G')) return
      cells.push({ ...point, walls: edges.filter((s) => s === '#').length })
    }),
  )
  const shuffled = random.shuffle(cells)
  const places = shuffled.filter((c) => distance2(c, start) > 16 ** 2)
  const recesses = places.filter((p) => p.walls >= 2)
  const secret = recesses[0] ?? places[0]!
  const site =
    places.find((c) => c !== secret && c.walls <= 1 && distance2(c, start) < 64 ** 2) ??
    places.find((c) => c !== secret)!
  const kinds = ['relay', 'storm', 'convoy'] as const
  const kind = kinds[random.integer(0, kinds.length)]!
  const incident: Incident = {
    kind,
    state: 'waiting',
    x: site.x,
    z: site.z,
    progress: 0,
    seconds: kind === 'convoy' ? 25 : 18,
  }
  const props: Prop[] = []
  function add(p: Point, kind: Prop['kind'], offset: number) {
    const hp = kind === 'barrel' ? 16 : kind === 'crate' ? 25 : 65
    props.push({ id: props.length + 1, kind, x: p.x + offset, z: p.z + 1.6, hp, maxHp: hp })
  }
  add(secret, 'vault', -1.6)
  // Place some supplies just off the landing pad. Groups of two tanks
  // are close enough for a chain reaction but never straddle a wall.
  const outskirts = shuffled.filter((p) => p !== secret && p !== site)
  const landing = outskirts.find((p) => distance2(p, start) <= 12 ** 2)
  if (landing) outskirts.unshift(...outskirts.splice(outskirts.indexOf(landing), 1))
  for (const [i, p] of outskirts.slice(0, 8 + Math.floor(mission.id / 4)).entries()) {
    const center = { x: p.x + random.range(-0.45, 0.45), z: p.z + random.range(-3, 1) }
    add(center, i % 3 === 0 ? 'crate' : 'barrel', i % 2 === 0 ? -1.7 : 1.7)
    if (i % 4 === 1) add(center, 'barrel', -1.7)
  }
  return { props, incident }
}

/** Resolve one chain breadth-first. Zero HP is the visited flag. */
export function shatter(
  b: Battle,
  terrain: Terrain,
  props: Prop[],
  first: Prop,
  owner: number,
  loot: (p: Prop) => void,
) {
  const queue = [first]
  first.hp = 0
  for (const p of queue) {
    if (p.kind !== 'barrel') {
      loot(p)
      b.emit('blast', p.x, p.z, 1.6, owner)
      continue
    }
    const radius = 5
    b.emit('blast', p.x, p.z, radius, owner)
    for (const enemy of b.enemies.slice()) {
      if (distance2(p, enemy) < (radius + enemy.radius) ** 2 && terrain.clear(p, enemy, 0))
        b.damageEnemy(enemy, 95, owner, enemy.x - p.x, enemy.z - p.z)
    }
    for (const next of props) {
      if (next.hp <= 0 || distance2(p, next) > radius ** 2 || !terrain.clear(p, next, 0)) continue
      next.hp = 0
      queue.push(next)
    }
  }
}

export class Encounter {
  readonly site: Incident
  private remaining: number
  private units = 0
  private link = 0
  constructor(site: Incident) {
    this.site = site
    this.remaining = site.seconds * HZ
  }
  get linkProgress() {
    return this.link / HZ
  }
  kill(enemy: Point) {
    const s = this.site
    if (s.kind === 'convoy' && s.state === 'active' && distance2(s, enemy) <= 16 ** 2) this.units++
  }
  tick(b: Battle, terrain: Terrain, alarm: () => void, strike: (p: Point) => void, reward: () => void) {
    const s = this.site
    if (s.state === 'lost' || s.state === 'won') return
    const pilot = b.players.find((p) => !p.downed && distance2(p, s) <= 16 && terrain.clear(p, s, 0))
    if (s.state === 'waiting') {
      // A passer-by must not opt the whole squad into a timed encounter.
      const linking = b.players.some(
        (p) =>
          !p.downed &&
          !p.dashLeft &&
          p.move.x ** 2 + p.move.z ** 2 < 0.04 &&
          distance2(p, s) <= 16 &&
          terrain.clear(p, s, 0),
      )
      this.link = linking ? this.link + 1 : 0
      if (this.link < HZ) return
      s.state = 'active'
      if (s.kind === 'convoy') alarm()
    }
    if (s.kind !== 'convoy' && pilot) {
      if (s.kind === 'storm' && this.units % (2 * HZ) === 0) strike(pilot)
      this.units++
    }
    const goal = s.kind === 'convoy' ? 5 : s.kind === 'relay' ? 6 * HZ : 8 * HZ
    s.progress = Math.min(1, this.units / goal)
    s.seconds = Math.ceil(--this.remaining / HZ)
    if (s.progress === 1) {
      s.state = 'won'
      reward()
    } else if (!this.remaining) s.state = 'lost'
  }
}
