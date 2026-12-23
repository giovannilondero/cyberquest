// Combat feedback: floating damage numbers, directional damage arcs and the
// kill streak meter. Everything is pooled: steady frames allocate nothing.
import type { Player, View } from '../../game.ts'
import type { World } from '../../render/world.ts'
import { el } from '../elements.ts'
import { text } from './dom.ts'
import { Look, textStyle, type Painter } from './paint.ts'

const POPS = 20
const ARCS = 6
/** Hits on (nearly) the same spot within this window grow one number. */
const MERGE_MS = 340
const MERGE_DISTANCE = 1.8
const HOLD_MS = 650
const FADE_MS = 320
const ARC_MS = 800
/** Kills closer than this (in 60 Hz ticks, 2.6 s) keep the streak alive. */
const STREAK_TICKS = 156

interface Pop {
  active: boolean
  x: number
  z: number
  total: number
  born: number
  last: number
  heavy: boolean
  kill: boolean
}
interface Arc {
  active: boolean
  /** World direction from the pilot towards the source. */
  dx: number
  dz: number
  born: number
}

const killTag = textStyle('#ff7549', 15)
const tiers = ['Serie', 'Furia', 'Inarrestabile']

export function feedback(world: World, combo: HTMLElement, reduced: MediaQueryList) {
  const pops: Pop[] = []
  for (let i = 0; i < POPS; i++)
    pops.push({ active: false, x: 0, z: 0, total: 0, born: 0, last: 0, heavy: false, kill: false })
  const arcs: Arc[] = []
  for (let i = 0; i < ARCS; i++) arcs.push({ active: false, dx: 0, dz: 0, born: 0 })
  let live = 0

  // Streak meter, beside the vitals. Purely visual: kills are already counted in text.
  combo.setAttribute('aria-hidden', 'true')
  const count = el('b')
  const tier = el('span')
  const decay = el('i')
  combo.append(count, tier, decay)
  combo.hidden = true
  let streak = 0,
    streakAt = 0,
    kills = -1,
    tierShown = -1,
    flip = false

  function pop(x: number, z: number, value: number, now: number): Pop {
    let best: Pop | undefined, oldest: Pop | undefined, spare: Pop | undefined
    let distance = MERGE_DISTANCE * MERGE_DISTANCE
    for (const p of pops) {
      if (!p.active) {
        spare ??= p
        continue
      }
      if (!oldest || p.last < oldest.last) oldest = p
      if (now - p.last > MERGE_MS || p.kill) continue
      const d = (p.x - x) ** 2 + (p.z - z) ** 2
      if (d < distance) {
        distance = d
        best = p
      }
    }
    if (best) {
      best.total += value
      // Follow the target loosely as it moves.
      best.x += (x - best.x) * 0.5
      best.z += (z - best.z) * 0.5
      best.last = now
      if (value >= 40 || best.total >= 160) best.heavy = true
      return best
    }
    const slot = spare ?? oldest!
    if (!slot.active) live++
    slot.active = true
    slot.x = x
    slot.z = z
    slot.total = value
    slot.born = slot.last = now
    slot.heavy = value >= 40
    slot.kill = false
    return slot
  }
  function kill(x: number, z: number, now: number) {
    let best: Pop | undefined
    let distance = 2.6 * 2.6
    for (const p of pops) {
      if (!p.active || p.kill || now - p.last > HOLD_MS) continue
      const d = (p.x - x) ** 2 + (p.z - z) ** 2
      if (d < distance) {
        distance = d
        best = p
      }
    }
    best ??= pop(x, z, 0, now)
    best.kill = true
    best.last = now
  }
  function hurt(view: View, previous: View | undefined, p: Player, now: number) {
    // The simulation reports where the pilot stood, not the source: find the
    // hostile shot that vanished next to the pilot, else the closest attacker.
    let dx = 0,
      dz = 0,
      best = 9
    if (previous)
      for (const b of previous.bullets) {
        if (b.kind !== 'hostile') continue
        const d = (b.x - p.x) ** 2 + (b.z - p.z) ** 2
        if (d < best) {
          best = d
          dx = -b.vx
          dz = -b.vz
        }
      }
    if (!dx && !dz) {
      best = Infinity
      for (const e of view.enemies) {
        const reach = e.radius + 4
        const d = (e.x - p.x) ** 2 + (e.z - p.z) ** 2
        if (d < reach * reach && d < best) {
          best = d
          dx = e.x - p.x
          dz = e.z - p.z
        }
      }
    }
    const length = Math.hypot(dx, dz)
    // Fire, storms and poison have no direction: the vitals flash covers them.
    if (length < 1e-4) return
    dx /= length
    dz /= length
    let slot: Arc | undefined
    for (const a of arcs)
      if (a.active && now - a.born < 400 && a.dx * dx + a.dz * dz > 0.9) {
        slot = a
        break
      }
    if (!slot)
      for (const a of arcs) {
        if (!a.active) {
          slot = a
          break
        }
        if (!slot || a.born < slot.born) slot = a
      }
    if (!slot) return
    slot.active = true
    slot.dx = dx
    slot.dz = dz
    slot.born = now
  }

  return {
    /** Feed one simulation tick. `numbers` is the player's "Numeri di danno" preference. */
    ingest(view: View, previous: View | undefined, id: number, now: number, numbers: boolean) {
      let me: Player | undefined
      for (const p of view.players) if (p.id === id) me = p
      for (const e of view.events) {
        if (e.playerId !== id) continue
        if (e.kind === 'hit' && e.value > 0 && numbers) pop(e.x, e.z, e.value, now)
        else if (e.kind === 'kill' && numbers) kill(e.x, e.z, now)
        else if (e.kind === 'hurt' && me) hurt(view, previous, me, now)
      }
    },
    /** Kill streak from the authoritative counter, so skipped frames never drop a kill. Game time. */
    streak(p: Player, tick: number) {
      if (kills < 0 || p.kills < kills) kills = p.kills
      if (p.kills > kills) {
        streak = tick - streakAt < STREAK_TICKS ? streak + p.kills - kills : p.kills - kills
        kills = p.kills
        streakAt = tick
        if (streak >= 2) {
          combo.hidden = false
          text(count, '×' + streak)
          const level = streak >= 10 ? 2 : streak >= 5 ? 1 : 0
          if (level !== tierShown) {
            tierShown = level
            text(tier, tiers[level]!)
            combo.dataset.tier = String(level)
          }
          // Swapping between two identical animations restarts the decay without a reflow.
          flip = !flip
          combo.classList.toggle('beat-a', flip)
          combo.classList.toggle('beat-b', !flip)
        }
      } else if (!combo.hidden && (tick - streakAt > STREAK_TICKS || tick < streakAt)) {
        combo.hidden = true
        streak = 0
        tierShown = -1
      }
    },
    draw(paint: Painter, p: Player, now: number) {
      const ctx = paint.ctx
      if (!ctx) return
      const still = reduced.matches
      if (live > 0) {
        for (const n of pops) {
          if (!n.active) continue
          const idle = now - n.last
          if (idle > HOLD_MS + FADE_MS) {
            n.active = false
            live--
            continue
          }
          const alpha = idle < HOLD_MS ? 1 : 1 - (idle - HOLD_MS) / FADE_MS
          const s = world.project(n.x, 1.7, n.z)
          let y = s.y,
            scale = 0.6 + Math.min(0.42, Math.log10(1 + n.total) * 0.16)
          if (!still) {
            const age = Math.min(1, (now - n.born) / 260)
            y -= 16 * (1 - (1 - age) * (1 - age)) + Math.max(0, idle - HOLD_MS) * 0.06
            // A short pop each time the number grows.
            scale *= 1 + 0.32 * Math.max(0, 1 - idle / 110)
          }
          if (n.total >= 0.5)
            paint.number(
              n.total,
              s.x,
              y,
              n.kill ? scale * 1.12 : scale,
              n.kill ? Look.Kill : n.heavy ? Look.Heavy : Look.Hit,
              alpha,
            )
          if (n.kill) paint.text(killTag, 'KO', s.x, y - (n.total >= 0.5 ? 26 * scale : 0), alpha)
        }
      }
      let arcing = false
      for (const a of arcs) if (a.active) arcing = true
      if (!arcing) return
      const c = world.project(p.x, 1, p.z)
      const cx = c.x,
        cy = c.y
      const radius = Math.min(118, Math.max(68, Math.min(innerWidth, innerHeight) * 0.11))
      for (const a of arcs) {
        if (!a.active) continue
        const age = now - a.born
        if (age > ARC_MS) {
          a.active = false
          continue
        }
        const t = age / ARC_MS
        const alpha = 1 - t * t
        const toward = world.project(p.x + a.dx * 4, 1, p.z + a.dz * 4)
        const angle = Math.atan2(toward.y - cy, toward.x - cx)
        const r = still ? radius : radius + 10 * t
        ctx.globalAlpha = alpha
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.arc(cx, cy, r, angle - 0.42, angle + 0.42)
        ctx.lineWidth = 9
        ctx.strokeStyle = '#000000b0'
        ctx.stroke()
        ctx.lineWidth = 4.5
        ctx.strokeStyle = '#ff3b5c'
        ctx.stroke()
        // Chevron pointing out, towards the source.
        const tx = cx + Math.cos(angle) * (r + 9),
          ty = cy + Math.sin(angle) * (r + 9)
        ctx.beginPath()
        ctx.moveTo(tx + Math.cos(angle) * 9, ty + Math.sin(angle) * 9)
        ctx.lineTo(tx + Math.cos(angle + 2.3) * 8, ty + Math.sin(angle + 2.3) * 8)
        ctx.lineTo(tx + Math.cos(angle - 2.3) * 8, ty + Math.sin(angle - 2.3) * 8)
        ctx.closePath()
        ctx.lineWidth = 3
        ctx.strokeStyle = '#000'
        ctx.stroke()
        ctx.fillStyle = '#ff6b81'
        ctx.fill()
        ctx.globalAlpha = 1
        paint.dirty(cx - r - 22, cy - r - 22, 2 * r + 44, 2 * r + 44)
      }
    },
  }
}
