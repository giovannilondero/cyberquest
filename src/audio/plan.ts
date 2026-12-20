// Pure mixing decisions: which sounds a tick's events become, how loud, where
// in the stereo field, and which are dropped because too many already play.
// No Howler here, so it runs (and can be checked) anywhere.

import type { GameEvent } from '../game.ts'
import { sprite, takes, type Sfx } from './sprites.ts'

export interface Spec {
  /** Base gain, 0..1. */
  gain: number
  /** Most voices of this sound at once; the oldest is cut for a newer one. */
  max: number
  /** Least milliseconds between two starts of this sound from one source. */
  gap: number
  /** Random playback rate spread, ± this fraction. */
  spread: number
  /** Higher wins a voice when the mix is full. */
  priority: number
}

const spec = (gain: number, max: number, gap: number, spread: number, priority: number): Spec => ({
  gain,
  max,
  gap,
  spread,
  priority,
})

export const specs: Record<Sfx, Spec> = {
  rifle: spec(0.5, 6, 45, 0.05, 2),
  shotgun: spec(0.62, 4, 80, 0.04, 2),
  rail: spec(0.62, 3, 110, 0.03, 2),
  plasma: spec(0.5, 5, 50, 0.06, 2),
  hostile: spec(0.42, 5, 55, 0.08, 1),
  hit: spec(0.46, 5, 35, 0.09, 1),
  confirm: spec(0.42, 2, 55, 0.03, 3),
  hurt: spec(0.78, 2, 140, 0.05, 4),
  warn: spec(0.5, 1, 900, 0, 4),
  kill: spec(0.6, 4, 60, 0.07, 3),
  blast: spec(0.8, 3, 90, 0.06, 4),
  graze: spec(0.5, 2, 140, 0.06, 2),
  dash: spec(0.55, 2, 90, 0.05, 3),
  hack: spec(0.7, 2, 200, 0.03, 3),
  revive: spec(0.65, 1, 600, 0, 4),
  wave: spec(0.6, 1, 1500, 0, 5),
  bossWave: spec(0.85, 1, 3000, 0, 5),
  hover: spec(0.4, 2, 45, 0.03, 5),
  click: spec(0.6, 2, 40, 0.02, 5),
  start: spec(0.75, 1, 400, 0, 6),
  won: spec(0.75, 1, 1000, 0, 6),
  lost: spec(0.75, 1, 1000, 0, 6),
  draft: spec(0.6, 1, 300, 0, 5),
}

/** Most voices of all sounds at once. */
export const maxVoices = 24
/** Most new voices one call to play may start. */
export const maxPerTick = 8

/** How a weapon's shot sounds: a take of the bank, pitched, and an optional layer. */
interface Voicing {
  sfx: Sfx
  gain: number
  rate: number
  /** Random-free pitch wobble, ± this fraction, picked from the shot position. */
  vary: number
  layer?: { sfx: Sfx; gain: number; rate: number }
}

const voice = (sfx: Sfx, gain = 1, rate = 1, vary = 0, layer?: Voicing['layer']): Voicing => ({
  sfx,
  gain,
  rate,
  vary,
  ...(layer ? { layer } : {}),
})

/** Weapon ID (shot value) to its sound. */
const weapons: readonly Voicing[] = [
  voice('rifle'),
  voice('shotgun'),
  voice('rail'),
  voice('plasma'),
  // Minigun: a fast, light, high rifle crack that never sounds twice the same.
  voice('rifle', 0.62, 1.32, 0.07),
  // Cryocannon: a slowed, heavy plasma thump with a glassy high graze on top.
  voice('plasma', 0.85, 0.68, 0.03, { sfx: 'graze', gain: 0.45, rate: 1.55 }),
  // Tesla: a sharp pitched-up plasma zap; the arcs carry the crackle.
  voice('plasma', 0.6, 1.55, 0.06, { sfx: 'graze', gain: 0.35, rate: 0.82 }),
  // Missiles: a low launch thump and a whoosh.
  voice('shotgun', 0.7, 0.72, 0.04, { sfx: 'dash', gain: 0.55, rate: 1.25 }),
]

/** Pickup and gear sounds: a short confirmation, pitched per item. */
const gears: readonly Voicing[] = [
  // Medkit: a quick, bright revive shimmer.
  voice('revive', 0.55, 1.6, 0, { sfx: 'confirm', gain: 0.7, rate: 1.2 }),
  // Welder: a low hissing graze with a sparky hit.
  voice('graze', 0.8, 0.72, 0.04, { sfx: 'hit', gain: 0.4, rate: 1.45 }),
  // Turret: a mechanical double click.
  voice('click', 0.85, 0.78, 0, { sfx: 'confirm', gain: 0.6, rate: 0.85 }),
  // Extinguisher: a long low whoosh.
  voice('dash', 0.8, 0.62, 0.03),
]

/** A deterministic ±1 wobble from an event position, so plans stay pure. */
const wobble = (x: number, z: number): number => {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453
  return 2 * (s - Math.floor(s)) - 1
}

export interface Cue {
  sfx: Sfx
  gain: number
  pan: number
  rate: number
  /** Key used for the per-source gap. */
  source: string
}

export interface Listener {
  x: number
  z: number
  known: boolean
}

/** World units at which a sound is at half gain. */
const halfDistance = 16
/** World units of offset that pan a sound fully to its side (pan is capped). */
const panDistance = 22
const maxPan = 0.65

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x)

/** Gain and pan of a sound at (x, z) heard from the listener. */
export const place = (l: Listener, x: number, z: number): { gain: number; pan: number } => {
  if (!l.known || !Number.isFinite(x) || !Number.isFinite(z)) return { gain: 1, pan: 0 }
  const dx = x - l.x
  const d = Math.hypot(dx, z - l.z)
  return { gain: 1 / (1 + d / halfDistance), pan: clamp(dx / panDistance, -maxPan, maxPan) }
}

/** Moves the listener to the local player when an event says where it is. */
export const follow = (l: Listener, events: readonly GameEvent[], localId: number): void => {
  for (const e of events) {
    if (e.playerId !== localId) continue
    if (e.kind === 'shot' || e.kind === 'dash' || e.kind === 'hurt' || e.kind === 'revive') {
      if (!Number.isFinite(e.x) || !Number.isFinite(e.z)) continue
      l.x = e.x
      l.z = e.z
      l.known = true
    }
  }
}

export interface Plan {
  cues: Cue[]
  /** One local dash response outside the sprite bank. */
  echo: 0 | 1 | 2 | 3
  /** Music duck depth for this tick, 0 none .. 1 silent. */
  duck: number
}

/**
 * Turns one tick of events into cues. Several events of one kind from one
 * source in a tick (shotgun pellets landing, say) collapse into one cue, with
 * the loudest settings kept.
 */
export const plan = (events: readonly GameEvent[], localId: number, l: Listener): Plan => {
  const heard = events
  const byKey = new Map<string, Cue>()
  let duck = 0
  let echo: Plan['echo'] = 0
  const add = (sfx: Sfx, gain: number, pan: number, source: string, rate = 1): void => {
    if (gain < 0.03) return
    const key = `${sfx}:${source}`
    const prev = byKey.get(key)
    if (!prev || prev.gain < gain) byKey.set(key, { sfx, gain, pan, rate, source })
  }
  const at = (e: GameEvent): { gain: number; pan: number } => place(l, e.x, e.z)
  const voiced = (v: Voicing, e: GameEvent, gain: number, pan: number, source: string): void => {
    const rate = v.rate * (1 + v.vary * wobble(e.x, e.z))
    add(v.sfx, v.gain * gain, pan, source, rate)
    if (v.layer) add(v.layer.sfx, v.layer.gain * gain, pan, source, v.layer.rate * (rate / v.rate))
  }

  // Multiple barrels can fire on the same tick. Keep the whole salvo close
  // to the loudness of a single shot without masking enemy telegraphs.
  const shots = new Map<number, number>()
  for (const e of heard)
    if (e.kind === 'shot' && e.playerId >= 0) shots.set(e.playerId, (shots.get(e.playerId) ?? 0) + 1)
  for (const e of heard) {
    const local = e.playerId === localId
    const who = local ? 'local' : `p${e.playerId}`
    const p = at(e)
    switch (e.kind) {
      case 'shot': {
        const w = Number.isInteger(e.value) && e.playerId >= 0 ? weapons[e.value] : undefined
        if (w)
          voiced(
            w,
            e,
            (local ? 1 : 0.5 * p.gain) / Math.sqrt(shots.get(e.playerId) ?? 1),
            local ? 0 : p.pan,
            who,
          )
        else add('hostile', p.gain, p.pan, 'enemy')
        break
      }
      case 'hit': {
        const weight = 0.75 + 0.25 * clamp(e.value / 25, 0, 1)
        add('hit', weight * p.gain * (local ? 1 : 0.7), p.pan, 'world')
        if (local) add('confirm', 1, 0, 'local', 1 + 0.06 * clamp(e.value / 25, 0, 1))
        break
      }
      case 'hurt':
        if (local) {
          add('hurt', 1, 0, 'local')
          add('warn', 1, 0, 'local')
          duck = Math.max(duck, 0.45)
        } else add('hurt', 0.45 * p.gain, p.pan, who)
        break
      case 'kill':
        add('kill', (local ? 1 : 0.8) * p.gain, p.pan, `k${Math.round(e.x)}:${Math.round(e.z)}`)
        break
      case 'lightning':
      case 'blast': {
        const size = clamp(e.value / 6, 0.5, 2)
        const g = clamp(0.65 + 0.25 * size, 0.7, 1.15) * p.gain
        add(
          'blast',
          g,
          p.pan * 0.7,
          `b${Math.round(e.x)}:${Math.round(e.z)}`,
          clamp(1.12 - 0.12 * size, 0.85, 1.08),
        )
        duck = Math.max(duck, clamp(0.5 * g, 0, 0.5))
        break
      }
      case 'echo':
        if (local && (e.value === 1 || e.value === 2 || e.value === 3)) echo = e.value
        break
      case 'graze':
        if (local) add('graze', 1, p.pan, 'local')
        break
      case 'dash':
        add('dash', local ? 1 : 0.5 * p.gain, local ? 0 : p.pan, who)
        break
      case 'hack': {
        const size = clamp(e.value / 6, 0.5, 2)
        add('hack', (local ? 1 : 0.7) * p.gain, p.pan, who, clamp(1.1 - 0.1 * size, 0.88, 1.06))
        break
      }
      case 'revive':
        add('revive', local ? 1 : 0.7 * Math.max(p.gain, 0.5), p.pan, 'world')
        break
      case 'wave':
        if (e.value >= 4) {
          add('bossWave', 1, 0, 'world')
          duck = Math.max(duck, 0.6)
        } else {
          add('wave', 1, 0, 'world')
          duck = Math.max(duck, 0.35)
        }
        break
      case 'arc': {
        // Crackle: a pitched-up graze, varied per arc, and a soft hit where it lands.
        const tx = Number.isFinite(e.tx) ? e.tx! : e.x
        const tz = Number.isFinite(e.tz) ? e.tz! : e.z
        const q = place(l, (e.x + tx) / 2, (e.z + tz) / 2)
        const k = local ? 0.8 : 0.55
        const rate = 1.45 + 0.25 * wobble(tx, tz)
        add('graze', k * Math.max(q.gain, local ? 0.6 : 0), q.pan, `arc:${who}`, rate)
        add('hit', 0.45 * k * place(l, tx, tz).gain, q.pan, 'world', 1.3 + 0.1 * wobble(tz, tx))
        break
      }
      case 'pickup': {
        if (!local && p.gain < 0.2) break
        const k = local ? 1 : 0.4 * p.gain
        // More credits, a brighter chime.
        const lift = clamp(Math.log2(1 + Math.max(e.value, 0)) / 8, 0, 0.5)
        add('confirm', 0.9 * k, local ? 0 : p.pan, `pick:${who}`, 1.18 + lift)
        add('hover', 0.7 * k, local ? 0 : p.pan, `pick:${who}`, 1.25 + lift)
        break
      }
      case 'gear': {
        const g = Number.isInteger(e.value) ? gears[e.value] : undefined
        if (g) voiced(g, e, local ? 1 : 0.55 * p.gain, local ? 0 : p.pan, `gear:${who}`)
        break
      }
    }
  }
  // Reserve one onset for the precise dodge. Supersede a simultaneous
  // near-miss and leave space above the third hit's automatic pulse.
  if (echo) {
    byKey.delete('graze:local')
    const pulse = byKey.get('hack:local')
    if (pulse) pulse.gain *= 0.7
    if (echo === 3) duck = Math.max(duck, 0.2)
  }
  const cues = [...byKey.values()].sort(
    (a, b) => specs[b.sfx].priority - specs[a.sfx].priority || b.gain - a.gain,
  )
  return { cues: cues.slice(0, echo ? maxPerTick - 1 : maxPerTick), echo, duck }
}

export interface Voice {
  sfx: Sfx
  id: number
  ends: number
  priority: number
}

/**
 * Voice bookkeeping: per-source gaps, a cap per sound and a cap on the whole
 * mix. Returns whether the cue may start and which voices to cut for it.
 */
export class Voices {
  active: Voice[] = []
  private last = new Map<string, number>()

  admit(cue: Cue, now: number): { ok: boolean; cut: Voice[] } {
    this.active = this.active.filter((v) => v.ends > now)
    const s = specs[cue.sfx]
    const key = `${cue.sfx}:${cue.source}`
    const prev = this.last.get(key)
    if (prev !== undefined && now - prev < s.gap) return { ok: false, cut: [] }
    const cut: Voice[] = []
    const same = this.active.filter((v) => v.sfx === cue.sfx)
    if (same.length >= s.max) cut.push(same[0]!)
    if (this.active.length - cut.length >= maxVoices) {
      // Cut the oldest voice of the lowest priority, if it is not above ours.
      let victim: Voice | undefined
      for (const v of this.active) {
        if (cut.includes(v)) continue
        if (!victim || v.priority < victim.priority) victim = v
      }
      if (!victim || victim.priority > s.priority) return { ok: false, cut: [] }
      cut.push(victim)
    }
    this.last.set(key, now)
    this.active = this.active.filter((v) => !cut.includes(v))
    return { ok: true, cut }
  }

  started(sfx: Sfx, id: number, now: number, ms: number): void {
    this.active.push({ sfx, id, ends: now + ms, priority: specs[sfx].priority })
  }

  clear(): void {
    this.active = []
    this.last.clear()
  }
}

/** Picks a take of a sound, never the same as the last one when it has more. */
export const pick = (sfx: Sfx, lastTake: Map<Sfx, number>, random: () => number): keyof typeof sprite => {
  const n = takes[sfx]
  let k = Math.floor(random() * n)
  if (n > 1 && k === lastTake.get(sfx)) k = (k + 1 + Math.floor(random() * (n - 1))) % n
  lastTake.set(sfx, k)
  return `${sfx}${k}` as keyof typeof sprite
}
