import type { Biome, Enemy, Loadout } from '../game.ts'

/** Simulation rate: every duration below is in ticks of this clock. */
export const HZ = 60
export const DT = 1 / HZ
export const ARENA = { x: 22, z: 16 } as const
export const MAX_ENEMIES = 80
export const MAX_BULLETS = 900
export const PLAYER_RADIUS = 0.75
/** Show the level announcement before starting the shared decision window. */
export const DRAFT_INTRO = 1
export const DRAFT_SECONDS = 15

export type Kind = Enemy['kind']
export const kinds = [
  'crawler',
  'spitter',
  'brute',
  'wisp',
  'boss',
  'reaper',
  'swarm',
  'sniper',
  'mortar',
] as const satisfies readonly Kind[]

export interface EnemyStats {
  hp: number
  speed: number
  radius: number
  contact: number
  /** Breccia meter a kill refunds. */
  breach: number
  /** Ticks between attacks, and the wind-up shown as `charge` before each. */
  period: number
  windup: number
}

export const enemyStats = {
  crawler: { hp: 28, speed: 5.2, radius: 0.65, contact: 10, breach: 0.05, period: 156, windup: 30 },
  spitter: { hp: 46, speed: 3.4, radius: 0.85, contact: 8, breach: 0.07, period: 132, windup: 30 },
  brute: { hp: 260, speed: 2.6, radius: 1.15, contact: 26, breach: 0.16, period: 210, windup: 60 },
  wisp: { hp: 22, speed: 6, radius: 0.55, contact: 8, breach: 0.05, period: 108, windup: 18 },
  reaper: { hp: 96, speed: 4.7, radius: 0.95, contact: 18, breach: 0.1, period: 124, windup: 34 },
  sniper: { hp: 58, speed: 3.3, radius: 0.8, contact: 8, breach: 0.08, period: 135, windup: 54 },
  mortar: { hp: 142, speed: 2.7, radius: 1.05, contact: 15, breach: 0.13, period: 184, windup: 48 },
  swarm: { hp: 14, speed: 6.4, radius: 0.45, contact: 6, breach: 0.03, period: 96, windup: 18 },
  boss: { hp: 5200, speed: 2.2, radius: 2.45, contact: 30, breach: 0.3, period: 240, windup: 30 },
} as const satisfies Record<Kind, EnemyStats>

export interface WaveSpec {
  roster: Partial<Record<Exclude<Kind, 'boss'>, number>>
  /** Ticks between spawn bursts, burst size, and how many may be alive at once (solo). */
  interval: number
  burst: number
  cap: number
}

/** Waves 1..3; wave 4 is the boss, whose adds come from its phases. */
export const waves: readonly WaveSpec[] = [
  { roster: { crawler: 22, spitter: 6 }, interval: 72, burst: 2, cap: 12 },
  { roster: { crawler: 24, spitter: 10, wisp: 10, brute: 2 }, interval: 66, burst: 3, cap: 20 },
  { roster: { crawler: 30, spitter: 14, wisp: 14, brute: 5 }, interval: 60, burst: 4, cap: 30 },
]
export const BOSS_WAVE = 4

/** Co-op scaling: more pilots, more and tougher enemies. */
export const coop = (players: number) => {
  const extra = Math.max(0, players - 1)
  return { count: 1 + 0.55 * extra, hp: 1 + 0.35 * extra, cap: 1 + 0.4 * extra }
}

export interface WeaponSpec {
  cooldown: number
  damage: number
  speed: number
  radius: number
  life: number
  pellets: number
  spread: number
  kick: number
}

export const weapons = [
  { cooldown: 7, damage: 10, speed: 34, radius: 0.18, life: 50, pellets: 1, spread: 0.04, kick: 0.3 },
  { cooldown: 36, damage: 8, speed: 28, radius: 0.2, life: 22, pellets: 7, spread: 0.55, kick: 1 },
  { cooldown: 58, damage: 60, speed: 70, radius: 0.3, life: 40, pellets: 1, spread: 0, kick: 1 },
  { cooldown: 30, damage: 20, speed: 17, radius: 0.42, life: 80, pellets: 1, spread: 0.02, kick: 0.7 },
  { cooldown: 3, damage: 5, speed: 43, radius: 0.14, life: 33, pellets: 1, spread: 0.12, kick: 0.35 },
  { cooldown: 22, damage: 13, speed: 26, radius: 0.28, life: 32, pellets: 3, spread: 0.28, kick: 0.6 },
  { cooldown: 18, damage: 25, speed: 51, radius: 0.27, life: 18, pellets: 1, spread: 0, kick: 0.55 },
  { cooldown: 49, damage: 44, speed: 15, radius: 0.38, life: 100, pellets: 1, spread: 0.02, kick: 1 },
] as const satisfies readonly WeaponSpec[]
export const bulletKinds = [
  'rifle',
  'shotgun',
  'rail',
  'plasma',
  'minigun',
  'cryo',
  'arc',
  'missile',
] as const
export const PLASMA_BLAST = { radius: 2.8, damage: 26 } as const

interface RoleSpec {
  hp: number
  speed: number
  damage: number
  cooldown: number
  /** Seconds of dash invulnerability. */
  iframes: number
  graze: number
  hackRadius: number
  hackDamage: number
  regen: number
  fireRate: number
  pellets: number
}

/** Assault hits hardest, Ghost lives in the bullets, Engineer owns the Breccia. */
export const roles = {
  assault: {
    hp: 10,
    speed: 0,
    damage: 1.2,
    cooldown: 1,
    iframes: 0.28,
    graze: 1,
    hackRadius: 6,
    hackDamage: 1,
    regen: 0,
    fireRate: 0.88,
    pellets: 2,
  },
  ghost: {
    hp: -10,
    speed: 0.6,
    damage: 1,
    cooldown: 0.7,
    iframes: 0.45,
    graze: 1.6,
    hackRadius: 6,
    hackDamage: 1,
    regen: 0,
    fireRate: 1,
    pellets: 0,
  },
  engineer: {
    hp: 0,
    speed: 0,
    damage: 0.9,
    cooldown: 1,
    iframes: 0.28,
    graze: 1,
    hackRadius: 8.5,
    hackDamage: 1.7,
    regen: 1.2,
    fireRate: 1,
    pellets: 0,
  },
} as const satisfies Record<Loadout['role'], RoleSpec>

export const armorSpecs = {
  light: { hp: 80, speed: 0.9, cooldown: -0.15 },
  medium: { hp: 110, speed: 0, cooldown: 0 },
  heavy: { hp: 150, speed: -1, cooldown: 0.3 },
} as const satisfies Record<Loadout['armor'], { hp: number; speed: number; cooldown: number }>

/** Tracks steady the aim; spiders dash often. */
export const legSpecs = {
  biped: { hp: 0, speed: 7, cooldown: 1.4, spread: 1 },
  tracks: { hp: 25, speed: 6, cooldown: 1.9, spread: 0.5 },
  spider: { hp: -10, speed: 8.2, cooldown: 1, spread: 1 },
} as const satisfies Record<Loadout['legs'], { hp: number; speed: number; cooldown: number; spread: number }>

/** Pilot stats: speed in units/s, damage as a multiplier, cooldown as dash seconds. */
export const stats = (loadout: Loadout): { hp: number; speed: number; damage: number; cooldown: number } => {
  const role = roles[loadout.role]
  const armor = armorSpecs[loadout.armor]
  const leg = legSpecs[loadout.legs]
  return {
    hp: armor.hp + leg.hp + role.hp,
    speed: leg.speed + armor.speed + role.speed,
    damage: role.damage,
    cooldown: Math.max(0.5, (leg.cooldown + armor.cooldown) * role.cooldown),
  }
}

export const upgrades = {
  overclock: { name: 'Overclock', description: 'Tutte le armi sparano il 15% più velocemente.' },
  calibro: { name: 'Calibro pesante', description: '+20% danni con ogni arma.' },
  servo: { name: 'Servomotori', description: '+12% velocità di movimento.' },
  piastre: { name: 'Piastre reattive', description: '+25 integrità massima, ripristinata subito.' },
  nanoriparazione: {
    name: 'Nanoriparazione',
    description: 'Riparazione completa e +1 integrità al secondo.',
  },
  propulsori: { name: 'Propulsori', description: 'Lo scatto si ricarica il 25% più in fretta.' },
  fase: { name: 'Fase fantasma', description: 'Lo scatto rende intangibile per 0,15 s in più.' },
  breccia: { name: 'Breccia ampia', description: "Il raggio dell'hack cresce del 30%." },
  rasoio: { name: 'Rasoio', description: 'Sfiorare i proiettili carica la Breccia il 50% in più.' },
  sifone: { name: 'Sifone', description: 'Ogni nemico abbattuto ripara 3 integrità.' },
  frammenti: { name: 'Frammentazione', description: 'I nemici abbattuti esplodono in 5 schegge amiche.' },
  gemella: { name: 'Canna gemella', description: '+1 colpo a fucile e criocannone, +3 pallini a pompa.' },
  condensatore: { name: 'Condensatore', description: 'La Breccia si ricarica da sola del 3% al secondo.' },
  traccianti: {
    name: 'Traccianti',
    description: 'Guida fucile, minigun e plasma. I missili virano più in fretta.',
  },
} as const satisfies Record<string, { name: string; description: string }>

export type UpgradeId = keyof typeof upgrades
export const upgradeIds = Object.keys(upgrades) as UpgradeId[]
export const isUpgrade = (id: string): id is UpgradeId => id in upgrades
/** Stacks an upgrade may reach; past it the draft stops offering it. */
export const upgradeLimit: Record<UpgradeId, number> = {
  overclock: 3,
  calibro: 3,
  servo: 2,
  piastre: 3,
  nanoriparazione: 2,
  propulsori: 2,
  fase: 2,
  breccia: 2,
  rasoio: 2,
  sifone: 2,
  frammenti: 2,
  gemella: 2,
  condensatore: 2,
  traccianti: 1,
}

/** Per-biome flavour applied to every hostile pattern. */
export const biomes = {
  rain: { bulletSpeed: 1.1, crawlerSpeed: 1, bossAdds: 'crawler' },
  lava: { bulletSpeed: 0.9, crawlerSpeed: 1.15, bossAdds: 'crawler' },
  forest: { bulletSpeed: 1, crawlerSpeed: 1, bossAdds: 'wisp' },
  abyss: { bulletSpeed: 1, crawlerSpeed: 0.85, bossAdds: 'wisp' },
} as const satisfies Record<
  Biome,
  { bulletSpeed: number; crawlerSpeed: number; bossAdds: Exclude<Kind, 'boss'> }
>
