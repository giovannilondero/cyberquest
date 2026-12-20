import type { Player } from '../game.ts'
import type { Expedition, Incident, Mission, Point } from '../mission.ts'
import { distanceField, route, tile } from '../route.ts'

export const events = {
  relay: {
    name: 'Ripristina il ripetitore',
    task: 'Presidia per 6 s',
    gear: 'Kit medico',
    perk: 'Breccia carica e +2% al secondo',
    short: 'Breccia +2%/s',
  },
  storm: {
    name: 'Assorbi la tempesta',
    task: 'Resta nel cerchio per 8 s evitando i fulmini',
    gear: 'Estintore',
    perk: 'Scatto pronto e ricarica ridotta del 15%',
    short: 'Scatto −15% ricarica',
  },
  convoy: {
    name: 'Intercetta la scorta',
    task: 'Ottieni 5 KO entro 16 m dal carico',
    gear: 'Torretta',
    perk: 'Una torretta alleata per 24 s contro il guardiano',
    short: 'Torretta al guardiano',
  },
} satisfies Record<
  Incident['kind'],
  { name: string; task: string; gear: string; perk: string; short: string }
>

export const objectiveColor = { hack: '#5cf3ff', defend: '#f6ff3a', destroy: '#ff7a3d' } as const
export const goals = {
  hack: { name: 'Terminale', letter: 'H', hint: 'resta nel cerchio 3 s', radius: 3 },
  defend: { name: 'Difesa', letter: 'D', hint: 'presidia per 10 s', radius: 5 },
  destroy: { name: 'Reattore', letter: 'X', hint: 'spara al nucleo', radius: 0 },
} as const

export interface Destination extends Point {
  id: string
  label: string
  letter: string
  color: string
}
export interface Trail {
  target: Destination
  points: Point[]
  metres: number
  gates: number
}

export function visibleVault(e: Expedition, p: Player) {
  const vault = e.props?.find((v) => v.kind === 'vault' && v.hp > 0)
  if (vault && ((p.echoes ?? 0) >= 3 || (p.x - vault.x) ** 2 + (p.z - vault.z) ** 2 <= 24 ** 2)) return vault
}

/** A local pin never changes the other pilots' objectives or the shared simulation.
 * Paths and distance fields are reused until the pilot changes grid cell. */
export function navigation(mission: Mission) {
  let pin: string | undefined
  let discovered = false
  const cache = new Map<string, { field: number[][]; cell: string; points: Point[] }>()
  function options(e: Expedition, p: Player): Destination[] {
    const choices: Destination[] = []
    if (e.stage === 'boss') return choices
    for (const [i, o] of e.objectives.entries()) {
      if (o.progress >= 1) continue
      const g = goals[o.kind]
      choices.push({
        x: o.x,
        z: o.z,
        id: 'goal' + i,
        label: g.name,
        letter: g.letter,
        color: objectiveColor[o.kind],
      })
    }
    if (e.stage === 'hunt')
      choices.push({ ...e.boss, id: 'boss', label: 'Guardiano', letter: '☠', color: '#ff5264' })
    const site = e.incident
    if (site && (site.state === 'waiting' || site.state === 'active'))
      choices.push({
        x: site.x,
        z: site.z,
        id: 'event',
        label: events[site.kind].name,
        letter: '?',
        color: '#c7a2ff',
      })
    discovered ||= !!visibleVault(e, p)
    const vault = discovered && e.props?.find((v) => v.kind === 'vault' && v.hp > 0)
    if (vault)
      choices.push({
        x: vault.x,
        z: vault.z,
        id: 'vault',
        label: 'Deposito segreto',
        letter: 'V',
        color: '#ffce75',
      })
    return choices
  }
  function field(target: Destination) {
    let data = cache.get(target.id)
    if (!data) {
      data = { field: distanceField(mission.grid, target), cell: '', points: [] }
      cache.set(target.id, data)
    }
    return data
  }
  function plot(target: Destination, p: Point, e: Expedition): Trail {
    const data = field(target)
    const cell = tile(p.x) + ',' + tile(p.z)
    if (data.cell !== cell) {
      data.cell = cell
      const path = route(data.field, p, 1024)
      if (path.length) path.pop()
      path.push({ x: target.x, z: target.z })
      data.points = path
    }
    let m = 0,
      from = p
    for (const to of data.points) {
      m += Math.hypot(to.x - from.x, to.z - from.z)
      from = to
    }
    const gates = e.gates.filter(
      (g) => g.hp > 0 && data.points.some((pt) => pt.x === g.x && pt.z === g.z),
    ).length
    return { target, points: data.points, metres: Math.round(m), gates }
  }
  function current(e: Expedition, p: Player, choices = options(e, p)) {
    const fixed = choices.find((o) => o.id === pin)
    if (fixed) return plot(fixed, p, e)
    pin = undefined
    const active = e.incident?.state === 'active' && choices.find((o) => o.id === 'event')
    if (active) return plot(active, p, e)
    let best = Infinity,
      nearest: Destination | undefined
    for (const choice of choices) {
      if (choice.id === 'event' || choice.id === 'vault') continue
      const d = field(choice).field[tile(p.z)]?.[tile(p.x)] ?? -1
      if (d >= 0 && d < best) {
        best = d
        nearest = choice
      }
    }
    return nearest && plot(nearest, p, e)
  }
  return {
    options,
    plot,
    current,
    get pinned() {
      return pin
    },
    get hasVault() {
      return discovered
    },
    select(id?: string) {
      pin = id
    },
  }
}
export type Navigation = ReturnType<typeof navigation>
