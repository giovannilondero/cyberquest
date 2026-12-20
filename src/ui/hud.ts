import { guardian as specialGuardian, guardianNames } from '../sim/guardians.ts'
import { evolved, evolutions } from '../sim/evolution.ts'
import { weaponIcon } from './weapon.ts'
import { bindings, coach, convertibleShots, type Device } from './coaching.ts'
import { el, button, icon } from './elements.ts'
import { arsenal, sectors } from './labels.ts'
import { freeMount, gunAt, type Biome, type Player, type View } from '../game.ts'
import type { World } from '../render/world.ts'
import type { Input } from '../input.ts'
import type { Expedition, Gear, Mission, Objective } from '../mission.ts'
import { elements, getMission } from '../campaign.ts'
import { lootColor, radar } from './radar.ts'
import { type Navigation, type Trail, events, goals, objectiveColor } from './navigation.ts'

const eventColor = '#ba9bff'
const gearNames: Record<Gear, string> = {
  medkit: 'Kit medico',
  welder: 'Saldatrice',
  turret: 'Torretta',
  extinguisher: 'Estintore',
}
const stages = {
  explore: 'Completa gli obiettivi',
  hunt: 'Caccia · raggiungi il boss',
  boss: 'Abbatti il boss',
} as const
/** Distance at which loot gets an on-screen label. */
const lootRange = 7
const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

function text(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value
}
function bar(parent: HTMLElement) {
  const track = el('div', 'bar')
  const amount = el('div')
  track.append(amount)
  parent.append(track)
  return (value: number) => {
    amount.style.transform = 'scaleX(' + Math.min(1, Math.max(0, value)) + ')'
  }
}
export function timeLabel(ticks: number) {
  const seconds = Math.floor(ticks / 60)
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
}
export function hud(
  root: HTMLElement,
  world: World,
  controls: Input,
  map: Biome,
  pause: () => void,
  online: boolean,
  inventory: () => void,
  novice: boolean,
  nav: Navigation | undefined,
  openMap: () => void,
) {
  const top = el('div', 'status')
  const level = el('strong'),
    wave = el('span', 'meta')
  top.append(level, wave)
  const squad = el('span', 'meta squad')
  if (online) top.append(squad)
  const zone = el('div', 'zone')
  const timer = el('span', 'meta')
  const menu = button('', pause, 'tool', 'pause')
  menu.ariaLabel = 'Menu di gioco'
  const bag = button('', inventory, 'tool bag', 'box')
  const count = el('b')
  bag.append(el('kbd', '', 'I'), count)
  bag.title = 'Inventario [I]'
  zone.append(timer, bag, menu)
  const life = el('div', 'health')
  const health = el('strong'),
    kills = el('span', 'meta')
  const label = el('div', 'actions')
  label.append(icon('shield'), health, kills)
  life.append(label)
  const hp = bar(life)
  const guns = el('div', 'guns')
  const slots = [0, 1, 2, 3].map((i) => {
    const slot = button('', () => controls.weapon(i), 'slot')
    const name = el('span')
    let lastCooldown = -1,
      selected: boolean | undefined,
      gun: number | undefined,
      upgraded = false
    slot.append(el('kbd', '', String(i + 1)), name)
    const charge = el('i', 'reload')
    slot.append(charge)
    guns.append(slot)
    return (id: number, active: boolean, evo: boolean, cooldown: number) => {
      if (lastCooldown !== cooldown) {
        charge.style.transform = 'scaleX(' + (1 - cooldown) + ')'
        lastCooldown = cooldown
      }
      if (selected !== active) {
        slot.setAttribute('aria-pressed', String(active))
        slot.classList.toggle('active', active)
        selected = active
      }
      if (id === gun && upgraded === evo) return
      upgraded = evo
      gun = id
      const empty = id < 0
      slot.classList.toggle('evolved', evo)
      slot.classList.toggle('empty', empty)
      slot.title = empty
        ? 'Seleziona lo slot per la prossima arma raccolta'
        : (evo ? evolutions[id]!.effect + ' ' : '') + 'Seleziona lo slot per l’inventario'
      const label = empty ? 'Vuoto' : evo ? evolutions[id]!.name : (arsenal[id] ?? 'Arma ' + (id + 1))
      slot.querySelector('svg')?.remove()
      if (!empty) name.before(weaponIcon(id))
      text(name, label)
      slot.ariaLabel = i + 1 + ' ' + (empty ? 'Slot vuoto' : label)
    }
  })
  const skills = el('div', 'skills')
  // Single-use gadget: kept outside `.ability` so Breccia stays the last ability.
  const gadget = button('', controls.gear, 'gadget', 'tool')
  const gadgetName = el('span')
  gadget.append(el('kbd', '', 'F'), gadgetName)
  gadget.hidden = true
  skills.append(gadget)
  function ability(name: string, key: string, action: () => void) {
    const btn = button('', action, 'ability')
    btn.append(el('kbd', '', key), el('span', '', name))
    const fill = bar(btn)
    skills.append(btn)
    return {
      btn,
      update(progress: number) {
        fill(progress)
        btn.classList.toggle('ready', progress >= 1)
      },
    }
  }
  const dash = ability('Scatto', 'Spazio', controls.dash)
  const dashButton = dash.btn
  const beats = el('span', 'echo-meter')
  beats.setAttribute('aria-hidden', 'true')
  beats.append(el('i'), el('i'), el('i'))
  dashButton.append(beats)
  dashButton.title =
    'Scatta contro un proiettile per respingerlo. Ogni tre scatti perfetti ottieni una Breccia gratuita.'
  const echo = el('div', 'echo-feedback')
  echo.setAttribute('role', 'status')
  echo.hidden = true
  let counters = 0,
    echoEnd = 0,
    shownBeats = -1
  function rhythm(p: Player, tick: number) {
    // Read the cumulative count so missed render frames never swallow a counter.
    const total = p.echoes ?? 0
    const complete = total % 3 === 0
    if (total !== counters) {
      counters = total
      echoEnd = tick + 63
      text(echo, complete ? 'Tre colpi  ·  Breccia gratuita' : 'Scatto perfetto  ·  ' + (total % 3) + '/3')
      echo.classList.toggle('complete', complete)
    }
    echo.hidden = tick >= echoEnd || p.hp <= 0
    const charge = complete && !echo.hidden ? 3 : total % 3
    if (charge === shownBeats) return
    shownBeats = charge
    dashButton.setAttribute('aria-description', 'Tre colpi · ' + charge + ' su 3. ' + dashButton.title)
    for (let i = 0; i < 3; i++) beats.children[i]!.classList.toggle('lit', i < charge)
  }
  const breach = ability('Breccia', 'E', controls.hack)
  const targets = el('span', 'pulse-count')
  targets.hidden = true
  targets.setAttribute('aria-hidden', 'true')
  breach.btn.append(targets)
  breach.btn.title = 'Il numero indica quanti proiettili puoi convertire con la Breccia.'
  const boss = el('div', 'boss')
  const bossName = el('span', 'meta', sectors[map].boss)
  const bossStatus = el('span', 'meta')
  const bossHead = el('div', 'boss-head')
  bossHead.append(bossName, bossStatus)
  boss.append(bossHead)
  const enemyHP = bar(boss)
  const tips = el('div', 'tips meta')
  // Campaign widgets, hidden in the classic mode.
  const brief = el('div', 'brief')
  const element = el('span', 'element')
  const stage = el('span', 'meta')
  brief.append(element, stage)
  brief.hidden = true
  top.append(brief)
  const xp = el('div', 'xp')
  const credits = el('span', 'credits')
  const xpFill = bar(xp)
  xp.prepend(credits)
  xp.hidden = true
  life.append(xp)
  const chart = el('div', 'radar')
  const mapButton = button('', openMap, 'radar-toggle')
  const draw = radar(mapButton)
  const key = el('span', 'map-key')
  key.append(icon('expand'), el('kbd', '', 'M'))
  mapButton.append(key)
  mapButton.ariaLabel = 'Apri mappa tattica'
  const pin = el('span', 'route-pin')
  const bonus = el('span', 'event-bonus')
  let trail: Trail | undefined
  chart.append(mapButton, pin)
  const list = el('ol', 'objectives')
  chart.append(list, bonus)
  chart.hidden = true
  const prompt = el('div', 'prompt')
  prompt.hidden = true
  const alert = el('div', 'alert')
  const dots = el('canvas', 'markers')
  const ctx = dots.getContext('2d')
  root.append(dots, alert, top, zone, chart, life, guns, skills, tips, prompt, boss, echo)
  const lesson = coach()
  let previousDevice: Device | undefined
  let keys = bindings[controls.activity.device]
  function updateDevice(device: Device) {
    if (device === previousDevice) return
    previousDevice = device
    keys = bindings[device]
    for (const [btn, label] of [
      [bag, keys.bag],
      [gadget, keys.gear],
      [dash.btn, keys.dash],
      [breach.btn, keys.hack],
    ] as const) {
      const shortcut = btn.querySelector('kbd')!
      shortcut.hidden = device === 'touch'
      text(shortcut, label)
    }
    bag.title = 'Inventario · ' + keys.bag
    const mapKey = key.querySelector('kbd')!
    mapKey.hidden = device === 'touch'
    text(mapKey, device === 'gamepad' ? '↑' : 'M')
    mapButton.title = 'Mappa tattica' + (device === 'touch' ? '' : ' · ' + mapKey.textContent)
  }
  function edge(x: number, y: number, w: number, h: number, inset: number) {
    const angle = Math.atan2(y - h / 2, x - w / 2)
    const dx = Math.cos(angle),
      dy = Math.sin(angle)
    let distance = Math.min((w / 2 - inset) / Math.abs(dx), (h / 2 - inset) / Math.abs(dy))
    // Clip the ray before it crosses the instrument panels. The radar and the
    // bottom equipment strip otherwise hide southbound and north-east guides.
    if (!chart.hidden) {
      const compact = w <= 640 || h <= 510
      const bottom = compact ? (w <= 580 ? 80 : 68) : 114
      const gap = Math.min(38, Math.max(16, w * 0.021))
      const avoid = (width: number, height: number) => {
        const reachX = Math.max(0, w / 2 - width - gap - inset)
        const reachY = Math.max(0, h / 2 - height - gap - inset)
        const entry = Math.max(
          reachX / Math.max(0.0001, Math.abs(dx)),
          reachY / Math.max(0.0001, Math.abs(dy)),
        )
        if (entry > 65) distance = Math.min(distance, entry)
      }
      if (dy > 0) {
        const stacked = !compact && Math.abs(dx) < 0.64 && (!prompt.hidden || !tips.hidden)
        const limit = Math.min(h * 0.3, bottom + (stacked ? 56 : 0))
        distance = Math.min(distance, (h / 2 - limit) / dy)
      } else if (dx > 0) avoid(compact ? 116 : 192, compact ? 137 : 272)
      else avoid(compact ? 180 : 330, compact ? 58 : online ? 104 : 80)
    }
    return { angle, x: w / 2 + dx * distance, y: h / 2 + dy * distance }
  }
  function caption(value: string, x: number, y: number, color: string, size = 15) {
    if (!ctx) return
    ctx.font = 'bold ' + size + 'px "Barlow Condensed"'
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 4
    ctx.strokeStyle = '#000'
    ctx.strokeText(value, x, y)
    ctx.fillStyle = color
    ctx.fillText(value, x, y)
  }
  function meter(x: number, y: number, width: number, value: number, color: string) {
    if (!ctx) return
    ctx.fillStyle = '#000000d0'
    ctx.fillRect(x - width / 2 - 2, y - 2, width + 4, 8)
    ctx.fillStyle = color
    ctx.fillRect(x - width / 2, y, width * Math.min(1, Math.max(0, value)), 4)
  }
  // Big offscreen arrow with the distance, for mission targets.
  function guide(x: number, y: number, w: number, h: number, color: string, glyph: string, metres: number) {
    if (!ctx) return
    const at = edge(x, y, w, h, 34)
    ctx.save()
    ctx.translate(at.x, at.y)
    ctx.rotate(at.angle)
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
    const bx = at.x - Math.cos(at.angle) * 24,
      by = at.y - Math.sin(at.angle) * 24
    caption(glyph + ' ' + Math.round(metres) + 'm', bx, by + 5, color, 15)
  }
  function onScreen(s: { x: number; y: number }, w: number, h: number) {
    return s.x > 8 && s.x < w - 8 && s.y > 8 && s.y < h - 8
  }
  // Point at the next corridor rather than cutting straight through a wall.
  // Leave the ground clear for attack tells whenever the pilot is under fire.
  function breadcrumbs(view: View, p: Player, path: Trail) {
    if (
      !ctx ||
      path.metres < 6 ||
      p.hp <= 0 ||
      p.flash > 0 ||
      view.enemies.some((e) => near(e, p) < 10) ||
      view.bullets.some((b) => b.kind === 'hostile' && near(b, p) < 12) ||
      view.expedition?.hazards.some((h) => near(h, p) < h.radius + 8)
    )
      return
    let from: { x: number; z: number } = p
    let travelled = 0,
      next = 3
    ctx.save()
    ctx.lineJoin = 'round'
    for (const to of path.points) {
      const length = near(from, to)
      const end = world.project(to.x, 0.12, to.z)
      while (travelled + length > next && next <= Math.min(11, path.metres - 1)) {
        const t = (next - travelled) / length
        const point = world.project(from.x + (to.x - from.x) * t, 0.12, from.z + (to.z - from.z) * t)
        ctx.save()
        ctx.translate(point.x, point.y)
        ctx.rotate(Math.atan2(end.y - point.y, end.x - point.x))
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
        next += 4
      }
      travelled += length
      from = to
      if (travelled > 11) break
    }
    ctx.restore()
  }
  function missionMarks(e: Expedition, view: View, p: Player, w: number, h: number) {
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
        caption(events[site.kind].name, s.x, s.y - 10, eventColor, 16)
        if (site.state === 'waiting' && site.link) meter(s.x, s.y, 80, site.link, eventColor)
        if (site.state === 'active') meter(s.x, s.y, 80, site.progress, eventColor)
      } else if (site.state === 'active' && nav?.pinned !== 'event')
        guide(s.x, s.y, w, h, eventColor, '?', near(site, p))
    }
    for (const prop of e.props ?? []) {
      if (prop.hp <= 0 || near(prop, p) > 10) continue
      const s = world.project(prop.x, prop.kind === 'vault' ? 2.8 : 1.55, prop.z)
      if (!onScreen(s, w, h)) continue
      if (prop.kind === 'vault') caption('Deposito segreto · spara', s.x, s.y - 8, '#ffcc78')
      if (prop.hp < prop.maxHp)
        meter(s.x, s.y, 36, prop.hp / prop.maxHp, prop.kind === 'barrel' ? '#ff6028' : '#ffcc78')
    }
    for (const zone of e.hazards) {
      if (zone.kind !== 'storm') continue
      const s = world.project(zone.x, 0, zone.z - zone.radius)
      if (onScreen(s, w, h))
        caption('FULMINE  ·  ' + (1.5 * (1 - zone.progress)).toFixed(1) + ' s', s.x, s.y - 14, '#ffec52', 17)
    }
    for (const o of e.objectives) {
      if (o.progress >= 1) continue
      const goal = goals[o.kind]
      const color = objectiveColor[o.kind]
      // The ground shader already marks the exact radius. Inside it, the
      // contextual hint shows progress without covering the pilot.
      if (goal.radius && near(o, p) <= goal.radius) continue
      const s = world.project(o.x, 2.4, o.z)
      const letter = o.kind === 'hack' ? 'H' : o.kind === 'defend' ? 'D' : 'X'
      if (!onScreen(s, w, h)) {
        if (e.stage === 'explore' && !nav?.pinned) guide(s.x, s.y, w, h, color, letter, near(o, p))
        continue
      }
      caption(letter + ' · ' + goal.name + ' · ' + goal.hint, s.x, s.y - 12, color, 16)
      meter(s.x, s.y - 4, 72, o.progress, color)
    }
    for (const gate of e.gates) {
      if (gate.hp <= 0 || near(gate, p) > 30) continue
      const s = world.project(gate.x, 2.2, gate.z)
      if (!onScreen(s, w, h)) continue
      caption('Cancello · spara', s.x, s.y - 12, '#ff9d2e')
      meter(s.x, s.y - 4, 64, gate.hp / gate.maxHp, '#ff9d2e')
    }
    for (const drop of e.drops) {
      if (drop.kind === 'credits' || near(drop, p) > lootRange) continue
      const s = world.project(drop.x, 1.4, drop.z)
      if (!onScreen(s, w, h)) continue
      caption(
        gearNames[drop.kind] + (p.gear ? ' · slot pieno' : ' · raccogli'),
        s.x,
        s.y,
        p.gear ? '#b9c7cf' : lootColor,
        14,
      )
    }
    if (e.stage === 'hunt' && !view.enemies.some((b) => b.kind === 'boss')) {
      const s = world.project(e.boss.x, 2.5, e.boss.z)
      if (onScreen(s, w, h)) caption('☠ Boss', s.x, s.y, '#ff3b5c', 18)
      else if (!nav?.pinned) guide(s.x, s.y, w, h, '#ff3b5c', '☠', near(e.boss, p))
    }
  }
  function mark(view: View, p: Player) {
    if (!ctx) return
    const w = innerWidth,
      h = innerHeight
    if (dots.width !== w || dots.height !== h) {
      dots.width = w
      dots.height = h
    }
    ctx.clearRect(0, 0, w, h)
    if (view.expedition) missionMarks(view.expedition, view, p, w, h)
    const free = freeMount(p.loadout.guns!, p.weapon)
    for (const d of p.weaponDrops ?? []) {
      if (near(p, d) > 10) continue
      const pos = world.project(d.x, 1.9, d.z)
      const where = free < 0 ? ' · in riserva' : ' · monta nello slot ' + (free + 1)
      if (onScreen(pos, w, h)) caption(arsenal[d.gun] + where, pos.x, pos.y, '#e0b0ff', 15)
    }
    ctx.font = 'bold 14px "Barlow Condensed"'
    ctx.textAlign = 'center'
    for (const body of [...view.enemies, ...view.players]) {
      const ally = 'loadout' in body
      if (ally && body.id === p.id) continue
      if (!ally && body.kind !== 'boss' && near(p, body) > 28) continue
      const { x, y } = world.project(body.x, ally ? 2.55 : body.radius * 1.6 + 0.5, body.z)
      const color = ally ? (body.hp > 0 ? '#64ffe4' : '#ffc667') : '#ff5264'
      if (x < 8 || x > w - 8 || y < 8 || y > h - 8) {
        if (ally && body.hp <= 0) {
          guide(x, y, w, h, color, 'SOS', near(p, body))
          continue
        }
        const at = edge(x, y, w, h, 19)
        ctx.save()
        ctx.translate(at.x, at.y)
        ctx.rotate(at.angle)
        if (!ally && body.charge > 0) {
          const pulse = 1 + body.charge * (1.3 + 0.4 * Math.sin(view.tick * 0.4))
          ctx.scale(pulse, pulse)
        }
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.moveTo(6, 0)
        ctx.lineTo(-4, -5)
        ctx.lineTo(-4, 5)
        ctx.fill()
        ctx.restore()
      } else if (ally || (body.hp < body.maxHp && body.kind !== 'boss')) {
        const width = ally ? 64 : 32
        ctx.fillStyle = '#061116ce'
        ctx.fillRect(x - width / 2 - 1, y - 1, width + 2, 5)
        ctx.fillStyle = color
        ctx.fillRect(x - width / 2, y, width * (ally && body.hp <= 0 ? body.revive : body.hp / body.maxHp), 3)
        if (ally) {
          ctx.lineWidth = 3
          ctx.strokeStyle = '#000'
          const name = body.hp <= 0 ? 'Rianima' : body.name
          ctx.strokeText(name, x, y - 6)
          ctx.fillText(name, x, y - 6)
        }
      }
    }
  }
  let mission: Mission | undefined
  const rows: HTMLLIElement[] = []
  function objectives(entries: Objective[]) {
    while (rows.length < entries.length) {
      const row = el('li')
      rows.push(row)
      list.append(row)
    }
    rows.forEach((row, i) => {
      const o = entries[i]
      row.hidden = !o
      if (!o) return
      const done = o.progress >= 1
      row.classList.toggle('done', done)
      row.style.setProperty('--goal', objectiveColor[o.kind])
      text(row, goals[o.kind].name + '  ' + (done ? '✓' : Math.floor(o.progress * 100) + '%'))
    })
  }
  // Short contextual hint for whatever the pilot stands next to.
  function context(e: Expedition, p: Player) {
    if (p.hp <= 0) return ''
    const zone = e.hazards.find((h) => near(h, p) < h.radius)
    if (zone)
      return zone.kind === 'storm' ? 'Fulmine in arrivo  ·  esci dal cerchio' : 'Incendio  ·  lascia la zona'
    if (p.poison)
      return (
        'Veleno  ·  ' + p.poison + ' s' + (p.gear === 'medkit' ? '  ·  ' + keys.gear + ' per curarti' : '')
      )
    for (const o of e.objectives) {
      if (o.progress >= 1) continue
      const goal = goals[o.kind]
      if (goal.radius && near(o, p) < goal.radius) {
        const seconds = Math.ceil((1 - o.progress) * (o.kind === 'hack' ? 3 : 10) * 10) / 10
        return (
          (o.kind === 'hack' ? 'Accesso automatico' : 'Difesa') +
          '  ·  Resta nel cerchio  ' +
          seconds.toFixed(1).replace('.', ',') +
          ' s'
        )
      }
    }
    const site = e.incident
    if (site && e.stage !== 'boss') {
      const inside = near(site, p) <= 4
      if (site.state === 'waiting' && near(site, p) < 10)
        return (
          (inside
            ? site.link
              ? 'Collegamento ' + Math.floor(site.link * 100) + '%'
              : 'Fermati 1 s'
            : 'Evento facoltativo') +
          ' · ' +
          events[site.kind].short
        )
      if (site.state === 'active') {
        if (e.stage === 'hunt' && near(e.boss, p) < 13 && online)
          return 'Evento in corso · Riunitevi qui per abbandonarlo'
        const task =
          site.kind === 'convoy'
            ? Math.round(site.progress * 5) + '/5 KO entro 16 m'
            : (inside
                ? site.kind === 'storm'
                  ? 'Schiva i fulmini'
                  : 'Mantieni la posizione'
                : 'Torna nel cerchio') +
              ' · ' +
              Math.floor(site.progress * 100) +
              '%'
        return task + ' · ' + site.seconds + ' s'
      }
    }
    for (const o of e.objectives) {
      if (o.progress >= 1) continue
      if (o.kind === 'destroy' && near(o, p) <= 16) return 'Bersaglio  ·  spara per distruggerlo'
    }
    if (e.gates.some((g) => g.hp > 0 && near(g, p) <= 12)) return 'Cancello sbarrato  ·  spara per aprirlo'
    const loot = e.drops.find((d) => d.kind !== 'credits' && near(d, p) <= 6)
    if (loot && p.gear) return gearNames[p.gear] + '  ·  ' + keys.gear + ' per usare o scambiare sul posto'
    if (e.stage === 'hunt') return 'Obiettivi completati  ·  raggiungi il boss'
    return ''
  }
  return (view: View, p: Player) => {
    const { device, moved, fired } = controls.activity
    updateDevice(device)
    const e = view.expedition
    if (e && mission?.id !== e.mission) {
      mission = getMission(e.mission)
      const kind = specialGuardian(mission.id)
      if (kind) text(bossName, guardianNames[kind])
    }
    const active = e ? mission : undefined
    const campaign = !!active
    brief.hidden = xp.hidden = chart.hidden = gadget.hidden = !campaign
    if (e && active) {
      const mission = active
      const info = elements[mission.element]
      text(level, 'M' + String(mission.id).padStart(2, '0') + ' · ' + mission.name)
      text(element, info.name)
      element.style.setProperty('--element', info.color)
      element.title = info.effect
      const done = e.objectives.filter((o) => o.progress >= 1).length
      text(
        stage,
        e.stage === 'explore' ? stages.explore + ' · ' + done + '/' + e.objectives.length : stages[e.stage],
      )
      text(
        credits,
        'Lv ' +
          e.level +
          '  ·  ' +
          (e.level >= 10
            ? 'MAX'
            : e.xp >= e.nextXp
              ? 'Potenziamento pronto'
              : 'XP ' + e.xp + '/' + e.nextXp) +
          '  ·  ' +
          (p.credits ?? 0) +
          ' cr',
      )
      xp.classList.toggle('earned', e.level < 10 && e.xp >= e.nextXp)
      xpFill(e.nextXp > 0 ? e.xp / e.nextXp : 0)
      text(gadgetName, p.gear ? gearNames[p.gear] : 'Nessun gadget')
      gadget.classList.toggle('ready', !!p.gear)
      gadget.disabled = !p.gear
      gadget.ariaLabel = keys.gear + ' ' + (p.gear ? gearNames[p.gear] : 'Nessun gadget')
      objectives(e.objectives)
      trail = nav?.current(e, p)
      mapButton.disabled = key.hidden = e.stage === 'boss' || p.hp <= 0
      pin.hidden = !nav?.pinned || !trail
      if (!pin.hidden && trail) {
        pin.style.color = trail.target.color
        text(pin, '▸ ' + trail.target.letter + ' · ' + trail.metres + ' m')
      }
      const site = e.incident
      bonus.hidden = !site || (site.state !== 'won' && site.state !== 'active')
      if (site && !bonus.hidden) {
        bonus.classList.toggle('earned', site.state === 'won')
        text(
          bonus,
          site.state === 'won'
            ? '✓ ' + events[site.kind].short
            : '? ' + Math.floor(site.progress * 100) + '% · ' + site.seconds + ' s',
        )
      }
      draw(mission, e, view.players, view.enemies, p, view.tick, trail, !!nav?.hasVault)
      const hint = context(e, p)
      prompt.hidden = !hint
      text(prompt, hint)
    } else {
      text(level, sectors[map].name)
      prompt.hidden = true
    }
    if (online) text(squad, 'Squadra · ' + view.players.length + '/4')
    wave.hidden = campaign
    text(
      wave,
      view.tick === 0
        ? 'Sincronizzazione…'
        : 'Ondata 0' +
            view.wave +
            ' / 04   ·   ' +
            view.remaining +
            (view.remaining === 1 ? ' ostile' : ' ostili'),
    )
    text(timer, timeLabel(view.tick))
    text(health, Math.ceil(p.hp) + ' / ' + p.maxHp)
    text(kills, campaign ? p.kills + ' KO' : 'Lv ' + (p.upgrades.length + 1) + ' · ' + p.kills + ' KO')
    hp(p.hp / p.maxHp)
    rhythm(p, view.tick)
    dash.update(p.dash)
    breach.update(p.breach)
    const shots = convertibleShots(view, p)
    targets.hidden = shots === 0
    if (shots) text(targets, String(shots))
    const n = p.reserve?.length ?? 0
    bag.disabled = p.hp <= 0
    if (count.textContent !== String(n)) {
      count.hidden = n === 0
      text(count, String(n))
      bag.ariaLabel = 'Inventario · ' + n + ' in riserva'
    }
    slots.forEach((update, i) => {
      const gun = gunAt(p.loadout, i)
      update(gun, p.weapon === i, evolved(gun, p.upgrades), p.recharge?.[i] ?? 0)
    })
    alert.style.opacity = String(Math.max(p.flash * 0.9, p.hp < p.maxHp * 0.25 ? 0.23 : 0))
    const guardian = view.enemies.find((e) => e.kind === 'boss')
    boss.hidden = !guardian
    if (guardian?.guardian) {
      const { phase, shieldSeconds } = guardian.guardian
      enemyHP(guardian.hp / guardian.maxHp)
      boss.classList.toggle('shielded', shieldSeconds > 0)
      boss.classList.toggle('charging', shieldSeconds === 0 && guardian.charge > 0)
      const state =
        shieldSeconds > 0
          ? 'Scudo ' + (Math.ceil(shieldSeconds * 10) / 10).toFixed(1).replace('.', ',') + ' s'
          : guardian.charge > 0
            ? 'In carica'
            : 'Fase ' + phase + ' / 3'
      text(bossStatus, state)
    }
    const tip =
      p.hp <= 0
        ? 'In attesa di rianimazione  ' + Math.round(p.revive * 100) + '%'
        : novice
          ? lesson(view, p, device, moved, fired, !prompt.hidden || !echo.hidden || !!guardian)
          : ''
    tips.hidden = !tip
    text(tips, tip)
    mark(view, p)
  }
}
