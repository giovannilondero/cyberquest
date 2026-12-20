import './tactical.css'
import type { View, Player } from '../game.ts'
import { TILE, type Mission } from '../mission.ts'
import { button, el, icon } from './elements.ts'
import type { InventoryKey } from './inventory.ts'
import { events, goals, type Navigation, type Trail } from './navigation.ts'
import { openPanel } from './panel.ts'
import { radar } from './radar.ts'

export function tacticalMap(
  mission: Mission,
  nav: Navigation,
  online: boolean,
  close: () => void,
  initial: View,
  pilot: Player,
) {
  const panel = openPanel(
    'Mappa tattica',
    (online ? 'Co-op · Partita in corso' : 'In pausa') + ' / ' + mission.name,
    close,
    'tactical',
    'Chiudi',
  )
  const board = el('div', 'tactical-grid')
  const viewer = el('div', 'tactical-view')
  const frame = el('div', 'tactical-frame')
  const draw = radar(frame, true)
  const canvas = frame.querySelector('canvas')!
  const legend = el('div', 'tactical-legend')
  for (const [text, color] of [
    ['Tu', '#fff'],
    ['Ostili', '#ff5264'],
    ['Cancello', '#ff9d2e'],
    ['Arma', '#edafff'],
  ] as const) {
    const item = el('span', '', text)
    item.style.setProperty('--swatch', color)
    legend.append(item)
  }
  const choices = el('div', 'tactical-choices')
  const aside = el('div', 'tactical-aside')
  const status = el('p', 'tactical-detail')
  status.setAttribute('aria-live', 'polite')
  const reset = button(
    'Percorso automatico',
    () => {
      nav.select()
      close()
    },
    'flat',
    'rotate',
  )
  const head = el('div', 'actions')
  head.append(el('strong', 'meta', 'Destinazione'), reset)
  aside.append(head, choices, status)
  viewer.append(frame, legend)
  board.append(viewer, aside)
  panel.append(board)
  let view = initial,
    p = pilot
  let selected = nav.current(initial.expedition!, pilot)?.target.id
  let paths: Trail[] = []
  const nodes = new Map<string, HTMLButtonElement>()
  function pick(id: string) {
    if (!paths.some((t) => t.target.id === id)) return
    nav.select(id)
    close()
  }
  function paint() {
    const exp = view.expedition!
    const path = paths.find((t) => t.target.id === selected)
    if (!path) return
    draw(mission, exp, view.players, view.enemies, p, view.tick, path, nav.hasVault)
    for (const [id, node] of nodes) node.classList.toggle('preview', id === selected)
    const site = exp.incident
    let detail = ''
    if (selected === 'event' && site) {
      const event = events[site.kind]
      detail =
        (site.state === 'active' ? 'In corso · ' : 'Fermati 1 s per iniziare. ') +
        event.task +
        ' entro ' +
        site.seconds +
        ' s. ' +
        event.perk +
        '. +30 CR e ' +
        event.gear.toLowerCase() +
        '.'
    } else if (selected === 'vault')
      detail = 'Spara alle crepe dorate. +45 CR, torretta e una trasmissione per ogni atto.'
    else if (selected === 'boss')
      detail =
        site?.state === 'active' && online
          ? 'Evento in corso. Riunite i piloti in vita entro 13 m dal guardiano per abbandonarlo.'
          : 'Avvicinati a meno di 13 m per affrontare il guardiano. Gli eventi ancora aperti termineranno.'
    else {
      const o = exp.objectives[Number(selected?.slice(4))]
      if (o)
        detail = 'Obiettivo · ' + goals[o.kind].hint + '. ' + Math.floor(o.progress * 100) + '% completato.'
    }
    if (status.textContent !== detail) status.textContent = detail
  }
  function highlight(id: string) {
    if (selected === id) return
    selected = id
    paint()
  }
  function refresh(next: View, player: Player) {
    view = next
    p = player
    const e = view.expedition!
    const destinations = nav.options(e, p)
    const current = nav.current(e, p, destinations)
    if (!current) return close()
    paths = destinations.map((t) => nav.plot(t, p, e))
    const replace = !paths.some((t) => t.target.id === selected)
    if (replace) selected = current.target.id
    for (const [id, node] of nodes)
      if (!paths.some((t) => t.target.id === id)) {
        nodes.delete(id)
        node.remove()
      }
    for (const { target, metres, gates } of paths) {
      const { id, letter, label, color } = target
      let node = nodes.get(id)
      if (!node) {
        node = button('', () => pick(id), 'tactical-stop')
        node.style.setProperty('--mark', color)
        node.append(el('b', '', letter), el('strong', '', label), el('small'), icon('arrow'))
        node.onfocus = () => highlight(id)
        node.onpointerenter = (ev) => {
          if (ev.pointerType === 'mouse') highlight(id)
        }
        nodes.set(id, node)
        choices.append(node)
      }
      node.setAttribute('aria-pressed', String(nav.pinned === id))
      const hint = node.querySelector('small')!
      const data = [
        metres + ' m',
        gates ? gates + (gates === 1 ? ' cancello' : ' cancelli') : '',
        id === 'event' ? events[e.incident!.kind].short : '',
        id === nav.pinned ? 'Fissato' : '',
      ]
        .filter(Boolean)
        .join(' · ')
      if (hint.textContent !== data) hint.textContent = data
    }
    reset.disabled = !nav.pinned
    paint()
    if (replace) nodes.get(selected!)?.focus()
  }
  // All pointer targets also have a full-size, keyboard-accessible row.
  canvas.onclick = (ev) => {
    const rect = canvas.getBoundingClientRect()
    const sx = rect.width / Math.max(...mission.grid.map((row) => row.length))
    const sz = rect.height / mission.grid.length
    let nearest: string | undefined,
      distance = 20
    for (const { target } of paths) {
      const d = Math.hypot(
        (target.x / TILE + 0.5) * sx - ev.clientX + rect.x,
        (target.z / TILE + 0.5) * sz - ev.clientY + rect.y,
      )
      if (d < distance) {
        nearest = target.id
        distance = d
      }
    }
    if (nearest) pick(nearest)
  }
  function navigate(key: InventoryKey) {
    if (key === 'close') return close()
    const buttons = [...nodes.values(), ...(reset.disabled ? [] : [reset])]
    if (key === 'confirm') {
      const focused = buttons.find((b) => b === document.activeElement)
      if (focused) focused.click()
      else close()
      return
    }
    const i = buttons.findIndex((b) => b === document.activeElement)
    const delta = key === 'prevGun' || key === 'prevSlot' ? -1 : 1
    buttons[(i + buttons.length + delta) % buttons.length]?.focus()
  }
  panel.onkeydown = (ev) => {
    if (ev.key.toLowerCase() === 'm') {
      ev.stopPropagation()
      ev.preventDefault()
      if (!ev.repeat) close()
    } else if (ev.key.startsWith('Arrow')) {
      ev.preventDefault()
      navigate(ev.key === 'ArrowDown' || ev.key === 'ArrowRight' ? 'nextGun' : 'prevGun')
    }
  }
  refresh(view, p)
  nodes.get(selected!)?.focus({ preventScroll: true })
  return { refresh, navigate }
}
