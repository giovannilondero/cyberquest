import { radio } from './radio.ts'
import { playStory } from './story.ts'
import { guardian, guardianNames } from '../sim/guardians.ts'
import { maps } from '../game.ts'
import { elements, getMission, missions } from '../campaign.ts'
import type { Mission } from '../mission.ts'
import type { Profile } from '../profile.ts'
import { button, el, icon } from './elements.ts'
import { sectors } from './labels.ts'
import { navigate } from './motion.ts'

export const completedSet = (profile: Profile) => new Set(profile.completed)
/** The first mission not yet completed (the last one once the campaign is over). */
export function nextMission(profile: Profile) {
  const done = completedSet(profile)
  return missions.find((m) => !done.has(m.id))?.id ?? missions.at(-1)?.id ?? 1
}
/** Selected campaign mission id, 0 for the classic arena (default 1 for profiles without one). */
export const selectedMission = (profile: Profile) => profile.mission
/** Selects mission `id` (0 = classic arena): sets both `profile.mission` and, for a campaign mission, `profile.map`. */
export function chooseMission(profile: Profile, id: number) {
  profile.mission = id
  if (id > 0) profile.map = getMission(id).map
}
export const two = (n: number) => String(n).padStart(2, '0')
const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']
const perAct = 5

/** Background position of a biome inside the 2×2 `/sectors.webp` sheet. */
export function biomeArt(node: HTMLElement, map: Mission['map']) {
  const i = maps.indexOf(map)
  node.style.backgroundPosition = (i % 2 ? '100%' : '0') + ' ' + (i < 2 ? '0' : '100%')
  return node
}

const tile = 6
const tones: Record<string, string> = {
  '#': '#0a1217',
  S: '#5df6cb',
  B: '#ff5926',
  H: '#59c7ff',
  D: '#ffd166',
  X: '#ff5976',
  G: '#c9a2ff',
  '!': '#ff8a6b',
}
const supplies = new Set(['+', 'W', 'T', 'F', '$'])
/** Draws the mission grid as a top-down minimap. */
export function minimap(mission: Mission, accent: string) {
  const canvas = el('canvas', 'campaign-map')
  const rows = mission.grid
  const cols = Math.max(1, ...rows.map((r) => r.length))
  canvas.width = cols * tile
  canvas.height = Math.max(1, rows.length) * tile
  canvas.style.aspectRatio = cols + ' / ' + Math.max(1, rows.length)
  canvas.setAttribute('role', 'img')
  const count = intel(mission)
  canvas.ariaLabel =
    'Mappa tattica ' +
    cols +
    ' per ' +
    rows.length +
    ': ' +
    count.objectives +
    ' obiettivi, ' +
    count.gates +
    ' cancelli'
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.fillStyle = '#1d2d38'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  // floor tinted by the element, walls carved out
  ctx.fillStyle = accent
  ctx.globalAlpha = 0.09
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.globalAlpha = 1
  rows.forEach((row, z) => {
    for (let x = 0; x < cols; x++) {
      const c = row[x] ?? '#'
      if (c === '#') {
        ctx.fillStyle = tones['#']!
        ctx.fillRect(x * tile, z * tile, tile, tile)
      }
    }
  })
  const dot = (x: number, z: number, color: string, r: number, glow = 0) => {
    ctx.beginPath()
    ctx.arc((x + 0.5) * tile, (z + 0.5) * tile, r, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.shadowColor = color
    ctx.shadowBlur = glow
    ctx.fill()
    ctx.shadowBlur = 0
  }
  rows.forEach((row, z) => {
    for (let x = 0; x < row.length; x++) {
      const c = row[x]!
      if (c === 'G') {
        ctx.fillStyle = tones.G!
        ctx.fillRect(x * tile + 1, z * tile + 1, tile - 2, tile - 2)
      } else if (supplies.has(c)) dot(x, z, '#9fe870', tile * 0.22)
      else if (c === '!') dot(x, z, tones['!']!, tile * 0.25)
      else if (c === 'H' || c === 'D' || c === 'X') dot(x, z, tones[c]!, tile * 0.62, 6)
      else if (c === 'S') dot(x, z, tones.S!, tile * 0.8, 10)
      else if (c === 'B') dot(x, z, tones.B!, tile * 0.95, 12)
    }
  })
  return canvas
}
export function intel(mission: Mission) {
  const n = (c: string) => mission.grid.reduce((sum, row) => sum + row.split(c).length - 1, 0)
  const hack = n('H'),
    defend = n('D'),
    destroy = n('X')
  return {
    hack,
    defend,
    destroy,
    objectives: hack + defend + destroy,
    gates: n('G'),
    patrols: n('!'),
    supplies: [...supplies].reduce((sum, c) => sum + n(c), 0),
  }
}

/**
 * The campaign route (30 missions grouped in acts along a path) and the briefing
 * of the selected one. Selecting a mission writes `profile.mission` and `profile.map`.
 */
export function campaignPicker(profile: Profile, picked: () => void = () => {}) {
  const root = el('div', 'campaign')
  const done = completedSet(profile)
  const next = nextMission(profile)
  let current = selectedMission(profile)
  if (!missions.some((m) => m.id === current)) current = next

  const route = el('div', 'campaign-route')
  const tally = el('div', 'campaign-tally')
  const ratio = done.size / Math.max(1, missions.length)
  const meter = el('span', 'campaign-meter')
  meter.style.setProperty('--progress', String(ratio))
  meter.setAttribute('role', 'progressbar')
  meter.ariaLabel = 'Avanzamento campagna'
  meter.setAttribute('aria-valuemin', '0')
  meter.setAttribute('aria-valuemax', String(missions.length))
  meter.setAttribute('aria-valuenow', String(done.size))
  tally.append(
    el('span', 'meta', 'Avanzamento'),
    el('strong', '', done.size + ' / ' + missions.length),
    meter,
  )
  const list = el('ol', 'campaign-list')
  list.ariaLabel = 'Missioni della campagna'
  const nodes = new Map<number, HTMLButtonElement>()
  let act: HTMLOListElement | undefined
  missions.forEach((mission, index) => {
    if (index % perAct === 0) {
      const group = el('li', 'campaign-act')
      const first = mission.id
      const last = missions[Math.min(missions.length, index + perAct) - 1]!.id
      const actDone = missions.slice(index, index + perAct).every((m) => done.has(m.id))
      group.append(
        el(
          'span',
          'meta',
          'Atto ' + (roman[index / perAct] ?? index / perAct + 1) + '  ·  ' + two(first) + '–' + two(last),
        ),
      )
      if (actDone) group.classList.add('cleared')
      act = el('ol')
      group.append(act)
      list.append(group)
    }
    const element = elements[mission.element]
    const state = done.has(mission.id) ? 'done' : mission.id === next ? 'next' : 'open'
    const item = el('li')
    const node = button('', () => select(mission.id, true), 'campaign-node ' + state)
    node.style.setProperty('--element', element.color)
    const mark = el('span', 'campaign-dot')
    if (state === 'done') mark.append(icon('check'))
    node.append(
      mark,
      el('span', 'meta', two(mission.id)),
      el('strong', '', mission.name),
      el('span', 'campaign-state meta', state === 'done' ? 'Fatta' : state === 'next' ? 'Prossima' : ''),
    )
    node.ariaLabel =
      'Missione ' +
      mission.id +
      ': ' +
      mission.name +
      ', ' +
      element.name +
      (state === 'done' ? ', completata' : state === 'next' ? ', prossima missione' : '')
    if (state === 'next') node.setAttribute('aria-current', 'step')
    node.onkeydown = (e) => {
      const ids = missions.map((m) => m.id)
      const at = ids.indexOf(mission.id)
      const target =
        e.key === 'ArrowDown' || e.key === 'ArrowRight'
          ? ids[Math.min(ids.length - 1, at + 1)]
          : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
            ? ids[Math.max(0, at - 1)]
            : e.key === 'Home'
              ? ids[0]
              : e.key === 'End'
                ? ids.at(-1)
                : undefined
      if (target === undefined) return
      e.preventDefault()
      select(target, true)
      nodes.get(target)?.focus()
    }
    item.append(node)
    act!.append(item)
    nodes.set(mission.id, node)
  })
  const jump = button(
    'Vai alla prossima',
    () => {
      select(next, true)
      nodes.get(next)?.focus()
    },
    'flat campaign-jump',
    'next',
  )
  route.append(tally, list, jump, radio(profile))

  const brief = el('article', 'campaign-brief')
  brief.setAttribute('aria-live', 'polite')
  let shown = 0
  function select(id: number, user = false) {
    const from = current
    current = id
    chooseMission(profile, id)
    for (const [key, node] of nodes) {
      node.setAttribute('aria-pressed', String(key === id))
      node.tabIndex = key === id ? 0 : -1
    }
    nodes.get(id)?.scrollIntoView({ block: 'nearest' })
    const show = () => {
      // Only the latest selection paints, however quickly the player scrolls.
      if (current !== id && shown) return
      shown = id
      briefing(brief, getMission(id), done.has(id) ? 'done' : id === next ? 'next' : 'open')
      const clips = el('div', 'story-clips')
      clips.append(button('Introduzione', () => playStory(id, 'intro', profile, 'archive'), '', 'play'))
      if (done.has(id))
        clips.append(button('Epilogo', () => playStory(id, 'victory', profile, 'archive'), '', 'play'))
      brief.querySelector('.campaign-hero')!.prepend(clips)
    }
    if (user && shown && id !== shown) navigate(show, id < from ? 'brief-back' : 'brief')
    else show()
    if (user) picked()
  }
  root.append(route, brief)
  select(current)
  return {
    root,
    /** Re-applies the shown mission to the profile (after the arena tab cleared it). */
    activate: () => select(current),
  }
}

export function briefing(root: HTMLElement, mission: Mission, state: 'done' | 'next' | 'open' | 'team') {
  const element = elements[mission.element]
  const sector = sectors[mission.map]
  const count = intel(mission)
  root.style.setProperty('--element', element.color)
  const hero = biomeArt(el('div', 'campaign-hero'), mission.map)
  const badge = el(
    'span',
    'campaign-badge ' + state,
    state === 'done' ? 'Completata' : state === 'next' ? 'Prossima' : 'Disponibile',
  )
  const title = el('div', 'campaign-title')
  title.append(
    el(
      'div',
      'kicker',
      'Missione ' + two(mission.id) + ' / ' + two(missions.length) + '   ·   ' + sector.name,
    ),
    el('h3', '', mission.name),
  )
  if (state !== 'team') hero.append(badge)
  hero.append(title)

  const text = el('p', 'campaign-text', mission.brief)
  const threat = el('div', 'campaign-element')
  const swatch = el('span', 'campaign-swatch')
  const label = el('div')
  label.append(el('span', 'meta', 'Elemento'), el('strong', '', element.name))
  threat.append(swatch, label, el('p', '', element.effect))

  const goals = el('ul', 'campaign-goals')
  const goal = (show: number, tone: string, text: string) => {
    if (!show) return
    const li = el('li', '', text)
    li.style.setProperty('--tone', tone)
    goals.append(li)
  }
  const plural = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many)
  goal(count.hack, tones.H!, 'Hackera ' + plural(count.hack, 'terminale', 'terminali'))
  goal(count.defend, tones.D!, 'Difendi ' + plural(count.defend, 'nodo', 'nodi'))
  goal(count.destroy, tones.X!, 'Distruggi ' + plural(count.destroy, 'bersaglio', 'bersagli'))
  const special = guardian(mission.id)
  goal(1, tones.B!, 'Abbatti il guardiano ' + (special ? guardianNames[special] : sector.boss))

  const tactical = el('figure', 'campaign-tactical')
  const legend = el('figcaption', 'campaign-legend')
  for (const [tone, text] of [
    [tones.S, 'Partenza'],
    [tones.B, 'Guardiano'],
    [tones.H, 'Hack'],
    [tones.D, 'Difesa'],
    [tones.X, 'Bersaglio'],
    [tones.G, 'Cancello'],
    ['#9fe870', 'Risorse'],
  ] as const) {
    const key = el('span', 'meta', text)
    key.style.setProperty('--tone', tone!)
    legend.append(key)
  }
  tactical.append(minimap(mission, element.color), legend)

  const stats = el('div', 'campaign-stats')
  for (const [key, value] of [
    ['Obiettivi', count.objectives],
    ['Cancelli', count.gates],
    ['Pattuglie', count.patrols],
    ['Risorse', count.supplies],
  ] as const) {
    const cell = el('div', 'meta', key)
    cell.append(el('strong', '', String(value)))
    stats.append(cell)
  }
  const intelCol = el('div', 'campaign-intel')
  intelCol.append(el('span', 'meta', 'Obiettivi'), goals, stats)
  const body = el('div', 'campaign-body')
  body.append(tactical, intelCol)
  root.replaceChildren(hero, text, threat, body)
}
