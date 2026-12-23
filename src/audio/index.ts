// Cyberquest audio: music loops that crossfade between menu, battle and boss,
// and a sprite of layered effects driven by the simulation's events.
// Assets and their source: public/audio and audio-source (see its README).

import { Howl, Howler } from 'howler'
import type { GameEvent } from '../game.ts'
import { Voices, follow, pick, plan, specs, type Cue, type Listener } from './plan.ts'
import { signal } from './signal.ts'
import { sprite, type Sfx } from './sprites.ts'

export type Track = 'menu' | 'battle' | 'boss' | 'off'
export type UiCue = 'hover' | 'click' | 'start' | 'won' | 'lost' | 'draft'

export interface GameAudio {
  /** Call from a user gesture (click, key, touch): starts the audio context and loading. */
  unlock(): void
  /** Music and effects volume, 0..1 each, mapped to a perceptual curve. */
  volume(music: number, sfx: number): void
  track(mode: Track): void
  ui(cue: UiCue): void
  /** Plays one tick of simulation events as heard by player `localId`. */
  play(events: readonly GameEvent[], localId: number): void
  dispose(): void
}

export interface AudioOptions {
  /** Where the audio folder is served from; defaults to Vite's base URL. */
  base?: string
}

type Song = Exclude<Track, 'off'>

/** Per-song trim so the loops sit at one loudness (menu is mastered quieter). */
const songTrim: Record<Song, number> = { menu: 1, battle: 0.72, boss: 0.72 }
/** Music sits under the effects at equal slider positions. */
const musicHeadroom = 0.6

/** The song that usually plays next: loaded ahead, the rest only when asked for. */
const next: Record<Song, Song | undefined> = { menu: 'battle', battle: 'boss', boss: undefined }

/** Crossfade times in ms, [fade out, fade in], by destination. */
const fades: Record<Track, readonly [number, number]> = {
  menu: [1400, 1800],
  battle: [900, 500],
  boss: [600, 300],
  off: [1500, 0],
}

const warn =
  (what: string) =>
  (_id: number, error: unknown): void => {
    console.warn(`audio: could not load ${what}`, error)
  }

const curve = (v: number): number => {
  const x = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0
  return x * x
}

interface Deck {
  howl: Howl
  id: number | null
  /** Pending stop after a fade out. */
  stop: ReturnType<typeof setTimeout> | null
}

export const createAudio = (options: AudioOptions = {}): GameAudio => {
  const base = options.base ?? import.meta.env?.BASE_URL ?? '/'
  const url = (file: string): string => `${base.endsWith('/') ? base : `${base}/`}audio/${file}`
  const src = (name: string): string[] => [url(`${name}.webm`), url(`${name}.mp3`)]

  let music = curve(0.8)
  let sfxVolume = curve(0.9)
  let wanted: Track = 'off'
  let playing: Track = 'off'
  let unlocked = false
  let disposed = false
  let fx: Howl | null = null
  const decks = new Map<Song, Deck>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const voices = new Voices()
  const lastTake = new Map<Sfx, number>()
  const listener: Listener = { x: 0, z: 0, known: false }
  let fadingUntil = 0
  let duckedUntil = 0

  const now = (): number => performance.now()
  const later = (ms: number, f: () => void): ReturnType<typeof setTimeout> => {
    const t = setTimeout(() => {
      timers.delete(t)
      if (!disposed) f()
    }, ms)
    timers.add(t)
    return t
  }
  const level = (song: Song): number => music * musicHeadroom * songTrim[song]

  // ------------------------------------------------------------ music

  const deck = (song: Song): Deck => {
    let d = decks.get(song)
    if (!d) {
      d = {
        howl: new Howl({ src: src(`music-${song}`), loop: true, preload: true, onloaderror: warn(song) }),
        id: null,
        stop: null,
      }
      decks.set(song, d)
    }
    return d
  }

  /** Once a song is in, loads the one that usually follows so that switch is instant. */
  const prefetch = (song: Song): void => {
    const d = deck(song)
    const following = next[song]
    if (!following) return
    if (d.howl.state() === 'loaded') deck(following)
    else d.howl.once('load', () => !disposed && deck(following))
  }

  const apply = (): void => {
    if (!unlocked || wanted === playing) return
    const [outMs, inMs] = fades[wanted]
    const from = playing
    playing = wanted
    fadingUntil = now() + Math.max(outMs, inMs)
    if (from !== 'off') {
      const d = decks.get(from)
      if (d && d.id !== null) {
        const id = d.id
        d.howl.fade(d.howl.volume(id) as number, 0, outMs, id)
        if (d.stop) {
          clearTimeout(d.stop)
          timers.delete(d.stop)
        }
        d.stop = later(outMs + 30, () => {
          d.howl.stop(id)
          d.id = null
          d.stop = null
        })
      }
    }
    if (wanted === 'off') return
    prefetch(wanted)
    const d = deck(wanted)
    if (d.stop) {
      clearTimeout(d.stop)
      timers.delete(d.stop)
      d.stop = null
    }
    const target = level(wanted)
    if (d.id !== null) {
      d.howl.fade(d.howl.volume(d.id) as number, target, inMs, d.id)
    } else {
      const id = d.howl.play()
      d.id = id
      d.howl.volume(0, id)
      d.howl.fade(0, target, Math.max(inMs, 30), id)
    }
  }

  const duck = (depth: number): void => {
    if (depth <= 0 || playing === 'off') return
    const t = now()
    if (t < fadingUntil || t < duckedUntil) return
    const song = playing
    const d = decks.get(song)
    if (!d || d.id === null) return
    const id = d.id
    const full = level(song)
    const low = full * (1 - depth)
    duckedUntil = t + 700
    d.howl.fade(full, low, 50, id)
    later(160, () => {
      if (playing === song && d.id === id && now() >= fadingUntil) d.howl.fade(low, level(song), 520, id)
    })
  }

  // ------------------------------------------------------------ effects

  let cancelEcho: (() => void) | undefined
  function stopEcho() {
    cancelEcho?.()
    cancelEcho = undefined
  }
  const start = (cue: Cue): void => {
    if (!fx || fx.state() !== 'loaded' || sfxVolume <= 0) return
    const t = now()
    const { ok, cut } = voices.admit(cue, t)
    if (!ok) return
    for (const v of cut) {
      const h = fx
      h.fade(h.volume(v.id) as number, 0, 25, v.id)
      later(35, () => h.stop(v.id))
    }
    const s = specs[cue.sfx]
    const take = pick(cue.sfx, lastTake, Math.random)
    const rate = cue.rate * (1 + (Math.random() * 2 - 1) * s.spread)
    const id = fx.play(take)
    // Pooled sounds keep their last settings, so set every one each time.
    fx.volume(Math.min(1, s.gain * cue.gain * sfxVolume), id)
    fx.rate(rate, id)
    fx.stereo(cue.pan, id)
    voices.started(cue.sfx, id, t, (sprite[take]?.[1] ?? 1000) / rate)
  }

  // ------------------------------------------------------------ api

  return {
    unlock() {
      if (disposed) return
      if (!unlocked) {
        unlocked = true
        const defs: Record<string, [number, number]> = {}
        for (const [k, [at, ms]] of Object.entries(sprite)) defs[k] = [at, ms]
        fx = new Howl({ src: src('sfx'), sprite: defs, preload: true, onloaderror: warn('sfx') })
        // The wanted song loads first; the one after it follows once it is in.
        prefetch(wanted === 'off' ? 'menu' : wanted)
      }
      const ctx = Howler.ctx as AudioContext | undefined
      if (ctx) {
        if (ctx.state !== 'running') void ctx.resume().catch(() => undefined)
        // iOS also wants a sound started inside the gesture.
        try {
          const b = ctx.createBufferSource()
          b.buffer = ctx.createBuffer(1, 1, ctx.sampleRate)
          b.connect(ctx.destination)
          b.start(0)
        } catch {
          // Nothing to unlock with; Howler's own unlock handles the next gesture.
        }
      }
      apply()
    },

    volume(m, s) {
      music = curve(m)
      sfxVolume = curve(s)
      if (!sfxVolume) stopEcho()
      if (playing !== 'off') {
        const d = decks.get(playing)
        if (d && d.id !== null) {
          fadingUntil = now() + 60
          d.howl.fade(d.howl.volume(d.id) as number, level(playing), 50, d.id)
        }
      }
    },

    track(mode) {
      if (disposed) return
      if (mode === 'off' || mode === 'menu') stopEcho()
      wanted = mode
      apply()
    },

    ui(cue) {
      if (!unlocked || disposed) return
      start({ sfx: cue, gain: 1, pan: 0, rate: 1, source: 'ui' })
    },

    play(events, localId) {
      if (!unlocked || disposed || events.length === 0) return
      follow(listener, events, localId)
      const p = plan(events, localId, listener)
      if (p.echo) {
        stopEcho()
        cancelEcho = signal(p.echo, sfxVolume)
      }
      for (const c of p.cues) start(c)
      if (sfxVolume > 0 && p.duck > 0) duck(p.duck)
    },

    dispose() {
      if (disposed) return
      disposed = true
      stopEcho()
      for (const t of timers) clearTimeout(t)
      timers.clear()
      for (const d of decks.values()) d.howl.unload()
      decks.clear()
      fx?.unload()
      fx = null
      voices.clear()
    },
  }
}
