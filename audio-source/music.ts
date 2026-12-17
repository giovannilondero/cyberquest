// The three music loops: menu, battle and boss. All in D minor, sharing
// instruments and a hall, so crossfades between them stay in one world.

import { Biquad, Osc, Rng, SR, Svf, mtof, type Stereo } from './dsp.ts'
import {
  bass,
  boom,
  braam,
  choir,
  clap,
  crash,
  hat,
  kick,
  lead,
  metal,
  pad,
  pluck,
  riser,
  snare,
  tom,
  type KickOpts,
} from './instruments.ts'
import { Session } from './session.ts'

type Chord = readonly number[]
const chords: Record<string, { root: number; notes: Chord }> = {
  Dm: { root: 38, notes: [50, 53, 57, 64] },
  Bb: { root: 34, notes: [46, 53, 57, 62] },
  Gm: { root: 31, notes: [43, 50, 55, 58] },
  A: { root: 33, notes: [45, 52, 57, 61] },
  F: { root: 41, notes: [48, 53, 57, 60] },
  Eb: { root: 39, notes: [51, 55, 58, 63] },
  C: { root: 36, notes: [48, 52, 55, 60] },
}
const ch = (name: string): { root: number; notes: Chord } => {
  const c = chords[name]
  if (!c) throw new Error(`unknown chord ${name}`)
  return c
}

/** Continuous, loop-periodic drone and rain under everything. */
const atmosphere = (
  s: Session,
  rootMidi: number,
  rainGain: number,
  droneGain: number,
  seed: number,
): void => {
  const out = s.bus('texture')
  const nl = s.loopNoise(seed)
  const nr = s.loopNoise(seed + 1)
  const rumble = s.loopNoise(seed + 2)
  const hpL = new Svf().set(1400, 0.7)
  const hpR = new Svf().set(1400, 0.7)
  const lpL = new Svf().set(7500, 0.6)
  const lpR = new Svf().set(7500, 0.6)
  const rl = new Svf().set(160, 0.8)
  const rainLfo = s.lfo(3)
  const filtLfo = s.lfo(2, 1.3)
  // Every continuous oscillator runs a whole number of cycles per loop.
  const q = (f: number): number => Math.round(f * s.L) / s.L
  const f1 = q(mtof(rootMidi - 12))
  const saws = [-9, -3, 4, 11].map((c) => ({
    o: new Osc(c * 0.03 + 0.5),
    f: q(mtof(rootMidi) * Math.pow(2, c / 1200)),
  }))
  const fifth = { o: new Osc(0.2), f: q(mtof(rootMidi + 7)) }
  const sub = new Osc(0)
  const dl = new Svf()
  const dr = new Svf()
  const n = Math.ceil(s.total * SR)
  for (let i = 0; i < n && i < out.l.length; i++) {
    const t = i / SR
    const rg = rainGain * (0.65 + 0.35 * rainLfo(t))
    const rum = rl.low(rumble(i)) * 1.4
    const rainL = lpL.low(hpL.high(nl(i))) * rg + rum * rainGain
    const rainR = lpR.low(hpR.high(nr(i))) * rg + rum * rainGain
    if ((i & 31) === 0) {
      const c = 160 + 520 * filtLfo(t)
      dl.set(c, 1.6)
      dr.set(c * 1.07, 1.6)
    }
    let a = 0
    let b = 0
    for (let k = 0; k < saws.length; k++) {
      const v = saws[k]!.o.saw(saws[k]!.f)
      if (k % 2 === 0) a += v
      else b += v
    }
    const fv = fifth.o.saw(fifth.f) * 0.35
    const sv = sub.sine(f1) * 0.9
    out.l[i]! += rainL + (dl.low(a + fv) * 0.6 + sv) * droneGain
    out.r[i]! += rainR + (dr.low(b + fv) * 0.6 + sv) * droneGain
  }
}

/** Sparse droplets and debris pings, rendered as events. */
const droplets = (s: Session, at: number, perBar: number, gain: number, seed: number): void => {
  const rng = new Rng(seed)
  for (let bar = 0; bar < s.bars; bar++) {
    for (let k = 0; k < perBar; k++) {
      const t = at + s.b(bar * 4 + rng.next() * 4)
      metal(
        s.bus('fx'),
        t,
        gain * rng.range(0.3, 1),
        rng.range(1800, 4200),
        0.05,
        rng.int(1e6),
        rng.bi() * 0.9,
        1.3,
      )
    }
  }
}

const kickOn = (s: Session, at: number, gain: number, o: KickOpts, seed: number): void => {
  kick(s.bus('kick'), at, gain, o, seed)
  s.kicks.push(at)
}

// ---------------------------------------------------------------- menu

/** "Ashfall": rain over a dead foundry, a slow industrial pulse. */
export const menu = (): Stereo => {
  const s = new Session(84, 16)
  const bar = (n: number): number => s.b(n * 4)
  const prog = ['Dm', 'Bb', 'Gm', 'A', 'Dm', 'F', 'Eb', 'A'].map(ch)
  const sweep = s.lfo(4, 0.5)
  const melody: [number, number, number][] = [
    // [beat from bar 8, beats, midi]
    [0, 2, 69],
    [2, 1, 72],
    [3, 1, 74],
    [4, 3.5, 69],
    [8, 2, 72],
    [10, 1, 69],
    [11, 1, 67],
    [12, 3.5, 65],
    [16, 2, 67],
    [18, 1, 70],
    [19, 1, 75],
    [20, 3, 74],
    [23, 1, 72],
    [24, 3, 73],
    [27, 1, 76],
    [28, 3.8, 69],
  ]
  const kickOpts: KickOpts = {
    pitch: 170,
    end: 44,
    sweep: 0.04,
    decay: 0.55,
    click: 0.35,
    drive: 2.6,
    tone: 5000,
  }
  atmosphere(s, 38, 0.055, 0.12, 300)
  s.passes((o) => {
    droplets(s, o, 5, 0.018, 31)
    const rng = new Rng(17)
    for (let bi = 0; bi < 16; bi++) {
      const t0 = o + bar(bi)
      const c = prog[Math.floor(bi / 2)]!
      if (bi % 2 === 0) {
        for (const m of c.notes)
          pad(
            s.bus('pad'),
            t0,
            0.16,
            { midi: m, len: bar(2) - 0.4 },
            { attack: 1.6, release: 1.9, cutoff: 1000, sweep: (t) => 0.6 + 0.9 * sweep(t), detune: 20 },
          )
        if (bi >= 4)
          bass(
            s.bus('bass'),
            t0,
            0.32,
            { midi: c.root, len: bar(2) - 0.15 },
            {
              cutoff: 160,
              envAmt: 500,
              decay: 0.6,
              drive: 3,
              sub: 0.9,
              detune: 22,
              release: 0.2,
              wobble: (t) => 0.8 + 0.5 * Math.sin(t * 1.3),
            },
            11 + bi,
          )
      }
      if (bi % 4 === 0) {
        metal(s.bus('metal'), t0, 0.22, 138, 3.8, 900 + bi, -0.2, 1.02)
        metal(s.bus('metal'), t0 + 0.004, 0.12, 211, 2.4, 950 + bi, 0.3, 0.97)
        if (bi % 8 === 0) boom(s.bus('kick'), t0, 0.45, 1.6, 38, 70 + bi)
      }
      if (bi >= 4) {
        const kb = bi % 4 === 3 ? [0, 2.5, 3.5] : [0, 2.5]
        for (const k of kb) kickOn(s, t0 + s.b(k), 0.62, kickOpts, 100 + bi)
        for (const sb of [1, 3]) {
          snare(
            s.bus('drums'),
            t0 + s.b(sb),
            0.34,
            { tone: 170, snap: 0.22, drive: 2.4, bright: 3000 },
            200 + bi * 2 + sb,
          )
          clap(s.bus('drums'), t0 + s.b(sb) + 0.006, 0.22, 0.2, 300 + bi + sb, 0.1)
          metal(s.bus('metal'), t0 + s.b(sb), 0.05, 590, 0.4, 400 + bi, -0.3, 1.1)
        }
        for (let g = 0; g < 2; g++) {
          const pos = rng.int(16) / 4
          metal(
            s.bus('metal'),
            t0 + s.b(pos),
            rng.range(0.03, 0.07),
            [180, 260, 410, 620][rng.int(4)]!,
            rng.range(0.3, 1.1),
            rng.int(1e6),
            rng.bi() * 0.8,
          )
        }
      }
      if (bi >= 8) {
        const step = bi >= 12 ? 0.25 : 0.5
        for (let p = 0; p < 4; p += step) {
          const accent = p % 1 === 0.5 ? 1 : p % 1 === 0 ? 0.55 : 0.35
          hat(
            s.bus('drums'),
            t0 + s.b(p + (p % 0.5 === 0.25 ? 0.04 : 0)),
            0.09 * accent,
            0.035,
            500 + bi * 16 + p * 4,
            0.25,
            9000,
          )
        }
        const pat = [0, 1, 2, 3, 2, 1, 3, 2]
        for (let k = 0; k < 8; k++) {
          const m = c.notes[pat[k]!]! + 12
          pluck(s.bus('arp'), t0 + s.b(k * 0.5), 0.1, { midi: m, len: s.b(0.45) }, k % 2 ? 0.35 : -0.35, {
            decay: 0.3,
            cutoff: 300,
            envAmt: 2600,
            q: 1.8,
          })
        }
      }
      if (bi === 15) riser(s.bus('fx'), t0 + s.b(1), 0.05, s.b(3), 77, 400, 5000)
    }
    for (const [beat, len, m] of melody) {
      lead(
        s.bus('lead'),
        o + bar(8) + s.b(beat),
        0.13,
        { midi: m, len: s.b(len) },
        0,
        { cutoff: 1500, drive: 1.6, vibrato: 0.008, release: 0.35, attack: 0.05, detune: 10 },
        7,
      )
    }
  })
  return s.mix(
    {
      texture: { gain: 1, verb: 0.15, width: 1.2 },
      kick: { gain: 0.9, eq: () => [Biquad.make('lp', 7000, 0.7)] },
      drums: { gain: 1, verb: 0.55, eq: () => [Biquad.make('hp', 120, 0.7)] },
      metal: { gain: 1, verb: 1.1, delay: 0.25 },
      bass: { gain: 0.8, duck: 0.35 },
      pad: { gain: 1, verb: 0.7, duck: 0.2, width: 1.3, eq: () => [Biquad.make('peak', 2500, 1, -2)] },
      arp: { gain: 2, verb: 0.35, delay: 0.55, duck: 0.25 },
      lead: { gain: 1.6, verb: 0.6, delay: 0.5 },
      fx: { gain: 1, verb: 0.8 },
    },
    {
      verbSize: 1.6,
      verbDecay: 4.2,
      verbDamp: 4800,
      delayBeats: 0.75,
      delayFeedback: 0.45,
      targetDb: -18,
      glueDb: -20,
      duckRelease: 0.2,
    },
  )
}

// ---------------------------------------------------------------- battle

/** "Overclock": four on the floor, galloping bass, a riff that bites. */
export const battle = (): Stereo => {
  const s = new Session(140, 32)
  const bar = (n: number): number => s.b(n * 4)
  const prog = ['Dm', 'Dm', 'Bb', 'Bb', 'C', 'C', 'A', 'A'].map(ch)
  const kickOpts: KickOpts = {
    pitch: 230,
    end: 52,
    sweep: 0.025,
    decay: 0.24,
    click: 0.6,
    drive: 3.2,
    tone: 8000,
  }
  const riff: [number, number, number][][] = [
    [
      [0, 2, 74],
      [2, 1, 74],
      [3, 2, 77],
      [5, 1, 74],
      [6, 2, 79],
      [8, 2, 77],
      [10, 1, 75],
      [11, 1, 74],
      [12, 4, 72],
      [16, 2, 74],
      [18, 2, 81],
      [20, 2, 79],
      [22, 2, 77],
      [24, 3, 79],
      [27, 1, 77],
      [28, 4, 74],
    ],
    [
      [0, 2, 74],
      [2, 1, 74],
      [3, 2, 77],
      [5, 1, 74],
      [6, 2, 81],
      [8, 2, 79],
      [10, 2, 77],
      [12, 4, 74],
      [16, 2, 70],
      [18, 2, 74],
      [20, 2, 77],
      [22, 2, 79],
      [24, 4, 77],
      [28, 4, 74],
    ],
    [
      [0, 2, 76],
      [2, 1, 76],
      [3, 2, 79],
      [5, 1, 76],
      [6, 2, 84],
      [8, 2, 81],
      [10, 2, 79],
      [12, 4, 76],
      [16, 2, 72],
      [18, 2, 76],
      [20, 2, 79],
      [22, 2, 81],
      [24, 4, 79],
      [28, 4, 76],
    ],
    [
      [0, 2, 73],
      [2, 1, 73],
      [3, 2, 76],
      [5, 1, 73],
      [6, 2, 81],
      [8, 2, 79],
      [10, 1, 77],
      [11, 1, 76],
      [12, 4, 73],
      [16, 3, 76],
      [19, 1, 77],
      [20, 3, 79],
      [23, 1, 81],
      [24, 8, 81],
    ],
  ]
  const stabs = [0, 3, 6, 10, 14, 19, 22, 26]
  const sweep = s.lfo(8)
  atmosphere(s, 38, 0.02, 0.05, 400)
  s.passes((o) => {
    const rng = new Rng(23)
    for (let bi = 0; bi < 32; bi++) {
      const t0 = o + bar(bi)
      const c = prog[bi % 8]!
      const sec = Math.floor(bi / 8) // 0 A, 1 B, 2 C breakdown, 3 D climax
      const pairStart = bi % 2 === 0
      // Drums.
      if (sec === 2) {
        for (const k of bi % 2 ? [0, 1.5, 2.5, 3.25] : [0, 1.5, 2.5])
          kickOn(s, t0 + s.b(k), 0.8, kickOpts, 1000 + bi)
        snare(s.bus('drums'), t0 + s.b(2), 0.42, { tone: 175, snap: 0.25, drive: 2.6 }, 2000 + bi)
        clap(s.bus('drums'), t0 + s.b(2), 0.3, 0.22, 2100 + bi)
        if (bi % 2)
          for (const [p, f] of [
            [3, 110],
            [3.25, 92],
            [3.5, 78],
            [3.75, 64],
          ] as const)
            tom(s.bus('drums'), t0 + s.b(p), 0.3, f, 0.3, 2200 + bi, p - 3.4)
        if (bi >= 22) {
          const step = bi === 23 ? 0.25 : 0.5
          for (let p = 0; p < 4; p += step)
            snare(
              s.bus('drums'),
              t0 + s.b(p),
              0.12 + (0.2 * ((bi - 22) * 4 + p)) / 8,
              { snap: 0.1, drive: 2 },
              2300 + bi * 16 + p * 4,
              Math.sin(p) * 0.2,
            )
        }
      } else {
        for (let k = 0; k < 4; k++) kickOn(s, t0 + s.b(k), 0.85, kickOpts, 1000 + bi)
        for (const sb of [1, 3]) {
          snare(s.bus('drums'), t0 + s.b(sb), 0.42, { tone: 190, snap: 0.17, drive: 2.6 }, 2000 + bi * 2 + sb)
          clap(s.bus('drums'), t0 + s.b(sb) + 0.004, 0.26, 0.15, 2100 + bi * 2 + sb)
        }
        if (bi === 31)
          for (let p = 2; p < 4; p += 0.25)
            snare(
              s.bus('drums'),
              t0 + s.b(p),
              0.14 + (p - 2) * 0.12,
              { snap: 0.09, drive: 2 },
              2400 + p * 8,
              (p - 3) * 0.3,
            )
      }
      for (let p = 0; p < 4; p += 0.25) {
        const off = p % 1 === 0.5
        if (sec === 2 && p % 0.5 !== 0) continue
        if (off && sec !== 2) hat(s.bus('drums'), t0 + s.b(p), 0.16, 0.22, 3000 + bi * 16 + p * 4, 0.15, 7600)
        else
          hat(
            s.bus('drums'),
            t0 + s.b(p),
            p % 1 === 0 ? 0.08 : 0.12,
            0.03 + rng.next() * 0.015,
            3100 + bi * 16 + p * 4,
            -0.2,
            9500,
          )
      }
      if (bi % 8 === 0 && sec !== 2) {
        crash(s.bus('drums'), t0, 0.22, 1.6, 3500 + bi)
        boom(s.bus('kick'), t0, 0.35, 0.9, 42, 3600 + bi)
      }
      metal(
        s.bus('metal'),
        t0 + s.b(rng.int(8) / 2 + 0.25),
        0.05,
        [240, 380, 520][rng.int(3)]!,
        0.6,
        rng.int(1e6),
        rng.bi() * 0.7,
      )
      // Bass.
      if (sec === 2) {
        if (pairStart) {
          bass(
            s.bus('bass'),
            t0,
            0.36,
            { midi: c.root, len: bar(2) - 0.05 },
            {
              cutoff: 220,
              envAmt: 900,
              decay: 0.3,
              drive: 3.4,
              detune: 24,
              sub: 0.8,
              release: 0.06,
              wobble: (t) => 0.5 + 1.6 * (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / s.b(1))),
            },
            4000 + bi,
          )
        }
      } else {
        for (let beat = 0; beat < 4; beat++) {
          for (const sixteenth of [1, 2, 3]) {
            const up = beat === 3 && sixteenth === 3
            const m = c.root + (up ? 12 : 0)
            bass(
              s.bus('bass'),
              t0 + s.b(beat + sixteenth / 4),
              0.34,
              { midi: m, len: s.b(0.2) },
              { cutoff: 260, envAmt: 2400, decay: 0.06, drive: 3, detune: 12, sub: 0.75, release: 0.02 },
              4100 + bi * 16 + beat * 4 + sixteenth,
            )
          }
        }
      }
      // Stabs and pads.
      if (pairStart && sec !== 2) {
        for (const p of stabs) {
          for (const m of c.notes)
            pluck(
              s.bus('stab'),
              t0 + s.b(p / 4),
              0.07,
              { midi: m + 12, len: s.b(0.2) },
              0,
              { decay: 0.16, cutoff: 600, envAmt: 4200, q: 1.2, width: 0.45 },
              5000 + p,
            )
        }
      }
      if (pairStart && sec >= 2) {
        for (const m of c.notes)
          pad(
            s.bus('pad'),
            t0,
            0.12,
            { midi: m, len: bar(2) - 0.2 },
            { attack: 0.6, release: 0.9, cutoff: 1800, sweep: (t) => 0.7 + 0.8 * sweep(t) },
          )
        if (sec === 2) choir(s.bus('pad'), t0, 0.14, { midi: c.root + 24, len: bar(2) - 0.2 }, 'o', 6000 + bi)
      }
      // Arp in B and D.
      if (sec === 1 || sec === 3) {
        for (let k = 0; k < 16; k++) {
          const m = c.notes[[0, 2, 1, 3][k % 4]!]! + 24
          pluck(
            s.bus('arp'),
            t0 + s.b(k / 4),
            0.045 + (k % 4 === 0 ? 0.02 : 0),
            { midi: m, len: s.b(0.2) },
            k % 2 ? 0.45 : -0.45,
            { decay: 0.12, cutoff: 900, envAmt: 3500, q: 2 },
            7000 + k,
          )
        }
      }
      if (bi === 23) riser(s.bus('fx'), t0 - bar(1), 0.11, bar(2), 8000, 300, 9000)
      if (bi === 7 || bi === 31) riser(s.bus('fx'), t0 + s.b(2), 0.06, s.b(2), 8100 + bi, 800, 8000)
    }
    // Lead riff in sections B and D, harmony an octave up in D.
    for (const start of [8, 24]) {
      for (let phrase = 0; phrase < 4; phrase++) {
        for (const [p, len, m] of riff[phrase]!) {
          const at = o + bar(start + phrase * 2) + s.b(p / 4)
          lead(
            s.bus('lead'),
            at,
            0.12,
            { midi: m, len: s.b(len / 4) * 0.92 },
            0,
            { cutoff: 2400, drive: 2.6, vibrato: 0.005 },
            9000,
          )
          if (start === 24)
            lead(
              s.bus('lead'),
              at,
              0.05,
              { midi: m + 12, len: s.b(len / 4) * 0.9 },
              0.4,
              { cutoff: 3200, drive: 2, detune: 20 },
              9100,
            )
          if (start === 24)
            lead(
              s.bus('lead'),
              at,
              0.05,
              { midi: m - 12, len: s.b(len / 4) * 0.9 },
              -0.4,
              { cutoff: 1400, drive: 3 },
              9200,
            )
        }
      }
    }
  })
  return s.mix(
    {
      texture: { gain: 1, verb: 0.1 },
      kick: { gain: 0.8, eq: () => [Biquad.make('peak', 60, 1.2, 2), Biquad.make('peak', 400, 1, -3)] },
      drums: {
        gain: 1,
        verb: 0.22,
        eq: () => [Biquad.make('hp', 140, 0.7), Biquad.make('peak', 4000, 0.8, 1.5)],
      },
      metal: { gain: 1.8, verb: 0.7, delay: 0.3 },
      bass: { gain: 0.9, duck: 0.7, eq: () => [Biquad.make('peak', 900, 1, 2)] },
      stab: { gain: 2, verb: 0.3, delay: 0.35, duck: 0.5, width: 1.4 },
      pad: { gain: 1, verb: 0.5, duck: 0.55, width: 1.3 },
      arp: { gain: 2.5, verb: 0.2, delay: 0.35, duck: 0.4 },
      lead: {
        gain: 2,
        verb: 0.25,
        delay: 0.3,
        duck: 0.15,
        eq: () => [Biquad.make('hp', 180, 0.7), Biquad.make('peak', 2800, 1, 2)],
      },
      fx: { gain: 1, verb: 0.5 },
    },
    {
      verbSize: 1.15,
      verbDecay: 2.2,
      verbDamp: 5200,
      delayBeats: 0.75,
      delayFeedback: 0.38,
      targetDb: -14,
      glueDb: -16,
      duckRelease: 0.1,
    },
  )
}

// ---------------------------------------------------------------- boss

/** "Leviathan": phrygian dread, tritone stabs, wobbling reese and braams. */
export const boss = (): Stereo => {
  const s = new Session(150, 24)
  const bar = (n: number): number => s.b(n * 4)
  const roots = [38, 39, 38, 32, 38, 39, 34, 33, 38, 39, 32, 33]
  const kickOpts: KickOpts = {
    pitch: 200,
    end: 46,
    sweep: 0.03,
    decay: 0.3,
    click: 0.7,
    drive: 4,
    tone: 7000,
  }
  const leadLine: [number, number, number][] = [
    [0, 6, 74],
    [6, 2, 75],
    [8, 4, 80],
    [12, 4, 81],
    [16, 4, 74],
    [20, 2, 72],
    [22, 2, 75],
    [24, 8, 81],
  ]
  atmosphere(s, 38, 0.02, 0.08, 500)
  s.passes((o) => {
    const rng = new Rng(41)
    for (let bi = 0; bi < 24; bi++) {
      const t0 = o + bar(bi)
      const root = roots[Math.floor(bi / 2)]!
      const sec = Math.floor(bi / 8)
      const pairStart = bi % 2 === 0
      // Drums.
      if (sec === 0) {
        for (const k of bi % 2 ? [0, 0.75, 2.5, 3.5, 3.75] : [0, 0.75, 2.5])
          kickOn(s, t0 + s.b(k), 0.85, kickOpts, 1000 + bi)
        snare(s.bus('drums'), t0 + s.b(2), 0.48, { tone: 160, snap: 0.3, drive: 3 }, 2000 + bi)
        clap(s.bus('drums'), t0 + s.b(2), 0.3, 0.25, 2100 + bi)
        for (let p = 0; p < 4; p += 0.5)
          hat(s.bus('drums'), t0 + s.b(p), p % 1 ? 0.12 : 0.07, 0.05, 3000 + bi * 8 + p * 2, 0.2, 8000)
      } else {
        const ks = sec === 1 ? [0, 1, 1.75, 2, 3, 3.75] : [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 3.75]
        for (const k of ks) kickOn(s, t0 + s.b(k), k % 1 ? 0.6 : 0.85, kickOpts, 1000 + bi)
        for (const sb of [1, 3]) {
          snare(s.bus('drums'), t0 + s.b(sb), 0.45, { tone: 170, snap: 0.2, drive: 3 }, 2000 + bi * 2 + sb)
          clap(s.bus('drums'), t0 + s.b(sb), 0.24, 0.16, 2100 + bi * 2 + sb)
        }
        for (let p = 0; p < 4; p += 0.25)
          hat(s.bus('drums'), t0 + s.b(p), p % 0.5 ? 0.07 : 0.11, 0.03, 3000 + bi * 16 + p * 4, -0.2, 9500)
        if (sec === 2 && pairStart) crash(s.bus('drums'), t0, 0.2, 1.5, 3500 + bi)
      }
      if (bi === 23)
        for (const [p, f] of [
          [2, 120],
          [2.5, 100],
          [3, 84],
          [3.25, 74],
          [3.5, 64],
          [3.75, 54],
        ] as const)
          tom(s.bus('drums'), t0 + s.b(p), 0.35, f, 0.32, 2200 + p * 4, (p - 3) * 0.4)
      metal(
        s.bus('metal'),
        t0 + s.b(rng.int(8) / 2),
        0.07,
        [150, 233, 377][rng.int(3)]!,
        1.2,
        rng.int(1e6),
        rng.bi() * 0.8,
        1.05,
      )
      // Bass: one long wobbling reese per two bars.
      if (pairStart) {
        const rate = sec === 0 ? s.b(1) : s.b(0.5)
        bass(
          s.bus('bass'),
          t0,
          0.38,
          { midi: root, len: bar(2) - 0.03 },
          {
            cutoff: 180,
            envAmt: 1200,
            decay: 0.2,
            drive: 4,
            detune: 28,
            sub: 0.85,
            q: 1.6,
            release: 0.04,
            wobble: (t) => 0.45 + 2.2 * Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * t) / rate), 2),
          },
          4000 + bi,
        )
        choir(
          s.bus('pad'),
          t0,
          0.12,
          { midi: root + 24, len: bar(2) - 0.1 },
          sec === 2 ? 'a' : 'o',
          6000 + bi,
        )
        choir(
          s.bus('pad'),
          t0,
          0.08,
          { midi: root + 24 + (root === 32 ? 7 : 7), len: bar(2) - 0.1 },
          'u',
          6100 + bi,
        )
      }
      if (bi % 4 === 0) {
        braam(s.bus('braam'), t0, 0.2, [root - 12 + 12, root + 12, root + 19], bar(2) * 0.85, 7000 + bi)
        boom(s.bus('kick'), t0, 0.5, 1.4, 36, 7100 + bi)
      }
      // Alarm arp in sections 2 and 3.
      if (sec >= 1) {
        const pat = [0, 6, 12, 7, 0, 6, 13, 7]
        for (let k = 0; k < 16; k++) {
          const m = root + 36 + pat[k % 8]!
          pluck(
            s.bus('arp'),
            t0 + s.b(k / 4),
            0.05,
            { midi: m, len: s.b(0.2) },
            Math.sin(k * 0.9) * 0.5,
            { decay: 0.1, cutoff: 1200, envAmt: 3000, q: 3, width: 0.25 },
            8000 + k,
          )
        }
      }
      if (bi === 7 || bi === 15) riser(s.bus('fx'), t0, 0.08, bar(1), 8500 + bi, 250, 9000)
    }
    for (const [beat, len, m] of leadLine) {
      const at = o + bar(16) + s.b(beat)
      lead(
        s.bus('lead'),
        at,
        0.11,
        { midi: m, len: s.b(len) * 0.95 },
        0,
        { cutoff: 2200, drive: 3, vibrato: 0.012, from: m + 1, glide: 0.06, release: 0.2 },
        9000,
      )
      lead(
        s.bus('lead'),
        at,
        0.06,
        { midi: m - 12, len: s.b(len) * 0.95 },
        0,
        { cutoff: 1500, drive: 3.5, from: m - 11, glide: 0.06 },
        9100,
      )
    }
  })
  return s.mix(
    {
      texture: { gain: 1, verb: 0.1 },
      kick: { gain: 0.75, eq: () => [Biquad.make('peak', 55, 1.2, 2), Biquad.make('peak', 380, 1, -3)] },
      drums: { gain: 1, verb: 0.3, eq: () => [Biquad.make('hp', 140, 0.7)] },
      metal: { gain: 1, verb: 0.8, delay: 0.2 },
      bass: { gain: 0.9, duck: 0.6, eq: () => [Biquad.make('peak', 1100, 1, 2)] },
      pad: { gain: 1, verb: 0.6, duck: 0.4, width: 1.3 },
      braam: { gain: 1, verb: 0.5, duck: 0.3 },
      arp: { gain: 2.5, verb: 0.25, delay: 0.3, duck: 0.35 },
      lead: { gain: 2, verb: 0.35, delay: 0.25, duck: 0.15, eq: () => [Biquad.make('hp', 160, 0.7)] },
      fx: { gain: 1, verb: 0.5 },
    },
    {
      verbSize: 1.4,
      verbDecay: 2.8,
      verbDamp: 4800,
      delayBeats: 0.75,
      delayFeedback: 0.35,
      targetDb: -13.5,
      glueDb: -15,
      duckRelease: 0.1,
    },
  )
}
