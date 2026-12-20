import type { Random } from '@typeonce/ritmo'
import type { Element, Hazard, Point } from '../mission.ts'
import type { Battle, PlayerState } from './battle.ts'
import { HZ, type Kind } from './catalog.ts'

type Zone = Hazard & { age: number }
type Grave = Point & { kind: Kind; due: number }
const near = (a: Point, b: Point, radius: number) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 <= radius ** 2

/** Environmental timers only run during live combat, including the guardian fight. */
export class Fields {
  private zones: Zone[] = []
  private graves: Grave[] = []
  private deaths = 0
  private lastBurn = new Map<number, number>()
  private tick = 0
  private readonly element: Element

  constructor(element: Element) {
    this.element = element
  }

  view(): Hazard[] {
    return this.zones.map(({ kind, x, z, radius, progress }) => ({ kind, x, z, radius, progress }))
  }

  kill(enemy: Point & { kind: Kind; risen?: boolean }) {
    const { x, z, kind } = enemy
    if (kind === 'boss') return
    if (this.element === 'fire') this.zones.push({ kind: 'fire', x, z, radius: 3, progress: 0, age: 0 })
    if (this.element === 'undead' && !enemy.risen && ++this.deaths % 5 === 0)
      this.graves.push({ x, z, kind, due: this.tick + 2 * HZ })
  }

  purge(p: PlayerState) {
    this.zones = this.zones.filter((zone) => !near(zone, p, 10))
    p.poison = 0
  }

  strike({ x, z }: Point, radius: number) {
    this.zones.push({ x, z, kind: 'storm', radius, progress: 0, age: 0 })
  }

  advance(b: Battle, random: Random.Random) {
    this.tick++
    if (this.element === 'undead') {
      while (this.graves.length && this.graves[0]!.due <= this.tick) {
        const grave = this.graves.shift()!
        const e = b.spawn(grave.kind, random, grave)
        if (!e) continue
        e.hp *= 0.5
        e.risen = true
        b.emit('blast', e.x, e.z, 1.4, -1)
      }
    }
    if (this.element === 'storm' && this.tick % (HZ * 6) === 0) {
      const alive = b.players.filter((p) => !p.downed)
      if (alive.length) {
        const { x, z } = alive[random.integer(0, alive.length)]!
        this.strike({ x, z }, 4)
      }
    }
    if (!this.zones.length) return
    this.zones = this.zones.filter((zone) => {
      const storm = zone.kind === 'storm'
      const duration = storm ? 1.5 * HZ : 3 * HZ
      zone.progress = ++zone.age / duration
      if (storm ? zone.age === duration : zone.age % HZ === 0) {
        if (storm) b.emit('lightning', zone.x, zone.z, zone.radius, -1)
        for (const p of b.players) {
          if (!near(p, zone, zone.radius)) continue
          // Stacked patches share a damage interval, even when a group dies together.
          const id = p.pilot.id
          if (!storm && this.tick - (this.lastBurn.get(id) ?? -HZ) < HZ) continue
          if (b.hurt(p, storm ? 25 : 8, zone.kind) && !storm) this.lastBurn.set(id, this.tick)
        }
      }
      return zone.age < duration
    })
  }
}
