import * as T from 'three'
import { TILE, type Mission } from '../../mission.ts'
import { type Ctx, patch } from '../arena/common.ts'
import { AUX_FRAG_HEAD, AUX_VERT, AUX_VERT_HEAD, Bake, clump, pebble, tris } from '../arena/ground.ts'
import { CHUNK } from './surface.ts'
import { theme } from './theme.ts'
import { finish, type Job } from '../slice.ts'

/*
 * Low ground detail for walkable cells: decals (paint, stencils, scorch, moss) and tiny solids
 * (< 0.3 m: LEDs, grates, bolts, cables, leaves, basalt chips, shells, coral). No collision.
 * Everything is merged per CHUNK into two meshes (flat decals / shadow-casting solids) sharing
 * one patched material whose per-vertex `aux.z` selects the shading kind.
 */

const PAINT = 0
const DIGIT = 1
const LED = 2
const GRATE = 3
const METAL = 4
const RUBBER = 5
const SCORCH = 6
const STONE = 7
const BASALT = 8
const LEAF = 9
const PATCH = 10
const SHELL = 11
const CORAL = 12
const HAZARD = 13
const SKID = 14
const RING = 15

/** Decal lift per kind (m) so overlapping decals never z-fight. */
const LIFT: Record<number, number> = {
  [SCORCH]: 0.006,
  [PATCH]: 0.008,
  [SKID]: 0.01,
  [HAZARD]: 0.012,
  [PAINT]: 0.014,
  [RING]: 0.014,
  [DIGIT]: 0.016,
}

const FRAG_HEAD = /* glsl */ `${AUX_FRAG_HEAD}
const int DIG[10] = int[10](63, 6, 91, 79, 102, 109, 125, 7, 127, 111);
float segD(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.); return length(pa - ba * h); }
// stencil seven-segment glyph distance (p in [-.5,.5]^2), gaps act as stencil bridges
float glyph(vec2 p, int d){
  const float X = .3, Y = .44, G = .075;
  vec2 A[7] = vec2[7](vec2(-X + G, Y), vec2(X, Y - G), vec2(X, -G), vec2(-X + G, -Y), vec2(-X, -G), vec2(-X, Y - G), vec2(-X + G, 0.));
  vec2 B[7] = vec2[7](vec2(X - G, Y), vec2(X, G), vec2(X, -Y + G), vec2(X - G, -Y), vec2(-X, -Y + G), vec2(-X, G), vec2(X - G, 0.));
  int m = DIG[clamp(d, 0, 9)]; float r = 9.;
  for (int i = 0; i < 7; i++) if (((m >> i) & 1) == 1) r = min(r, segD(p, A[i], B[i]));
  return r - .07;
}
`

const PRE = /* glsl */ `
vec3 c = vCol; float al = 1.; float kd = vAux.z; vec2 uv = vAux.xy; float sdd = vAux.w;
float rr = .82; float mm = 0.; vec3 em = vec3(0.); float hh = 0.;
float pn = fbm3(vW.xz * 3.1 + sdd * 17.);
float heat = .55 + .45 * sin(uTime * 1.3 + sdd * 40. + vW.x * .7);
vec3 lavaC = mix(vec3(1., .3, .04), uAccent, .3);
if (kd < .5 || (kd > 12.5 && kd < 13.5)) {
  // worn paint / hazard chevrons: worn through in patches, scuffed edges
  float w = fbm(vW.xz * 1.9 + sdd * 31.) + vnoise(vW.xz * 3.) * .25;
  if (w < .44) discard;
  if (kd > 12.5) c = mix(vec3(.025), vec3(.92, .6, .07), step(.5, fract((vW.x + vW.z) * 1.4)));
  c *= (.72 + .32 * pn) * mix(.6, 1., smoothstep(.44, .58, w));
  rr = .5; hh = -.12;
} else if (kd < 1.5) {
  int d = int(floor(sdd * 10.));
  if (glyph(uv - .5, d) > 0.) discard;
  if (fbm(vW.xz * 2.4 + sdd * 9.) + vnoise(vW.xz * 3.5) * .2 < .4) discard;
  c *= .7 + .35 * pn; rr = .5;
} else if (kd < 2.5) {
  // inset LED strip: dark housing, segmented diodes with a travelling pulse
  float core = 1. - smoothstep(.2, .42, abs(uv.y - .5));
  float dio = smoothstep(.15, .35, abs(fract((vW.x + vW.z) * 4.) - .5));
  float pulse = pow(.5 + .5 * sin(uTime * 2.6 - (vW.x + vW.z) * 1.2 + sdd * 6.), 3.);
  c = mix(vec3(.04, .045, .05), uAccent * .4, core);
  em += uAccent * core * dio * (.34 + .8 * pulse);
  rr = .25; mm = .5;
} else if (kd < 3.5) {
  // floor grate: frame + slots over a faintly lit sump
  float frame = max(step(.43, abs(uv.x - .5)), step(.38, abs(uv.y - .5)));
  float slot = mix(.58, step(.42, fract(uv.x * 11.)), 1. - smoothstep(.2,.48,fwidth(uv.x)*11.));
  float solid = max(frame, slot);
  c = mix(vec3(.012), vec3(.2, .21, .23) * (.8 + .4 * pn), solid);
  em += uAccent * (1. - solid) * .12 * (.6 + .4 * sin(uTime * 1.7 + sdd * 9.));
  hh = solid * .4; mm = solid * .8; rr = mix(.9, .35, solid);
} else if (kd < 4.5) {
  float rust = smoothstep(.5, .8, fbm(vW.xz * 4. + vW.y * 6. + sdd * 5.));
  c *= .8 + .3 * pn;
  c = mix(c, vec3(.26, .11, .05), rust * .8);
  mm = mix(.85, .2, rust); rr = mix(.35, .9, rust); hh = pn * .3;
} else if (kd < 5.5) {
  c *= .8 + .3 * pn; rr = .55; hh = sin(uv.x * 80.) * .15;
} else if (kd < 6.5) {
  // scorch / stain decal: soot fan with irregular edge, embers on hot ground
  vec2 o = uv - .5; float d = length(o) * 2.;
  float n = fbm(vW.xz * 1.3 + sdd * 20.);
  float edge = .55 + n * .5;
  al = smoothstep(edge, edge - .35, d) * .9;
  if (al < .01) discard;
  float ang = atan(o.y, o.x);
  float rays = vnoise(vec2(ang * 7. + sdd * 40., d * 1.5));
  c = mix(c, c * 2.2, smoothstep(.1, .9, d) * rays) * (.8 + .3 * pn);
  al *= .55 + .45 * smoothstep(1., .3, d) + rays * .1;
  rr = .95; hh = rays * .3;
  vec3 ev = voronoi(vW.xz * 6. + sdd * 7.);
  float ember = step(.88, ev.z) * smoothstep(.13, .04, ev.x) * smoothstep(.75, .1, d);
  em += lavaC * ember * heat * uHot * 1.6;
} else if (kd < 7.5) {
  c *= .72 + .45 * pn; hh = fbm(vW.xz * 6. + vW.y * 4.) * .8; rr = .85;
  c = mix(c, c * uTop, smoothstep(.7, .95, vWN.y) * pn);
} else if (kd < 8.5) {
  // basalt chip: dark, faceted, glowing seams on hot chips
  vec3 v = voronoi(vW.xz * 7. + vW.y * 5. + sdd * 11.);
  float cr = smoothstep(.09, 0., v.y);
  c *= (.6 + .6 * pn) * (1. - cr * .7); rr = .75 - v.z * .2; hh = pn * .5 - cr;
  em += lavaC * cr * heat * uHot * step(.7, sdd) * 1.4;
} else if (kd < 9.5) {
  float vein = smoothstep(.05, 0., abs(uv.x - .5)) + smoothstep(.03, 0., abs(fract(uv.y * 4. + abs(uv.x - .5) * 3.) - .5)) * .4;
  c *= (.7 + .5 * pn) * (1. - vein * .35); rr = .85; hh = vein * .3;
} else if (kd < 10.5) {
  // soft patch (moss, ash, silt): ragged disc
  float d = length(uv - .5) * 2.;
  float n = fbm(vW.xz * 2.3 + sdd * 7.);
  float edge = .45 + n * .6;
  al = smoothstep(edge, edge - .3, d) * .85;
  if (al < .01) discard;
  c *= .55 + .75 * vnoise(vW.xz * 3. + 3.); hh = n * .8; rr = .95;
} else if (kd < 11.5) {
  float rib = .5 + .5 * sin(uv.x * 70.);
  c *= .78 + .3 * rib;
  c += .05 * vec3(sin(uv.y * 20. + sdd * 9.), sin(uv.y * 20. + 2.), sin(uv.y * 20. + 4.));
  rr = .35; hh = rib * .3;
} else if (kd < 12.5) {
  float tip = smoothstep(.72, 1., uv.y);
  c *= .5 + .6 * uv.y; rr = .6; hh = sin(uv.y * 40.) * .2;
  em += mix(c, uAccent, .6) * tip * (1. + .6 * sin(uTime * 2. + sdd * 30.)) * uGlow;
} else if (kd < 14.5) {
  // tyre skid: tread bars, smeared ends
  float tr = step(.5, fract(dot(vW.xz, vec2(.7071)) * 6.));
  float n = fbm(vW.xz * 3. + sdd * 9.);
  if (n < .38 + abs(uv.y - .5) * .5) discard;
  c = vec3(.018) * (.8 + .5 * tr); rr = .7; hh = tr * .2;
} else {
  // landing-pad ring: double ring with tick marks
  vec2 o = uv - .5; float d = length(o) * 2.;
  float ang = atan(o.y, o.x) / 6.2831853 + .5;
  float ring = step(abs(d - .95), .025) + step(abs(d - .78), .012);
  float tick = step(.82, d) * step(d, .9) * step(.8, fract(ang * 24.));
  float m = max(ring, tick);
  if (m < .5 || fbm(vW.xz * 1.9 + 4.) < .38) discard;
  c *= .75 + .3 * pn; rr = .5;
}
// Paint belongs to the road. Keep objective colours and white for live signals.
if (kd < 1.5 || kd > 14.5 || (kd > 12.5 && kd < 13.5)) al *= kd > 12.5 && kd < 13.5 ? .82 : .48;
rr = max(.26, rr * uWet);
diffuseColor.rgb = c;
diffuseColor.a = al;
`

function material(ctx: Ctx, accent: T.Color, hot: number, wet: number, glow: number, decal: boolean) {
  const m = new T.MeshStandardMaterial({ roughness: 0.8, metalness: 0 })
  if (decal) {
    m.polygonOffset = true
    m.polygonOffsetFactor = -1
    m.polygonOffsetUnits = -2
    m.transparent = true
    m.depthWrite = false
  }
  return patch(m, ctx, {
    uniforms: {
      uAccent: { value: accent },
      uHot: { value: hot },
      uWet: { value: wet },
      uGlow: { value: glow },
      uTop: { value: new T.Color(1.1, 1.25, 0.8) },
    },
    vertexHead: AUX_VERT_HEAD,
    vertex: AUX_VERT,
    fragHead: FRAG_HEAD,
    pre: PRE,
    roughness: 'roughnessFactor = rr;',
    metalness: 'metalnessFactor = mm;',
    normal: 'normal = bumpN(normal, hh, .195);',
    emissive: 'totalEmissiveRadiance += em;',
  })
}

/** Folded leaf: V-shaped (two triangles along a raised-edge midrib), 1 m long on Z. */
function leafGeo(): T.BufferGeometry {
  const b = [0, 0, 0.5]
  const t = [0, 0, -0.5]
  const r = [0.3, 0.06, 0]
  const l = [-0.3, 0.06, 0]
  return tris([...b, ...r, ...t, ...b, ...t, ...l], [0.5, 0, 1, 0.5, 0.5, 1, 0.5, 0, 0.5, 1, 0, 0.5])
}

/** Flat five-armed star (abyss starfish), unit radius. */
function starGeo(): T.BufferGeometry {
  const s = new T.Shape()
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2
    const r = i % 2 ? 0.38 : 1
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    else s.moveTo(r, 0)
  }
  return new T.ShapeGeometry(s, 1).rotateX(-Math.PI / 2)
}

export function buildDetails(ctx: Ctx, mission: Mission): void {
  finish(detailsJob(ctx, mission))
}

/** `buildDetails` as a resumable job (see slice.ts). */
export function* detailsJob(ctx: Ctx, mission: Mission): Job {
  const r = ctx.rng
  const grid = mission.grid
  const rows = grid.length
  const cols = Math.max(1, ...grid.map((row) => row.length))
  const H = TILE / 2
  const ch = (c: number, w: number): string => grid[w]?.[c] ?? '#'
  const solid = (c: number, w: number): boolean => ch(c, w) === '#'
  const biome = mission.map
  const th = theme(biome, mission.element)
  const density = ctx.high ? 1 : 0.55

  /** Distance (m) from a point to the nearest solid tile; 0 inside one. */
  const clear = (x: number, z: number): number => {
    const c0 = Math.round(x / TILE)
    const r0 = Math.round(z / TILE)
    let m = 99
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        if (!solid(c0 + dc, r0 + dr)) continue
        const ox = Math.max(Math.abs(x - (c0 + dc) * TILE) - H, 0)
        const oz = Math.max(Math.abs(z - (r0 + dr) * TILE) - H, 0)
        m = Math.min(m, Math.hypot(ox, oz))
      }
    return m
  }
  // Gameplay markers keep a clear disc so pickups / objectives / gates read cleanly.
  const marks: Array<[number, number, number]> = []
  for (let w = 0; w < rows; w++)
    for (let c = 0; c < cols; c++) {
      const k = ch(c, w)
      if (k === 'G') marks.push([c * TILE, w * TILE, 3.2])
      else if ('HDX+WTF$'.includes(k)) marks.push([c * TILE, w * TILE, 1.8])
    }
  const free = (x: number, z: number, m = 0.5): boolean => {
    if (clear(x, z) < m) return false
    for (const [mx, mz, mr] of marks) if ((x - mx) ** 2 + (z - mz) ** 2 < mr * mr) return false
    return true
  }

  // per-chunk bakes: flat decals (no shadow) and tiny solids
  const flat = new Map<number, Bake>()
  const bits = new Map<number, Bake>()
  const bake = (set: Map<number, Bake>, x: number, z: number): Bake => {
    const key = Math.floor(z / CHUNK) * 4096 + Math.floor(x / CHUNK)
    let b = set.get(key)
    if (!b) set.set(key, (b = new Bake()))
    return b
  }

  const plane = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const disc = new T.CircleGeometry(0.5, 18).rotateX(-Math.PI / 2)
  const box = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const bolt = new T.CylinderGeometry(0.5, 0.5, 1, 6, 1).translate(0, 0.5, 0)
  const rod = new T.CylinderGeometry(0.5, 0.5, 1, 4, 1).rotateZ(Math.PI / 2).translate(0, 0.5, 0)
  const stones = [0, 1, 2].map((i) => pebble(i * 5.1 + 2, 0))
  const chips = [5, 6, 7].map((n) => new T.CylinderGeometry(0.62, 0.72, 1, n, 1).translate(0, 0.5, 0))
  const leaf = leafGeo()
  const star = starGeo()
  const cone = new T.ConeGeometry(0.5, 1, 7, 1).rotateZ(Math.PI / 2).translate(0, 0.5, 0)
  const scallop = new T.SphereGeometry(0.5, 7, 2, 0, Math.PI * 2, 0, Math.PI / 2)
  const branch = new T.CylinderGeometry(0.3, 0.5, 1, 5, 1).translate(0, 0.5, 0)
  const cap = new T.SphereGeometry(0.5, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2)
  const owned: T.BufferGeometry[] = []

  const tone = (hex: number, v = 0.3): T.Color => new T.Color(hex).multiplyScalar(1 - v / 2 + r() * v)
  const decal = (
    kind: number,
    x: number,
    z: number,
    w: number,
    d: number,
    ry: number,
    c: T.Color,
    seed = r(),
    round = false,
  ): void =>
    bake(flat, x, z).add(round ? disc : plane, x, LIFT[kind] ?? 0.012, z, {
      s: new T.Vector3(w, 1, d),
      ry,
      c,
      kind,
      seed,
    })
  /** Decal strip from (x0,z0) to (x1,z1). */
  const stripe = (
    kind: number,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    w: number,
    c: T.Color,
  ): void => {
    const L = Math.hypot(x1 - x0, z1 - z0)
    decal(kind, (x0 + x1) / 2, (z0 + z1) / 2, L, w, Math.atan2(-(z1 - z0), x1 - x0), c)
  }
  const solidBit = (
    g: T.BufferGeometry,
    x: number,
    y: number,
    z: number,
    kind: number,
    c: T.Color,
    s: T.Vector3 | number,
    ry = r() * 6.283,
    rx = 0,
    rz = 0,
  ): void => bake(bits, x, z).add(g, x, y, z, { s, ry, rx, rz, c, kind, seed: r() })
  /** Two stencilled digits centred at (x,z), glyph height `hgt`. */
  const numerals = (x: number, z: number, n: number, hgt: number, c: T.Color): void => {
    const ds = [Math.floor(n / 10) % 10, n % 10]
    ds.forEach((d, i) => decal(DIGIT, x + (i - 0.5) * hgt * 0.62, z, hgt * 0.62, hgt, 0, c, (d + 0.5) / 10))
  }
  const led = (x0: number, z0: number, x1: number, z1: number): void => {
    const L = Math.hypot(x1 - x0, z1 - z0)
    solidBit(
      box,
      (x0 + x1) / 2,
      -0.004,
      (z0 + z1) / 2,
      LED,
      new T.Color(1, 1, 1),
      new T.Vector3(L, 0.02, 0.08),
      Math.atan2(-(z1 - z0), x1 - x0),
    )
  }
  const boltAt = (x: number, z: number): void =>
    solidBit(bolt, x, 0, z, METAL, tone(0x9aa0a8), new T.Vector3(0.07, 0.025, 0.07))
  const grate = (x: number, z: number, w: number, d: number, ry: number): void => {
    decal(HAZARD, x, z, w + 0.5, d + 0.5, ry, new T.Color(1, 1, 1))
    solidBit(box, x, -0.01, z, GRATE, new T.Color(1, 1, 1), new T.Vector3(w, 0.035, d), ry)
    const ca = Math.cos(ry)
    const sa = Math.sin(ry)
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const lx = u * (w / 2 + 0.12)
      const lz = v * (d / 2 + 0.12)
      boltAt(x + lx * ca + lz * sa, z - lx * sa + lz * ca)
    }
  }
  const skid = (x: number, z: number): void => {
    let a = r() * 6.283
    const bend = (r() - 0.5) * 0.5
    const n = 6 + Math.floor(r() * 6)
    const seed = r()
    let px = x
    let pz = z
    for (let i = 0; i < n; i++) {
      const nx = px + Math.cos(a) * 0.55
      const nz = pz + Math.sin(a) * 0.55
      if (!free(nx, nz, 0.9)) break
      const ox = -Math.sin(a) * 0.75
      const oz = Math.cos(a) * 0.75
      for (const k of [-1, 1])
        bake(flat, px, pz).add(plane, (px + nx) / 2 + ox * k, LIFT[SKID]!, (pz + nz) / 2 + oz * k, {
          s: new T.Vector3(0.62, 1, 0.26),
          ry: -a,
          c: new T.Color(1, 1, 1),
          kind: SKID,
          seed,
        })
      px = nx
      pz = nz
      a += bend
    }
  }
  const cable = (pts: T.Vector3[], rad: number, c: T.Color): void => {
    if (pts.some((p) => !free(p.x, p.z, 0.35))) return
    const curve = new T.CatmullRomCurve3(pts)
    const g = new T.TubeGeometry(curve, Math.max(8, Math.ceil(curve.getLength() * 4)), rad, 5, false)
    owned.push(g)
    bake(bits, pts[0]!.x, pts[0]!.z).add(g, 0, rad * 0.8, 0, { c, kind: RUBBER, seed: r() })
  }
  /** Direction from a cell centre towards its nearest walls: unit vectors of solid 4-neighbours. */
  const wallDirs = (c: number, w: number): Array<[number, number]> =>
    (
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as Array<[number, number]>
    ).filter(([dx, dz]) => solid(c + dx, w + dz))

  const cells: Array<{ c: number; w: number; x: number; z: number; k: string }> = []
  for (let w = 0; w < rows; w++)
    for (let c = 0; c < cols; c++) {
      const k = ch(c, w)
      if (k !== '#' && k !== 'G') cells.push({ c, w, x: c * TILE, z: w * TILE, k })
    }
  const hero = (k: string): boolean => k === 'S' || k === 'B'
  const sector = (c: number, w: number): number =>
    (Math.floor(w / 3) * 7 + Math.floor(c / 3) * 3 + mission.id) % 100

  /* ------------------------------------------------------------------ biomes */

  const reef = [0xc0506a, 0xd08a3a, 0x6a58b8, 0x3a9a8a, 0xb8b0a0]
  const shells = (cx: number, cz: number, n: number, rad: number): void => {
    for (const [x, z] of clump(r, cx, cz, Math.round(n * density), rad)) {
      if (!free(x, z, 0.35)) continue
      const roll = r()
      const s = 0.12 + r() * 0.12
      const c = tone([0xd8cdb8, 0xe0b49a, 0xb8a890][Math.floor(r() * 3)]!, 0.25)
      if (roll < 0.4) solidBit(scallop, x, 0, z, SHELL, c, new T.Vector3(s * 2, s * 0.5, s * 1.8))
      else if (roll < 0.7) solidBit(cone, x, s * 0.4, z, SHELL, c, new T.Vector3(s * 2.2, s * 0.8, s * 0.8))
      else if (roll < 0.8) solidBit(star, x, 0.012, z, SHELL, tone(0xc8602a, 0.3), s * 1.4)
      else
        solidBit(
          stones[Math.floor(r() * 3)]!,
          x,
          0.02,
          z,
          STONE,
          tone(0x4a5552),
          new T.Vector3(s, s * 0.5, s * 0.9),
        )
    }
  }
  const coral = (cx: number, cz: number): void => {
    const base = new T.Color(reef[Math.floor(r() * reef.length)]!)
    for (const [x, z] of clump(r, cx, cz, 3 + Math.floor(r() * 4), 0.3)) {
      if (!free(x, z, 0.3)) continue
      solidBit(
        branch,
        x,
        -0.01,
        z,
        CORAL,
        base.clone().multiplyScalar(0.8 + r() * 0.4),
        new T.Vector3(0.04 + r() * 0.03, 0.1 + r() * 0.17, 0.04 + r() * 0.03),
        r() * 6.283,
        (r() - 0.5) * 0.8,
        (r() - 0.5) * 0.8,
      )
    }
  }
  if (biome === 'rain') {
    const white = (): T.Color => tone(0xc9ccc6, 0.2)
    const yellow = (): T.Color => tone(0xd49a1a, 0.2)
    for (const { c, w, x, z, k } of cells) {
      yield
      const ew = !solid(c - 1, w) && !solid(c + 1, w)
      const ns = !solid(c, w - 1) && !solid(c, w + 1)
      const corridorX = ew && solid(c, w - 1) && solid(c, w + 1)
      const corridorZ = ns && solid(c - 1, w) && solid(c + 1, w)
      if (!hero(k) && (corridorX || corridorZ)) {
        // dashed double lane line, phase locked to world space so it runs on through cells
        const col = yellow()
        for (let t = Math.ceil((corridorX ? x : z) - H) + 0.5; t < (corridorX ? x : z) + H - 0.6; t += 2.4)
          for (const o of [-0.17, 0.17])
            if (corridorX) stripe(PAINT, t, z + o, t + 1.4, z + o, 0.1, col)
            else stripe(PAINT, x + o, t, x + o, t + 1.4, 0.1, col)
        if (r() < 0.25) {
          // edge LED run in the panel seam two metres off the lane
          const o = (r() < 0.5 ? -1 : 1) * 2
          const a = (r() - 0.5) * 3
          if (corridorX) led(x + a - 1.2, z + o, x + a + 1.2, z + o)
          else led(x + o, z + a - 1.2, x + o, z + a + 1.2)
        }
      } else if (!hero(k)) {
        // open plaza: one feature per panel quadrant at most
        for (const [qx, qz] of [
          [-2, -2],
          [2, -2],
          [-2, 2],
          [2, 2],
        ] as const) {
          const px = x + qx
          const pz = z + qz
          const roll = r()
          if (roll < 0.1 && free(px, pz, 1.6)) grate(px, pz, 1.3, 0.8, Math.floor(r() * 2) * (Math.PI / 2))
          else if (roll < 0.2 && free(px, pz, 1.2)) {
            // "keep clear" box with sector stencil in the corner
            const col = white()
            const e = 1.6
            stripe(PAINT, px - e, pz - e, px + e, pz - e, 0.09, col)
            stripe(PAINT, px - e, pz + e, px + e, pz + e, 0.09, col)
            stripe(PAINT, px - e, pz - e, px - e, pz + e, 0.09, col)
            stripe(PAINT, px + e, pz - e, px + e, pz + e, 0.09, col)
            numerals(px - e + 0.6, pz + e - 0.55, sector(c, w), 0.55, col)
          } else if (roll < 0.28 && free(px, pz, 1)) {
            const o = qx > 0 ? 2 : -2
            led(x + o, pz - 1.3, x + o, pz + 1.3)
          } else if (roll < 0.36 && free(px, pz, 1.2)) skid(px, pz)
        }
        if (r() < 0.3) {
          const qx = r() < 0.5 ? -1 : 1
          if (free(x + qx * 2.6, z + 2.9, 0.4))
            numerals(x + qx * 2.6, z + 2.9, sector(c, w), 0.8, tone(0xc9ccc6, 0.2).lerp(th.accent, 0.25))
        }
      }
      // cables and scrap at the barrier foot
      for (const [dx, dz] of wallDirs(c, w)) {
        if (r() > 0.22 * density) continue
        const tx = -dz
        const tz = dx
        const s = (r() - 0.5) * 4
        const bx = x + dx * (H - 0.45) + tx * s
        const bz = z + dz * (H - 0.45) + tz * s
        const len = 2 + r() * 2.5
        const side = r() < 0.5 ? -1 : 1
        const pts: T.Vector3[] = []
        for (let i = 0; i <= 4; i++) {
          const f = i / 4
          const inward = 0.2 + Math.sin(f * Math.PI) * (0.5 + r() * 0.5)
          pts.push(
            new T.Vector3(bx + tx * side * len * f - dx * inward, 0, bz + tz * side * len * f - dz * inward),
          )
        }
        cable(pts, 0.03 + r() * 0.02, tone(r() < 0.3 ? 0x5a3a12 : 0x16181b, 0.3))
        const ex = pts[4]!.x - dx * 0.1
        const ez = pts[4]!.z - dz * 0.1
        if (free(ex, ez, 0.4))
          solidBit(
            box,
            ex,
            0,
            ez,
            METAL,
            tone(0x5c636c),
            new T.Vector3(0.38, 0.16, 0.26),
            Math.atan2(-tz, tx),
          )
        for (const [sx, sz] of clump(r, bx - dx * 0.4, bz - dz * 0.4, 3, 0.7))
          if (free(sx, sz, 0.3))
            solidBit(
              box,
              sx,
              0,
              sz,
              METAL,
              tone(0x7a8088, 0.4),
              new T.Vector3(0.12 + r() * 0.25, 0.02, 0.06 + r() * 0.12),
            )
      }
    }
  } else if (biome === 'forest') {
    const autumn = [0x7a3410, 0x9a6a14, 0x5c2a0c, 0x6b6a1c, 0x3f4a14, 0x8a4a1a]
    const drift = (cx: number, cz: number, n: number, rad: number, withered = false): void => {
      for (const [x, z] of clump(r, cx, cz, Math.round(n * density), rad)) {
        if (!free(x, z, 0.35)) continue
        const s = 0.22 + r() * 0.16
        const c = withered ? tone(0x3a2a1a, 0.4) : tone(autumn[Math.floor(r() * autumn.length)]!, 0.4)
        solidBit(
          leaf,
          x,
          0.006 + r() * 0.02,
          z,
          LEAF,
          c,
          new T.Vector3(s * 0.8, s, s),
          r() * 6.283,
          (r() - 0.5) * 0.4,
          (r() - 0.5) * 0.4,
        )
      }
      for (let i = 0; i < 2; i++) {
        const [x, z] = clump(r, cx, cz, 1, rad)[0]!
        if (free(x, z, 0.5))
          solidBit(rod, x, 0, z, STONE, tone(0x3b2a1c), new T.Vector3(0.35 + r() * 0.6, 0.035, 0.035))
      }
    }
    const shrooms = (cx: number, cz: number): void => {
      for (const [x, z] of clump(r, cx, cz, 3 + Math.floor(r() * 4), 0.35)) {
        if (!free(x, z, 0.3)) continue
        const hgt = 0.06 + r() * 0.12
        const cr = 0.06 + r() * 0.06
        solidBit(bolt, x, 0, z, STONE, tone(0xb8ae94), new T.Vector3(0.03, hgt, 0.03))
        solidBit(
          cap,
          x,
          hgt - 0.01,
          z,
          CORAL,
          tone(0xd8c8a0, 0.2).lerp(th.accent, 0.35),
          new T.Vector3(cr * 2, cr * 1.1, cr * 2),
        )
      }
    }
    for (const { c, w, x, z, k } of cells) {
      yield
      const walls = wallDirs(c, w)
      // leaf drifts pile up against the walls, deepest in inside corners
      for (const [dx, dz] of walls)
        if (r() < 0.75) {
          const s = (r() - 0.5) * 5
          drift(x + dx * (H - 1.1) - dz * s, z + dz * (H - 1.1) + dx * s, 14 + r() * 12, 1.1)
        }
      for (let i = 0; i < walls.length; i++)
        for (let j = i + 1; j < walls.length; j++) {
          const [ax, az] = walls[i]!
          const [bx, bz] = walls[j]!
          if (ax * bx + az * bz !== 0) continue
          drift(x + (ax + bx) * (H - 1.2), z + (az + bz) * (H - 1.2), 26, 1.4)
          if (r() < 0.6) shrooms(x + (ax + bx) * (H - 0.6), z + (az + bz) * (H - 0.6))
        }
      if (hero(k)) continue
      if (r() < 0.55) {
        const px = x + (r() - 0.5) * 6
        const pz = z + (r() - 0.5) * 6
        if (free(px, pz, 0.8))
          decal(PATCH, px, pz, 1 + r() * 1.6, 1 + r() * 1.6, r() * 6.283, tone(0x2a4a12, 0.4), r(), true)
      }
      if (r() < 0.5) {
        const px = x + (r() - 0.5) * 5
        const pz = z + (r() - 0.5) * 5
        for (const [sx, sz] of clump(r, px, pz, 4, 0.5))
          if (free(sx, sz, 0.4))
            solidBit(
              stones[Math.floor(r() * 3)]!,
              sx,
              0.02,
              sz,
              STONE,
              tone(0x55564c),
              new T.Vector3(0.12, 0.06, 0.1).multiplyScalar(0.6 + r()),
            )
      }
      if (r() < 0.45) drift(x + (r() - 0.5) * 5, z + (r() - 0.5) * 5, 5, 1.6)
    }
  } else if (biome === 'lava') {
    const chipCluster = (cx: number, cz: number, n: number, rad: number): void => {
      for (const [x, z] of clump(r, cx, cz, Math.round(n * density), rad)) {
        if (!free(x, z, 0.4)) continue
        const s = 0.12 + r() * 0.22
        solidBit(
          chips[Math.floor(r() * 3)]!,
          x,
          -0.01,
          z,
          BASALT,
          tone(0x4a403a, 0.4),
          new T.Vector3(s, 0.05 + r() * 0.15, s * (0.6 + r() * 0.6)),
          r() * 6.283,
          (r() - 0.5) * 0.3,
          (r() - 0.5) * 0.3,
        )
      }
    }
    for (const { c, w, x, z, k } of cells) {
      yield
      for (const [dx, dz] of wallDirs(c, w)) {
        if (r() < 0.6) {
          const s = (r() - 0.5) * 5
          chipCluster(x + dx * (H - 0.9) - dz * s, z + dz * (H - 0.9) + dx * s, 7, 0.9)
        }
        if (r() < 0.35) {
          const s = (r() - 0.5) * 5
          const px = x + dx * (H - 1.4) - dz * s
          const pz = z + dz * (H - 1.4) + dx * s
          if (free(px, pz, 0.6))
            decal(PATCH, px, pz, 1.4 + r(), 1.1 + r(), r() * 6.283, tone(0x4a4644, 0.3), r(), true)
        }
      }
      if (hero(k)) continue
      if (r() < 0.4) {
        const px = x + (r() - 0.5) * 5
        const pz = z + (r() - 0.5) * 5
        if (free(px, pz, 1.2)) {
          const s = 1.6 + r() * 2
          decal(SCORCH, px, pz, s, s * (0.7 + r() * 0.5), r() * 6.283, tone(0x1a1310, 0.3), r(), true)
          chipCluster(px, pz, 4, s * 0.5)
        }
      }
      if (r() < 0.35) chipCluster(x + (r() - 0.5) * 6, z + (r() - 0.5) * 6, 5, 0.7)
    }
  } else {
    // abyss
    for (const { c, w, x, z, k } of cells) {
      yield
      for (const [dx, dz] of wallDirs(c, w)) {
        if (r() < 0.55) {
          const s = (r() - 0.5) * 5
          coral(x + dx * (H - 0.7) - dz * s, z + dz * (H - 0.7) + dx * s)
        }
        if (r() < 0.5) {
          const s = (r() - 0.5) * 5
          const px = x + dx * (H - 1.1) - dz * s
          const pz = z + dz * (H - 1.1) + dx * s
          shells(px, pz, 6, 0.9)
          for (const [sx, sz] of clump(r, px, pz, 4, 1))
            if (free(sx, sz, 0.4))
              solidBit(
                stones[Math.floor(r() * 3)]!,
                sx,
                0.03,
                sz,
                STONE,
                tone(0x3a4644),
                new T.Vector3(0.18, 0.09, 0.15).multiplyScalar(0.6 + r()),
              )
        }
      }
      if (hero(k)) continue
      if (r() < 0.5) shells(x + (r() - 0.5) * 6, z + (r() - 0.5) * 6, 4, 0.8)
      if (r() < 0.3) {
        const px = x + (r() - 0.5) * 5
        const pz = z + (r() - 0.5) * 5
        if (free(px, pz, 0.8))
          decal(PATCH, px, pz, 1.2 + r() * 1.5, 1 + r(), r() * 6.283, tone(0x1e3a34, 0.4), r(), true)
      }
    }
  }

  /* -------------------------------------------------------------- hero cells */

  for (const { x, z, k } of cells) {
    yield
    if (k === 'S') {
      if (biome === 'rain') {
        // landing pad: ticked ring, corner LED brackets, mission stencil
        decal(RING, x, z, 6.4, 6.4, 0, tone(0xd0d3cc, 0.1), r(), true)
        numerals(x, z + 2.1, mission.id % 100, 0.75, tone(0xd49a1a, 0.1))
        for (const [u, v] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ] as const) {
          const cx = x + u * 3.3
          const cz = z + v * 3.3
          if (!free(cx, cz, 0.4)) continue
          led(cx, cz, cx - u * 0.9, cz)
          led(cx, cz - v * 0.04, cx, cz - v * 0.9)
          boltAt(cx + u * 0.15, cz + v * 0.15)
        }
      } else if (biome === 'forest') {
        // ring of mossy stepping stones with glowing mushrooms
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2 + r() * 0.2
          const px = x + Math.cos(a) * 2.9
          const pz = z + Math.sin(a) * 2.9
          if (!free(px, pz, 0.6)) continue
          const s = 0.4 + r() * 0.15
          solidBit(chips[i % 3]!, px, -0.01, pz, STONE, tone(0x5a5c52, 0.3), new T.Vector3(s, 0.06, s))
          if (r() < 0.5) decal(PATCH, px, pz, s * 2.6, s * 2.2, r() * 6.283, tone(0x2e5212, 0.3), r(), true)
        }
        for (let i = 0; i < 3; i++) {
          const a = r() * 6.283
          const px = x + Math.cos(a) * 3.5
          const pz = z + Math.sin(a) * 3.5
          for (const [sx, sz] of clump(r, px, pz, 4, 0.3))
            if (free(sx, sz, 0.3)) {
              const hgt = 0.08 + r() * 0.12
              solidBit(bolt, sx, 0, sz, STONE, tone(0xb8ae94), new T.Vector3(0.03, hgt, 0.03))
              solidBit(
                cap,
                sx,
                hgt - 0.01,
                sz,
                CORAL,
                tone(0xd8c8a0, 0.2).lerp(th.accent, 0.5),
                0.14 + r() * 0.08,
              )
            }
        }
      } else if (biome === 'lava') {
        // cooled hex flagstone platform
        for (let q = -2; q <= 2; q++)
          for (let s = -2; s <= 2; s++) {
            if (Math.abs(q + s) > 2) continue
            const px = x + 1.15 * (q + s / 2)
            const pz = z + 1.0 * s
            if (!free(px, pz, 0.6)) continue
            solidBit(
              chips[1]!,
              px,
              -0.015,
              pz,
              BASALT,
              tone(0x3a3330, 0.25),
              new T.Vector3(0.55, 0.05, 0.55),
              Math.PI / 6 + (r() - 0.5) * 0.1,
            )
          }
        decal(SCORCH, x, z, 7.5, 7.5, r() * 6.283, tone(0x221a15, 0.2), r(), true)
      } else {
        // pale stone ring with shell scatter and four small coral heads
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2
          const px = x + Math.cos(a) * 3
          const pz = z + Math.sin(a) * 3
          if (free(px, pz, 0.5))
            solidBit(stones[i % 3]!, px, 0.04, pz, STONE, tone(0xa8b0a4, 0.2), new T.Vector3(0.22, 0.12, 0.2))
        }
        for (let i = 0; i < 4; i++)
          coral(x + Math.cos(i * 1.571 + 0.785) * 3.5, z + Math.sin(i * 1.571 + 0.785) * 3.5)
        shells(x, z, 10, 2.6)
      }
    } else if (k === 'B') {
      if (biome === 'rain') {
        // quarantine square: hazard border, LED inner rail, sector stencils, heavy skids
        const e = 3.2
        for (const [x0, z0, x1, z1] of [
          [-e, -e, e, -e],
          [-e, e, e, e],
          [-e, -e, -e, e],
          [e, -e, e, e],
        ] as const) {
          if (!free(x + (x0 + x1) / 2, z + (z0 + z1) / 2, 0.3)) continue
          stripe(HAZARD, x + x0, z + z0, x + x1, z + z1, 0.4, new T.Color(1, 1, 1))
          const ix = x0 === x1 ? -Math.sign(x0) * 0.45 : 0
          const iz = z0 === z1 ? -Math.sign(z0) * 0.45 : 0
          led(x + x0 * 0.8 + ix, z + z0 * 0.8 + iz, x + x1 * 0.8 + ix, z + z1 * 0.8 + iz)
        }
        numerals(x, z + e - 0.9, 0, 0.7, tone(0xc9ccc6, 0.1).lerp(th.accent, 0.4))
        for (let i = 0; i < 3; i++) skid(x + (r() - 0.5) * 3, z + (r() - 0.5) * 3)
      } else if (biome === 'forest') {
        // rot ring of withered leaves spiralling in, broken branches radiating out
        decal(SCORCH, x, z, 7, 7, r() * 6.283, tone(0x2a1d12, 0.2), r(), true)
        for (let i = 0; i < 70 * density; i++) {
          const a = r() * 6.283
          const d = 2.4 + r() * 1.3
          const px = x + Math.cos(a) * d
          const pz = z + Math.sin(a) * d
          if (free(px, pz, 0.4))
            solidBit(
              leaf,
              px,
              0.008 + r() * 0.02,
              pz,
              LEAF,
              tone(0x3a2a1a, 0.5),
              0.16 + r() * 0.1,
              -a + (r() - 0.5) * 0.6,
            )
        }
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * 6.283 + r() * 0.4
          const d = 2.9
          const px = x + Math.cos(a) * d
          const pz = z + Math.sin(a) * d
          if (free(px, pz, 0.6))
            solidBit(rod, px, 0, pz, STONE, tone(0x2e2218), new T.Vector3(0.9 + r() * 0.6, 0.06, 0.06), -a)
        }
      } else if (biome === 'lava') {
        // impact star: wide scorch, radial basalt shards, glowing chip ring
        decal(SCORCH, x, z, 8, 8, r() * 6.283, tone(0x1a120e, 0.2), r(), true)
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * 6.283 + (r() - 0.5) * 0.2
          for (let j = 0; j < 3; j++) {
            const d = 2.4 + j * 0.55 + r() * 0.2
            const px = x + Math.cos(a) * d
            const pz = z + Math.sin(a) * d
            if (!free(px, pz, 0.5)) continue
            const s = 0.28 - j * 0.06
            solidBit(
              chips[j]!,
              px,
              -0.01,
              pz,
              BASALT,
              tone(0x453a34, 0.3),
              new T.Vector3(s * 1.6, 0.08 + 0.08 * (2 - j), s),
              -a,
              0,
              -0.25,
            )
          }
        }
      } else {
        // abyssal stain ringed by bone-white rubble and glowing coral
        decal(SCORCH, x, z, 7, 7, r() * 6.283, tone(0x1a1430, 0.2).lerp(th.accent, 0.15), r(), true)
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * 6.283 + r() * 0.15
          const d = 3.1 + (r() - 0.5) * 0.4
          const px = x + Math.cos(a) * d
          const pz = z + Math.sin(a) * d
          if (free(px, pz, 0.5))
            solidBit(
              stones[i % 3]!,
              px,
              0.03,
              pz,
              STONE,
              tone(0xc8c2b0, 0.2),
              new T.Vector3(0.2, 0.1, 0.16).multiplyScalar(0.7 + r() * 0.6),
            )
        }
        for (let i = 0; i < 6; i++) coral(x + Math.cos(i * 1.047) * 3.6, z + Math.sin(i * 1.047) * 3.6)
      }
    }
  }

  /* ------------------------------------------------------------------ meshes */

  const accent = th.accent
  const hot = biome === 'lava' ? 1 : 0
  const wet = biome === 'rain' ? 0.55 : biome === 'abyss' ? 0.85 : 1
  const glow = biome === 'rain' ? 0.6 : 1
  const flatMat = material(ctx, accent, hot, wet, glow, true)
  const bitMat = material(ctx, accent, hot, wet, glow, false)
  for (const [set, mat, shadow] of [
    [flat, flatMat, false],
    [bits, bitMat, ctx.high],
  ] as const)
    for (const b of set.values()) {
      yield
      if (!b.vertexCount) continue
      const m = new T.Mesh(b.build(), mat)
      m.castShadow = shadow
      m.receiveShadow = true
      m.name = 'terrain:details'
      // decals blend before any other transparent pass (rain, particles)
      if (set === flat) m.renderOrder = -1
      ctx.root.add(m)
    }
  // Bake.build disposes templates it used; dispose the rest.
  for (const g of [
    plane,
    disc,
    box,
    bolt,
    rod,
    leaf,
    star,
    cone,
    scallop,
    branch,
    cap,
    ...stones,
    ...chips,
    ...owned,
  ])
    g.dispose()
  if (!flat.size) flatMat.dispose()
  if (!bits.size) bitMat.dispose()
}
