import { Random } from '@typeonce/ritmo'
import { defaultGuns, EMPTY_GUN, MOUNT_COUNT, freeMount, type Loadout, type WeaponDrop } from '../game.ts'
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
  private readonly mountDelay = Array<number>(MOUNT_COUNT).fill(0)
  private readonly carry = weapons.map(() => 0)
  private readonly cycle = Array<number>(MOUNT_COUNT).fill(1)
  private readonly unseen: number[]

  constructor(loadout: Loadout, seed: number, id: number) {
    const first = loadout.guns?.[0] ?? defaultGuns[0]
    this.guns = Array<number>(MOUNT_COUNT).fill(EMPTY_GUN)
    this.guns[0] = Number.isInteger(first) && weapons[first] ? first : defaultGuns[0]
    const loot = Random.make((seed ^ (id * 65537) ^ 0x7b21ce39) >>> 0)
    this.unseen = loot.shuffle(weapons.map((_, i) => i).filter((g) => !this.guns.includes(g)))
  }

  drop({ x, z }: Point) {
    const gun = this.unseen.pop()
    if (gun !== undefined) this.drops.push({ id: gun + 1, gun, x, z })
  }

  tick(at: Point, terrain: Terrain | undefined, selected = 0) {
    for (let i = 0; i < this.gunDelay.length; i++) if (this.gunDelay[i]! > 0) this.gunDelay[i]!--
    for (let i = 0; i < this.mountDelay.length; i++) if (this.mountDelay[i]! > 0) this.mountDelay[i]!--
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i]!
      if ((d.x - at.x) ** 2 + (d.z - at.z) ** 2 > 2.25 ** 2 || (terrain && !terrain.clear(at, d, 0))) continue
      const slot = freeMount(this.guns, selected)
      if (slot < 0) this.reserve.push(d.gun)
      else this.mount(slot, d.gun)
      this.drops.splice(i--, 1)
    }
  }

  install(slot: number, gun: number) {
    const index = this.reserve.indexOf(gun)
    const previous = this.guns[slot]
    if (previous === undefined || !Number.isInteger(slot) || gun < 0) return
    if (index < 0) {
      // Promote a mounted weapon into the hand. Both guns keep their reload.
      const source = this.guns.indexOf(gun)
      if (slot !== 0 || source <= 0) return
      this.mount(source, previous)
      this.mount(0, gun)
      return
    }
    if (previous === EMPTY_GUN) this.reserve.splice(index, 1)
    else this.reserve[index] = previous
    this.mount(slot, gun)
  }

  private mount(slot: number, gun: number) {
    this.guns[slot] = gun
    this.cycle[slot] = this.mountDelay[slot] = Math.max(this.mountDelay[slot]!, this.gunDelay[gun]!, HZ / 3)
  }

  ready(slot: number) {
    return this.guns[slot] !== EMPTY_GUN && this.mountDelay[slot] === 0
  }

  fired(slot: number, interval: number) {
    if (!this.ready(slot)) return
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
