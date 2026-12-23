// World-anchored overlay: mission captions, progress meters, off-screen
// guides, enemy and ally markers and the route breadcrumbs. Drawn every frame
// through the dirty-rectangle painter with cached text sprites.
import { freeMount, type Player, type View } from '../../game.ts'
import type { Expedition, Gear } from '../../mission.ts'
import type { World } from '../../render/world.ts'
import { arsenal } from '../labels.ts'
import { events, goals, objectiveColor, type Navigation, type Trail } from '../navigation.ts'
import { lootColor } from '../radar.ts'
import { textStyle, type Painter, type TextStyle } from './paint.ts'

export const eventColor = '#ba9bff'
export const gearNames: Record<Gear, string> = {
  medkit: 'Kit medico',
  welder: 'Saldatrice',
  turret: 'Torretta',
  extinguisher: 'Estintore',
}
/** Distance at which loot gets an on-screen label. */
const lootRange = 7

const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
const letters = { hack: 'H', defend: 'D', destroy: 'X' } as const

// Every caption the overlay can show, prepared once.
const styles = {
  event: textStyle(eventColor, 16),
  vault: textStyle('#ffcc78', 15),
  storm: textStyle('#ffec52', 17),
  gate: textStyle('#ff9d2e', 15),
  loot: textStyle(lootColor, 14),
  full: textStyle('#b9c7cf', 14),
  boss: textStyle('#ff3b5c', 18),
  weapon: textStyle('#e0b0ff', 15),
  ally: textStyle('#64ffe4', 14),
  downed: textStyle('#ffc667', 14),
}
const objectiveStyles = {
  hack: textStyle(objectiveColor.hack, 16),
  defend: textStyle(objectiveColor.defend, 16),
  destroy: textStyle(objectiveColor.destroy, 16),
}
const objectiveCaptions = {
  hack: letters.hack + ' · ' + goals.hack.name + ' · ' + goals.hack.hint,
  defend: letters.defend + ' · ' + goals.defend.name + ' · ' + goals.defend.hint,
  destroy: letters.destroy + ' · ' + goals.destroy.name + ' · ' + goals.destroy.hint,
}
const storms = Array.from({ length: 16 }, (_, i) => 'FULMINE  ·  ' + (i / 10).toFixed(1) + ' s')
const guideStyles = new Map<string, TextStyle>()
const distances = new Map<string, string[]>()
/** "X 42m" without building the string again while the distance holds. */
function distance(glyph: string, metres: number) {
  let table = distances.get(glyph)
  if (!table) distances.set(glyph, (table = []))
  const m = Math.round(metres)
  return (table[m] ??= glyph + ' ' + m + 'm')
}
const gearCaptions = new Map<string, [string, string]>()
function gearCaption(kind: Gear, full: boolean) {
  let pair = gearCaptions.get(kind)
  if (!pair)
    gearCaptions.set(kind, (pair = [gearNames[kind] + ' · raccogli', gearNames[kind] + ' · slot pieno']))
  return pair[full ? 1 : 0]
}
const weaponCaptions: string[][] = []
function weaponCaption(gun: number, free: number) {
  const row = (weaponCaptions[gun] ??= [])
  return (row[free + 1] ??= arsenal[gun] + (free < 0 ? ' · in riserva' : ' · monta nello slot ' + (free + 1)))
}

export interface Obstacles {
  /** Radar and objective list are on screen. */
  radar: boolean
  /** A prompt or a tip sits above the weapon rack. */
  stacked: boolean
  online: boolean
}

export function markers(world: World, paint: Painter, nav: Navigation | undefined) {
  const ctx = paint.ctx
  const at = { angle: 0, x: 0, y: 0 }
  let blocked: Obstacles = { radar: false, stacked: false, online: false }

  function edge(x: number, y: number, w: number, h: number, inset: number) {
    const angle = Math.atan2(y - h / 2, x - w / 2)
    const dx = Math.cos(angle),
      dy = Math.sin(angle)
    let reach = Math.min((w / 2 - inset) / Math.abs(dx), (h / 2 - inset) / Math.abs(dy))
    // Clip the ray before it crosses the instrument panels. The radar and the
    // bottom equipment strip otherwise hide southbound and north-east guides.
    if (blocked.radar) {
      const compact = w <= 640 || h <= 510
      const bottom = compact ? (w <= 580 ? 80 : 68) : 114
      const gap = Math.min(38, Math.max(16, w * 0.021))
      if (dy > 0) {
        const stacked = !compact && Math.abs(dx) < 0.64 && blocked.stacked
        const limit = Math.min(h * 0.3, bottom + (stacked ? 56 : 0))
        reach = Math.min(reach, (h / 2 - limit) / dy)
      } else {
        const width = dx > 0 ? (compact ? 116 : 192) : compact ? 180 : 330
        const height = dx > 0 ? (compact ? 137 : 272) : compact ? 58 : blocked.online ? 104 : 80
        const reachX = Math.max(0, w / 2 - width - gap - inset)
        const reachY = Math.max(0, h / 2 - height - gap - inset)
        const entry = Math.max(
          reachX / Math.max(0.0001, Math.abs(dx)),
          reachY / Math.max(0.0001, Math.abs(dy)),
        )
        if (entry > 65) reach = Math.min(reach, entry)
      }
    }
    at.angle = angle
    at.x = w / 2 + dx * reach
    at.y = h / 2 + dy * reach
    return at
  }
  // Big offscreen arrow with the distance, for mission targets.
  function guide(x: number, y: number, w: number, h: number, color: string, glyph: string, metres: number) {
    if (!ctx) return
    const p = edge(x, y, w, h, 34)
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(p.angle)
    ctx.beginPath()
    ctx.moveTo(16, 0)
    ctx.lineTo(-2, -11)
    ctx.lineTo(-2, 11)
    ctx.closePath()
    ctx.lineWidth = 4
    ctx.strokeStyle = '#000'
    ctx.stroke()
    ctx.fillStyle = color
    ctx.fill()
    ctx.restore()
    paint.dirty(p.x - 20, p.y - 20, 40, 40)
    let style = guideStyles.get(color)
    if (!style) guideStyles.set(color, (style = textStyle(color, 15)))
    const bx = p.x - Math.cos(p.angle) * 24,
      by = p.y - Math.sin(p.angle) * 24
    paint.text(style, distance(glyph, metres), bx, by + 5)
  }
  const onScreen = (s: { x: number; y: number }, w: number, h: number) =>
    s.x > 8 && s.x < w - 8 && s.y > 8 && s.y < h - 8

  function threatened(view: View, p: Player) {
    for (const e of view.enemies) if (near(e, p) < 10) return true
    for (const b of view.bullets) if (b.kind === 'hostile' && near(b, p) < 12) return true
    const hazards = view.expedition?.hazards
    if (hazards) for (const h of hazards) if (near(h, p) < h.radius + 8) return true
    return false
  }
  // Point at the next corridor rather than cutting straight through a wall.
  // Leave the ground clear for attack tells whenever the pilot is under fire.
  function breadcrumbs(view: View, p: Player, path: Trail) {
    if (!ctx || path.metres < 6 || p.hp <= 0 || p.flash > 0 || threatened(view, p)) return
    let fx = p.x,
      fz = p.z
    let travelled = 0,
      next = 3
    ctx.lineJoin = 'round'
    for (const to of path.points) {
      const length = Math.hypot(to.x - fx, to.z - fz)
      const end = world.project(to.x, 0.12, to.z)
      const ex = end.x,
        ey = end.y
      while (travelled + length > next && next <= Math.min(11, path.metres - 1)) {
        const t = (next - travelled) / length
        const point = world.project(fx + (to.x - fx) * t, 0.12, fz + (to.z - fz) * t)
        ctx.save()
        ctx.translate(point.x, point.y)
        ctx.rotate(Math.atan2(ey - point.y, ex - point.x))
        ctx.globalAlpha = 1 - next / 20
        ctx.beginPath()
        ctx.moveTo(-3, -6)
        ctx.lineTo(3, 0)
        ctx.lineTo(-3, 6)
        ctx.lineWidth = 5
        ctx.strokeStyle = '#04121a'
        ctx.stroke()
        ctx.lineWidth = 2.5
        ctx.strokeStyle = path.target.color
        ctx.stroke()
        ctx.restore()
        paint.dirty(point.x - 10, point.y - 10, 20, 20)
        next += 4
      }
      travelled += length
      fx = to.x
      fz = to.z
      if (travelled > 11) break
    }
  }
  function mission(e: Expedition, view: View, p: Player, w: number, h: number, trail: Trail | undefined) {
    const site = e.incident
    if (nav?.pinned && trail) {
      breadcrumbs(view, p, trail)
      const t = trail.target
      const pos = world.project(t.x, 2.4, t.z)
      if (!onScreen(pos, w, h)) guide(pos.x, pos.y, w, h, t.color, t.letter, trail.metres)
    }
    if (site && e.stage !== 'boss' && (site.state === 'active' || site.state === 'waiting')) {
      const s = world.project(site.x, 3.8, site.z)
      if (onScreen(s, w, h)) {
        paint.text(styles.event, events[site.kind].name, s.x, s.y - 10)
        if (site.state === 'waiting' && site.link) paint.meter(s.x, s.y, 80, site.link, eventColor)
        if (site.state === 'active') paint.meter(s.x, s.y, 80, site.progress, eventColor)
      } else if (site.state === 'active' && nav?.pinned !== 'event')
        guide(s.x, s.y, w, h, eventColor, '?', near(site, p))
    }
    if (e.props)
      for (const prop of e.props) {
        if (prop.hp <= 0 || near(prop, p) > 10) continue
        const s = world.project(prop.x, prop.kind === 'vault' ? 2.8 : 1.55, prop.z)
        if (!onScreen(s, w, h)) continue
        if (prop.kind === 'vault') paint.text(styles.vault, 'Deposito segreto · spara', s.x, s.y - 8)
        if (prop.hp < prop.maxHp)
          paint.meter(s.x, s.y, 36, prop.hp / prop.maxHp, prop.kind === 'barrel' ? '#ff6028' : '#ffcc78')
      }
    for (const zone of e.hazards) {
      if (zone.kind !== 'storm') continue
      const s = world.project(zone.x, 0, zone.z - zone.radius)
      if (onScreen(s, w, h))
        paint.text(styles.storm, storms[Math.round(15 * (1 - zone.progress))] ?? storms[0]!, s.x, s.y - 14)
    }
    for (const o of e.objectives) {
      if (o.progress >= 1) continue
      const goal = goals[o.kind]
      // The ground shader already marks the exact radius. Inside it, the
      // contextual hint shows progress without covering the pilot.
      if (goal.radius && near(o, p) <= goal.radius) continue
      const s = world.project(o.x, 2.4, o.z)
      if (!onScreen(s, w, h)) {
        if (e.stage === 'explore' && !nav?.pinned)
          guide(s.x, s.y, w, h, objectiveColor[o.kind], letters[o.kind], near(o, p))
        continue
      }
      paint.text(objectiveStyles[o.kind], objectiveCaptions[o.kind], s.x, s.y - 12)
      paint.meter(s.x, s.y - 4, 72, o.progress, objectiveColor[o.kind])
    }
    for (const gate of e.gates) {
      if (gate.hp <= 0 || near(gate, p) > 30) continue
      const s = world.project(gate.x, 2.2, gate.z)
      if (!onScreen(s, w, h)) continue
      paint.text(styles.gate, 'Cancello · spara', s.x, s.y - 12)
      paint.meter(s.x, s.y - 4, 64, gate.hp / gate.maxHp, '#ff9d2e')
    }
    for (const drop of e.drops) {
      if (drop.kind === 'credits' || near(drop, p) > lootRange) continue
      const s = world.project(drop.x, 1.4, drop.z)
      if (!onScreen(s, w, h)) continue
      paint.text(p.gear ? styles.full : styles.loot, gearCaption(drop.kind, !!p.gear), s.x, s.y)
    }
    if (e.stage === 'hunt') {
      let boss = false
      for (const b of view.enemies) if (b.kind === 'boss') boss = true
      if (!boss) {
        const s = world.project(e.boss.x, 2.5, e.boss.z)
        if (onScreen(s, w, h)) paint.text(styles.boss, '☠ Boss', s.x, s.y)
        else if (!nav?.pinned) guide(s.x, s.y, w, h, '#ff3b5c', '☠', near(e.boss, p))
      }
    }
  }
  function arrow(x: number, y: number, w: number, h: number, color: string, pulse: number) {
    if (!ctx) return
    const p = edge(x, y, w, h, 19)
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(p.angle)
    if (pulse !== 1) ctx.scale(pulse, pulse)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(6, 0)
    ctx.lineTo(-4, -5)
    ctx.lineTo(-4, 5)
    ctx.fill()
    ctx.restore()
    const r = 7 * pulse + 2
    paint.dirty(p.x - r, p.y - r, 2 * r, 2 * r)
  }
  function lifeBar(x: number, y: number, width: number, value: number, color: string) {
    if (!ctx) return
    ctx.fillStyle = '#061116ce'
    ctx.fillRect(x - width / 2 - 1, y - 1, width + 2, 5)
    ctx.fillStyle = color
    ctx.fillRect(x - width / 2, y, width * value, 3)
    paint.dirty(x - width / 2 - 1, y - 1, width + 2, 5)
  }
  return {
    draw(view: View, p: Player, trail: Trail | undefined, obstacles: Obstacles) {
      blocked = obstacles
      const w = innerWidth,
        h = innerHeight
      paint.begin(w, h)
      if (!ctx) return
      if (view.expedition) mission(view.expedition, view, p, w, h, trail)
      const free = freeMount(p.loadout.guns!, p.weapon)
      if (p.weaponDrops)
        for (const d of p.weaponDrops) {
          if (near(p, d) > 10) continue
          const pos = world.project(d.x, 1.9, d.z)
          if (onScreen(pos, w, h)) paint.text(styles.weapon, weaponCaption(d.gun, free), pos.x, pos.y)
        }
      for (const body of view.enemies) {
        if (body.kind !== 'boss' && near(p, body) > 28) continue
        const s = world.project(body.x, body.radius * 1.6 + 0.5, body.z)
        if (s.x < 8 || s.x > w - 8 || s.y < 8 || s.y > h - 8) {
          const pulse = body.charge > 0 ? 1 + body.charge * (1.3 + 0.4 * Math.sin(view.tick * 0.4)) : 1
          arrow(s.x, s.y, w, h, '#ff5264', pulse)
        } else if (body.hp < body.maxHp && body.kind !== 'boss')
          lifeBar(s.x, s.y, 32, body.hp / body.maxHp, '#ff5264')
      }
      for (const ally of view.players) {
        if (ally.id === p.id) continue
        const s = world.project(ally.x, 2.55, ally.z)
        const down = ally.hp <= 0
        const color = down ? '#ffc667' : '#64ffe4'
        if (s.x < 8 || s.x > w - 8 || s.y < 8 || s.y > h - 8) {
          if (down) guide(s.x, s.y, w, h, color, 'SOS', near(p, ally))
          else arrow(s.x, s.y, w, h, color, 1)
          continue
        }
        lifeBar(s.x, s.y, 64, down ? ally.revive : ally.hp / ally.maxHp, color)
        paint.text(down ? styles.downed : styles.ally, down ? 'Rianima' : ally.name, s.x, s.y - 6)
      }
    },
  }
}
