// Thin readiness arcs drawn where the eyes already are: around the mouse
// reticle, or around the cyborg when aiming with a stick or a thumb.
// Dash (bottom left), its three "Tre colpi" echo segments (top left), Breccia
// (bottom right) and the selected weapon's cycle (top right).
import type { Player } from '../../game.ts'
import { meters } from './dom.ts'

const ns = 'http://www.w3.org/2000/svg'
/** Dash offsets for pathLength=1 arcs, quantised so updates never format numbers. */
const STEPS = 40
const offsets = Array.from({ length: STEPS + 1 }, (_, i) => String(1 - i / STEPS))

function arc(radius: number, from: number, to: number) {
  const a = (from * Math.PI) / 180,
    b = (to * Math.PI) / 180
  const f = (n: number) => n.toFixed(2)
  return (
    'M' +
    f(Math.cos(a) * radius) +
    ' ' +
    f(Math.sin(a) * radius) +
    'A' +
    radius +
    ' ' +
    radius +
    ' 0 0 1 ' +
    f(Math.cos(b) * radius) +
    ' ' +
    f(Math.sin(b) * radius)
  )
}
function path(parent: SVGElement, d: string, cls: string) {
  const node = document.createElementNS(ns, 'path')
  node.setAttribute('d', d)
  node.setAttribute('class', cls)
  parent.append(node)
  return node
}

function meter(parent: SVGElement, radius: number, from: number, to: number, cls: string) {
  const group = document.createElementNS(ns, 'g')
  group.setAttribute('class', 'gauge ' + cls)
  parent.append(group)
  const d = arc(radius, from, to)
  path(group, d, 'track')
  const fill = path(group, d, 'fill')
  fill.setAttribute('pathLength', '1')
  let step = -1,
    full: boolean | undefined
  return (value: number) => {
    const next = Math.round(Math.min(1, Math.max(0, value)) * STEPS)
    if (next === step) return
    // Arrive at "ready" at once, so the flash is never late; otherwise batch.
    if (!meters.open && next !== STEPS && step >= 0) return
    step = next
    fill.style.strokeDashoffset = offsets[next]!
    const ready = next === STEPS
    if (ready !== full) {
      full = ready
      // Adding the class replays the one-shot flash in CSS.
      group.classList.toggle('ready', ready)
    }
  }
}

export function gauges(svg: SVGSVGElement, radius: number) {
  const group = document.createElementNS(ns, 'g')
  group.setAttribute('class', 'gauges')
  svg.append(group)
  const dash = meter(group, radius, 106, 164, 'dash')
  const breach = meter(group, radius, 16, 74, 'breach')
  const reload = meter(group, radius, 286, 344, 'cycle')
  const beats: SVGPathElement[] = []
  for (let i = 0; i < 3; i++) {
    const from = 196 + i * 20
    beats.push(path(group, arc(radius, from, from + 16), 'beat'))
  }
  let lit = -1,
    visible: boolean | undefined
  return {
    show(on: boolean) {
      if (on === visible) return
      visible = on
      group.style.display = on ? '' : 'none'
    },
    update(p: Player, cycle: number) {
      if (!visible) return
      dash(p.dash)
      breach(p.breach)
      reload(1 - cycle)
      const charge = (p.echoes ?? 0) % 3
      if (charge === lit) return
      lit = charge
      for (let i = 0; i < 3; i++) beats[i]!.classList.toggle('lit', i < charge)
    },
  }
}
export type Gauges = ReturnType<typeof gauges>

/** A free-standing ring that follows the cyborg on screen (touch and gamepad). */
export function halo(parent: HTMLElement) {
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '-64 -64 128 128')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'halo')
  parent.append(svg)
  const ring = gauges(svg, 52)
  let x = NaN,
    y = NaN
  return {
    ...ring,
    move(nx: number, ny: number) {
      // Sub-pixel jitter of the follow camera would otherwise restyle every frame.
      if (Math.abs(nx - x) < 0.75 && Math.abs(ny - y) < 0.75) return
      x = Math.round(nx)
      y = Math.round(ny)
      svg.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    },
  }
}
