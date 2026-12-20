import type { Expedition, Gear } from './mission.ts'
export const maps = ['rain', 'lava', 'forest', 'abyss'] as const
export const classes = ['assault', 'ghost', 'engineer'] as const
export const armors = ['light', 'medium', 'heavy'] as const
export const legs = ['biped', 'tracks', 'spider'] as const
export type Biome = (typeof maps)[number]
export const chips = [
  'none',
  'reserve',
  'hull',
  'sprint',
  'pulse',
  'magnet',
  'medic',
  'surge',
  'phoenix',
] as const
export type Chip = (typeof chips)[number]
export interface Loadout {
  chip?: Chip
  /** One starter on deployment. The live view contains all four mounts, with EMPTY_GUN for vacancies. */
  guns?: number[]
  role: (typeof classes)[number]
  armor: (typeof armors)[number]
  legs: (typeof legs)[number]
}
export const standard: Loadout = { role: 'assault', armor: 'medium', legs: 'biped' }
export interface Pilot {
  id: number
  name: string
  loadout: Loadout
}
export interface Run {
  mission?: number
  seed: number
  map: Biome
  pilots: Pilot[]
}
export interface Controls {
  // x,z movement [-1,1], yaw in radians from +Z towards +X.
  x: number
  z: number
  yaw: number
  fire: boolean
  weapon: number // inventory selection, independent of firing
  // one tick actions
  swap?: number // reserve gun for the selected slot, or mounted gun to promote into the hand
  dash: boolean
  gear?: boolean
  hack: boolean
  choice: number // -1 or draft index 0..2
}
export const neutral: Controls = {
  x: 0,
  z: 0,
  yaw: 0,
  fire: false,
  weapon: 0,
  dash: false,
  hack: false,
  choice: -1,
}
export interface Command extends Controls {
  id: number
}
export interface Body {
  id: number
  x: number
  z: number
  yaw: number
  radius: number
  hp: number
  maxHp: number
  flash: number
}
export interface WeaponDrop {
  id: number
  gun: number
  x: number
  z: number
}
export type DamageCause = 'shot' | 'contact' | 'shockwave' | 'fire' | 'storm' | 'poison'
export interface Player extends Body, Pilot {
  downedBy?: DamageCause
  reserve?: number[]
  weaponDrops?: WeaponDrop[]
  recharge?: number[] // fraction of cycle remaining, in mount order
  poison?: number
  credits?: number
  gear?: Gear
  prices?: number[]
  speed: number
  recoil: number // normalized 0..1
  weapon: number
  dash: number
  /** Hostile shots countered by precise dashes this run. Every third releases a free pulse. */
  echoes?: number
  breach: number
  breachRadius: number
  revive: number // ready at 1
  dodging: boolean
  kills: number
  upgrades: string[]
  options: string[]
}
export interface Enemy extends Body {
  kind: 'crawler' | 'spitter' | 'brute' | 'wisp' | 'boss' | 'reaper' | 'sniper' | 'mortar' | 'swarm'
  charge: number
  guardian?: {
    phase: number
    shieldSeconds: number
    /** First salvo during wind-up. Its bearing can differ from the rig's yaw. */
    opening?: { kind: 'forge' | 'eclipse'; angle: number; release: number }
  }
  frost?: number // seconds of actual cryo immobilization remaining
}
export interface Bullet {
  id: number
  x: number
  z: number
  vx: number
  vz: number
  radius: number
  kind:
    | 'hostile'
    | 'rifle'
    | 'shotgun'
    | 'rail'
    | 'plasma'
    | 'hacked'
    | 'minigun'
    | 'cryo'
    | 'arc'
    | 'missile'
}
export interface GameEvent {
  tx?: number
  tz?: number
  kind:
    | 'pickup'
    | 'gear'
    | 'arc'
    | 'shot'
    | 'hit'
    | 'hurt'
    | 'kill'
    | 'dash'
    | 'hack'
    | 'revive'
    | 'wave'
    | 'lightning'
    | 'blast'
    | 'graze'
    | 'echo'
    | 'chain'
  x: number
  z: number
  value: number
  playerId: number
} // shot value=gun id, hit value=damage, hack/blast value=radius
export interface View {
  expedition?: Expedition
  tick: number // 60 Hz
  wave: number // 1..4 boss on 4
  remaining: number // enemies
  phase: 'fight' | 'draft' | 'won' | 'lost'
  draftSeconds: number
  players: Player[]
  enemies: Enemy[]
  bullets: Bullet[]
  events: GameEvent[] // current tick only
}
export interface Simulation {
  view(): View
  step(commands: readonly Command[]): View
  remove(id: number): void
}

export const defaultGuns = [0] as const
export const EMPTY_GUN = -1
export const MOUNT_COUNT = 4
export const gunAt = (loadout: Loadout, slot: number) => (loadout.guns ?? defaultGuns)[slot] ?? EMPTY_GUN

/** Shared by pickup simulation and the HUD. A full rack sends finds to reserve. */
export function freeMount(guns: readonly number[], selected: number): number {
  return guns[selected] === EMPTY_GUN ? selected : guns.indexOf(EMPTY_GUN)
}
