// Sound effect recipes. Each recipe renders one take from a seed; the build
// renders several takes of the frequent sounds so repeats never sound cloned.

import {
  Biquad,
  DcBlock,
  Osc,
  Reverb,
  Rng,
  SR,
  Svf,
  TAU,
  clamp,
  crush,
  env,
  eqStereo,
  mtof,
  panInto,
  sat,
  stereo,
  tube,
  type Stereo,
} from './dsp.ts'
import { boom, braam, lead, metal, pad, pluck } from './instruments.ts'

const mono = (seconds: number): Float32Array => new Float32Array(Math.ceil(seconds * SR))

const room = (s: Stereo, wet: number, size: number, decay: number, damp = 6000, seed = 3): void => {
  const v = new Reverb(size, decay, damp, 0.008, seed)
  const inL = s.l.slice()
  const inR = s.r.slice()
  v.process(inL, inR, s.l, s.r, wet)
}

/** Drives a whole buffer through saturation, removing DC. */
const drive = (s: Stereo, amount: number): void => {
  const dl = new DcBlock(20)
  const dr = new DcBlock(20)
  for (let i = 0; i < s.l.length; i++) {
    s.l[i] = dl.tick(tube(s.l[i]!, amount))
    s.r[i] = dr.tick(tube(s.r[i]!, amount))
  }
}

/** Sine with an exponential pitch drop: the body of every impact. */
const thump = (len: number, from: number, to: number, sweep: number, decay: number): Float32Array => {
  const out = mono(len)
  let ph = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    ph += (to + (from - to) * Math.exp(-t / sweep)) / SR
    out[i] = Math.sin(TAU * ph) * env.ad(t, 0.0015, decay)
  }
  return out
}

/** Filtered noise with its own envelope; cutoff can sweep. */
const noise = (
  rng: Rng,
  len: number,
  type: 'low' | 'band' | 'high',
  freq: (t: number) => number,
  q: number,
  amp: (t: number) => number,
): Float32Array => {
  const out = mono(len)
  const f = new Svf()
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    if ((i & 7) === 0) f.set(freq(t), q)
    const x = rng.bi()
    out[i] = (type === 'low' ? f.low(x) : type === 'band' ? f.band(x) : f.high(x)) * amp(t)
  }
  return out
}

/** Random electric sparks: sparse decaying impulses through a high pass. */
const crackle = (rng: Rng, len: number, density: (t: number) => number, bright = 3000): Float32Array => {
  const out = mono(len)
  const hp = new Svf().set(bright, 0.8)
  let e = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    if (rng.next() < density(t) / SR) e = rng.range(0.4, 1)
    e *= 0.9965
    out[i] = hp.high(rng.bi() * e)
  }
  return out
}

const add = (s: Stereo, m: Float32Array, gain = 1, pan = 0, at = 0): void => panInto(s, m, at, gain, pan)

// ---------------------------------------------------------------- weapons

export const rifle = (seed: number): Stereo => {
  const r = new Rng(seed)
  const p = r.range(0.95, 1.06)
  const s = stereo(0.55)
  add(
    s,
    noise(
      r,
      0.02,
      'high',
      () => 3000,
      0.7,
      (t) => Math.exp(-t / 0.0025),
    ),
    0.9,
  )
  add(
    s,
    noise(
      r,
      0.12,
      'band',
      () => 1900 * p,
      0.9,
      (t) => env.ad(t, 0.0005, 0.022),
    ),
    1.3,
    -0.1,
  )
  add(
    s,
    noise(
      r,
      0.06,
      'band',
      () => 4800 * p,
      1.2,
      (t) => env.ad(t, 0.0003, 0.01),
    ),
    0.7,
    0.1,
  )
  add(s, thump(0.2, 190 * p, 55, 0.012, 0.05), 1.1)
  add(
    s,
    noise(
      r,
      0.25,
      'low',
      () => 320,
      0.8,
      (t) => env.ad(t, 0.002, 0.07),
    ),
    0.7,
  )
  metal(s, 0.004, 0.12, 2100 * p, 0.05, seed + 1, 0.2, 1.1)
  drive(s, 2.8)
  // Slapback off nearby walls.
  const src = s.l.slice()
  const d = Math.round(0.033 * SR)
  const lp = new Svf().set(2500, 0.7)
  for (let i = 0; i + d < s.l.length; i++) s.r[i + d]! += lp.low(src[i]!) * 0.22
  room(s, 0.22, 0.55, 0.5, 5000, seed)
  return s
}

export const shotgun = (seed: number): Stereo => {
  const r = new Rng(seed)
  const p = r.range(0.94, 1.05)
  const s = stereo(1.1)
  add(
    s,
    noise(
      r,
      0.03,
      'high',
      () => 2200,
      0.7,
      (t) => Math.exp(-t / 0.004),
    ),
    1,
  )
  add(
    s,
    noise(
      r,
      0.3,
      'low',
      (t) => 300 + 5000 * Math.exp(-t / 0.03),
      0.8,
      (t) => env.ad(t, 0.001, 0.09),
    ),
    1.6,
  )
  add(
    s,
    noise(
      r,
      0.2,
      'band',
      () => 1150 * p,
      0.8,
      (t) => env.ad(t, 0.0008, 0.04),
    ),
    1.1,
    -0.15,
  )
  add(s, thump(0.4, 150 * p, 42, 0.02, 0.12), 1.3)
  for (let k = 0; k < 6; k++)
    add(
      s,
      noise(
        r,
        0.05,
        'band',
        () => r.range(2500, 6000),
        2,
        (t) => env.ad(t, 0.0005, 0.006),
      ),
      0.25,
      r.bi() * 0.7,
      r.range(0.002, 0.03),
    )
  metal(s, 0.01, 0.08, 1500 * p, 0.08, seed + 3, -0.2)
  drive(s, 3.2)
  room(s, 0.3, 0.8, 0.9, 4500, seed)
  return s
}

export const rail = (seed: number): Stereo => {
  const r = new Rng(seed)
  const p = r.range(0.96, 1.04)
  const s = stereo(1.3)
  add(
    s,
    noise(
      r,
      0.02,
      'high',
      () => 4000,
      0.7,
      (t) => Math.exp(-t / 0.003),
    ),
    1,
  )
  // The "zhew": a saw diving through a resonant band pass that follows it.
  const z = mono(0.6)
  const o = new Osc(0)
  const bp = new Svf()
  for (let i = 0; i < z.length; i++) {
    const t = i / SR
    const f = 160 + 2600 * p * Math.exp(-t / 0.07)
    if ((i & 7) === 0) bp.set(f * 2.2, 5)
    z[i] = bp.band(o.saw(f)) * env.ad(t, 0.0008, 0.12)
  }
  add(s, z, 1.3)
  // Ringing coil with tremolo.
  const ring = mono(1)
  for (let i = 0; i < ring.length; i++) {
    const t = i / SR
    ring[i] =
      (Math.sin(TAU * 3150 * p * t) * 0.6 + Math.sin(TAU * 4720 * p * t) * 0.3) *
      env.ad(t, 0.002, 0.18) *
      (0.6 + 0.4 * Math.sin(TAU * 38 * t))
  }
  add(s, ring, 0.35, 0.2)
  add(s, thump(0.4, 120, 45, 0.02, 0.1), 1.1)
  add(
    s,
    crackle(r, 0.7, (t) => 900 * Math.exp(-t / 0.15), 2500),
    0.35,
    -0.2,
  )
  for (let i = 0; i < s.l.length; i++) {
    s.l[i] = crush(s.l[i]!, 9)
    s.r[i] = crush(s.r[i]!, 9)
  }
  drive(s, 2.2)
  room(s, 0.35, 1, 1.1, 7000, seed)
  return s
}

export const plasma = (seed: number): Stereo => {
  const r = new Rng(seed)
  const p = r.range(0.94, 1.06)
  const s = stereo(0.7)
  const m = mono(0.45)
  let cp = 0
  let mp = 0
  const lp = new Svf()
  const saw = new Osc(0)
  for (let i = 0; i < m.length; i++) {
    const t = i / SR
    const f = (95 + 260 * Math.exp(-t / 0.06)) * p * (1 + 0.04 * Math.sin(TAU * 32 * t))
    mp += (f * 1.5) / SR
    cp += f / SR
    const idx = 0.6 + 4 * Math.exp(-t / 0.05)
    const fm = Math.sin(TAU * cp + idx * Math.sin(TAU * mp))
    if ((i & 7) === 0) lp.set(200 + 3800 * Math.exp(-t / 0.05), 3)
    m[i] = (fm * 0.8 + lp.low(saw.saw(f * 0.5)) * 0.6) * env.ad(t, 0.002, 0.1)
  }
  add(s, m, 1.1)
  add(
    s,
    noise(
      r,
      0.08,
      'band',
      () => 2400,
      1,
      (t) => env.ad(t, 0.0005, 0.012),
    ),
    0.6,
  )
  add(s, thump(0.2, 170, 60, 0.015, 0.05), 0.7)
  drive(s, 2)
  room(s, 0.25, 0.7, 0.6, 5000, seed)
  return s
}

export const hostile = (seed: number): Stereo => {
  const r = new Rng(seed)
  const p = r.range(0.9, 1.1)
  const s = stereo(0.5)
  add(
    s,
    noise(
      r,
      0.3,
      'band',
      (t) => (420 + 900 * Math.exp(-t / 0.05)) * p,
      4,
      (t) => env.ad(t, 0.003, 0.06),
    ),
    1.6,
  )
  const sq = new Osc(0)
  const m = mono(0.2)
  for (let i = 0; i < m.length; i++) {
    const t = i / SR
    m[i] = sq.square((70 + 90 * Math.exp(-t / 0.03)) * p, 0.3) * env.ad(t, 0.002, 0.04)
  }
  add(s, m, 0.4)
  add(
    s,
    crackle(r, 0.25, (t) => 1500 * Math.exp(-t / 0.05), 1800),
    0.3,
  )
  drive(s, 2.5)
  room(s, 0.2, 0.6, 0.5, 4000, seed)
  return s
}

// ---------------------------------------------------------------- impacts

export const hit = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(0.4)
  metal(s, 0, 0.35, r.range(800, 1500), 0.07, seed, r.bi() * 0.3, r.range(0.95, 1.1))
  add(
    s,
    noise(
      r,
      0.05,
      'band',
      () => r.range(2500, 3800),
      1,
      (t) => env.ad(t, 0.0003, 0.012),
    ),
    1,
  )
  add(s, thump(0.12, 220, 90, 0.01, 0.03), 0.7)
  const c = noise(
    r,
    0.1,
    'low',
    () => 3500,
    0.7,
    (t) => env.ad(t, 0.001, 0.025),
  )
  for (let i = 0; i < c.length; i++) c[i] = crush(c[i]!, 4)
  add(s, c, 0.6)
  drive(s, 2.4)
  room(s, 0.15, 0.4, 0.3, 5000, seed)
  return s
}

export const confirm = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(0.1)
  const m = mono(0.08)
  const f = r.range(3000, 3300)
  for (let i = 0; i < m.length; i++) {
    const t = i / SR
    m[i] =
      Math.sin(TAU * f * t) * env.ad(t, 0.0005, 0.018) +
      Math.sin(TAU * f * 1.5 * t) * env.ad(t, 0.0003, 0.006) * 0.5
  }
  add(s, m, 0.8)
  add(
    s,
    noise(
      r,
      0.01,
      'high',
      () => 6000,
      0.7,
      (t) => Math.exp(-t / 0.0008),
    ),
    0.5,
  )
  return s
}

export const hurt = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(0.8)
  add(s, thump(0.4, 110, 40, 0.02, 0.12), 1.4)
  metal(s, 0.002, 0.45, r.range(280, 360), 0.3, seed, r.bi() * 0.3, 0.98)
  const c = noise(
    r,
    0.25,
    'low',
    (t) => 600 + 2400 * Math.exp(-t / 0.03),
    1.2,
    (t) => env.ad(t, 0.001, 0.06),
  )
  for (let i = 0; i < c.length; i++) c[i] = crush(c[i]!, 3)
  add(s, c, 0.9)
  // Stutter: the suit's electronics glitch for a moment.
  const g = mono(0.3)
  const o = new Osc(0)
  for (let i = 0; i < g.length; i++) {
    const t = i / SR
    const gate = Math.floor(t / 0.018) % 2 === 0 ? 1 : 0
    g[i] = o.square(r.range(0.97, 1.03) * 210, 0.5) * gate * env.ad(t - 0.05, 0.002, 0.07)
  }
  add(s, g, 0.12, 0.2)
  drive(s, 3)
  room(s, 0.15, 0.5, 0.4, 4000, seed)
  return s
}

/** Local only: the suit's damage warning. */
export const warn = (): Stereo => {
  const s = stereo(0.45)
  const m = mono(0.4)
  const o = new Osc(0)
  const bp = new Svf().set(1500, 1.5)
  for (let i = 0; i < m.length; i++) {
    const t = i / SR
    const f = t < 0.11 ? 988 : 740
    const e = t < 0.11 ? env.asr(t, 0.003, 0.08, 0.01) : env.asr(t - 0.13, 0.003, 0.1, 0.04)
    m[i] = sat(bp.band(o.square(f, 0.5)) * 2, 2) * e
  }
  add(s, m, 0.8)
  room(s, 0.15, 0.3, 0.3)
  return s
}

export const kill = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(1.6)
  add(s, thump(0.6, 95, 34, 0.03, 0.2), 1.4)
  add(
    s,
    noise(
      r,
      0.8,
      'low',
      (t) => 250 + 6500 * Math.exp(-t / 0.05),
      0.9,
      (t) => env.ad(t, 0.002, 0.16),
    ),
    1.5,
  )
  add(
    s,
    noise(
      r,
      0.05,
      'high',
      () => 2500,
      0.7,
      (t) => Math.exp(-t / 0.004),
    ),
    0.8,
  )
  add(
    s,
    crackle(r, 1, (t) => 600 * Math.exp(-t / 0.2), 2200),
    0.4,
    r.bi() * 0.4,
  )
  for (let k = 0; k < 4; k++)
    metal(s, r.range(0.04, 0.45), r.range(0.04, 0.1), r.range(900, 3200), 0.06, seed + k, r.bi() * 0.8)
  metal(s, 0, 0.18, r.range(160, 240), 0.4, seed + 9, 0, 1.05)
  drive(s, 2.6)
  room(s, 0.3, 0.9, 1.0, 4500, seed)
  return s
}

export const blast = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(3.2)
  add(s, thump(1.6, 70, 26, 0.06, 0.55), 1.6)
  add(
    s,
    noise(
      r,
      2,
      'low',
      (t) => 140 + 7000 * Math.exp(-t / 0.08),
      0.8,
      (t) => env.ad(t, 0.004, 0.45),
    ),
    1.4,
    -0.15,
  )
  add(
    s,
    noise(
      r,
      2,
      'low',
      (t) => 140 + 6500 * Math.exp(-t / 0.09),
      0.8,
      (t) => env.ad(t, 0.006, 0.5),
    ),
    1.4,
    0.15,
  )
  add(
    s,
    noise(
      r,
      0.08,
      'high',
      () => 1800,
      0.7,
      (t) => Math.exp(-t / 0.006),
    ),
    1,
  )
  add(
    s,
    crackle(r, 2.4, (t) => 500 * Math.exp(-t / 0.6), 1500),
    0.5,
    -0.4,
  )
  add(
    s,
    crackle(r, 2.4, (t) => 400 * Math.exp(-t / 0.7), 2500),
    0.4,
    0.4,
  )
  for (let k = 0; k < 7; k++)
    metal(s, r.range(0.1, 1.2), r.range(0.03, 0.08), r.range(700, 3500), 0.07, seed + k, r.bi() * 0.9)
  drive(s, 3)
  room(s, 0.45, 1.4, 2.2, 3500, seed)
  return s
}

export const graze = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(0.4)
  const dir = r.next() < 0.5 ? -1 : 1
  const len = 0.26
  for (const side of [-1, 1]) {
    const m = noise(
      r,
      len,
      'band',
      (t) => 1100 + 3200 * Math.exp(-t / 0.07),
      6,
      (t) => Math.pow(Math.sin(Math.PI * clamp(t / len, 0, 1)), 3),
    )
    const wh = mono(len)
    for (let i = 0; i < wh.length; i++) {
      const t = i / SR
      wh[i] =
        Math.sin(TAU * (1300 * t + 1400 * 0.07 * (1 - Math.exp(-t / 0.07)))) *
        Math.pow(Math.sin((Math.PI * t) / len), 4) *
        0.25
    }
    // Pan travels across: louder on the starting side first.
    const g = side === dir ? 1 : 0.55
    add(s, m, g * 1.2, side * 0.8)
    add(s, wh, g * 0.6, side * 0.8)
  }
  room(s, 0.15, 0.4, 0.4)
  return s
}

// ---------------------------------------------------------------- abilities

export const dash = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(0.7)
  const len = 0.42
  const bell = (t: number): number =>
    Math.pow(Math.sin(Math.PI * clamp(t / len, 0, 1)), 2) * Math.exp(-t / 0.25)
  add(
    s,
    noise(r, len, 'band', (t) => 500 + 2600 * Math.sin(Math.PI * clamp(t / len, 0, 1)), 2, bell),
    1.5,
    -0.4,
  )
  add(
    s,
    noise(r, len, 'band', (t) => 600 + 2300 * Math.sin(Math.PI * clamp(t / len + 0.08, 0, 1)), 2, bell),
    1.5,
    0.4,
  )
  add(
    s,
    noise(
      r,
      0.3,
      'low',
      () => 380,
      1,
      (t) => env.ad(t, 0.004, 0.08),
    ),
    1,
  )
  const servo = mono(0.16)
  const o = new Osc(0)
  const bp = new Svf().set(1200, 2)
  for (let i = 0; i < servo.length; i++) {
    const t = i / SR
    servo[i] = bp.band(o.saw(170 + 900 * t)) * env.ad(t, 0.004, 0.05)
  }
  add(s, servo, 0.5)
  add(s, thump(0.2, 140, 60, 0.01, 0.05), 0.6)
  drive(s, 1.6)
  room(s, 0.2, 0.6, 0.5)
  return s
}

export const hack = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(1.6)
  // Data chatter: sample and hold pitches, crushed.
  for (const side of [-1, 1]) {
    const g = mono(0.7)
    const o = new Osc(r.next())
    let f = 800
    for (let i = 0; i < g.length; i++) {
      const t = i / SR
      if (i % Math.round(0.016 * SR) === 0) f = r.range(300, 2600)
      g[i] = crush(o.square(f, 0.5), 3) * env.ad(t, 0.002, 0.18)
    }
    const lp = new Svf().set(5000, 0.7)
    for (let i = 0; i < g.length; i++) g[i] = lp.low(g[i]!)
    add(s, g, 0.22, side * 0.6)
  }
  const z = mono(0.9)
  let cp = 0
  let mp = 0
  for (let i = 0; i < z.length; i++) {
    const t = i / SR
    const f = 70 + 2200 * Math.exp(-t / 0.12)
    cp += f / SR
    mp += (f * 2.01) / SR
    z[i] = Math.sin(TAU * cp + 3 * Math.exp(-t / 0.2) * Math.sin(TAU * mp)) * env.ad(t, 0.003, 0.25)
  }
  add(s, z, 0.7)
  add(s, thump(0.8, 90, 38, 0.05, 0.3), 1.1)
  add(
    s,
    noise(
      r,
      0.7,
      'band',
      () => 5200,
      3,
      (t) => env.ad(t, 0.01, 0.15),
    ),
    0.4,
  )
  add(
    s,
    crackle(r, 1, (t) => 1500 * Math.exp(-t / 0.25), 3000),
    0.3,
  )
  drive(s, 2)
  room(s, 0.35, 1, 1.2, 6000, seed)
  return s
}

export const revive = (): Stereo => {
  const s = stereo(2.4)
  const notes = [62, 66, 69, 74, 78, 81]
  notes.forEach((m, k) =>
    pluck(
      s,
      k * 0.07,
      0.25,
      { midi: m, len: 0.5 },
      (k % 2 ? 1 : -1) * 0.4,
      { decay: 0.5, cutoff: 900, envAmt: 4000, q: 1.5 },
      400 + k,
    ),
  )
  for (const m of [50, 57, 62, 66])
    pad(s, 0.05, 0.12, { midi: m, len: 0.9 }, { attack: 0.25, release: 0.6, cutoff: 2400 })
  const w = mono(1.2)
  for (let i = 0, ph = 0; i < w.length; i++) {
    const t = i / SR
    ph += (300 + 1400 * clamp(t / 0.8, 0, 1)) / SR
    w[i] = Math.sin(TAU * ph) * env.asr(t, 0.3, 0.7, 0.15) * 0.25
  }
  add(s, w, 0.5)
  room(s, 0.4, 1.1, 1.6, 7000)
  return s
}

export const wave = (): Stereo => {
  const s = stereo(3)
  const m = mono(2)
  const o = new Osc(0)
  const o2 = new Osc(0.3)
  const bp = new Svf().set(1100, 1.2)
  const bp2 = new Svf().set(2400, 2)
  for (let i = 0; i < m.length; i++) {
    const t = i / SR
    const step = Math.floor(t / 0.26)
    const f = step % 2 === 0 ? mtof(71) : mtof(65)
    const e = step < 4 ? env.asr(t - step * 0.26, 0.01, 0.22, 0.02) : 0
    const x = o.saw(f) + o2.square(f * 1.005, 0.4) * 0.6
    m[i] = sat((bp.band(x) + bp2.band(x) * 0.4) * 2.2, 2.4) * e * (step < 4 ? 1 : 0)
  }
  add(s, m, 0.6)
  boom(s, 0, 0.6, 1, 40, 5)
  metal(s, 0, 0.18, 150, 2, 6, 0)
  room(s, 0.5, 1.6, 2.5, 4000)
  return s
}

export const bossWave = (): Stereo => {
  const s = stereo(5)
  braam(s, 0, 0.5, [26, 38, 45, 50], 2.2, 77)
  boom(s, 0, 1, 2, 30, 7)
  metal(s, 0, 0.3, 92, 3.5, 8, -0.2, 1.03)
  metal(s, 0.01, 0.2, 131, 3, 9, 0.3, 0.97)
  room(s, 0.5, 1.8, 3, 3500)
  return s
}

// ---------------------------------------------------------------- interface

export const hover = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(0.1)
  const m = mono(0.07)
  const f = r.range(2500, 2700)
  for (let i = 0; i < m.length; i++) {
    const t = i / SR
    m[i] =
      Math.sin(TAU * f * t) * env.ad(t, 0.0008, 0.014) +
      Math.sin(TAU * f * 2 * t) * env.ad(t, 0.0004, 0.005) * 0.4
  }
  add(s, m, 0.7)
  add(
    s,
    noise(
      r,
      0.01,
      'high',
      () => 7000,
      0.7,
      (t) => Math.exp(-t / 0.0006),
    ),
    0.4,
  )
  room(s, 0.15, 0.3, 0.25)
  return s
}

export const click = (seed: number): Stereo => {
  const r = new Rng(seed)
  const s = stereo(0.3)
  for (const at of [0, 0.024])
    add(
      s,
      noise(
        r,
        0.01,
        'band',
        () => 3500,
        1,
        (t) => Math.exp(-t / 0.0012),
      ),
      at ? 0.6 : 1,
      0,
      at,
    )
  const m = mono(0.12)
  for (let i = 0, ph = 0; i < m.length; i++) {
    const t = i / SR
    ph += (700 + 500 * Math.exp(-t / 0.01)) / SR
    m[i] = Math.sin(TAU * ph) * env.ad(t, 0.001, 0.035)
  }
  add(s, m, 0.5)
  metal(s, 0.002, 0.1, 1850, 0.03, seed, 0.1)
  drive(s, 1.5)
  room(s, 0.18, 0.4, 0.35)
  return s
}

export const start = (): Stereo => {
  const s = stereo(4)
  const rise = 0.55
  const rng = new Rng(3)
  add(
    s,
    noise(
      rng,
      rise,
      'band',
      (t) => 300 * Math.pow(25, t / rise),
      3,
      (t) => Math.pow(t / rise, 2),
    ),
    1,
    -0.3,
  )
  add(
    s,
    noise(
      rng,
      rise,
      'band',
      (t) => 320 * Math.pow(24, t / rise),
      3,
      (t) => Math.pow(t / rise, 2),
    ),
    1,
    0.3,
  )
  braam(s, rise, 0.45, [26, 38, 45, 50, 57], 1.2, 12)
  boom(s, rise, 1, 1.6, 34, 13)
  metal(s, rise, 0.25, 140, 2.5, 14, 0, 1.02)
  add(
    s,
    noise(
      rng,
      0.1,
      'high',
      () => 2000,
      0.7,
      (t) => Math.exp(-t / 0.008),
    ),
    0.8,
    0,
    rise,
  )
  room(s, 0.45, 1.6, 2.6, 4000)
  return s
}

export const won = (): Stereo => {
  const s = stereo(4.5)
  const fan: [number, number[], number][] = [
    [0, [62, 69], 0.16],
    [0.18, [66, 74], 0.16],
    [0.36, [69, 76, 81], 1.6],
  ]
  for (const [at, ms, len] of fan)
    for (const m of ms)
      lead(
        s,
        at,
        0.12,
        { midi: m, len },
        0,
        { cutoff: 2600, drive: 1.4, vibrato: 0.007, release: 0.5, attack: 0.01 },
        600,
      )
  for (const m of [38, 50, 57, 62, 66, 69])
    pad(s, 0.36, 0.1, { midi: m, len: 1.7 }, { attack: 0.4, release: 1, cutoff: 2600 })
  boom(s, 0.36, 0.6, 1.2, 38, 8)
  const bell = mono(3)
  for (let i = 0; i < bell.length; i++) {
    const t = i / SR
    let x = 0
    for (const [r, a, d] of [
      [1, 1, 1.4],
      [2, 0.5, 0.9],
      [3, 0.3, 0.6],
      [4.2, 0.2, 0.4],
    ] as const)
      x += Math.sin(TAU * mtof(86) * r * t) * a * Math.exp(-t / d)
    bell[i] = x * env.ad(t, 0.002, 99)
  }
  add(s, bell, 0.12, 0, 0.36)
  room(s, 0.45, 1.5, 2.4, 6000)
  return s
}

export const lost = (): Stereo => {
  const s = stereo(4.5)
  const line: [number, number, number][] = [
    [0, 69, 0.4],
    [0.4, 65, 0.4],
    [0.8, 62, 0.5],
    [1.3, 61, 1.4],
  ]
  for (const [at, m, len] of line)
    lead(
      s,
      at,
      0.13,
      { midi: m, len },
      0,
      { cutoff: 1500, drive: 2, vibrato: 0.01, release: 0.5, attack: 0.02, from: m + 1 },
      700,
    )
  for (const m of [38, 45, 50, 53])
    pad(s, 0, 0.1, { midi: m, len: 2.2 }, { attack: 0.3, release: 1.2, cutoff: 900 })
  // Power down: a saw falling an octave as its filter closes.
  const pd = mono(2.4)
  const o = new Osc(0)
  const lp = new Svf()
  for (let i = 0; i < pd.length; i++) {
    const t = i / SR
    const u = clamp((t - 1.3) / 1.1, 0, 1)
    if ((i & 15) === 0) lp.set(1800 * (1 - u) + 60, 2)
    pd[i] = lp.low(o.saw(mtof(49) * Math.pow(0.5, u * u))) * (t < 1.3 ? 0 : 1 - u)
  }
  add(s, pd, 0.35)
  boom(s, 1.3, 0.6, 1.4, 34, 9)
  drive(s, 1.4)
  room(s, 0.45, 1.5, 2.4, 4500)
  return s
}

export const draft = (): Stereo => {
  const s = stereo(1.6)
  const notes = [86, 81, 89, 84, 93, 88]
  notes.forEach((m, k) =>
    pluck(
      s,
      k * 0.045,
      0.12,
      { midi: m, len: 0.1 },
      (k / 5) * 1.2 - 0.6,
      { decay: 0.18, cutoff: 1500, envAmt: 6000, q: 1.2 },
      800 + k,
    ),
  )
  const glass = mono(1.1)
  for (let i = 0; i < glass.length; i++) {
    const t = i / SR
    glass[i] =
      (Math.sin(TAU * mtof(74) * t) + Math.sin(TAU * mtof(81) * t * 1.002) * 0.6) *
      env.asr(t, 0.15, 0.3, 0.25)
  }
  add(s, glass, 0.12)
  const rng = new Rng(4)
  add(
    s,
    noise(
      rng,
      0.4,
      'band',
      (t) => 1500 + 5000 * t,
      2,
      (t) => env.ad(t, 0.15, 0.08),
    ),
    0.25,
  )
  eqStereo(s, () => [Biquad.make('hp', 200, 0.7)])
  room(s, 0.4, 1, 1.3, 8000)
  return s
}

/** Name, recipe, number of takes, target loudness (dBFS, loudest 100 ms). */
export const bank: [string, (seed: number) => Stereo, number, number][] = [
  ['rifle', rifle, 4, -9],
  ['shotgun', shotgun, 3, -8],
  ['rail', rail, 2, -8.5],
  ['plasma', plasma, 3, -10],
  ['hostile', hostile, 3, -12],
  ['hit', hit, 4, -14],
  ['confirm', confirm, 2, -20],
  ['hurt', hurt, 3, -10],
  ['warn', warn, 1, -17],
  ['kill', kill, 3, -10],
  ['blast', blast, 2, -8],
  ['graze', graze, 2, -16],
  ['dash', dash, 2, -13],
  ['hack', hack, 2, -11],
  ['revive', revive, 1, -13],
  ['wave', wave, 1, -12],
  ['bossWave', bossWave, 1, -9],
  ['hover', hover, 2, -24],
  ['click', click, 2, -18],
  ['start', start, 1, -11],
  ['won', won, 1, -13],
  ['lost', lost, 1, -13],
  ['draft', draft, 1, -17],
]
