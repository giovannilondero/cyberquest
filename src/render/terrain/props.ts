import * as T from 'three'
import { type Ctx, jitter, patch } from '../arena/common.ts'
import { AUX_FRAG_HEAD, AUX_VERT, AUX_VERT_HEAD, Bake, clump, pebble } from '../arena/ground.ts'
import type { Field } from './field.ts'
import { CHUNK } from './surface.ts'
import type { Theme } from './theme.ts'
import { finish, type Job } from '../slice.ts'

/* Kinds shaded by the shared prop material (aux.z). */
export const ROCK = 0
export const FACADE = 1
export const GLOW = 2
export const HOT = 3
export const TIPS = 4
export const KELP = 5
export const LEAF = 6
export const METAL = 7
export const BONE = 8

const PROP_VERTEX = /* glsl */ `
${AUX_VERT}
if (aux.z > 4.5 && aux.z < 6.5) {
  float k = aux.z < 5.5 ? aux.y * aux.y * .55 : .07;
  float ph = uTime * (aux.z < 5.5 ? .9 : 1.4) + aux.w * 6.283 + transformed.x * .15;
  transformed.x += sin(ph) * k;
  transformed.z += cos(ph * .8 + 1.3) * k * .6;
}`

const PROP_PRE = /* glsl */ `
vec3 c = vCol; float kd = vAux.z; float rr = .8; float mm = 0.; vec3 em = vec3(0.); float hh = 0.;
float pn = fbm3(vW.xz * 2.7 + vW.y * 1.9 + vAux.w * 13.);
if (kd < .5) {
  hh = fbm(vW.xz * 3. + vW.y * 2.) * .7;
  c *= .75 + .45 * pn;
  c = mix(c, c * vec3(.8, 1.1, .7), smoothstep(.75, .95, vWN.y) * pn);
} else if (kd < 1.5) {
  vec3 an = abs(vWN);
  float side = 1. - step(.6, an.y);
  float u = an.x > an.z ? vW.z : vW.x;
  vec2 wc = vec2(u * 1.05, vW.y * .6); vec2 id = floor(wc); vec2 wf = fract(wc);
  float win = step(.2, wf.x) * step(wf.x, .78) * step(.24, wf.y) * step(wf.y, .74) * side * step(1.1, vW.y);
  float lit = step(.6, hash12(id + vAux.w * 17.));
  vec3 warm = mix(vec3(1., .7, .38), uAccent, step(.78, hash12(id * 1.7 + 3.)));
  c *= .8 + .35 * pn;
  c = mix(c, vec3(.025, .03, .04), win);
  rr = mix(.75, .08, win);
  em += warm * win * lit * (1.3 + .35 * sin(uTime * .4 + hash12(id) * 30.));
  hh = (1. - win) * pn * .35 + smoothstep(.9, .97, fract(vW.y * .6)) * .6 * side;
  c = mix(c, c * .55, smoothstep(.6, .9, an.y));
} else if (kd < 2.5) {
  c = mix(c, uAccent, .6); rr = .25;
  em += uAccent * (1.7 + .6 * sin(uTime * 3. + vAux.w * 20.));
} else if (kd < 3.5) {
  float cr = smoothstep(.12, 0., voronoi(vW.xz * 2.2 + vW.y * 1.7).y);
  float heat = .6 + .4 * sin(uTime * 1.1 + vAux.w * 25.);
  c *= .5 + pn * .4; rr = .75; hh = pn * .8 - cr;
  em += mix(vec3(1., .28, .04), uAccent, .25) * cr * heat * (1.6 - vAux.y) * 1.8;
} else if (kd < 4.5) {
  float tip = smoothstep(.72, 1., vAux.y);
  em += mix(c, uAccent, .55) * tip * (1.3 + .7 * sin(uTime * 2.1 + vAux.w * 30.));
  c *= .6 + .4 * vAux.y; rr = .55; hh = sin(vAux.y * 50.) * .3;
} else if (kd < 5.5) {
  c *= .45 + .75 * vAux.y; rr = .45; hh = sin(vAux.x * 30.) * .4;
  em += (c * .35 + uAccent * .12) * vAux.y * vAux.y;
} else if (kd < 6.5) {
  float lv = voronoi(vW.xz * 2.6 + vW.y * 2.1).x;
  c *= .55 + .6 * lv + .25 * clamp(vWN.y, 0., 1.);
  hh = lv * 1.2; rr = .88;
} else if (kd < 7.5) {
  rr = .3 + .35 * pn; mm = .85; hh = pn * .25;
  c *= .8 + .3 * pn;
  float rust = smoothstep(.55, .8, fbm(vW.xz * 1.3 + vW.y * 2. + 5.));
  c = mix(c, vec3(.28, .12, .05), rust * .8); rr = mix(rr, .9, rust); mm = mix(mm, .2, rust);
} else {
  // weathered bone: porous, banded, darker in the crevices
  float pore = voronoi(vW.xz * 7. + vW.y * 5.).x;
  float band = .5 + .5 * sin(vW.y * 9. + pn * 6.);
  c *= .7 + .25 * pn + .1 * band;
  c = mix(c * .45, c, smoothstep(.05, .3, pore));
  rr = .7 + .2 * pn; hh = pore * .6 + band * .15;
}
diffuseColor.rgb = c;
`

interface Spot {
  x: number
  z: number
  /** signed distance into solid (m) */
  s: number
  /** ground height under the spot */
  y: number
  /** maximum height of a prop placed here, above its base */
  room: number
}

/** Shared prop material: per-vertex `aux.z` picks the shading kind (see the kind constants). */
export function propMaterial(ctx: Ctx, th: Theme): T.MeshStandardMaterial {
  return patch(new T.MeshStandardMaterial({ roughness: 0.8, metalness: 0 }), ctx, {
    uniforms: { uAccent: { value: th.accent } },
    vertexHead: AUX_VERT_HEAD,
    vertex: PROP_VERTEX,
    fragHead: AUX_FRAG_HEAD,
    pre: PROP_PRE,
    roughness: 'roughnessFactor = rr;',
    metalness: 'metalnessFactor = mm;',
    normal: 'normal = bumpN(normal, hh, .35);',
    emissive: 'totalEmissiveRadiance += em;',
  })
}

/**
 * Biome set dressing on solid ground near walkable tiles. `clear(x, z)` returns true where
 * the ground is reserved (landmark footprints) and must stay free of dressing.
 */
export function buildProps(
  ctx: Ctx,
  field: Field,
  th: Theme,
  h: (x: number, z: number) => number,
  clear: (x: number, z: number) => boolean = () => false,
  mat: T.Material = propMaterial(ctx, th),
): void {
  finish(propsJob(ctx, field, th, h, clear, mat))
}

/** `buildProps` as a resumable job (see slice.ts). */
export function* propsJob(
  ctx: Ctx,
  field: Field,
  th: Theme,
  h: (x: number, z: number) => number,
  clear: (x: number, z: number) => boolean = () => false,
  mat: T.Material = propMaterial(ctx, th),
): Job {
  const r = ctx.rng
  const chunks = new Map<number, Bake>()
  const cw = Math.ceil((field.x1 - field.x0) / CHUNK) + 1
  const bake = (x: number, z: number): Bake => {
    const key = clear(x, z)
      ? -1
      : Math.floor((z - field.z0) / CHUNK) * cw + Math.floor((x - field.x0) / CHUNK)
    let b = chunks.get(key)
    if (!b) chunks.set(key, (b = new Bake()))
    return b
  }
  const spot = (x: number, z: number): Spot => {
    const y = h(x, z)
    const top = th.lip + 0.6 + field.northAt(x, z) * 1.6
    return { x, z, s: field.sdAt(x, z), y, room: Math.max(0, top - y) }
  }
  // Dressing deeper than this inside solid ground is never seen by the chase camera.
  const reach = th.biome === 'rain' ? 18 : 11
  /** Jittered candidates on solid ground within `reach` of a walkable tile. */
  function* spots(spacing: number, accept: (p: Spot) => boolean): Job<Spot[]> {
    const out: Spot[] = []
    for (let z = field.z0 + 2; z < field.z1 - 2; z += spacing) {
      yield
      for (let x = field.x0 + 2; x < field.x1 - 2; x += spacing) {
        const px = x + (r() - 0.5) * spacing * 0.9
        const pz = z + (r() - 0.5) * spacing * 0.9
        const s = field.sdAt(px, pz)
        if (s <= 0.25 || s >= reach || clear(px, pz)) continue
        const p = spot(px, pz)
        if (accept(p)) out.push(p)
      }
    }
    return out
  }
  const col = (hex: number, v = 0.25): T.Color => new T.Color(hex).multiplyScalar(1 - v / 2 + r() * v)
  const density = ctx.high ? 1 : 0.6
  const keep = (): boolean => r() < density

  // shared templates
  const box = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const cyl = new T.CylinderGeometry(0.5, 0.5, 1, 10, 1).translate(0, 0.5, 0)
  const hex = new T.CylinderGeometry(0.5, 0.56, 1, 6, 1).translate(0, 0.5, 0)
  const rocks = [0, 1, 2, 3].map((i) => pebble(i * 7.3 + 1, 1))
  const shard = jitter(new T.OctahedronGeometry(0.5, 0), 0.15, 1.3, 4).translate(0, 0.35, 0)
  const blob = [0, 1, 2].map((i) => jitter(new T.IcosahedronGeometry(1, 1), 0.35, 1.1, i * 5 + 2))

  function* accentShards(n: number): Job {
    for (const p of (yield* spots(9, (q) => q.s < 3 && q.room > 1.2 && keep())).slice(0, n))
      for (const [x, z] of clump(r, p.x, p.z, 3 + Math.floor(r() * 4), 0.8)) {
        const s = 0.5 + r() * 0.9
        bake(x, z).add(shard, x, h(x, z) - 0.1, z, {
          s: new T.Vector3(s * 0.6, Math.min(p.room, s * 2.4), s * 0.6),
          rx: (r() - 0.5) * 0.7,
          rz: (r() - 0.5) * 0.7,
          ry: r() * 6.28,
          c: new T.Color(0.15, 0.15, 0.18),
          kind: GLOW,
          seed: r(),
        })
      }
  }

  if (th.biome === 'rain') {
    // City blocks: towers on deep solid, footprint shrunk so façades stay behind the barriers.
    for (const p of yield* spots(6.5, (q) => q.s > 2.4)) {
      yield
      const w = Math.min(2 * (p.s - 1.2), 3 + r() * 5)
      const d = Math.min(2 * (p.s - 1.2), 3 + r() * 5)
      const H = Math.min(3 + Math.pow(r(), 1.5) * 22, p.room)
      const b = bake(p.x, p.z)
      const ry = Math.floor(r() * 4) * (Math.PI / 2)
      const tone = [0x6b7079, 0x4f5560, 0x7d746a, 0x3d434d, 0x5a6470][Math.floor(r() * 5)]!
      if (H < 1.6) {
        // rooftop plant: AC units and tanks
        for (const [x, z] of clump(r, p.x, p.z, 3, 1.6)) {
          if (r() < 0.5)
            b.add(box, x, p.y, z, {
              s: new T.Vector3(1 + r(), 0.8, 0.9 + r() * 0.5),
              ry,
              c: col(0x8a9099),
              kind: METAL,
              seed: r(),
            })
          else
            b.add(cyl, x, p.y, z, {
              s: new T.Vector3(1, Math.min(1.3, p.room), 1),
              c: col(0x707a84),
              kind: METAL,
              seed: r(),
            })
        }
        continue
      }
      b.add(box, p.x, p.y - 0.2, p.z, {
        s: new T.Vector3(w, H + 0.2, d),
        ry,
        c: col(tone),
        kind: FACADE,
        seed: r(),
      })
      b.add(box, p.x, p.y + H, p.z, {
        s: new T.Vector3(w + 0.25, 0.3, d + 0.25),
        ry,
        c: col(0x3a3d42),
        kind: ROCK,
        seed: r(),
      })
      // setback crown on taller towers
      if (H > 9 && r() < 0.6) {
        const H2 = Math.min(2 + r() * 5, p.room - H - 0.3)
        if (H2 > 1)
          b.add(box, p.x, p.y + H + 0.3, p.z, {
            s: new T.Vector3(w * 0.62, H2, d * 0.62),
            ry,
            c: col(tone),
            kind: FACADE,
            seed: r(),
          })
      }
      // roof plant + blinking mast
      for (let i = 0; i < 2; i++)
        b.add(box, p.x + (r() - 0.5) * w * 0.6, p.y + H + 0.3, p.z + (r() - 0.5) * d * 0.6, {
          s: new T.Vector3(0.8 + r() * 0.6, 0.6, 0.7),
          c: col(0x9aa2ab),
          kind: METAL,
          seed: r(),
        })
      if (p.room - H > 3 && r() < 0.5) {
        b.add(cyl, p.x, p.y + H + 0.3, p.z, {
          s: new T.Vector3(0.08, 2.6, 0.08),
          c: col(0x40444a),
          kind: METAL,
        })
        b.add(box, p.x, p.y + H + 2.9, p.z, { s: 0.22, c: new T.Color(1, 0.2, 0.1), kind: GLOW, seed: r() })
      }
    }
    // Barrier-top clutter: barrels, crates, cable reels, lamps, jersey blocks.
    const lip = yield* spots(1.7, (q) => q.s > 0.55 && q.s < 2 && keep())
    for (const p of lip) {
      const b = bake(p.x, p.z)
      const roll = r()
      const ry = r() * 6.28
      if (roll < 0.22)
        for (const [x, z] of clump(r, p.x, p.z, 1 + Math.floor(r() * 3), 0.5))
          b.add(cyl, x, h(x, z), z, {
            s: new T.Vector3(0.58, 0.9, 0.58),
            c: col([0x2f6fd6, 0xd9541c, 0x3b8f3e, 0x8d949c][Math.floor(r() * 4)]!),
            kind: METAL,
            seed: r(),
          })
      else if (roll < 0.45) {
        const s = 0.6 + r() * 0.5
        b.add(box, p.x, p.y, p.z, {
          s,
          ry,
          c: col([0x6d5435, 0x46525e, 0x7b6d2c][Math.floor(r() * 3)]!),
          kind: r() < 0.5 ? ROCK : METAL,
          seed: r(),
        })
        if (r() < 0.5)
          b.add(box, p.x, p.y + s, p.z, { s: s * 0.8, ry: ry + 0.4, c: col(0x5a4a33), kind: ROCK, seed: r() })
      } else if (roll < 0.55) {
        b.add(cyl, p.x, p.y + 0.45, p.z, {
          s: new T.Vector3(0.9, 0.5, 0.9),
          rx: Math.PI / 2,
          ry,
          c: col(0x6b4a2a),
          kind: ROCK,
        })
      } else if (roll < 0.64 && p.room > 3.6) {
        b.add(cyl, p.x, p.y, p.z, { s: new T.Vector3(0.12, 3.4, 0.12), c: col(0x2c3036), kind: METAL })
        b.add(box, p.x, p.y + 3.3, p.z, {
          s: new T.Vector3(0.9, 0.14, 0.3),
          ry,
          c: col(0x2c3036),
          kind: METAL,
        })
        b.add(box, p.x, p.y + 3.24, p.z, {
          s: new T.Vector3(0.7, 0.06, 0.2),
          ry,
          c: new T.Color(1, 1, 1),
          kind: GLOW,
          seed: r(),
        })
      } else if (roll < 0.8)
        b.add(rocks[Math.floor(r() * 4)]!, p.x, p.y, p.z, {
          s: new T.Vector3(0.35, 0.22, 0.3),
          ry,
          c: col(0x3a3c40),
          kind: ROCK,
        })
    }
    yield* accentShards(4)
  } else if (th.biome === 'lava') {
    for (const p of yield* spots(3.2, (q) => q.s > 0.9 && q.y > -0.2 && keep())) {
      yield
      const n = 3 + Math.floor(r() * 7)
      const tall = Math.min(p.room, 1.2 + Math.pow(r(), 2) * 6)
      for (const [x, z] of clump(r, p.x, p.z, n, 1.4)) {
        const y = h(x, z)
        if (y < -0.2) continue
        const H = Math.max(0.3, tall * (0.4 + r() * 0.6))
        const s = 0.5 + r() * 0.5
        bake(x, z).add(hex, x, y - 0.3, z, {
          s: new T.Vector3(s, H + 0.3, s),
          ry: r(),
          rx: (r() - 0.5) * 0.12,
          rz: (r() - 0.5) * 0.12,
          c: col(0x2a2422, 0.4),
          kind: r() < 0.3 ? HOT : ROCK,
          seed: r(),
        })
      }
    }
    for (const p of yield* spots(2.2, (q) => q.s < 2.5 && q.y > -0.2 && keep())) {
      yield
      const roll = r()
      const b = bake(p.x, p.z)
      if (roll < 0.4)
        b.add(rocks[Math.floor(r() * 4)]!, p.x, p.y, p.z, {
          s: new T.Vector3(0.4 + r() * 0.5, 0.3 + r() * 0.3, 0.4 + r() * 0.5),
          ry: r() * 6.28,
          c: col(0x2b2523),
          kind: HOT,
          seed: r(),
        })
      else if (roll < 0.65)
        b.add(shard, p.x, p.y - 0.05, p.z, {
          s: new T.Vector3(0.5, Math.min(p.room, 0.8 + r() * 1.4), 0.5),
          rx: (r() - 0.5) * 0.8,
          rz: (r() - 0.5) * 0.8,
          ry: r() * 6.28,
          c: new T.Color(0.03, 0.025, 0.035),
          kind: METAL,
          seed: r(),
        })
    }
    yield* accentShards(6)
  } else if (th.biome === 'forest') {
    const trunk = new T.CylinderGeometry(0.16, 0.3, 1, 7, 3).translate(0, 0.5, 0)
    for (const p of yield* spots(3.8, (q) => q.s > 1.6 && keep())) {
      yield
      const H = Math.min(p.room, 5 + r() * 9)
      const b = bake(p.x, p.z)
      const green = col([0x2f5a1c, 0x3d6a22, 0x25481a, 0x4c6b1e, 0x4a5a1b][Math.floor(r() * 5)]!, 0.35)
      if (H < 2.6) {
        for (const [x, z] of clump(r, p.x, p.z, 2 + Math.floor(r() * 3), 1)) {
          const s = 0.6 + r() * 0.6
          b.add(blob[Math.floor(r() * 3)]!, x, h(x, z) + s * 0.4, z, {
            s: new T.Vector3(s, Math.min(s * 0.8, Math.max(0.3, H * 0.5)), s),
            ry: r() * 6.28,
            c: green,
            kind: LEAF,
            seed: r(),
          })
        }
        continue
      }
      const lean = (r() - 0.5) * 0.12
      b.add(trunk, p.x, p.y - 0.2, p.z, {
        s: new T.Vector3(1 + r() * 0.5, H * 0.75, 1 + r() * 0.5),
        rz: lean,
        c: col(0x3a2a1c),
        kind: ROCK,
        seed: r(),
      })
      const crowns = 2 + Math.floor(r() * 3)
      for (let i = 0; i < crowns; i++) {
        const t = 0.55 + (i / crowns) * 0.35
        const s = Math.min(p.s - 0.7, (1.2 + r() * 1.1) * (1.15 - i * 0.18) * Math.min(1, H / 6))
        const y = Math.min(p.y + H * t, p.y + H - s * 0.6)
        b.add(
          blob[Math.floor(r() * 3)]!,
          p.x + (r() - 0.5) * 1.2 + lean * H * t * -1,
          y,
          p.z + (r() - 0.5) * 1.2,
          { s: new T.Vector3(s, s * 0.8, s), ry: r() * 6.28, c: green, kind: LEAF, seed: r() },
        )
      }
    }
    const stem = new T.CylinderGeometry(0.05, 0.07, 1, 6).translate(0, 0.5, 0)
    const cap = new T.SphereGeometry(0.5, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2)
    for (const p of yield* spots(1.8, (q) => q.s < 2.2 && keep())) {
      yield
      const roll = r()
      const b = bake(p.x, p.z)
      if (roll < 0.35)
        b.add(rocks[Math.floor(r() * 4)]!, p.x, p.y, p.z, {
          s: new T.Vector3(0.5 + r() * 0.7, 0.35 + r() * 0.4, 0.5 + r() * 0.6),
          ry: r() * 6.28,
          c: col(0x4b4c44),
          kind: ROCK,
          seed: r(),
        })
      else if (roll < 0.5)
        b.add(cyl, p.x, p.y + 0.25, p.z, {
          s: new T.Vector3(0.45, 2 + r() * 2.5, 0.45),
          rx: Math.PI / 2,
          ry: r() * 6.28,
          c: col(0x3b2b1d),
          kind: ROCK,
          seed: r(),
        })
      else if (roll < 0.68)
        for (const [x, z] of clump(r, p.x, p.z, 3 + Math.floor(r() * 4), 0.5)) {
          const s = 0.18 + r() * 0.3
          const y = h(x, z)
          bake(x, z).add(stem, x, y, z, { s: new T.Vector3(1, s * 1.6, 1), c: col(0xd8d0b8), kind: ROCK })
          bake(x, z).add(cap, x, y + s * 1.55, z, {
            s: new T.Vector3(s, s * 0.7, s),
            c: new T.Color(0.3, 0.3, 0.3),
            kind: GLOW,
            seed: r(),
          })
        }
      else if (roll < 0.85)
        b.add(blob[Math.floor(r() * 3)]!, p.x, p.y + 0.1, p.z, {
          s: new T.Vector3(0.7, 0.4, 0.7),
          ry: r() * 6.28,
          c: col(0x30521b, 0.4),
          kind: LEAF,
          seed: r(),
        })
    }
    yield* accentShards(3)
  } else {
    const kelp = new T.CylinderGeometry(0.05, 0.12, 1, 5, 6, true).translate(0, 0.5, 0)
    const branch = new T.CylinderGeometry(0.06, 0.12, 1, 5, 1, true).translate(0, 0.5, 0)
    for (const p of yield* spots(3.2, (q) => q.s > 1 && q.y > -1 && keep())) {
      yield
      const H = Math.min(p.room, 3 + r() * 7)
      if (H < 1.2) continue
      for (const [x, z] of clump(r, p.x, p.z, 2 + Math.floor(r() * 4), 0.7))
        bake(x, z).add(kelp, x, h(x, z) - 0.1, z, {
          s: new T.Vector3(1 + r(), H * (0.6 + r() * 0.4), 1 + r()),
          c: col(r() < 0.5 ? 0x6f9a2e : 0x9a7a2a, 0.3),
          kind: KELP,
          seed: r(),
        })
    }
    const hues = [0xd8577a, 0xe0803a, 0x9a5ad8, 0x3ac0b8, 0xe2c254]
    for (const p of yield* spots(2.3, (q) => q.s < 3 && q.y > -0.8 && keep())) {
      yield
      const roll = r()
      const b = bake(p.x, p.z)
      const c = new T.Color(hues[Math.floor(r() * hues.length)]!)
        .lerp(th.accent, r() * 0.35)
        .multiplyScalar(0.7)
      if (roll < 0.35) {
        const n = 4 + Math.floor(r() * 5)
        for (let i = 0; i < n; i++) {
          const L = Math.min(p.room, 0.6 + r() * 1.4)
          b.add(branch, p.x, p.y - 0.05, p.z, {
            s: new T.Vector3(1, L, 1),
            rx: (r() - 0.5) * 1.1,
            rz: (r() - 0.5) * 1.1,
            ry: r() * 6.28,
            c,
            kind: TIPS,
            seed: r(),
          })
        }
      } else if (roll < 0.55)
        b.add(rocks[Math.floor(r() * 4)]!, p.x, p.y, p.z, {
          s: new T.Vector3(0.6, 0.45, 0.6).multiplyScalar(0.7 + r()),
          ry: r() * 6.28,
          c,
          kind: ROCK,
          seed: r(),
        })
      else if (roll < 0.72)
        for (const [x, z] of clump(r, p.x, p.z, 5 + Math.floor(r() * 6), 0.35))
          bake(x, z).add(cyl, x, h(x, z), z, {
            s: new T.Vector3(0.09, Math.min(p.room, 0.4 + r() * 0.9), 0.09),
            c: new T.Color(0.75, 0.72, 0.65),
            kind: TIPS,
            seed: r(),
          })
      else if (roll < 0.9)
        b.add(rocks[Math.floor(r() * 4)]!, p.x, p.y, p.z, {
          s: new T.Vector3(0.5 + r(), 0.4 + r() * 0.5, 0.5 + r()),
          ry: r() * 6.28,
          c: col(0x24302e),
          kind: ROCK,
          seed: r(),
        })
    }
    yield* accentShards(5)
  }

  for (const [key, b] of chunks) {
    if (!b.vertexCount || key < 0) continue
    const m = new T.Mesh(b.build(), mat)
    m.castShadow = ctx.high
    m.receiveShadow = true
    m.name = 'terrain:props'
    ctx.root.add(m)
  }
  // Bake.build disposes templates it used; dispose the rest.
  for (const g of [box, cyl, hex, shard, ...rocks, ...blob]) g.dispose()
}
