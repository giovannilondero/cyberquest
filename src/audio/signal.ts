import { Howler } from 'howler'
import type { StoryCue } from '../story.ts'

// Frequencies in Hz, peak gain and seconds to decay by 60 dB. The pipe rings
// above the impact. At home the same rhythm lands on wood and dies quickly.
type Partial = readonly [number, number, number]
const pipe: readonly Partial[] = [
  [238, 0.26, 0.53],
  [617, 0.17, 0.42],
  [936, 0.11, 0.26],
  [1429, 0.09, 0.16],
  [2438, 0.06, 0.055],
]
const door: readonly Partial[] = [
  [139, 0.34, 0.2],
  [263, 0.22, 0.155],
  [469, 0.15, 0.12],
  [806, 0.1, 0.05],
  [1328, 0.07, 0.032],
]
const bell: readonly Partial[] = [
  [147, 0.18, 4],
  [294, 0.14, 3.5],
  [297, 0.06, 3.1],
  [349, 0.1, 2.8],
  [440, 0.08, 2.2],
  [596, 0.07, 1.6],
  [811, 0.055, 1],
]
const radio: readonly Partial[] = [
  [587, 0.22, 0.43],
  [1174, 0.11, 0.24],
  [1812, 0.07, 0.11],
  [2513, 0.035, 0.055],
]

interface Strike {
  at: number
  tones: readonly Partial[]
  gain: number
  pitch: number
}
function strike(at: number, tones: readonly Partial[], gain = 1, pitch = 1): Strike {
  return { at, tones, gain, pitch }
}

// Two quick taps, a pause, the third. The battle response compresses the
// rhythm to fit a dash and outlines D–A–D against the score in D minor.
export function score(cue: StoryCue | 1 | 2 | 3): Strike[] {
  switch (cue) {
    case 1:
      return [strike(0, radio)]
    case 2:
      return [strike(0, radio, 1, 1.5)]
    case 3:
      return [strike(0, radio), strike(0.105, radio, 0.85, 1.5), strike(0.46, radio, 1.1, 2)]
    case 'toll':
      return [strike(0.3, bell, 0.42, 0.75)]
    case 'bell':
      return [strike(0.2, bell)]
    case 'reply':
      // The tower plays a recording. The living answer from the marsh adds a fourth beat.
      return [
        strike(0.24, pipe, 0.55),
        strike(0.47, pipe, 0.41),
        strike(1.27, pipe, 0.58),
        strike(2.12, pipe, 0.8, 1.23),
        strike(2.36, pipe, 0.67, 1.22),
        strike(3.14, pipe, 0.91, 1.23),
        strike(3.4, pipe, 1, 1.24),
      ]
    case 'knocks':
    case 'door': {
      const material = cue === 'door' ? door : pipe
      return [strike(0.45, material), strike(0.68, material, 0.76, 0.99), strike(1.48, material, 1.05, 1.01)]
    }
  }
}

export function signal(cue: StoryCue | 1 | 2 | 3, gain: number, elapsed = 0) {
  const ctx = Howler.ctx
  if (!gain || !ctx || !Howler.masterGain || ctx.state !== 'running') return
  const bus = ctx.createGain()
  bus.gain.value = gain
  bus.connect(Howler.masterGain)
  const start = ctx.currentTime
  const notes: OscillatorNode[] = []
  for (const hit of score(cue)) {
    if (hit.at < elapsed) continue
    const at = start + hit.at - elapsed
    for (const [hz, peak, decay] of hit.tones) {
      const oscillator = ctx.createOscillator()
      const envelope = ctx.createGain()
      oscillator.frequency.value = hz * hit.pitch
      envelope.gain.setValueAtTime(0, at)
      envelope.gain.linearRampToValueAtTime(peak * hit.gain, at + 0.003)
      envelope.gain.exponentialRampToValueAtTime(0.001 * peak * hit.gain, at + decay)
      oscillator.connect(envelope).connect(bus)
      oscillator.start(at)
      oscillator.stop(at + decay)
      notes.push(oscillator)
    }
  }
  // Fade a ringing note before cutting it. Cancel future strikes too, so
  // skipping a scene or pausing between taps never leaves a delayed sound.
  return () => {
    bus.gain.setTargetAtTime(0, ctx.currentTime, 0.003)
    for (const note of notes) note.stop(ctx.currentTime + 0.02)
  }
}
