// Campaign mini-map: the mission grid drawn once, then objectives, gates, loot,
// the boss and every body on top, each frame. North of the arena (-Z) is up,
// matching the camera.
import { distanceField, route, tile } from '../route.ts'
import { TILE, type Expedition, type Mission, type Point } from '../mission.ts'
import type { Enemy, Player } from '../game.ts'
import { el } from './elements.ts'

export const objectiveColor = { hack: '#5cf3ff', defend: '#f6ff3a', destroy: '#ff7a3d' } as const
export const lootColor = '#64ffe4'
export const creditColor = '#ffd34d'
const box = { w: 176, h: 132 }

export function radar(parent: HTMLElement) {
  const canvas = el('canvas', 'radar-map')
  canvas.setAttribute('aria-hidden', 'true')
  parent.append(canvas)
  const ctx = canvas.getContext('2d')
  let walls: HTMLCanvasElement | undefined
  let current: Mission | undefined
  let fields: number[][][] = []
  let small = false
  const compactScreen = matchMedia('(max-width: 640px), (max-height: 510px)')
  let lastCell = -1
  let trail: Point[] = []
  function trace(e: Expedition, p: Point) {
    if (!ctx || e.stage === 'boss') return
    const x = tile(p.x),
      z = tile(p.z)
    let goal = fields.length - 1,
      distance = Number.MAX_VALUE
    for (const [i, o] of e.objectives.entries()) {
      const d = fields[i]?.[z]?.[x]
      if (o.progress < 1 && d !== undefined && d >= 0 && d < distance) {
        goal = i
        distance = d
      }
    }
    const key = (goal * 32 + z) * 32 + x
    if (key !== lastCell) {
      lastCell = key
      trail = route(fields[goal]!, p, 1024)
    }
    if (!trail.length) return
    ctx.save()
    ctx.strokeStyle = '#c9fff5'
    ctx.globalAlpha = 0.85
    ctx.lineWidth = 1.5
    ctx.setLineDash([3, 2])

    ctx.beginPath()
    ctx.moveTo(px(p.x), pz(p.z))
    for (const point of trail) ctx.lineTo(px(point.x), pz(point.z))
    ctx.stroke()
    ctx.restore()
  }
  let scale = 1,
    w = 0,
    h = 0,
    ratio = 1
  function prepare(mission: Mission) {
    current = mission
    const rows = mission.grid.length
    const cols = Math.max(1, ...mission.grid.map((row) => row.length))
    small = compactScreen.matches
    const limit = small ? { w: 112, h: 84 } : box
    scale = Math.min(limit.w / cols, limit.h / rows)
    w = Math.ceil(cols * scale)
    h = Math.ceil(rows * scale)
    ratio = Math.min(2, devicePixelRatio || 1)
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
    canvas.style.width = w + 'px'
    canvas.style.height = h + 'px'
    walls = document.createElement('canvas')
    walls.width = canvas.width
    walls.height = canvas.height
    const g = walls.getContext('2d')
    if (!g) return
    g.scale(ratio, ratio)
    g.fillStyle = '#0c1a22'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#5d7c8e'
    mission.grid.forEach((row, r) => {
      for (let c = 0; c < row.length; c++)
        if (row[c] === '#') g.fillRect(c * scale - 0.25, r * scale - 0.25, scale + 0.5, scale + 0.5)
    })
  }
  // World (x,z) to map pixels: tile centres sit at column*TILE, row*TILE.
  const px = (x: number) => (x / TILE + 0.5) * scale
  const pz = (z: number) => (z / TILE + 0.5) * scale
  function glyph(x: number, z: number, color: string, letter: string, done: boolean, pulse: number) {
    if (!ctx) return
    const r = Math.max(5, scale * 0.9)
    ctx.globalAlpha = done ? 0.45 : 1
    if (!done) {
      ctx.strokeStyle = color
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(px(x), pz(z), r + 2 + pulse * 3, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.fillStyle = '#000'
    ctx.beginPath()
    ctx.arc(px(x), pz(z), r + 1, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(px(x), pz(z), r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#000'
    ctx.font = 'bold ' + Math.round(r * 1.5) + 'px "Barlow Condensed"'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(done ? '✓' : letter, px(x), pz(z) + 0.5)
    ctx.globalAlpha = 1
  }
  return function draw(
    mission: Mission,
    e: Expedition,
    players: Player[],
    enemies: Enemy[],
    self: Player,
    tick: number,
  ) {
    if (!ctx) return
    if (current !== mission) {
      fields = [...e.objectives, e.boss].map((o) => distanceField(mission.grid, o))
      lastCell = -1
    }
    if (current !== mission || small !== compactScreen.matches) prepare(mission)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (walls) ctx.drawImage(walls, 0, 0, w, h)
    trace(e, self)
    const pulse = (Math.sin(tick / 9) + 1) / 2
    for (const gate of e.gates) {
      if (gate.hp <= 0) continue
      const long = scale
      ctx.fillStyle = '#ff9d2e'
      if (gate.alongX) ctx.fillRect(px(gate.x) - long / 2, pz(gate.z) - 1.5, long, 3)
      else ctx.fillRect(px(gate.x) - 1.5, pz(gate.z) - long / 2, 3, long)
    }
    for (const drop of e.drops) {
      ctx.fillStyle = drop.kind === 'credits' ? creditColor : lootColor
      const s = drop.kind === 'credits' ? 2 : 3
      ctx.beginPath()
      ctx.moveTo(px(drop.x), pz(drop.z) - s)
      ctx.lineTo(px(drop.x) + s, pz(drop.z))
      ctx.lineTo(px(drop.x), pz(drop.z) + s)
      ctx.lineTo(px(drop.x) - s, pz(drop.z))
      ctx.fill()
    }
    for (const drop of self.weaponDrops ?? []) {
      ctx.fillStyle = '#edafff'
      ctx.fillRect(px(drop.x) - 3, pz(drop.z) - 1, 6, 2)
      ctx.fillRect(px(drop.x) - 1, pz(drop.z) - 3, 2, 6)
    }
    const site = e.incident
    if (site && e.stage !== 'boss' && (site.state === 'active' || site.state === 'waiting'))
      glyph(site.x, site.z, '#ba9bff', '?', false, site.state === 'active' ? pulse : 0)
    for (const t of e.turrets) {
      ctx.fillStyle = lootColor
      ctx.fillRect(px(t.x) - 2, pz(t.z) - 2, 4, 4)
    }
    for (const enemy of enemies) {
      if (enemy.kind === 'boss') continue
      if (mission.element === 'dark' && (enemy.x - self.x) ** 2 + (enemy.z - self.z) ** 2 > 900) continue
      ctx.fillStyle = '#ff5264'
      ctx.fillRect(px(enemy.x) - 1.25, pz(enemy.z) - 1.25, 2.5, 2.5)
    }
    for (const o of e.objectives)
      glyph(
        o.x,
        o.z,
        objectiveColor[o.kind],
        o.kind === 'hack' ? 'H' : o.kind === 'defend' ? 'D' : 'X',
        o.progress >= 1,
        pulse,
      )
    const boss = enemies.find((b) => b.kind === 'boss') ?? (e.stage !== 'explore' ? e.boss : undefined)
    if (boss) glyph(boss.x, boss.z, '#ff3b5c', '☠', false, e.stage === 'explore' ? 0 : pulse)
    for (const p of players) {
      if (p.id === self.id) continue
      ctx.fillStyle = p.hp > 0 ? '#64ffe4' : '#ffc667'
      ctx.beginPath()
      ctx.arc(px(p.x), pz(p.z), 2.5, 0, Math.PI * 2)
      ctx.fill()
    }
    // Self: white arrow along the aim, black outline for contrast.
    ctx.save()
    ctx.translate(px(self.x), pz(self.z))
    ctx.rotate(-self.yaw)
    ctx.beginPath()
    ctx.moveTo(0, 6)
    ctx.lineTo(4, -4)
    ctx.lineTo(0, -2)
    ctx.lineTo(-4, -4)
    ctx.closePath()
    ctx.lineWidth = 2.5
    ctx.strokeStyle = '#000'
    ctx.stroke()
    ctx.fillStyle = '#fff'
    ctx.fill()
    ctx.restore()
  }
}
