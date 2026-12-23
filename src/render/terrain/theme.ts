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
  /** Back light from beyond the far side of the frame: a coloured rim on every silhouette. */
  readonly rim: T.Color
  readonly rimIntensity: number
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
        fog: tint(0x1c0805, 0.05),
        fogDensity: 0.0078,
        sun: new T.Color(0xffc08a),
        sunIntensity: 2.1,
        sunDir: new T.Vector3(-0.45, 1, 0.35),
        sky: new T.Color(0x6a3020),
        ground: new T.Color(0x2a0802),
        hemi: 0.42,
        lip: 0.85,
        lipW: 0.7,
        rise: 5.5,
        wobble: 1.0,
        pits: 0.5,
        rim: new T.Color(0xff7a30),
        rimIntensity: 1.5,
        accent,
      }
    case 'forest':
      return {
        biome,
        fog: tint(0x0c1a14, 0.05),
        fogDensity: 0.0078,
        sun: new T.Color(0xffe6bc),
        sunIntensity: 2.5,
        sunDir: new T.Vector3(0.55, 1, -0.25),
        sky: new T.Color(0x6f9c88),
        ground: new T.Color(0x18210f),
        hemi: 0.36,
        lip: 1.05,
        lipW: 1.1,
        rise: 3.2,
        wobble: 1.1,
        pits: 0,
        rim: new T.Color(0xffc46a),
        rimIntensity: 1.4,
        accent,
      }
    case 'abyss':
      return {
        biome,
        fog: tint(0x02121c, 0.08),
        fogDensity: 0.0092,
        sun: new T.Color(0x9fe0ff),
        sunIntensity: 2.2,
        sunDir: new T.Vector3(0.2, 1, 0.15),
        sky: new T.Color(0x1d6a8a),
        ground: new T.Color(0x040c12),
        hemi: 0.42,
        lip: 1.2,
        lipW: 1.0,
        rise: 5,
        wobble: 1.2,
        pits: 0.35,
        rim: new T.Color(0xb47cff),
        rimIntensity: 1.6,
        accent,
      }
    default:
      return {
        biome,
        fog: tint(0x0a0f17, 0.06),
        fogDensity: 0.0078,
        sun: new T.Color(0xc6d2ff),
        sunIntensity: 1.9,
        sunDir: new T.Vector3(-0.3, 1, 0.45),
        sky: new T.Color(0x4a6290),
        ground: new T.Color(0x110e16),
        hemi: 0.36,
        lip: 1.1,
        lipW: 0.3,
        rise: 0.35,
        wobble: 0.15,
        pits: 0,
        rim: new T.Color(0xff8a3a),
        rimIntensity: 1.7,
        accent,
      }
  }
}
