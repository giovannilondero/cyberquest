// A loop rendering session: events are written twice, one loop apart, and the
// second pass is kept. Reverb tails, delays and compressors are then already in
// their steady state at the loop start, so the loop has no seam.

import { writeFileSync } from 'node:fs'
import {
  Biquad,
  DcBlock,
  Pink,
  Reverb,
  SR,
  compress,
  db,
  eqStereo,
  limit,
  rms,
  pingPong,
  scale,
  stereo,
  tube,
  wav,
  width,
  type Stereo,
} from './dsp.ts'

export interface BusSpec {
  gain: number
  verb?: number
  delay?: number
  /** Sidechain depth from the kick, 0..1. */
  duck?: number
  width?: number
  eq?: () => Biquad[]
  drive?: number
}

export interface MasterSpec {
  verbSize: number
  verbDecay: number
  verbDamp?: number
  delayBeats: number
  delayFeedback: number
  delayLowpass?: number
  duckRelease?: number
  /** Target average RMS of the loop, in dBFS, before the limiter. */
  targetDb: number
  glueDb?: number
}

export class Session {
  readonly bpm: number
  readonly bars: number
  /** Loop length in seconds, a whole number of samples. */
  readonly L: number
  readonly n: number
  readonly total: number
  readonly buses = new Map<string, Stereo>()
  readonly kicks: number[] = []

  constructor(bpm: number, bars: number, tail = 8) {
    this.bpm = bpm
    this.bars = bars
    this.n = Math.round(((bars * 4 * 60) / bpm) * SR)
    this.L = this.n / SR
    this.total = this.L * 2 + tail
  }

  /** Seconds of `beats` quarter notes. */
  b(beats: number): number {
    return (beats * 60) / this.bpm
  }

  bus(name: string): Stereo {
    let s = this.buses.get(name)
    if (!s) {
      s = stereo(this.total)
      this.buses.set(name, s)
    }
    return s
  }

  /** Calls `write` with the start time of each of the two passes. */
  passes(write: (at: number) => void): void {
    write(0)
    write(this.L)
  }

  /** A continuous mono noise source that repeats every loop exactly. */
  loopNoise(seed: number, pink = true): (i: number) => number {
    const table = new Float32Array(this.n)
    const p = new Pink(seed)
    for (let i = 0; i < this.n; i++) table[i] = pink ? p.next() : p.rng.bi()
    return (i) => table[i % this.n]!
  }

  /** Sine LFO, 0..1, with a whole number of cycles per loop. */
  lfo(cycles: number, phase = 0): (t: number) => number {
    return (t) => 0.5 + 0.5 * Math.sin((2 * Math.PI * cycles * t) / this.L + phase)
  }

  private duckCurve(release: number): Float32Array {
    const g = new Float32Array(Math.ceil(this.total * SR))
    const len = Math.round(release * 5 * SR)
    for (const k of this.kicks) {
      const o = Math.round(k * SR)
      for (let i = 0; i < len && o + i < g.length; i++) {
        const t = i / SR
        const e = t < 0.004 ? t / 0.004 : Math.exp(-(t - 0.004) / release)
        if (e > g[o + i]!) g[o + i] = e
      }
    }
    return g
  }

  mix(specs: Record<string, BusSpec>, m: MasterSpec): Stereo {
    const out = stereo(this.total)
    const verbSend = stereo(this.total)
    const delaySend = stereo(this.total)
    const curve = this.duckCurve(m.duckRelease ?? 0.11)
    const stems = process.env['STEMS']
    for (const [name, buf] of this.buses) {
      if (stems)
        writeFileSync(
          `${stems}/${name}.wav`,
          wav({ l: buf.l.subarray(this.n, this.n * 2), r: buf.r.subarray(this.n, this.n * 2) }),
        )
      const s = specs[name]
      if (!s) throw new Error(`no mix settings for bus ${name}`)
      if (s.eq) eqStereo(buf, s.eq)
      if (s.drive) {
        const dl = new DcBlock(20)
        const dr = new DcBlock(20)
        for (let i = 0; i < buf.l.length; i++) {
          buf.l[i] = dl.tick(tube(buf.l[i]!, s.drive))
          buf.r[i] = dr.tick(tube(buf.r[i]!, s.drive))
        }
      }
      if (s.width !== undefined) width(buf, s.width)
      const duck = s.duck ?? 0
      for (let i = 0; i < buf.l.length; i++) {
        const g = s.gain * (1 - duck * curve[i]!)
        const l = buf.l[i]! * g
        const r = buf.r[i]! * g
        out.l[i]! += l
        out.r[i]! += r
        if (s.verb) {
          verbSend.l[i]! += l * s.verb
          verbSend.r[i]! += r * s.verb
        }
        if (s.delay) {
          delaySend.l[i]! += l * s.delay
          delaySend.r[i]! += r * s.delay
        }
      }
    }
    // Delay feeds the reverb a little, so echoes sit in the same room.
    const echoes = stereo(this.total)
    pingPong(delaySend, echoes, this.b(m.delayBeats), m.delayFeedback, 1, m.delayLowpass ?? 3800)
    for (let i = 0; i < out.l.length; i++) {
      out.l[i]! += echoes.l[i]!
      out.r[i]! += echoes.r[i]!
      verbSend.l[i]! += echoes.l[i]! * 0.3
      verbSend.r[i]! += echoes.r[i]! * 0.3
    }
    const verb = new Reverb(m.verbSize, m.verbDecay, m.verbDamp ?? 5500, 0.025, 11)
    verb.process(verbSend.l, verbSend.r, out.l, out.r, 1)

    // Master: clean lows, glue, a touch of air, then level and limit.
    eqStereo(out, () => [
      Biquad.make('hp', 28, 0.7),
      Biquad.make('lowshelf', 70, 0.7, 1.5),
      Biquad.make('peak', 320, 0.9, -1.5),
      Biquad.make('highshelf', 9000, 0.7, 1.5),
    ])
    // Dynamics run over both passes so their state is settled at the seam.
    const second = (): Stereo => ({
      l: out.l.subarray(this.n, this.n * 2),
      r: out.r.subarray(this.n, this.n * 2),
    })
    scale(out, db(m.targetDb) / Math.max(1e-6, rms(second())))
    compress(out, m.glueDb ?? -10, 2.5, 0.012, 0.18, 0)
    scale(out, db(m.targetDb) / Math.max(1e-6, rms(second())))
    limit(out, -1.2, 0.004, 0.09)
    return { l: out.l.slice(this.n, this.n * 2), r: out.r.slice(this.n, this.n * 2) }
  }
}
