import { weaponIcon } from './weapon.ts'
import { el, button, icon } from './elements.ts'
import { arsenal, sectors } from './labels.ts'
import type { Biome, Player, View } from '../game.ts'
import type { World } from '../render/world.ts'
import type { Input } from '../input.ts'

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
) {
  const top = el('div', 'status')
  const level = el('strong'),
    wave = el('span', 'meta')
  top.append(level, wave)
  const squad = el('span', 'meta squad')
  if (online) top.append(squad)
  const zone = el('div', 'zone')
  const timer = el('span', 'meta')
  zone.append(timer, button('', pause, 'tool', 'pause'))
  zone.querySelector('button')!.ariaLabel = 'Menu di gioco'
  const life = el('div', 'health')
  const health = el('strong'),
    kills = el('span', 'meta')
  const label = el('div', 'actions')
  label.append(icon('shield'), health, kills)
  life.append(label)
  const hp = bar(life)
  const guns = el('div', 'guns')
  const slots = arsenal.map((name, i) => {
    const slot = button('', () => controls.weapon(i), 'slot')
    slot.append(el('kbd', '', String(i + 1)), weaponIcon(i), el('span', '', name))
    slot.ariaLabel = i + 1 + ' ' + name
    guns.append(slot)
    return slot
  })
  const skills = el('div', 'skills')
  function ability(name: string, key: string, action: () => void) {
    const btn = button('', action, 'ability')
    btn.append(el('kbd', '', key), el('span', '', name))
    const fill = bar(btn)
    skills.append(btn)
    return (progress: number) => {
      fill(progress)
      btn.classList.toggle('ready', progress >= 1)
    }
  }
  const dash = ability('Scatto', 'Spazio', controls.dash)
  const breach = ability('Breccia', 'E', controls.hack)
  const boss = el('div', 'boss')
  boss.append(el('span', 'meta', sectors[map].boss))
  const enemyHP = bar(boss)
  const tips = el('div', 'tips meta')
  const alert = el('div', 'alert')
  const dots = el('canvas', 'markers')
  const ctx = dots.getContext('2d')
  root.append(dots, alert, top, zone, life, guns, skills, tips, boss)
  const coarse = matchMedia('(pointer:coarse)').matches
  function mark(view: View, p: Player) {
    if (!ctx) return
    const w = innerWidth,
      h = innerHeight
    if (dots.width !== w || dots.height !== h) {
      dots.width = w
      dots.height = h
    }
    ctx.clearRect(0, 0, w, h)
    ctx.font = 'bold 14px "Barlow Condensed"'
    ctx.textAlign = 'center'
    for (const body of [...view.enemies, ...view.players]) {
      const ally = 'loadout' in body
      if (ally && body.id === p.id) continue
      const { x, y } = world.project(body.x, ally ? 2.55 : body.radius * 1.6 + 0.5, body.z)
      const color = ally ? (body.hp > 0 ? '#64ffe4' : '#ffc667') : '#ff5264'
      if (x < 8 || x > w - 8 || y < 8 || y > h - 8) {
        const angle = Math.atan2(y - h / 2, x - w / 2)
        const distance = Math.min(
          (w / 2 - 19) / Math.abs(Math.cos(angle)),
          (h / 2 - 19) / Math.abs(Math.sin(angle)),
        )
        ctx.save()
        ctx.translate(w / 2 + Math.cos(angle) * distance, h / 2 + Math.sin(angle) * distance)
        ctx.rotate(angle)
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
  return (view: View, p: Player) => {
    text(level, sectors[map].name)
    if (online) text(squad, 'Squadra · ' + view.players.length + '/4')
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
    text(kills, 'Lv ' + (p.upgrades.length + 1) + ' · ' + p.kills + ' KO')
    hp(p.hp / p.maxHp)
    dash(p.dash)
    breach(p.breach)
    slots.forEach((s, i) => s.classList.toggle('active', p.weapon === i))
    alert.style.opacity = String(Math.max(p.flash * 0.9, p.hp < p.maxHp * 0.25 ? 0.23 : 0))
    const guardian = view.enemies.find((e) => e.kind === 'boss')
    boss.hidden = !guardian
    if (guardian) enemyHP(guardian.hp / guardian.maxHp)
    tips.hidden = view.tick > 750 && p.hp > 0
    text(
      tips,
      p.hp <= 0
        ? 'In attesa di rianimazione  ' + Math.round(p.revive * 100) + '%'
        : view.tick < 355
          ? coarse
            ? 'Leva sx · Muovi   /   Leva dx · Spara'
            : 'WASD  Muovi   /   Mouse  Spara   /   Spazio  Scatto'
          : (coarse ? 'Breccia' : '[E] Breccia') + '   /   Converti i colpi nemici vicini',
    )
    mark(view, p)
  }
}
