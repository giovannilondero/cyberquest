import type { GameEvent, View } from '../../game.ts'
import { G, S } from './batch.ts'
import type { Particles, Rgb, Rings } from './pools.ts'

const ICE: Rgb = [0.55, 0.92, 1]
const BLUE: Rgb = [0.06, 0.44, 1]
const MINT: Rgb = [0.18, 1, 0.55]
const AMBER: Rgb = [1, 0.47, 0.04]
const GOLD: Rgb = [1, 0.88, 0.42]

interface Wake {
  x: number
  z: number
  next: number
  echo: boolean
}

/** All trails use the existing depth-tested particle batches, including in co-op. */
export function createManeuvers(sparks: Particles, rings: Rings, high: boolean) {
  const wakes = new Map<number, Wake>()
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')

  function dash(ev: GameEvent) {
    const { x, z } = ev
    wakes.set(ev.playerId, { x, z, next: 0, echo: false })
    sparks.add({ x, y: 0.9, z, life: 0.08, size: 0.7, c: ICE, c1: BLUE, a: 1.4, shape: S.flare })
    rings.add({ x, z, r0: 0.3, r1: 1.7, life: 0.3, c: ICE, a: 1.1, th: 0.06 })
    rings.add({ x, z, r0: 1.2, life: 0.15, c: BLUE, a: 0.5, shape: G.pool })
  }

  function update(view: View) {
    for (const [id, wake] of wakes) {
      const p = view.players.find((pilot) => pilot.id === id)
      if (!p?.dodging || p.hp <= 0) {
        wakes.delete(id)
        continue
      }
      const dx = p.x - wake.x
      const dz = p.z - wake.z
      const length = Math.hypot(dx, dz)
      if (length < 0.04) continue
      const sx = -dz / length
      const sz = dx / length
      const hot = wake.echo ? GOLD : ICE
      const cool = wake.echo ? AMBER : BLUE

      // Twin jets follow the actual displacement, including strafes and wall slides.
      for (let side = -1; side <= 1; side += 2) {
        const offset = side * 0.41
        sparks.add({
          x: p.x + sx * offset,
          y: 0.56,
          z: p.z + sz * offset,
          ax: -dx,
          az: -dz,
          life: reduced?.matches ? 0.09 : 0.26,
          size: 0.115,
          size1: 0.04,
          c: hot,
          c1: cool,
          a: 1.05,
          shape: S.spark,
          tail: 0,
        })
      }
      // Distance spacing keeps the afterimages even when several ticks are
      // drawn together. A stalled pilot leaves no glowing stack against a wall.
      if (!reduced?.matches) {
        const spacing = high ? 1.05 : 1.55
        for (; wake.next < length; wake.next += spacing) {
          const t = wake.next / length
          const x = wake.x + dx * t
          const z = wake.z + dz * t
          const fx = Math.sin(p.yaw)
          const fz = Math.cos(p.yaw)
          sparks.add({
            x: x + fz * 0.46,
            y: 1.25,
            z: z - fx * 0.46,
            ax: -fz * 0.92,
            az: fx * 0.92,
            life: 0.24,
            size: 0.32,
            size1: 0.14,
            c: hot,
            c1: cool,
            a: 0.56,
            shape: S.ghost,
            tail: 0,
          })
          sparks.add({
            x,
            y: 0.2,
            z,
            ay: 1.6,
            life: 0.3,
            size: 0.34,
            size1: 0.19,
            c: cool,
            a: 0.8,
            shape: S.ghost,
            tail: 0,
          })
        }
        wake.next -= length
      }
      wake.x = p.x
      wake.z = p.z
    }
  }

  /** One rising chevron for each successful reflection in the sequence. */
  function echo(ev: GameEvent) {
    const { x, z } = ev
    const wake = wakes.get(ev.playerId)
    if (wake) wake.echo = true
    const count = Math.min(3, Math.max(1, Math.round(ev.value)))
    const final = count === 3
    sparks.add({
      x,
      y: 0.85,
      z,
      life: 0.17,
      size: final ? 1.5 : 1,
      size1: 0.16,
      c: GOLD,
      c1: AMBER,
      a: 1.8,
      shape: S.flare,
    })
    for (let i = 0; i < count; i++) {
      rings.add({
        x,
        z,
        r0: 0.25,
        r1: final ? 2.7 : 1.6,
        life: 0.38,
        delay: i * 0.09,
        c: AMBER,
        a: 1.35,
        th: 0.1,
        ease: 2,
      })
      for (let side = -1; side <= 1; side += 2) {
        sparks.add({
          x,
          y: 1.6,
          z: z - 0.48 - i * 0.34,
          ax: side * 0.4,
          az: 0.24,
          vy: reduced?.matches ? 0 : 1.1,
          life: 0.52,
          size: 0.11,
          size1: 0.055,
          c: GOLD,
          c1: AMBER,
          a: 1.6,
          shape: S.spark,
          tail: 0.3,
          fade: 1,
        })
      }
    }
  }

  /** Braid the two pulse origins, even if the pilots have since moved away. */
  function chain({ x, z, tx, tz }: GameEvent) {
    rings.add({ x, z, r0: 2.6, r1: 1, life: 0.48, c: MINT, a: 1.25, shape: G.sigil, extra: 1 })
    if (tx === undefined || tz === undefined || !Number.isFinite(tx) || !Number.isFinite(tz)) return
    const dx = tx - x
    const dz = tz - z
    const length = Math.hypot(dx, dz)
    if (length < 0.8) return
    const turns = Math.min(4, Math.ceil(length / 4))
    const steps = turns * (high ? 12 : 7)
    for (let side = -1; side <= 1; side += 2) {
      let px = x,
        py = 0.85,
        pz = z
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const phase = t * turns * Math.PI * 2
        const arch = Math.sin(t * Math.PI)
        const radius = side * arch * Math.min(0.33, length * 0.08)
        const offset = (Math.sin(phase) * radius) / length
        const nx = x + dx * t - dz * offset
        const ny = 0.85 + arch * 0.85 + Math.cos(phase) * radius
        const nz = z + dz * t + dx * offset
        sparks.add({
          x: px,
          y: py,
          z: pz,
          ax: nx - px,
          ay: ny - py,
          az: nz - pz,
          life: 0.45,
          size: 0.095,
          size1: 0.025,
          c: side > 0 ? ICE : MINT,
          c1: side > 0 ? BLUE : MINT,
          a: 1.1,
          shape: S.spark,
          tail: 0,
          fade: 1,
        })
        px = nx
        py = ny
        pz = nz
      }
    }
  }

  return { dash, update, chain, echo, dispose: () => wakes.clear() }
}
