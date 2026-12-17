// Rig dimensions and palette shared by the part builders and the animator.
// World units ≈ metres; Y up, the mech faces +Z, feet on y = 0.
import * as THREE from 'three'

export type Legs = 'biped' | 'tracks' | 'spider'
export type Armor = 'light' | 'medium' | 'heavy'

export interface Config {
  readonly legs: Legs
  readonly armor: Armor
  readonly accent: number
  /** Armour bulk factor. */
  readonly A: number
}

export function config(legs: Legs, armor: Armor, accent: number): Config {
  return { legs, armor, accent, A: armor === 'light' ? 0.82 : armor === 'heavy' ? 1.18 : 1 }
}

export const RIG = {
  pelvisY: 1.04,
  hip: [0.165, -0.045, 0] as const,
  thigh: 0.48,
  shin: 0.48,
  ankle: 0.118,
  waist: [0, 0.12, 0] as const,
  chest: [0, 0.14, 0] as const,
  shoulder: [0.37, 0.31, -0.01] as const,
  upperArm: 0.4,
  forearm: 0.37,
  neck: [0, 0.5, 0.035] as const,
  /** Grip bar centre in hand space (bar along local X, fingers curl to +Z). */
  handGrip: [0, -0.1, 0.045] as const,
  // Spider: three hip mounts per side (front, middle, rear), mirrored on X.
  coxa: [0.2, -0.16, 0.19] as const,
  spiderMounts: [
    [0.2, -0.16, 0.19],
    [0.235, -0.16, 0],
    [0.2, -0.16, -0.19],
  ] as const,
  femur: 0.5,
  tibia: 0.95,
  // Tracks
  trackX: 0.36,
  trackR: 0.16,
  trackLen: 0.62,
  trackW: 0.22,
} as const

export const C = {
  white: 0xd6d7d3,
  white2: 0xc3c5c2,
  grey: 0x80858a,
  dgrey: 0x41464c,
  frame: 0x2a2e33,
  black: 0x131416,
  steel: 0x9ea4aa,
  dsteel: 0x565c63,
  chrome: 0xe4e8ec,
  gun: 0x2f3337,
  rubber: 0x18191b,
  brass: 0xa8874f,
  lens: 0x07090c,
} as const

/** Paint-safe accent: the raw accent hex. */
export function accentColor(cfg: Config): THREE.Color {
  return new THREE.Color(cfg.accent)
}

/** Glow colour for emissive parts (HDR, pushed towards a hot core). */
export function glowColor(cfg: Config, intensity = 1.8): THREE.Color {
  return new THREE.Color(cfg.accent).lerp(new THREE.Color(0xffc890), 0.08).multiplyScalar(intensity)
}

/** Scarf cloth: deeper, redder, less saturated than the accent. */
export function clothColor(cfg: Config): THREE.Color {
  return new THREE.Color(cfg.accent).lerp(new THREE.Color(0x3a0904), 0.66)
}
