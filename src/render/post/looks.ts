import type { Biome } from '../../game.ts'

/**
 * One graded look per biome. Display-referred values, applied after the tone
 * curve in sRGB-encoded space, where a colourist would push them.
 */
export interface Look {
  /** Scene exposure in front of the tone curve (also used by the low profile). */
  readonly exposure: number
  /** Image-based ambient (studio room). Kept low: it is the flattest light in the frame. */
  readonly environment: number
  /** Signed hue push in the shadows, roughly ±0.03. Zero-sum keeps brightness. */
  readonly shadows: readonly [number, number, number]
  /** Signed hue push in the highlights. */
  readonly highlights: readonly [number, number, number]
  /** Contrast around mid-grey (1 = untouched). */
  readonly contrast: number
  /** Black point pulled down, 0..0.06: deep blacks without crushing the toe. */
  readonly black: number
  readonly saturation: number
  /** Far (top of screen) atmosphere colour and amount: depth cue of a top-down camera. */
  readonly haze: readonly [number, number, number]
  readonly hazeAmount: number
  readonly vignette: number
}

export const looks: Record<Biome, Look> = {
  // Cover art: cold teal night, warm sodium-orange highlights, deep blacks.
  rain: {
    exposure: 1.18,
    environment: 0.3,
    shadows: [-0.032, 0.014, 0.018],
    highlights: [0.05, 0.014, -0.045],
    contrast: 1.16,
    black: 0.035,
    saturation: 1.06,
    haze: [0.09, 0.15, 0.2],
    hazeAmount: 0.16,
    vignette: 0.34,
  },
  // Caldera: oxblood shadows, molten gold highlights.
  lava: {
    exposure: 1.06,
    environment: 0.22,
    shadows: [0.022, -0.008, -0.012],
    highlights: [0.03, 0.01, -0.035],
    contrast: 1.12,
    black: 0.03,
    saturation: 1.04,
    haze: [0.24, 0.08, 0.03],
    hazeAmount: 0.14,
    vignette: 0.38,
  },
  // Selva: emerald shade, honey sunlight.
  forest: {
    exposure: 0.84,
    environment: 0.13,
    shadows: [-0.022, 0.012, 0.004],
    highlights: [0.035, 0.018, -0.04],
    contrast: 1.12,
    black: 0.03,
    saturation: 0.98,
    haze: [0.13, 0.2, 0.14],
    hazeAmount: 0.14,
    vignette: 0.36,
  },
  // Fossa Nera: ink-blue depth, cold cyan light.
  abyss: {
    exposure: 0.78,
    environment: 0.2,
    shadows: [-0.02, -0.004, 0.024],
    highlights: [-0.02, 0.018, 0.012],
    contrast: 1.24,
    black: 0.04,
    saturation: 1.1,
    haze: [0.02, 0.14, 0.2],
    hazeAmount: 0.2,
    vignette: 0.4,
  },
}
