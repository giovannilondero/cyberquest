import { HZ } from './catalog.ts'

export function guardian(mission?: number) {
  switch (mission) {
    case 10:
    case 20:
    case 25:
      return 'forge'
    case 5:
    case 15:
    case 30:
      return 'eclipse'
    default:
      return undefined
  }
}
export const guardianNames = { forge: 'Forgia', eclipse: 'Eclisse' } as const
type Guardian = keyof typeof guardianNames
export const barrageCycle = 3 * HZ
const windup = 42

/** Project only the first salvo of the current cycle. The rendering code can
 * run barrage at that exact step without replaying any combat or RNG. */
export function openingSalvo(mission: number | undefined, step: number, angle: number) {
  const kind = guardian(mission)
  const elapsed = step % barrageCycle
  if (!kind || step < 0 || elapsed >= windup) return
  return { kind, angle, release: step - elapsed + windup } as const
}

/** A cycle alternates between a sustained sweep and a short volley.
 * The next angle locks before release, leaving a gap to dodge into. */
export function barrage(
  kind: Guardian,
  phase: number,
  tick: number,
  locked: number,
  fire: (angle: number, speed: number, radius: number, acceleration: number) => void,
) {
  const cycle = Math.floor(tick / barrageCycle)
  const elapsed = tick % barrageCycle
  if (elapsed < windup) return elapsed / windup
  const t = elapsed - windup
  if (kind === 'forge') {
    // Siege cannons cross the locked line. Between sweeps they fire
    // a pair of converging walls with a safe lane down the middle.
    if (cycle % 2 === 0 && t <= 100 && t % 15 === 0) {
      for (const side of [-1, 1]) {
        const a = locked + side * (1.27 - t * 0.019)
        fire(a, 8 + phase, 0.37, 0)
        if (phase === 3) fire(a + side * 0.21, 7, 0.28, 0)
      }
    } else if (cycle % 2 === 1 && t % 36 === 0 && t <= 108) {
      for (let j = 1; j <= 4 + phase; j++)
        for (const side of [-1, 1]) {
          fire(locked + side * (0.14 + j * 0.18) + 0.14 * (t / 36 - 1), 5, 0.38, 0.35)
        }
    }
  } else {
    // A rotating aperture, alternating with double pinwheels.
    const arms = 5 + phase
    if (cycle % 2 === 0 && t <= 100 && t % 10 === 0) {
      for (let j = 0; j < arms; j++)
        fire(
          locked + (j * 2 * Math.PI) / arms + t * (cycle % 4 === 0 ? 0.014 : -0.014),
          6 + phase * 0.6,
          0.29,
          0,
        )
    } else if (cycle % 2 === 1 && t <= 108 && t % 27 === 0) {
      for (let j = 0; j < arms; j++)
        for (const side of [-1, 1]) {
          fire(locked + (j * 2 * Math.PI) / arms + side * (0.1 + t * 0.005), side === 1 ? 4 : 6, 0.32, 0.2)
        }
    }
  }
  return 0
}
