import * as T from 'three'
import type { Biome } from '../../game.ts'
import type { Element } from '../../mission.ts'

import { elements } from '../../campaign.ts'

export interface Theme {
  readonly biome: Biome
  readonly fog: T.Color
  readonly fogDensity: number
  readonly sun: T.Color
  readonly sunIntensity: number
  readonly sunDir: T.Vector3
  readonly sky: T.Color
  readonly ground: T.Color
  readonly hemi: number
  /** wall profile: lip height, lip width, inland rise, edge wobble, pits */
  readonly lip: number
  readonly lipW: number
  readonly rise: number
  readonly wobble: number
  readonly pits: number
  readonly accent: T.Color
}

export function theme(biome: Biome, element: Element, accentHex?: string): Theme {
  const accent = new T.Color(accentHex ?? elements[element].color)
  const tint = (hex: number, k: number): T.Color => new T.Color(hex).lerp(accent, k)
  switch (biome) {
    case 'lava':
      return {
        biome,
        fog: tint(0x1a0b07, 0.06),
        fogDensity: 0.009,
        sun: new T.Color(0xffb27a),
        sunIntensity: 1.5,
        sunDir: new T.Vector3(-0.45, 1, 0.35),
        sky: new T.Color(0x7a4a3a),
        ground: new T.Color(0x3a0c02),
        hemi: 0.55,
        lip: 0.85,
        lipW: 0.7,
        rise: 5.5,
        wobble: 1.0,
        pits: 0.5,
        accent,
      }
    case 'forest':
      return {
        biome,
        fog: tint(0x13211b, 0.05),
        fogDensity: 0.009,
        sun: new T.Color(0xffe2b0),
        sunIntensity: 2.1,
        sunDir: new T.Vector3(0.55, 1, -0.25),
        sky: new T.Color(0x9cc6b0),
        ground: new T.Color(0x24301a),
        hemi: 0.5,
        lip: 1.05,
        lipW: 1.1,
        rise: 3.2,
        wobble: 1.1,
        pits: 0,
        accent,
      }
    case 'abyss':
      return {
        biome,
        fog: tint(0x041a26, 0.08),
        fogDensity: 0.014,
        sun: new T.Color(0x8fd8ff),
        sunIntensity: 1.6,
        sunDir: new T.Vector3(0.2, 1, 0.15),
        sky: new T.Color(0x2b7fa0),
        ground: new T.Color(0x06141c),
        hemi: 0.7,
        lip: 1.2,
        lipW: 1.0,
        rise: 5,
        wobble: 1.2,
        pits: 0.35,
        accent,
      }
    default:
      return {
        biome,
        fog: tint(0x10161f, 0.07),
        fogDensity: 0.009,
        sun: new T.Color(0xb7c8ff),
        sunIntensity: 1.25,
        sunDir: new T.Vector3(-0.3, 1, 0.45),
        sky: new T.Color(0x8fa6d6),
        ground: new T.Color(0x1b1a22),
        hemi: 0.55,
        lip: 1.1,
        lipW: 0.3,
        rise: 0.35,
        wobble: 0.15,
        pits: 0,
        accent,
      }
  }
}
