import type { Biome } from './game.ts'

export const TILE = 8
export type Element =
  | 'storm'
  | 'fire'
  | 'nature'
  | 'water'
  | 'holy'
  | 'dark'
  | 'undead'
  | 'ice'
  | 'earth'
  | 'wind'
  | 'toxin'
  | 'gravity'
  | 'crystal'
  | 'metal'
  | 'void'
export type Gear = 'medkit' | 'welder' | 'turret' | 'extinguisher'
export type ObjectiveKind = 'hack' | 'defend' | 'destroy'
export interface Point {
  x: number
  z: number
}
export interface Mission {
  id: number
  name: string
  brief: string
  map: Biome
  element: Element
  // x = column * TILE, z = row * TILE; '#' solid, everything else floor.
  // . open, S start, B boss, H hack, D defend, X destroy, G breakable gate,
  // + medkit, W welder, T turret, F extinguisher, $ credits, ! patrol
  grid: readonly string[]
}
export interface Objective extends Point {
  kind: ObjectiveKind
  progress: number // 0..1, 1 complete
}
export interface Gate extends Point {
  alongX: boolean // long dimension runs along X, 8 wide by 1 thick, centred
  hp: number
  maxHp: number
}
export interface Drop extends Point {
  id: number
  kind: Gear | 'credits'
  value: number
}
export interface Turret extends Point {
  id: number
  yaw: number
  life: number
}
export interface Hazard extends Point {
  kind: 'storm' | 'fire'
  radius: number
  progress: number
}
export interface Prop extends Point {
  id: number
  kind: 'barrel' | 'crate' | 'vault'
  hp: number
  maxHp: number
}
export interface Incident extends Point {
  kind: 'relay' | 'storm' | 'convoy'
  state: 'waiting' | 'active' | 'won' | 'lost'
  /** Fraction of the stationary second needed to start a waiting encounter. */
  link?: number
  progress: number
  seconds: number
}
export interface Expedition {
  props?: Prop[]
  incident?: Incident
  hazards: Hazard[]
  mission: number
  objectives: Objective[]
  gates: Gate[]
  drops: Drop[]
  turrets: Turret[]
  boss: Point
  stage: 'explore' | 'hunt' | 'boss'
  level: number
  xp: number
  nextXp: number
}
