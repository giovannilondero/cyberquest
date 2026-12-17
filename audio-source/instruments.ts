// Synthesized instruments shared by the music and the sound effects.
// Each one renders a single hit or note into a destination buffer.

import {
  DcBlock,
  Osc,
  Pink,
  Rng,
  SR,
  Svf,
  TAU,
  clamp,
  env,
  mtof,
  panInto,
  sat,
  tube,
  type Stereo,
} from './dsp.ts'

const mono = (seconds: number): Float32Array => new Float32Array(Math.max(1, Math.ceil(seconds * SR)))

// ---------------------------------------------------------------- drums

export interface KickOpts {
  pitch?: number // start frequency
  end?: number // resting frequency
  sweep?: number // pitch drop time constant
  decay?: number
  click?: number
  drive?: number
  tone?: number // low pass on the result
}

export const kick = (dst: Stereo, at: number, gain: number, o: KickOpts = {}, seed = 1): void => {
  const pitch = o.pitch ?? 210
  const end = o.end ?? 50
  const sweep = o.sweep ?? 0.03
  const decay = o.decay ?? 0.32
  const click = o.click ?? 0.5
  const drive = o.drive ?? 2.2
  const len = decay * 5 + 0.05
  const out = mono(len)
  const rng = new Rng(seed)
  const hp = new Svf().set(2500, 0.7)
  const lp = new Svf().set(o.tone ?? 9000, 0.7)
  let ph = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    const f = end + (pitch - end) * Math.exp(-t / sweep) + 600 * Math.exp(-t / 0.002)
    ph += f / SR
    const amp = t < 0.004 ? t / 0.004 : Math.exp(-(t - 0.004) / decay) * (0.75 + 0.25 * Math.exp(-t / 0.05))
    let x = Math.sin(TAU * ph) * amp
    x += hp.high(rng.bi()) * Math.exp(-t / 0.004) * click
    x = sat(x, drive)
    out[i] = lp.low(x)
  }
  panInto(dst, out, at, gain, 0)
}

export interface SnareOpts {
  tone?: number // body frequency
  snap?: number // noise decay
  body?: number
  noise?: number
  drive?: number
  bright?: number
}

export const snare = (dst: Stereo, at: number, gain: number, o: SnareOpts = {}, seed = 2, pan = 0): void => {
  const tone = o.tone ?? 185
  const snap = o.snap ?? 0.16
  const len = snap * 6 + 0.05
  const out = mono(len)
  const rng = new Rng(seed)
  const bp = new Svf().set(o.bright ?? 3800, 0.8)
  const hp = new Svf().set(900, 0.7)
  let p1 = 0
  let p2 = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    const f = tone * (1 + 0.6 * Math.exp(-t / 0.01))
    p1 += f / SR
    p2 += (f * 1.78) / SR
    const body =
      (Math.sin(TAU * p1) * 0.8 + Math.sin(TAU * p2) * 0.4) * env.ad(t, 0.001, 0.07) * (o.body ?? 1)
    const n = rng.bi()
    const noise = (bp.band(n) * 1.6 + hp.high(n) * 0.5) * env.ad(t, 0.0015, snap) * (o.noise ?? 1)
    out[i] = sat(body + noise, o.drive ?? 1.8)
  }
  panInto(dst, out, at, gain, pan)
}

export const clap = (dst: Stereo, at: number, gain: number, decay = 0.14, seed = 3, pan = 0): void => {
  const out = mono(decay * 6 + 0.05)
  const rng = new Rng(seed)
  const bp = new Svf().set(1400, 1.4)
  const bp2 = new Svf().set(2600, 1.2)
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    let e = 0
    for (const o of [0, 0.011, 0.022]) if (t >= o) e = Math.max(e, Math.exp(-(t - o) / 0.006))
    if (t >= 0.031) e = Math.max(e, Math.exp(-(t - 0.031) / decay))
    const n = rng.bi()
    out[i] = (bp.band(n) + bp2.band(n) * 0.6) * e * 1.8
  }
  panInto(dst, out, at, gain, pan)
}

const hatFreqs = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0]

export const hat = (
  dst: Stereo,
  at: number,
  gain: number,
  decay = 0.045,
  seed = 4,
  pan = 0,
  bright = 8500,
): void => {
  const out = mono(decay * 7 + 0.02)
  const rng = new Rng(seed)
  const oscs = hatFreqs.map((_, i) => new Osc(i * 0.13))
  const bp = new Svf().set(bright, 1.2)
  const hp = new Svf().set(6500, 0.7)
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    let m = 0
    for (let k = 0; k < oscs.length; k++) m += oscs[k]!.square(hatFreqs[k]! * 1.9)
    const x = m * 0.12 + rng.bi() * 0.6
    out[i] = hp.high(bp.band(x) * 2) * env.ad(t, 0.0008, decay)
  }
  panInto(dst, out, at, gain, pan)
}

/** Large tom / industrial drum. */
export const tom = (
  dst: Stereo,
  at: number,
  gain: number,
  freq = 90,
  decay = 0.35,
  seed = 5,
  pan = 0,
): void => {
  const out = mono(decay * 5)
  const rng = new Rng(seed)
  const lp = new Svf().set(1800, 0.7)
  let ph = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    ph += (freq * (1 + 0.8 * Math.exp(-t / 0.03))) / SR
    const x = Math.sin(TAU * ph) * env.ad(t, 0.002, decay) + lp.low(rng.bi()) * env.ad(t, 0.001, 0.03) * 0.7
    out[i] = sat(x, 2.5)
  }
  panInto(dst, out, at, gain, pan)
}

/** Modal metal strike: pipes, anvils, girders. */
export const metal = (
  dst: Stereo,
  at: number,
  gain: number,
  freq = 320,
  decay = 1.2,
  seed = 6,
  pan = 0,
  inharm = 1,
): void => {
  const rng = new Rng(seed)
  const ratios = [1, 2.756 * inharm, 5.404 * inharm, 8.933 * inharm, 1.506 * inharm, 3.87 * inharm, 6.1]
  const modes = ratios.map((r, k) => ({
    f: freq * r * (1 + rng.bi() * 0.01),
    a: (k === 0 ? 0.7 : 0.25 + rng.next() * 0.5) / (1 + k * 0.25),
    d: (decay / Math.sqrt(r)) * (0.6 + rng.next() * 0.6),
    p: rng.next(),
  }))
  const out = mono(decay * 3.5 + 0.05)
  const strike = new Svf().set(clamp(freq * 6, 800, 12000), 0.9)
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    let x = 0
    for (const m of modes) {
      if (m.f > SR * 0.45) continue
      x += Math.sin(TAU * (m.p + m.f * t)) * m.a * Math.exp(-t / m.d)
    }
    x += strike.band(rng.bi()) * Math.exp(-t / 0.008) * 1.2
    out[i] = sat(x * env.ad(t, 0.0006, 99), 1.4)
  }
  panInto(dst, out, at, gain, pan)
}

/** Crash/cymbal wash. */
export const crash = (dst: Stereo, at: number, gain: number, decay = 1.4, seed = 8): void => {
  const rng = new Rng(seed)
  for (const side of [-0.6, 0.6]) {
    const out = mono(decay * 4)
    const oscs = hatFreqs.map((_, i) => new Osc(i * 0.21 + side))
    const bp = new Svf().set(7200, 0.8)
    const hp = new Svf().set(4200, 0.7)
    for (let i = 0; i < out.length; i++) {
      const t = i / SR
      let m = 0
      for (let k = 0; k < oscs.length; k++) m += oscs[k]!.square(hatFreqs[k]! * (1.35 + side * 0.03))
      const x = m * 0.1 + rng.bi() * 0.7
      out[i] = hp.high(bp.band(x) * 1.6) * env.ad(t, 0.002, decay) * (0.6 + 0.4 * Math.exp(-t / 0.15))
    }
    panInto(dst, out, at, gain, side)
  }
}

// ---------------------------------------------------------------- tonal

export interface Note {
  midi: number
  len: number // gate in seconds
}

/** Detuned saw stack, the core of pads, leads and basses. */
const sawStack = (oscs: Osc[], freq: number, detune: number): number => {
  let x = 0
  const n = oscs.length
  for (let k = 0; k < n; k++) {
    const d = n === 1 ? 0 : (k / (n - 1)) * 2 - 1
    x += oscs[k]!.saw(freq * Math.pow(2, (d * detune) / 1200))
  }
  return x / Math.sqrt(n)
}

export interface BassOpts {
  cutoff?: number
  envAmt?: number
  decay?: number
  drive?: number
  sub?: number
  detune?: number
  q?: number
  release?: number
  /** Optional cutoff modulation, multiplies the cutoff, t in seconds from note start. */
  wobble?: (t: number) => number
}

/** Reese style bass: two detuned saws plus a sine sub, filtered and driven. */
export const bass = (dst: Stereo, at: number, gain: number, n: Note, o: BassOpts = {}, seed = 10): void => {
  const f = mtof(n.midi)
  const rel = o.release ?? 0.05
  const out = mono(n.len + rel * 6)
  const rng = new Rng(seed)
  const oscs = [new Osc(rng.next()), new Osc(rng.next()), new Osc(rng.next())]
  const sub = new Osc(0)
  const flt = new Svf()
  const flt2 = new Svf()
  const dc = new DcBlock(25)
  const cut = o.cutoff ?? 500
  const amt = o.envAmt ?? 1800
  const dec = o.decay ?? 0.12
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    const a = env.asr(t, 0.003, n.len, rel)
    if (a < 1e-5 && t > n.len) break
    const c = (cut + amt * Math.exp(-t / dec)) * (o.wobble ? o.wobble(t) : 1)
    flt.set(c, o.q ?? 1.1)
    flt2.set(c * 1.2, 0.6)
    const s = sawStack(oscs, f, o.detune ?? 16)
    const x = flt2.low(flt.low(s))
    const y = tube(x * 1.3, o.drive ?? 2.5) * 0.8 + sub.sine(f) * (o.sub ?? 0.7)
    out[i] = dc.tick(y) * a
  }
  panInto(dst, out, at, gain, 0)
}

export interface PadOpts {
  attack?: number
  release?: number
  cutoff?: number
  voices?: number
  detune?: number
  /** Cutoff multiplier over absolute time, for loop-synced filter motion. */
  sweep?: (t: number) => number
  bright?: number
}

/** Wide supersaw pad, voices split between left and right. */
export const pad = (dst: Stereo, at: number, gain: number, n: Note, o: PadOpts = {}, seed = 20): void => {
  const f = mtof(n.midi)
  const rel = o.release ?? 1.6
  const len = n.len + rel * 5
  const rng = new Rng(seed + n.midi)
  const voices = o.voices ?? 6
  for (const side of [-1, 1]) {
    const out = mono(len)
    const oscs = Array.from({ length: voices }, () => new Osc(rng.next()))
    const flt = new Svf()
    const hp = new Svf().set(140, 0.7)
    const detune = (o.detune ?? 18) * (side < 0 ? 1 : 1.13)
    for (let i = 0; i < out.length; i++) {
      const t = i / SR
      const a = env.asr(t, o.attack ?? 1.2, n.len, rel)
      if ((i & 63) === 0) flt.set((o.cutoff ?? 1400) * (o.sweep ? o.sweep(at + t) : 1), 0.9)
      out[i] = hp.high(flt.low(sawStack(oscs, f, detune))) * a
    }
    panInto(dst, out, at, gain * 0.7, side * 0.85)
  }
}

export interface PluckOpts {
  decay?: number
  cutoff?: number
  envAmt?: number
  q?: number
  width?: number
}

export const pluck = (
  dst: Stereo,
  at: number,
  gain: number,
  n: Note,
  pan = 0,
  o: PluckOpts = {},
  seed = 30,
): void => {
  const f = mtof(n.midi)
  const dec = o.decay ?? 0.22
  const out = mono(Math.min(n.len, dec * 4) + dec * 4)
  const rng = new Rng(seed + n.midi)
  const a = new Osc(rng.next())
  const b = new Osc(rng.next())
  const flt = new Svf()
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    if ((i & 15) === 0)
      flt.set((o.cutoff ?? 350) + (o.envAmt ?? 5000) * Math.exp(-t / (dec * 0.35)), o.q ?? 2.2)
    const x = a.saw(f * 1.003) * 0.6 + b.square(f * 0.997, o.width ?? 0.3) * 0.5
    out[i] = flt.low(x) * env.ad(t, 0.002, dec) * (t > n.len ? Math.exp(-(t - n.len) / 0.05) : 1)
  }
  panInto(dst, out, at, gain, pan)
}

export interface LeadOpts {
  cutoff?: number
  q?: number
  drive?: number
  vibrato?: number
  release?: number
  attack?: number
  detune?: number
  /** Glide from this midi note at the start of the note. */
  from?: number
  glide?: number
}

/** Aggressive lead: detuned saws and a square an octave down, driven. */
export const lead = (
  dst: Stereo,
  at: number,
  gain: number,
  n: Note,
  pan = 0,
  o: LeadOpts = {},
  seed = 40,
): void => {
  const f0 = mtof(n.midi)
  const rel = o.release ?? 0.12
  const out = mono(n.len + rel * 6)
  const rng = new Rng(seed + n.midi)
  const oscs = [new Osc(rng.next()), new Osc(rng.next()), new Osc(rng.next())]
  const sq = new Osc(rng.next())
  const flt = new Svf()
  const fromF = o.from !== undefined ? mtof(o.from) : f0
  const glide = o.glide ?? 0.04
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    const vib = 1 + (o.vibrato ?? 0.006) * Math.sin(TAU * 5.5 * t) * clamp((t - 0.18) / 0.3, 0, 1)
    const f = (f0 + (fromF - f0) * Math.exp(-t / glide)) * vib
    if ((i & 15) === 0) flt.set((o.cutoff ?? 2600) * (1 + 1.5 * Math.exp(-t / 0.08)), o.q ?? 1.4)
    const x = sawStack(oscs, f, o.detune ?? 14) + sq.square(f * 0.5, 0.5) * 0.35
    out[i] = tube(flt.low(x), o.drive ?? 2.2) * env.asr(t, o.attack ?? 0.006, n.len, rel)
  }
  panInto(dst, out, at, gain, pan)
}

/** Cinematic "braam": brassy saws opening up, heavily driven. */
export const braam = (
  dst: Stereo,
  at: number,
  gain: number,
  midis: number[],
  len: number,
  seed = 50,
): void => {
  const rng = new Rng(seed)
  for (const side of [-1, 1]) {
    const out = mono(len + 2.5)
    for (const m of midis) {
      const f = mtof(m)
      const oscs = Array.from({ length: 4 }, () => new Osc(rng.next()))
      const flt = new Svf()
      for (let i = 0; i < out.length; i++) {
        const t = i / SR
        if ((i & 31) === 0) flt.set(120 + 1900 * clamp(t / 0.35, 0, 1) * Math.exp(-t / 2.2), 1.6)
        const x = sawStack(oscs, f * (1 + side * 0.0015), 22)
        out[i]! += flt.low(x) * env.asr(t, 0.05, len, 0.6)
      }
    }
    const dc = new DcBlock(30)
    for (let i = 0; i < out.length; i++) out[i] = dc.tick(tube(out[i]! * 0.9, 3.2))
    panInto(dst, out, at, gain * 0.75, side * 0.7)
  }
}

const vowels: Record<'a' | 'o' | 'u', number[]> = {
  a: [730, 1090, 2440],
  o: [570, 840, 2410],
  u: [300, 870, 2240],
}

/** Dark choir: saw voices through vowel formants. */
export const choir = (
  dst: Stereo,
  at: number,
  gain: number,
  n: Note,
  vowel: 'a' | 'o' | 'u' = 'o',
  seed = 60,
): void => {
  const f = mtof(n.midi)
  const rel = 1.4
  const rng = new Rng(seed + n.midi)
  for (const side of [-1, 1]) {
    const out = mono(n.len + rel * 5)
    const oscs = Array.from({ length: 5 }, () => new Osc(rng.next()))
    const forms = vowels[vowel].map((ff) => new Svf().set(ff, 7))
    const breath = new Pink(seed + side)
    for (let i = 0; i < out.length; i++) {
      const t = i / SR
      const vib = 1 + 0.004 * Math.sin(TAU * (4.6 + side * 0.3) * t + side)
      const s = sawStack(oscs, f * vib, 24) + breath.next() * 0.3
      let y = 0
      for (let k = 0; k < forms.length; k++) y += forms[k]!.band(s) * (k === 0 ? 1 : k === 1 ? 0.6 : 0.25)
      out[i] = y * env.asr(t, 0.9, n.len, rel)
    }
    panInto(dst, out, at, gain, side * 0.75)
  }
}

/** Rising noise and pitch sweep that leads into a section. */
export const riser = (
  dst: Stereo,
  at: number,
  gain: number,
  len: number,
  seed = 70,
  from = 300,
  to = 7000,
): void => {
  const rng = new Rng(seed)
  for (const side of [-1, 1]) {
    const out = mono(len + 0.05)
    const flt = new Svf()
    const osc = new Osc(rng.next())
    for (let i = 0; i < out.length; i++) {
      const t = i / SR
      const u = t / len
      const c = from * Math.pow(to / from, u * u)
      if ((i & 15) === 0) flt.set(c, 3)
      const x = flt.band(rng.bi()) * 1.5 + osc.saw(c * 0.25 * (1 + side * 0.01)) * 0.12
      out[i] = x * u * u * (u > 0.98 ? (1 - u) / 0.02 : 1)
    }
    panInto(dst, out, at, gain, side * 0.8)
  }
}

/** Sub boom for impacts and section downbeats. */
export const boom = (dst: Stereo, at: number, gain: number, decay = 1.2, freq = 42, seed = 80): void => {
  const out = mono(decay * 5)
  const rng = new Rng(seed)
  const lp = new Svf().set(400, 0.7)
  let ph = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    ph += (freq * (1 + 1.6 * Math.exp(-t / 0.08))) / SR
    const x =
      Math.sin(TAU * ph) * env.ad(t, 0.004, decay) + lp.low(rng.bi()) * env.ad(t, 0.002, decay * 0.5) * 0.8
    out[i] = sat(x, 1.8)
  }
  panInto(dst, out, at, gain, 0)
}
