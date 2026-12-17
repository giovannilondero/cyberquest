import { Ops } from '@typeonce/ritmo'
import type { Element } from '../mission.ts'

// Guardian phase transitions use identifiable silhouettes and a distance gap
// between layers. Every shot is still a normal, convertible hostile projectile.
interface Pattern {
  spokes: number
  rays: number
  spread: number
  layers: number
  twist: number
  speed: number
  size: number
  turn?: number
  accel?: number
}
const patterns: Record<Element, Pattern> = {
  storm: { spokes: 6, rays: 3, spread: 0.36, layers: 2, twist: 0.29, speed: 7, size: 0.28 },
  fire: { spokes: 10, rays: 2, spread: 0.15, layers: 2, twist: 0.32, speed: 3.2, size: 0.37, accel: 0.8 },
  nature: { spokes: 7, rays: 3, spread: 0.4, layers: 1, twist: 0, speed: 5, size: 0.36, turn: 0.55 },
  water: { spokes: 12, rays: 1, spread: 0, layers: 3, twist: 0.15, speed: 6, size: 0.34 },
  holy: { spokes: 4, rays: 5, spread: 0.8, layers: 2, twist: 0.785, speed: 6, size: 0.28 },
  dark: { spokes: 3, rays: 6, spread: 1.04, layers: 2, twist: 0.5, speed: 7, size: 0.29, turn: 0.25 },
  undead: { spokes: 8, rays: 1, spread: 0, layers: 3, twist: -0.22, speed: 5, size: 0.35, turn: 0.42 },
  ice: { spokes: 6, rays: 2, spread: 0.12, layers: 3, twist: 0, speed: 8, size: 0.3 },
  earth: { spokes: 9, rays: 2, spread: 0.23, layers: 1, twist: 0, speed: 4, size: 0.53, accel: 0.36 },
  wind: { spokes: 5, rays: 2, spread: 0.13, layers: 4, twist: 0.23, speed: 8, size: 0.26 },
  toxin: { spokes: 8, rays: 2, spread: 0.19, layers: 2, twist: 0.38, speed: 4.8, size: 0.44, turn: 0.23 },
  gravity: { spokes: 13, rays: 1, spread: 0, layers: 3, twist: -0.12, speed: 3.7, size: 0.35, accel: 0.6 },
  crystal: { spokes: 8, rays: 3, spread: 0.34, layers: 2, twist: 0, speed: 7, size: 0.27 },
  metal: { spokes: 4, rays: 4, spread: 0.56, layers: 3, twist: -0.13, speed: 8.5, size: 0.25 },
  void: {
    spokes: 5,
    rays: 4,
    spread: 0.71,
    layers: 2,
    twist: 0.38,
    speed: 4.7,
    size: 0.31,
    accel: 0.42,
    turn: 0.3,
  },
}

export function signature(
  element: Element,
  angle: number,
  fire: (vx: number, vz: number, radius: number, homing: number, accel: number) => void,
) {
  const p = patterns[element]
  for (let layer = 0; layer < p.layers; layer++) {
    const speed = p.speed * (1 - layer * 0.17)
    for (let i = 0; i < p.spokes; i++) {
      const centre = angle + (i * Math.PI * 2) / p.spokes + layer * p.twist
      for (let j = 0; j < p.rays; j++) {
        const a = centre + p.spread * (j / Math.max(1, p.rays - 1) - 0.5)
        fire(Ops.sin(a) * speed, Ops.cos(a) * speed, p.size, p.turn ?? 0, p.accel ?? 0)
      }
    }
  }
}
