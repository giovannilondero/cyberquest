// Offline DSP primitives for Cyberquest's audio. Everything is deterministic:
// the same seed renders the same samples, so the assets are reproducible.

export const SR = 48000
export const TAU = Math.PI * 2

export interface Stereo {
  l: Float32Array
  r: Float32Array
}

export const stereo = (seconds: number): Stereo => {
  const n = Math.max(1, Math.ceil(seconds * SR))
  return { l: new Float32Array(n), r: new Float32Array(n) }
}

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x)
export const db = (d: number): number => Math.pow(10, d / 20)
export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12)
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** Mulberry32: small, fast, seedable. */
export class Rng {
  s: number
  constructor(seed: number) {
    this.s = seed >>> 0
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next()
  }
  bi(): number {
    return this.next() * 2 - 1
  }
  int(n: number): number {
    return Math.floor(this.next() * n)
  }
}

// ---------------------------------------------------------------- oscillators

const blep = (t: number, dt: number): number => {
  if (t < dt) {
    const x = t / dt
    return x + x - x * x - 1
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt
    return x * x + x + x + 1
  }
  return 0
}

/** Band-limited saw / square with phase in cycles. */
export class Osc {
  phase: number
  constructor(phase = 0) {
    this.phase = phase
  }
  saw(freq: number): number {
    const dt = clamp(freq / SR, 0, 0.5)
    const p = this.phase
    const out = 2 * p - 1 - blep(p, dt)
    this.phase = (p + dt) % 1
    return out
  }
  square(freq: number, width = 0.5): number {
    const dt = clamp(freq / SR, 0, 0.5)
    const p = this.phase
    let out = p < width ? 1 : -1
    out += blep(p, dt)
    out -= blep((p - width + 1) % 1, dt)
    this.phase = (p + dt) % 1
    return out
  }
  sine(freq: number): number {
    const out = Math.sin(TAU * this.phase)
    this.phase = (this.phase + freq / SR) % 1
    return out
  }
  tri(freq: number): number {
    const p = this.phase
    const out = p < 0.5 ? 4 * p - 1 : 3 - 4 * p
    this.phase = (p + freq / SR) % 1
    return out
  }
}

/** Pink noise (Paul Kellet's economy filter). */
export class Pink {
  b0 = 0
  b1 = 0
  b2 = 0
  rng: Rng
  constructor(seed: number) {
    this.rng = new Rng(seed)
  }
  next(): number {
    const w = this.rng.bi()
    this.b0 = 0.99765 * this.b0 + w * 0.099046
    this.b1 = 0.963 * this.b1 + w * 0.2965164
    this.b2 = 0.57 * this.b2 + w * 1.0526913
    return (this.b0 + this.b1 + this.b2 + w * 0.1848) * 0.18
  }
}

// ---------------------------------------------------------------- filters

/** Zavalishin TPT state variable filter, cutoff can move every sample. */
export class Svf {
  ic1 = 0
  ic2 = 0
  g = 0
  k = 1
  a1 = 0
  a2 = 0
  a3 = 0
  lp = 0
  bp = 0
  hp = 0
  set(freq: number, q: number): this {
    this.g = Math.tan((Math.PI * clamp(freq, 10, SR * 0.49)) / SR)
    this.k = 1 / Math.max(0.05, q)
    this.a1 = 1 / (1 + this.g * (this.g + this.k))
    this.a2 = this.g * this.a1
    this.a3 = this.g * this.a2
    return this
  }
  tick(x: number): void {
    const v3 = x - this.ic2
    const v1 = this.a1 * this.ic1 + this.a2 * v3
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3
    this.ic1 = 2 * v1 - this.ic1
    this.ic2 = 2 * v2 - this.ic2
    this.lp = v2
    this.bp = v1
    this.hp = x - this.k * v1 - v2
  }
  low(x: number): number {
    this.tick(x)
    return this.lp
  }
  band(x: number): number {
    this.tick(x)
    return this.bp
  }
  high(x: number): number {
    this.tick(x)
    return this.hp
  }
}

/** RBJ biquad for fixed EQ. */
export class Biquad {
  b0 = 1
  b1 = 0
  b2 = 0
  a1 = 0
  a2 = 0
  z1 = 0
  z2 = 0
  static make(
    type: 'lp' | 'hp' | 'bp' | 'peak' | 'lowshelf' | 'highshelf',
    freq: number,
    q: number,
    gainDb = 0,
  ): Biquad {
    const f = new Biquad()
    const w = (TAU * freq) / SR
    const cw = Math.cos(w)
    const sw = Math.sin(w)
    const alpha = sw / (2 * q)
    const A = Math.pow(10, gainDb / 40)
    let b0 = 1,
      b1 = 0,
      b2 = 0,
      a0 = 1,
      a1 = 0,
      a2 = 0
    switch (type) {
      case 'lp':
        b0 = (1 - cw) / 2
        b1 = 1 - cw
        b2 = b0
        a0 = 1 + alpha
        a1 = -2 * cw
        a2 = 1 - alpha
        break
      case 'hp':
        b0 = (1 + cw) / 2
        b1 = -(1 + cw)
        b2 = b0
        a0 = 1 + alpha
        a1 = -2 * cw
        a2 = 1 - alpha
        break
      case 'bp':
        b0 = alpha
        b1 = 0
        b2 = -alpha
        a0 = 1 + alpha
        a1 = -2 * cw
        a2 = 1 - alpha
        break
      case 'peak':
        b0 = 1 + alpha * A
        b1 = -2 * cw
        b2 = 1 - alpha * A
        a0 = 1 + alpha / A
        a1 = -2 * cw
        a2 = 1 - alpha / A
        break
      case 'lowshelf': {
        const s = 2 * Math.sqrt(A) * alpha
        b0 = A * (A + 1 - (A - 1) * cw + s)
        b1 = 2 * A * (A - 1 - (A + 1) * cw)
        b2 = A * (A + 1 - (A - 1) * cw - s)
        a0 = A + 1 + (A - 1) * cw + s
        a1 = -2 * (A - 1 + (A + 1) * cw)
        a2 = A + 1 + (A - 1) * cw - s
        break
      }
      case 'highshelf': {
        const s = 2 * Math.sqrt(A) * alpha
        b0 = A * (A + 1 + (A - 1) * cw + s)
        b1 = -2 * A * (A - 1 + (A + 1) * cw)
        b2 = A * (A + 1 + (A - 1) * cw - s)
        a0 = A + 1 - (A - 1) * cw + s
        a1 = 2 * (A - 1 - (A + 1) * cw)
        a2 = A + 1 - (A - 1) * cw - s
        break
      }
    }
    f.b0 = b0 / a0
    f.b1 = b1 / a0
    f.b2 = b2 / a0
    f.a1 = a1 / a0
    f.a2 = a2 / a0
    return f
  }
  tick(x: number): number {
    const y = this.b0 * x + this.z1
    this.z1 = this.b1 * x - this.a1 * y + this.z2
    this.z2 = this.b2 * x - this.a2 * y
    return y
  }
}

export const eq = (buf: Float32Array, filters: Biquad[]): void => {
  for (let i = 0; i < buf.length; i++) {
    let x = buf[i]!
    for (const f of filters) x = f.tick(x)
    buf[i] = x
  }
}

export const eqStereo = (s: Stereo, make: () => Biquad[]): void => {
  eq(s.l, make())
  eq(s.r, make())
}

/** One-pole DC blocker / gentle high pass. */
export class DcBlock {
  x1 = 0
  y1 = 0
  r: number
  constructor(freq = 20) {
    this.r = Math.exp((-TAU * freq) / SR)
  }
  tick(x: number): number {
    const y = x - this.x1 + this.r * this.y1
    this.x1 = x
    this.y1 = y
    return y
  }
}

// ---------------------------------------------------------------- shaping

export const sat = (x: number, drive: number): number => Math.tanh(x * drive) / Math.tanh(drive)
export const fold = (x: number): number => Math.sin(x * Math.PI * 0.5)
export const crush = (x: number, bits: number): number => {
  const q = Math.pow(2, bits - 1)
  return Math.round(x * q) / q
}

/** Asymmetric tube-ish saturation: adds even harmonics for grit. */
export const tube = (x: number, drive: number): number => {
  const y = x * drive
  return (y >= 0 ? Math.tanh(y) : Math.tanh(y * 0.8) * 1.15) / Math.tanh(drive)
}

export const env = {
  /** Exponential decay with a linear attack, t and times in seconds. */
  ad(t: number, a: number, d: number): number {
    if (t < 0) return 0
    if (t < a) return t / a
    return Math.exp(-(t - a) / d)
  },
  /** Attack, hold-at-sustain until gate, then exponential release. */
  asr(t: number, a: number, gate: number, r: number): number {
    if (t < 0) return 0
    const att = t < a ? t / a : 1
    if (t < gate) return att
    const g = gate < a ? gate / a : 1
    return g * Math.exp(-(t - gate) / r)
  },
  adsr(t: number, a: number, d: number, s: number, gate: number, r: number): number {
    if (t < 0) return 0
    const lvl = (u: number): number => (u < a ? u / a : s + (1 - s) * Math.exp(-(u - a) / d))
    if (t < gate) return lvl(t)
    return lvl(gate) * Math.exp(-(t - gate) / r)
  },
}

// ---------------------------------------------------------------- mixing

export const mixInto = (dst: Stereo, src: Stereo, at: number, gain = 1): void => {
  const o = Math.round(at * SR)
  const n = Math.min(src.l.length, dst.l.length - o)
  for (let i = Math.max(0, -o); i < n; i++) {
    dst.l[o + i]! += src.l[i]! * gain
    dst.r[o + i]! += src.r[i]! * gain
  }
}

/** Equal power pan of a mono signal into a stereo buffer. */
export const panInto = (dst: Stereo, mono: Float32Array, at: number, gain: number, pan: number): void => {
  const o = Math.round(at * SR)
  const a = ((clamp(pan, -1, 1) + 1) * Math.PI) / 4
  const gl = Math.cos(a) * gain * Math.SQRT2
  const gr = Math.sin(a) * gain * Math.SQRT2
  const n = Math.min(mono.length, dst.l.length - o)
  for (let i = Math.max(0, -o); i < n; i++) {
    dst.l[o + i]! += mono[i]! * gl
    dst.r[o + i]! += mono[i]! * gr
  }
}

export const scale = (s: Stereo, g: number): void => {
  for (let i = 0; i < s.l.length; i++) {
    s.l[i]! *= g
    s.r[i]! *= g
  }
}

export const peak = (s: Stereo): number => {
  let p = 0
  for (let i = 0; i < s.l.length; i++) p = Math.max(p, Math.abs(s.l[i]!), Math.abs(s.r[i]!))
  return p
}

/** Average RMS over the whole buffer. */
export const rms = (s: Stereo): number => {
  let sum = 0
  for (let i = 0; i < s.l.length; i++) sum += s.l[i]! * s.l[i]! + s.r[i]! * s.r[i]!
  return Math.sqrt(sum / (2 * s.l.length))
}

/** Loudest RMS over a sliding window, a cheap loudness estimate. */
export const loudness = (s: Stereo, window = 0.1): number => {
  const w = Math.max(1, Math.round(window * SR))
  let sum = 0
  let best = 0
  for (let i = 0; i < s.l.length; i++) {
    sum += s.l[i]! * s.l[i]! + s.r[i]! * s.r[i]!
    if (i >= w) sum -= s.l[i - w]! * s.l[i - w]! + s.r[i - w]! * s.r[i - w]!
    best = Math.max(best, sum)
  }
  return Math.sqrt(best / (2 * Math.min(w, s.l.length)))
}

// ---------------------------------------------------------------- space

/** Feedback delay network reverb: 8 lines, Householder mix, damped. */
export class Reverb {
  lines: Float32Array[]
  idx: number[]
  damp: number[]
  fb: number
  lpCoef: number
  pre: Float32Array
  preIdx = 0
  preLen: number
  hpL = new DcBlock(120)
  hpR = new DcBlock(120)
  constructor(size = 1, decay = 2.2, damping = 6000, predelay = 0.02, seed = 7) {
    const base = [1031, 1327, 1523, 1801, 2063, 2297, 2539, 2803]
    const rng = new Rng(seed)
    this.lines = base.map(
      (b) => new Float32Array(Math.round(b * size * (0.95 + rng.next() * 0.1) * (SR / 44100))),
    )
    this.idx = this.lines.map(() => 0)
    this.damp = this.lines.map(() => 0)
    const meanLen = this.lines.reduce((a, l) => a + l.length, 0) / this.lines.length / SR
    this.fb = Math.pow(10, (-3 * meanLen) / decay)
    this.lpCoef = Math.exp((-TAU * damping) / SR)
    this.preLen = Math.max(1, Math.round(predelay * SR))
    this.pre = new Float32Array(this.preLen * 2)
  }
  /** Processes `inp` (mono or stereo send) and adds wet output to `out`. */
  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, wet: number): void {
    const N = this.lines.length
    const o = new Float64Array(N)
    for (let i = 0; i < inL.length; i++) {
      const pi = this.preIdx
      this.pre[pi * 2] = inL[i]!
      this.pre[pi * 2 + 1] = inR[i]!
      this.preIdx = (pi + 1) % this.preLen
      const xl = this.pre[this.preIdx * 2]!
      const xr = this.pre[this.preIdx * 2 + 1]!
      let sum = 0
      for (let j = 0; j < N; j++) {
        const line = this.lines[j]!
        const v = line[this.idx[j]!]!
        this.damp[j] = v + (this.damp[j]! - v) * this.lpCoef
        o[j] = this.damp[j]!
        sum += o[j]!
      }
      const h = (2 / N) * sum
      let l = 0
      let r = 0
      for (let j = 0; j < N; j++) {
        const line = this.lines[j]!
        const inj = j % 2 === 0 ? xl : xr
        line[this.idx[j]!] = (o[j]! - h) * this.fb + inj * 0.35
        this.idx[j] = (this.idx[j]! + 1) % line.length
        if (j % 2 === 0) l += o[j]! * (j % 4 === 0 ? 1 : -1)
        else r += o[j]! * (j % 4 === 1 ? 1 : -1)
      }
      outL[i]! += this.hpL.tick(l) * wet * 0.5
      outR[i]! += this.hpR.tick(r) * wet * 0.5
    }
  }
}

/** Ping pong delay with a filtered feedback path, adds into out. */
export const pingPong = (
  inp: Stereo,
  out: Stereo,
  time: number,
  feedback: number,
  wet: number,
  lowpass = 3500,
  highpass = 300,
): void => {
  const n = Math.round(time * SR)
  const bl = new Float32Array(n)
  const br = new Float32Array(n)
  const lpL = new Svf().set(lowpass, 0.6)
  const lpR = new Svf().set(lowpass, 0.6)
  const hpL = new Svf().set(highpass, 0.6)
  const hpR = new Svf().set(highpass, 0.6)
  let k = 0
  for (let i = 0; i < inp.l.length; i++) {
    const dl = bl[k]!
    const dr = br[k]!
    const mono = (inp.l[i]! + inp.r[i]!) * 0.5
    bl[k] = hpL.high(lpL.low(mono + dr * feedback))
    br[k] = hpR.high(lpR.low(dl * feedback))
    k = (k + 1) % n
    out.l[i]! += dl * wet
    out.r[i]! += dr * wet
  }
}

/** Feed-forward compressor with optional external key. */
export const compress = (
  s: Stereo,
  thresholdDb: number,
  ratio: number,
  attack: number,
  release: number,
  makeupDb = 0,
  key?: Float32Array,
): void => {
  const aA = Math.exp(-1 / (attack * SR))
  const aR = Math.exp(-1 / (release * SR))
  let e = 0
  const mk = db(makeupDb)
  for (let i = 0; i < s.l.length; i++) {
    const x = key ? Math.abs(key[i]!) : Math.max(Math.abs(s.l[i]!), Math.abs(s.r[i]!))
    e = x > e ? aA * e + (1 - aA) * x : aR * e + (1 - aR) * x
    const lvl = 20 * Math.log10(e + 1e-9)
    const over = lvl - thresholdDb
    const g = over > 0 ? db(-over * (1 - 1 / ratio)) : 1
    s.l[i]! *= g * mk
    s.r[i]! *= g * mk
  }
}

/** Lookahead brickwall limiter followed by a soft knee. */
export const limit = (s: Stereo, ceilingDb = -1, look = 0.004, release = 0.08): void => {
  const c = db(ceilingDb)
  const n = s.l.length
  const la = Math.max(1, Math.round(look * SR))
  const need = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(s.l[i]!), Math.abs(s.r[i]!))
    need[i] = p > c ? c / p : 1
  }
  // Running minimum over the lookahead window (backward pass), then smooth.
  const gmin = new Float32Array(n)
  for (let i = n - 1; i >= 0; i--) {
    let m = need[i]!
    if (i + 1 < n) m = Math.min(m, gmin[i + 1]! + (1 - gmin[i + 1]!) / la)
    gmin[i] = m
  }
  const aR = Math.exp(-1 / (release * SR))
  let g = 1
  for (let i = 0; i < n; i++) {
    const t = gmin[i]!
    g = t < g ? t : aR * g + (1 - aR) * t
    s.l[i] = clamp(s.l[i]! * g, -c, c)
    s.r[i] = clamp(s.r[i]! * g, -c, c)
  }
}

/** Mid/side width: 1 keeps, >1 widens, 0 mono. */
export const width = (s: Stereo, w: number): void => {
  for (let i = 0; i < s.l.length; i++) {
    const m = (s.l[i]! + s.r[i]!) * 0.5
    const d = (s.l[i]! - s.r[i]!) * 0.5 * w
    s.l[i] = m + d
    s.r[i] = m - d
  }
}

/** Short fades so a buffer never starts or ends with a click. */
export const fadeEdges = (s: Stereo, inSec = 0.001, outSec = 0.02): void => {
  const a = Math.round(inSec * SR)
  const b = Math.round(outSec * SR)
  const n = s.l.length
  for (let i = 0; i < a && i < n; i++) {
    s.l[i]! *= i / a
    s.r[i]! *= i / a
  }
  for (let i = 0; i < b && i < n; i++) {
    const g = i / b
    s.l[n - 1 - i]! *= g
    s.r[n - 1 - i]! *= g
  }
}

/** Trims trailing near-silence, keeping a short fade. */
export const trim = (s: Stereo, floorDb = -70): Stereo => {
  const f = db(floorDb)
  let end = s.l.length
  while (end > 1 && Math.abs(s.l[end - 1]!) < f && Math.abs(s.r[end - 1]!) < f) end--
  end = Math.min(s.l.length, end + Math.round(0.01 * SR))
  const out = { l: s.l.slice(0, end), r: s.r.slice(0, end) }
  fadeEdges(out, 0.0005, 0.015)
  return out
}

// ---------------------------------------------------------------- io

export const wav = (s: Stereo): Buffer => {
  const n = s.l.length
  const buf = Buffer.alloc(44 + n * 4)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + n * 4, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(2, 22)
  buf.writeUInt32LE(SR, 24)
  buf.writeUInt32LE(SR * 4, 28)
  buf.writeUInt16LE(4, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(n * 4, 40)
  // TPDF dither to 16 bit.
  const rng = new Rng(99)
  for (let i = 0; i < n; i++) {
    const d = (rng.next() - rng.next()) / 32768
    buf.writeInt16LE(Math.round(clamp(s.l[i]! + d, -1, 1) * 32767), 44 + i * 4)
    buf.writeInt16LE(Math.round(clamp(s.r[i]! + d, -1, 1) * 32767), 46 + i * 4)
  }
  return buf
}
