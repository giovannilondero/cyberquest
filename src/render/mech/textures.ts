// Procedural PBR detail textures, generated on the CPU into DataTextures so that
// no external assets (and no DOM canvas) are needed. All are tileable.
import * as THREE from 'three'
import { rng } from './kit.ts'

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Tileable value noise on a `px`×`py` lattice over the unit square. */
function noise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px
  const y = v * py
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const ix0 = ((x0 % px) + px) % px
  const iy0 = ((y0 % py) + py) % py
  const ix1 = (ix0 + 1) % px
  const iy1 = (iy0 + 1) % py
  const a = hash(ix0, iy0, seed)
  const b = hash(ix1, iy0, seed)
  const c = hash(ix0, iy1, seed)
  const d = hash(ix1, iy1, seed)
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

function fbm(u: number, v: number, period: number, octaves: number, seed: number, aspect = 1): number {
  let sum = 0
  let amp = 0.5
  let norm = 0
  let p = period
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(u, v, Math.max(1, Math.round(p * aspect)), p, seed + o * 31)
    norm += amp
    amp *= 0.5
    p *= 2
  }
  return sum / norm
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function texture(data: Uint8Array, size: number, srgb: boolean, repeat = true): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

const b8 = (x: number): number => Math.max(0, Math.min(255, Math.round(x * 255)))

function normalFromHeight(h: Float32Array, size: number, strength: number): Uint8Array {
  const out = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)] ?? 0
      const r = h[y * size + ((x + 1) % size)] ?? 0
      const d = h[((y - 1 + size) % size) * size + x] ?? 0
      const u = h[((y + 1) % size) * size + x] ?? 0
      let nx = (l - r) * strength
      let ny = (d - u) * strength
      let nz = 1
      const len = Math.hypot(nx, ny, nz)
      nx /= len
      ny /= len
      nz /= len
      const i = (y * size + x) * 4
      out[i] = b8(nx * 0.5 + 0.5)
      out[i + 1] = b8(ny * 0.5 + 0.5)
      out[i + 2] = b8(nz * 0.5 + 0.5)
      out[i + 3] = 255
    }
  }
  return out
}

/** Thin random scratches, wrapped around the tile. */
function scratches(size: number, count: number, seed: number, maxLen: number, dirBias = 0): Float32Array {
  const out = new Float32Array(size * size)
  const r = rng(seed)
  for (let i = 0; i < count; i++) {
    let x = r() * size
    let y = r() * size
    const ang = dirBias !== 0 && r() < 0.6 ? dirBias + (r() - 0.5) * 0.3 : r() * Math.PI
    const len = (0.2 + r() * 0.8) * maxLen
    const dx = Math.cos(ang)
    const dy = Math.sin(ang)
    const k = 0.35 + r() * 0.65
    for (let s = 0; s < len; s++) {
      const ix = ((Math.round(x) % size) + size) % size
      const iy = ((Math.round(y) % size) + size) % size
      const fade = Math.sin((s / len) * Math.PI)
      const idx = iy * size + ix
      out[idx] = Math.max(out[idx] ?? 0, k * fade)
      x += dx + (r() - 0.5) * 0.3
      y += dy + (r() - 0.5) * 0.3
    }
  }
  return out
}

export interface SurfaceMaps {
  readonly map: THREE.DataTexture
  readonly roughness: THREE.DataTexture
  readonly normal: THREE.DataTexture
}

/** Battle-worn painted armour: mottling, grime, rain streaks, chips, scratches. */
export function paintMaps(size = 512): SurfaceMaps {
  const albedo = new Uint8Array(size * size * 4)
  const rough = new Uint8Array(size * size * 4)
  const height = new Float32Array(size * size)
  const scr = scratches(size, 260, 11, size * 0.12)
  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const i = y * size + x
      const mott = fbm(u, v, 6, 5, 1)
      const grime = smooth(0.52, 0.78, fbm(u, v, 3, 5, 7))
      const streak = smooth(0.55, 0.95, noise(u, v, 90, 3, 3)) * smooth(0.35, 0.7, fbm(u, v, 4, 3, 9))
      const chipN = fbm(u, v, 36, 3, 5)
      const cluster = smooth(0.58, 0.74, fbm(u, v, 4, 3, 15))
      const chip = smooth(0.71, 0.74, chipN) * cluster
      const chipEdge = (smooth(0.67, 0.71, chipN) * cluster - chip) * 0.8
      const s = scr[i] ?? 0
      const dent = fbm(u, v, 24, 3, 13)
      let a = (0.9 + 0.1 * mott) * (1 - 0.32 * grime) * (1 - 0.22 * streak) * (1 - 0.16 * s)
      a *= 1 + 0.08 * chipEdge
      let r = a
      let g = a * (1 - 0.03 * grime)
      let b = a * (1 - 0.07 * grime)
      // Chipped paint exposes dark primer/metal.
      r = r * (1 - chip) + 0.34 * chip
      g = g * (1 - chip) + 0.34 * chip
      b = b * (1 - chip) + 0.35 * chip
      const k = i * 4
      albedo[k] = b8(r)
      albedo[k + 1] = b8(g)
      albedo[k + 2] = b8(b)
      albedo[k + 3] = 255
      const ro = 0.48 + 0.16 * mott + 0.22 * grime + 0.08 * streak - 0.2 * chip - 0.18 * s
      rough[k] = rough[k + 1] = rough[k + 2] = b8(ro)
      rough[k + 3] = 255
      height[i] = -0.9 * chip - 0.6 * s + 0.25 * dent
    }
  }
  return {
    map: texture(albedo, size, true),
    roughness: texture(rough, size, false),
    normal: texture(normalFromHeight(height, size, 2.2), size, false),
  }
}

/** Machined / brushed metal with oily grime. */
export function metalMaps(size = 512): SurfaceMaps {
  const albedo = new Uint8Array(size * size * 4)
  const rough = new Uint8Array(size * size * 4)
  const height = new Float32Array(size * size)
  const scr = scratches(size, 340, 21, size * 0.2, 0)
  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const i = y * size + x
      const brushed = fbm(u, v, 160, 2, 41, 0.025)
      const mott = fbm(u, v, 5, 4, 43)
      const grime = smooth(0.5, 0.8, fbm(u, v, 4, 5, 47))
      const s = scr[i] ?? 0
      const a = (0.82 + 0.12 * brushed + 0.08 * mott) * (1 - 0.4 * grime) * (1 + 0.25 * s)
      const k = i * 4
      albedo[k] = b8(a)
      albedo[k + 1] = b8(a * (1 - 0.03 * grime))
      albedo[k + 2] = b8(a * (1 - 0.06 * grime))
      albedo[k + 3] = 255
      const ro = 0.32 + 0.14 * brushed + 0.12 * mott + 0.3 * grime - 0.12 * s
      rough[k] = rough[k + 1] = rough[k + 2] = b8(ro)
      rough[k + 3] = 255
      height[i] = 0.15 * brushed - 0.4 * s
    }
  }
  return {
    map: texture(albedo, size, true),
    roughness: texture(rough, size, false),
    normal: texture(normalFromHeight(height, size, 1.6), size, false),
  }
}

export interface ClothMaps extends SurfaceMaps {
  /** Torn edges + holes for the trailing scarf (u across, v along the tail). */
  readonly alpha: THREE.DataTexture
}

export function clothMaps(size = 256): ClothMaps {
  const albedo = new Uint8Array(size * size * 4)
  const rough = new Uint8Array(size * size * 4)
  const alpha = new Uint8Array(size * size * 4)
  const height = new Float32Array(size * size)
  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const i = y * size + x
      const warp = Math.sin(u * Math.PI * 2 * 96) * 0.5 + 0.5
      const weft = Math.sin(v * Math.PI * 2 * 96) * 0.5 + 0.5
      const weave = (x + y) % 4 < 2 ? warp : weft
      const stain = smooth(0.45, 0.8, fbm(u, v, 4, 5, 61))
      const fade = fbm(u, v, 3, 3, 67)
      const a = (0.78 + 0.18 * weave + 0.1 * fade) * (1 - 0.45 * stain)
      const k = i * 4
      albedo[k] = b8(a)
      albedo[k + 1] = b8(a * (1 - 0.08 * stain))
      albedo[k + 2] = b8(a * (1 - 0.12 * stain))
      albedo[k + 3] = 255
      rough[k] = rough[k + 1] = rough[k + 2] = b8(0.82 + 0.15 * weave)
      rough[k + 3] = 255
      height[i] = weave * 0.5 + fbm(u, v, 8, 3, 71) * 0.15
      // Torn tail: jagged rip line plus burn holes, both denser towards the tip.
      const rip = 0.8 + 0.12 * (fbm(u, 0.5, 6, 4, 73) - 0.5) * 2 + 0.06 * Math.sin(u * 37)
      const tooth = Math.abs(((u * 9 + fbm(u, v, 5, 2, 79) * 2) % 1) - 0.5) * 0.18
      const edge = v < rip - tooth ? 1 : 0
      const holeN = fbm(u, v, 7, 4, 83)
      const hole = holeN > 0.74 - 0.14 * smooth(0.3, 0.85, v) ? 0 : 1
      const side = Math.min(u, 1 - u)
      const fray = side < 0.03 * smooth(0.4, 1, v) * (1 + noise(u, v, 4, 64, 89)) ? 0 : 1
      alpha[k] = alpha[k + 1] = alpha[k + 2] = edge * hole * fray * 255
      alpha[k + 3] = 255
    }
  }
  return {
    map: texture(albedo, size, true),
    roughness: texture(rough, size, false),
    normal: texture(normalFromHeight(height, size, 0.6), size, false),
    alpha: texture(alpha, size, false, false),
  }
}

// ───────────────────────────── decals ─────────────────────────────

// 5×7 bitmap glyphs, rows top → bottom.
const FONT: Record<string, string> = {
  '0': '01110100011001110101110011000101110',
  '1': '00100011000010000100001000010001110',
  '2': '01110100010000100110010001000011111',
  '3': '11110000010000101110000010000111110',
  '4': '00010001100101010010111110001000010',
  '5': '11111100001111000001000011000101110',
  '6': '00110010001000011110100011000101110',
  '7': '11111000010001000100010000100001000',
  '8': '01110100011000101110100011000101110',
  '9': '01110100011000101111000010001001100',
  A: '01110100011000111111100011000110001',
  C: '01110100011000010000100001000101110',
  D: '11100100101000110001100011001011100',
  B: '11110100011000111110100011000111110',
  E: '11111100001000011110100001000011111',
  F: '11111100001000011110100001000010000',
  G: '01110100011000010111100011000101111',
  H: '10001100011000111111100011000110001',
  I: '01110001000010000100001000010001110',
  K: '10001100101010011000101001001010001',
  L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001',
  N: '10001110011010110011100011000110001',
  O: '01110100011000110001100011000101110',
  P: '11110100011000111110100001000010000',
  Q: '01110100011000110001101011001001101',
  R: '11110100011000111110101001001010001',
  S: '01111100001000001110000010000111110',
  T: '11111001000010000100001000010000100',
  U: '10001100011000110001100011000101110',
  V: '10001100011000110001100010101000100',
  W: '10001100011000110101101011010101010',
  X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100',
  Z: '11111000010001000100010001000011111',
  J: '00111000100001000010100101001001100',
  '-': '00000000000000011111000000000000000',
  '/': '00001000010001000100010001000010000',
  '.': '00000000000000000000000000110001100',
  ' ': '00000000000000000000000000000000000',
}

class Atlas {
  readonly data: Uint8Array
  readonly size: number
  constructor(size: number) {
    this.size = size
    this.data = new Uint8Array(size * size * 4)
  }
  /** Plots in UV space: (u, v) with v up. */
  dot(px: number, py: number, a = 1): void {
    const x = Math.round(px)
    const y = Math.round(py)
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return
    const k = (y * this.size + x) * 4
    this.data[k] = this.data[k + 1] = this.data[k + 2] = 255
    this.data[k + 3] = Math.max(this.data[k + 3] ?? 0, b8(a))
  }
  rect(u0: number, v0: number, u1: number, v1: number): void {
    const s = this.size
    for (let y = Math.floor(v0 * s); y < Math.ceil(v1 * s); y++) {
      for (let x = Math.floor(u0 * s); x < Math.ceil(u1 * s); x++) this.dot(x, y)
    }
  }
  poly(pts: ReadonlyArray<readonly [number, number]>): void {
    const s = this.size
    let minU = 1
    let maxU = 0
    let minV = 1
    let maxV = 0
    for (const [u, v] of pts) {
      minU = Math.min(minU, u)
      maxU = Math.max(maxU, u)
      minV = Math.min(minV, v)
      maxV = Math.max(maxV, v)
    }
    for (let y = Math.floor(minV * s); y <= Math.ceil(maxV * s); y++) {
      for (let x = Math.floor(minU * s); x <= Math.ceil(maxU * s); x++) {
        const u = (x + 0.5) / s
        const v = (y + 0.5) / s
        let inside = false
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const pi = pts[i]
          const pj = pts[j]
          if (!pi || !pj) continue
          if (pi[1] > v !== pj[1] > v && u < ((pj[0] - pi[0]) * (v - pi[1])) / (pj[1] - pi[1]) + pi[0])
            inside = !inside
        }
        if (inside) this.dot(x, y)
      }
    }
  }
  ring(cu: number, cv: number, r0: number, r1: number): void {
    const s = this.size
    for (let y = Math.floor((cv - r1) * s); y <= Math.ceil((cv + r1) * s); y++) {
      for (let x = Math.floor((cu - r1) * s); x <= Math.ceil((cu + r1) * s); x++) {
        const d = Math.hypot((x + 0.5) / s - cu, (y + 0.5) / s - cv)
        if (d >= r0 && d <= r1) this.dot(x, y)
      }
    }
  }
  /** Bitmap text; (u, v) is the top-left corner, `px` the glyph pixel size in UV. */
  text(str: string, u: number, v: number, px: number): void {
    let cx = u
    for (const ch of str.toUpperCase()) {
      const g = FONT[ch] ?? FONT[' '] ?? ''
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (g[row * 5 + col] === '1')
            this.rect(
              cx + col * px,
              v - (row + 1) * px,
              cx + (col + 1) * px - px * 0.08,
              v - row * px - px * 0.08,
            )
        }
      }
      cx += px * 6
    }
  }
}

/** Stencil "07" with military bridges, drawn as segment bars. */
function stencilDigit(a: Atlas, d: '0' | '7', u: number, v: number, w: number, h: number): void {
  const t = w * 0.24
  const gap = t * 0.55
  if (d === '0') {
    a.rect(u, v + gap, u + t, v + h - gap) // left
    a.rect(u + w - t, v + gap, u + w, v + h - gap) // right
    a.poly([
      [u + gap * 0.8, v + h],
      [u + w - gap * 0.8, v + h],
      [u + w - t - gap * 0.2, v + h - t],
      [u + t + gap * 0.2, v + h - t],
    ])
    a.poly([
      [u + gap * 0.8, v],
      [u + w - gap * 0.8, v],
      [u + w - t - gap * 0.2, v + t],
      [u + t + gap * 0.2, v + t],
    ])
  } else {
    a.rect(u, v + h - t, u + w - gap, v + h)
    a.poly([
      [u + w, v + h - gap * 0.4],
      [u + w - t * 1.1, v + h - gap * 0.4],
      [u + w * 0.3, v],
      [u + w * 0.3 + t * 1.15, v],
    ])
  }
}

export function decalAtlas(size = 1024): THREE.DataTexture {
  const a = new Atlas(size)
  // number: big stencil "07" in [0,.5]x[.5,1]
  stencilDigit(a, '0', 0.04, 0.56, 0.19, 0.38)
  stencilDigit(a, '7', 0.27, 0.56, 0.19, 0.38)
  // code: unit designation in [.5,1]x[.75,1]
  a.text('CQ-07', 0.53, 0.975, 0.0145)
  a.text('MK.IV / AEGIS', 0.53, 0.86, 0.0058)
  a.rect(0.53, 0.775, 0.97, 0.782)
  a.rect(0.53, 0.762, 0.7, 0.768)
  // barcode in [.5,1]x[.5,.75]
  const r = rng(97)
  let x = 0.53
  while (x < 0.96) {
    const w = 0.003 + r() * 0.008
    a.rect(x, 0.56, x + w, 0.72)
    x += w + 0.003 + r() * 0.006
  }
  // arrow in [0,.25]x[.25,.5]
  a.poly([
    [0.125, 0.48],
    [0.225, 0.38],
    [0.165, 0.38],
    [0.165, 0.27],
    [0.085, 0.27],
    [0.085, 0.38],
    [0.025, 0.38],
  ])
  // warning triangle in [.25,.5]x[.25,.5]
  a.poly([
    [0.375, 0.485],
    [0.49, 0.27],
    [0.26, 0.27],
  ])
  {
    // knock out the inside with a smaller triangle, then add "!"
    const s = a.size
    for (let yy = Math.floor(0.29 * s); yy < Math.ceil(0.44 * s); yy++) {
      for (let xx = Math.floor(0.29 * s); xx < Math.ceil(0.46 * s); xx++) {
        const u = (xx + 0.5) / s
        const v = (yy + 0.5) / s
        const left = (u - 0.29) / (0.375 - 0.29) >= (v - 0.29) / (0.445 - 0.29)
        const right = (0.46 - u) / (0.46 - 0.375) >= (v - 0.29) / (0.445 - 0.29)
        if (left && right && v > 0.29) a.data[(yy * s + xx) * 4 + 3] = 0
      }
    }
    a.rect(0.366, 0.34, 0.384, 0.415)
    a.rect(0.366, 0.305, 0.384, 0.325)
  }
  // targeting ring in [.5,.75]x[.25,.5]
  a.ring(0.625, 0.375, 0.08, 0.1)
  a.ring(0.625, 0.375, 0.03, 0.04)
  for (const [du, dv] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    a.rect(
      0.625 + du * 0.1 - 0.006 + (du === 0 ? 0 : du * -0.02),
      0.375 + dv * 0.1 - 0.006 + (dv === 0 ? 0 : dv * -0.02),
      0.625 + du * 0.1 + 0.006,
      0.375 + dv * 0.1 + 0.006,
    )
  }
  // hazard stripes in [.75,1]x[.25,.5]
  for (let i = -2; i < 6; i++) {
    const u0 = 0.75 + i * 0.05
    a.poly(
      [
        [Math.max(0.75, u0), 0.26],
        [Math.min(1, u0 + 0.025), 0.26],
        [Math.min(1, u0 + 0.025 + 0.2), 0.49],
        [Math.max(0.75, u0 + 0.2), 0.49],
      ].map(([u, v]) => [Math.min(0.995, Math.max(0.755, u ?? 0)), v ?? 0] as const),
    )
  }
  // dots / indicator row in [0,.5]x[0,.25]
  for (let i = 0; i < 6; i++) a.rect(0.03 + i * 0.075, 0.08, 0.075 + i * 0.075, 0.17)
  // small text block in [.5,1]x[0,.25]
  a.text('HYD PRESS 3000', 0.53, 0.22, 0.0042)
  a.text('NO STEP', 0.53, 0.18, 0.0042)
  a.text('LIFT POINT', 0.53, 0.14, 0.0042)
  a.text('UNIT CQ-07 SER 4471-A', 0.53, 0.1, 0.0042)
  a.text('DANGER HIGH VOLTAGE', 0.53, 0.06, 0.0042)
  const t = texture(a.data, size, true, false)
  t.premultiplyAlpha = false
  return t
}

/** Star-shaped muzzle flash sprite (white, alpha in A). */
export function flashTexture(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5
      const v = (y + 0.5) / size - 0.5
      const r = Math.hypot(u, v) * 2
      const a = Math.atan2(v, u)
      const spikes = Math.pow(Math.abs(Math.cos(a * 3)), 12) * Math.max(0, 1 - r)
      const core = Math.exp(-r * r * 18)
      const halo = Math.max(0, 1 - r) ** 2 * 0.35
      const i = Math.min(1, core + spikes * 0.9 + halo)
      const k = (y * size + x) * 4
      data[k] = data[k + 1] = data[k + 2] = b8(i)
      data[k + 3] = b8(i)
    }
  }
  return texture(data, size, true, false)
}
