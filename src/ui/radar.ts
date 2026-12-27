// Campaign mini-map: the mission grid drawn once, then objectives, gates, loot,
// the boss and every body on top, each frame. North of the arena (-Z) is up,
// matching the camera.
import { objectiveColor, type Trail } from './navigation.ts'
import { TILE, type Expedition, type Mission } from '../mission.ts'
import type { Enemy, Player } from '../game.ts'
import { el } from './elements.ts'

export const lootColor = '#64ffe4'
export const creditColor = '#ffd34d'
const box = { w: 176, h: 132 }

export function radar(parent: HTMLElement, expanded = false) {
  const canvas = el('canvas', 'radar-map')
  canvas.setAttribute('aria-hidden', 'true')
  parent.append(canvas)
  const ctx = canvas.getContext('2d')
  let walls: HTMLCanvasElement | undefined
  let current: Mission | undefined
  let small = false
  const compactScreen = matchMedia('(max-width: 640px), (max-height: 510px)')
  function trace(trail: Trail | undefined, p: Player) {
    if (!ctx || !trail) return
    ctx.save()
    ctx.strokeStyle = trail.target.color
    ctx.globalAlpha = 0.85
    ctx.lineWidth = expanded ? 3 : 1.75
    ctx.setLineDash(expanded ? [7, 4] : [3, 2])

    ctx.beginPath()
    ctx.moveTo(px(p.x), pz(p.z))
    for (const point of trail.points) ctx.lineTo(px(point.x), pz(point.z))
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
    const limit = expanded ? { w: 512, h: 458 } : small ? { w: 112, h: 84 } : box
    scale = Math.min(limit.w / cols, limit.h / rows)
    w = Math.ceil(cols * scale)
    h = Math.ceil(rows * scale)
    ratio = Math.min(2, devicePixelRatio || 1)
    stampRadius = 0
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
    if (!expanded) {
      canvas.style.width = w + 'px'
      canvas.style.height = h + 'px'
    }
    walls = document.createElement('canvas')
    walls.width = canvas.width
    walls.height = canvas.height
    const g = walls.getContext('2d')
    if (!g) return
    g.scale(ratio, ratio)
    g.fillStyle = '#0c1a22'
    g.fillRect(0, 0, w, h)
    if (expanded) {
      g.strokeStyle = '#23343e'
      g.lineWidth = 0.8
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) g.strokeRect(i * scale, j * scale, scale, scale)
    }
    g.fillStyle = '#5d7c8e'
    mission.grid.forEach((row, r) => {
      for (let c = 0; c < row.length; c++)
        if (row[c] === '#') g.fillRect(c * scale - 0.25, r * scale - 0.25, scale + 0.5, scale + 0.5)
    })
  }
  // World (x,z) to map pixels: tile centres sit at column*TILE, row*TILE.
  const px = (x: number) => (x / TILE + 0.5) * scale
  const pz = (z: number) => (z / TILE + 0.5) * scale
  // Disc and letter are rasterised once per (colour, letter) at device
  // resolution; each frame only blits them and strokes the pulse ring.
  const stamps = new Map<string, Map<string, HTMLCanvasElement>>()
  let stampRadius = 0
  function stamp(color: string, letter: string, r: number) {
    if (r !== stampRadius) {
      stampRadius = r
      stamps.clear()
    }
    let byLetter = stamps.get(color)
    if (!byLetter) stamps.set(color, (byLetter = new Map()))
    let image = byLetter.get(letter)
    if (image) return image
    image = document.createElement('canvas')
    const size = Math.ceil((r + 1) * 2 * ratio) + 2
    image.width = image.height = size
    const g = image.getContext('2d')!
    g.scale(ratio, ratio)
    const c = size / ratio / 2
    g.fillStyle = '#000'
    g.beginPath()
    g.arc(c, c, r + 1, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = color
    g.beginPath()
    g.arc(c, c, r, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#000'
    g.font = 'bold ' + Math.round(r * 1.5) + 'px "Barlow Condensed"'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(letter, c, c + 0.5)
    byLetter.set(letter, image)
    return image
  }
  if (typeof document !== 'undefined' && document.fonts)
    document.fonts.addEventListener('loadingdone', () => stamps.clear())
  function glyph(x: number, z: number, color: string, letter: string, done: boolean, pulse: number) {
    if (!ctx) return
    const r = expanded ? 10 : Math.max(5, scale * 0.9)
    ctx.globalAlpha = done ? 0.45 : 1
    if (!done) {
      ctx.strokeStyle = color
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(px(x), pz(z), r + 2 + pulse * 3, 0, Math.PI * 2)
      ctx.stroke()
    }
    const image = stamp(color, done ? '✓' : letter, r)
    const size = image.width / ratio
    ctx.drawImage(image, px(x) - size / 2, pz(z) - size / 2, size, size)
    ctx.globalAlpha = 1
  }
  return function draw(
    mission: Mission,
    e: Expedition,
    players: Player[],
    enemies: Enemy[],
    self: Player,
    tick: number,
    trail: Trail | undefined,
    discovered: boolean,
  ) {
    if (!ctx) return
    if (current !== mission || small !== compactScreen.matches) prepare(mission)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (walls) ctx.drawImage(walls, 0, 0, w, h)
    trace(trail, self)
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
    // A nearby vault leaks a weak signal. Completing the three beats
    // triangulates it for this pilot even across the map.
    let vault: (typeof e.props & object)[number] | undefined
    if (e.props) for (const prop of e.props) if (prop.kind === 'vault' && prop.hp > 0) vault = prop
    if (vault && discovered) {
      const beat = tick % 150
      const elapsed = beat < 14 ? beat : beat < 62 ? beat - 14 : beat - 62
      glyph(vault.x, vault.z, '#ffce75', 'V', false, Math.max(0, 1 - elapsed / 14))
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
    let boss: { x: number; z: number } | undefined = e.stage !== 'explore' ? e.boss : undefined
    for (const b of enemies) if (b.kind === 'boss') boss = b
    if (boss) glyph(boss.x, boss.z, '#ff3b5c', '☠', false, e.stage === 'explore' ? 0 : pulse)
    if (trail && expanded) {
      const { x, z, color } = trail.target
      ctx.strokeStyle = color
      ctx.lineWidth = 2.5
      ctx.strokeRect(px(x) - 17, pz(z) - 17, 34, 34)
    }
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
    if (expanded) ctx.scale(1.7, 1.7)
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
