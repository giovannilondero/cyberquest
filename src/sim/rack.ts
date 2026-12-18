import { Random } from '@typeonce/ritmo'
import { defaultGuns, type Loadout, type WeaponDrop } from '../game.ts'
import type { Point } from '../mission.ts'
import { weapons, HZ } from './catalog.ts'
import type { Terrain } from './terrain.ts'

// Each gun keeps its identity and reload progress even in the reserve. A second
// lock on the mount prevents cycling fresh weapons through a cooling barrel.
export class Rack {
  readonly guns: number[]
  readonly reserve: number[] = []
  readonly drops: WeaponDrop[] = []
  private readonly gunDelay = weapons.map(() => 0)
  private readonly mountDelay = defaultGuns.map(() => 0)
  private readonly carry = weapons.map(() => 0)
  private readonly cycle = defaultGuns.map(() => 1)
  private readonly unseen: number[]

  constructor(loadout: Loadout, seed: number, id: number) {
    this.guns = [...(loadout.guns ?? defaultGuns)]
    const loot = Random.make((seed ^ (id * 65537) ^ 0x7b21ce39) >>> 0)
    this.unseen = loot.shuffle(weapons.map((_, i) => i).filter((g) => !this.guns.includes(g)))
  }

  drop({ x, z }: Point) {
    const gun = this.unseen.pop()
    if (gun !== undefined) this.drops.push({ id: gun + 1, gun, x, z })
  }

  tick(at: Point, terrain: Terrain | undefined) {
    for (let i = 0; i < this.gunDelay.length; i++) if (this.gunDelay[i]! > 0) this.gunDelay[i]!--
    for (let i = 0; i < this.mountDelay.length; i++) if (this.mountDelay[i]! > 0) this.mountDelay[i]!--
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!
      if ((d.x - at.x) ** 2 + (d.z - at.z) ** 2 > 2.25 ** 2 || (terrain && !terrain.clear(at, d, 0))) continue
      this.reserve.push(d.gun)
      this.drops.splice(i, 1)
    }
  }

  install(slot: number, gun: number) {
    const index = this.reserve.indexOf(gun)
    const previous = this.guns[slot]
    if (index < 0 || previous === undefined || !Number.isInteger(slot)) return
    this.reserve[index] = previous
    this.guns[slot] = gun
    this.cycle[slot] = this.mountDelay[slot] = Math.max(this.mountDelay[slot]!, this.gunDelay[gun]!, HZ / 3)
  }

  ready(slot: number) {
    return this.mountDelay[slot] === 0
  }

  fired(slot: number, interval: number) {
    const gun = this.guns[slot]!
    const exact = interval + this.carry[gun]!
    const ticks = Math.round(exact)
    this.carry[gun] = exact - ticks
    this.gunDelay[gun] = this.mountDelay[slot] = this.cycle[slot] = ticks
  }

  reset() {
    this.mountDelay.fill(0)
    this.gunDelay.fill(0)
  }

  view() {
    return {
      reserve: [...this.reserve],
      weaponDrops: this.drops.map((d) => ({ ...d })),
      recharge: this.mountDelay.map((n, i) => n / this.cycle[i]!),
    }
  }
}
