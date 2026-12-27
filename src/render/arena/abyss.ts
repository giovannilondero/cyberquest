import * as THREE from 'three'
import type { Job } from '../slice.ts'
import { tileMesh } from './tiles.ts'
import {
  type Ctx,
  HX,
  HZ,
  addRim,
  addSun,
  fbm2,
  heightfieldJob,
  instanced,
  jitter,
  lightShafts,
  merge,
  particles,
  patch,
  rectSd,
  scatter,
  smooth,
} from './common.ts'
import { AUX_FRAG_HEAD, AUX_VERT, AUX_VERT_HEAD, Bake, clump, pebble, slab, tris } from './ground.ts'

/** Underwater coral shelf above a bioluminescent abyss, with caustics. */

function seabed(x: number, z: number): number {
  const sd = rectSd(x, z)
  if (sd < 0.6) return 0
  const n = fbm2(x * 0.08, z * 0.08, 4)
  // reef ridge just outside the border
  let h = smooth(0.6, 2.2, sd) * 0.5 * (1 - smooth(3.5, 6, sd)) + smooth(2, 9, sd) * (n - 0.35) * 3
  // shelf break into the abyss
  const brk = 13 + fbm2(x * 0.05 + 7, z * 0.05, 3) * 10
  h -= smooth(brk, brk + 14, sd) * 38
  if (z > HZ) h = Math.min(h, -(z - HZ - 3) * 1.2)
  return h
}

/** Seabed detail baked into one mesh: reef outcrops, sea-grass tufts, shells, starfish, urchins, toppled drums, tile shards. */
function seabedDetail(ctx: Ctx, caustic: string): void {
  const r = ctx.rng
  const b = new Bake()
  const C = (r0: number, g0: number, b0: number, v = 0.3): THREE.Color => {
    const k = 1 - v / 2 + r() * v
    return new THREE.Color(r0 * k, g0 * k, b0 * k)
  }
  const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z)
  const inA = (x: number, z: number, m = 0.4): boolean => rectSd(x, z) < -m
  const K = { rock: 0, weed: 1, scallop: 2, conch: 3, star: 4, urchin: 5, stone: 6, polyp: 7 } as const
  const rocks = [0, 1, 2, 3].map((i) => pebble(i * 1.9 + 0.4, 1))
  const polyp = new THREE.SphereGeometry(1, 7, 5)
  // reef outcrops: low lumpy mounds crusted with polyps, hugging corners/edges + a few islands
  const reefs = scatter(r, 20, -HX + 1, HX - 1, -HZ + 1, HZ - 1, (x, z) => {
    const sd = rectSd(x, z)
    return (sd > -3.5 || Math.hypot(x, z) > 9) && sd < -1 && Math.hypot(x, z) > 7
  })
  const PAL = [
    [0.45, 0.16, 0.22],
    [0.5, 0.3, 0.1],
    [0.26, 0.15, 0.45],
    [0.12, 0.38, 0.33],
    [0.5, 0.42, 0.14],
  ] as const
  for (const [cx, cz] of reefs) {
    const n = 4 + Math.floor(r() * 6)
    for (const [x, z] of clump(r, cx, cz, n, 1.1)) {
      const s = 0.25 + r() * 0.35
      b.add(rocks[Math.floor(r() * 4)]!, x, -s * 0.25, z, {
        ry: r() * 6.28,
        s: v3(s * (1.1 + r() * 0.6), s * (0.55 + r() * 0.35), s),
        c: C(0.2, 0.22, 0.21),
        kind: K.rock,
        seed: r(),
      })
    }
    for (const [x, z] of clump(r, cx, cz, 16 + Math.floor(r() * 18), 1.3)) {
      const p = PAL[Math.floor(r() * PAL.length)] ?? PAL[0]
      const s = 0.04 + r() * 0.08
      b.add(polyp, x, 0.04 + r() * 0.16, z, {
        s: v3(s, s * (0.8 + r() * 0.8), s),
        c: C(p[0], p[1], p[2]),
        kind: K.polyp,
        seed: r(),
      })
    }
  }
  // sea grass tufts (sway in vertex)
  const blade = (() => {
    const pos: number[] = []
    const uv: number[] = []
    const seg = 4
    for (let i = 0; i < seg; i++) {
      const t0 = i / seg
      const t1 = (i + 1) / seg
      const w0 = 0.5 * (1 - t0 * 0.85)
      const w1 = 0.5 * (1 - t1 * 0.85)
      const q = [
        [-w0, t0, 0, t0],
        [w0, t0, 1, t0],
        [w1, t1, 1, t1],
        [-w0, t0, 0, t0],
        [w1, t1, 1, t1],
        [-w1, t1, 0, t1],
      ]
      for (const [x, y, u, v] of q) {
        pos.push((x ?? 0) * 0.05, y ?? 0, Math.pow(y ?? 0, 2) * 0.25)
        uv.push(u ?? 0, v ?? 0)
      }
    }
    return tris(pos, uv)
  })()
  const tufts = scatter(r, 60, -HX, HX, -HZ, HZ, (x, z) => inA(x, z, 0.5))
  for (const [cx, cz] of tufts) {
    const red = r() < 0.25
    const col = red ? C(0.42, 0.1, 0.14) : r() < 0.5 ? C(0.16, 0.34, 0.08) : C(0.3, 0.3, 0.06)
    for (const [x, z] of clump(r, cx, cz, 8 + Math.floor(r() * 16), 0.35)) {
      const h = 0.25 + r() * 0.35
      b.add(blade, x, -0.01, z, {
        ry: r() * 6.28,
        rx: (r() - 0.5) * 0.4,
        s: v3(1 + r(), h, 1),
        c: col,
        kind: K.weed,
        seed: r(),
      })
    }
  }
  // shells, starfish, urchins scattered in loose drifts
  const scallop = (() => {
    const pos: number[] = []
    const uv: number[] = []
    const n = 10
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 0.9 + 0.15 * Math.PI
      const a1 = ((i + 1) / n) * Math.PI * 0.9 + 0.15 * Math.PI
      pos.push(
        0,
        0.02,
        0,
        Math.cos(a0),
        0.18 + 0.1 * Math.sin(a0),
        -Math.sin(a0),
        Math.cos(a1),
        0.18 + 0.1 * Math.sin(a1),
        -Math.sin(a1),
      )
      uv.push(0.5, 0, i / n, 1, (i + 1) / n, 1)
    }
    return tris(pos, uv)
  })()
  const conch = new THREE.ConeGeometry(0.4, 1, 7, 3).rotateZ(Math.PI / 2).translate(0, 0.3, 0)
  const star = (() => {
    const pos: number[] = []
    const uv: number[] = []
    for (let i = 0; i < 10; i++) {
      const a0 = (i / 10) * Math.PI * 2
      const a1 = ((i + 1) / 10) * Math.PI * 2
      const r0 = i % 2 ? 0.38 : 1
      const r1 = i % 2 ? 1 : 0.38
      pos.push(
        0,
        0.12,
        0,
        Math.cos(a1) * r1,
        0.02,
        Math.sin(a1) * r1,
        Math.cos(a0) * r0,
        0.02,
        Math.sin(a0) * r0,
      )
      uv.push(0, 0, r1, 0, r0, 0)
    }
    return tris(pos, uv)
  })()
  const urchin = jitter(new THREE.IcosahedronGeometry(1, 1), 0.7, 6, 3)
  const drifts = scatter(r, 44, -HX, HX, -HZ, HZ, (x, z) => inA(x, z))
  for (const [cx, cz] of drifts) {
    for (const [x, z] of clump(r, cx, cz, 2 + Math.floor(r() * 5), 0.8)) {
      if (!inA(x, z, 0.2)) continue
      const k = r()
      if (k < 0.4) {
        const s = 0.08 + r() * 0.08
        b.add(scallop, x, 0, z, {
          ry: r() * 6.28,
          rx: (r() - 0.5) * 0.3,
          s: v3(s, s, s),
          c: r() < 0.5 ? C(0.6, 0.5, 0.42) : C(0.55, 0.32, 0.25),
          kind: K.scallop,
          seed: r(),
        })
      } else if (k < 0.6) {
        const s = 0.1 + r() * 0.1
        b.add(conch, x, 0, z, {
          ry: r() * 6.28,
          rx: (r() - 0.5) * 0.4,
          s: v3(s, s * 0.9, s),
          c: C(0.6, 0.48, 0.38),
          kind: K.conch,
          seed: r(),
        })
      } else if (k < 0.8) {
        const s = 0.13 + r() * 0.1
        b.add(star, x, 0, z, {
          ry: r() * 6.28,
          s: v3(s, s * 0.6, s),
          c: r() < 0.5 ? C(0.6, 0.2, 0.08) : C(0.5, 0.12, 0.3),
          kind: K.star,
          seed: r(),
        })
      } else {
        const s = 0.06 + r() * 0.05
        b.add(urchin, x, s * 0.5, z, {
          ry: r() * 6.28,
          s: v3(s, s * 0.8, s),
          c: C(0.12, 0.05, 0.14),
          kind: K.urchin,
          seed: r(),
        })
      }
    }
  }
  // toppled column drums and loose tile shards from the old plaza (edges only, kept low)
  const drum = new THREE.CylinderGeometry(1, 1, 1, 16, 1).rotateZ(Math.PI / 2)
  const shards = [0, 1, 2].map(() => slab(r, 4 + Math.floor(r() * 2), 1, 0.15))
  for (const [cx, cz, ry] of [
    [-HX + 1.4, -HZ + 2.5, 0.4],
    [HX - 1.6, HZ - 2.2, 2.1],
    [HX - 2.5, -HZ + 1.3, 1.4],
    [-HX + 3, HZ - 1.2, 2.8],
  ] as const) {
    const rad = 0.24 + r() * 0.06
    let off = 0
    for (let i = 0; i < 2 + Math.floor(r() * 2); i++) {
      const len = 0.45 + r() * 0.2
      const x = cx + Math.cos(ry) * off
      const z = cz - Math.sin(ry) * off
      off += len + 0.15 + r() * 0.3
      b.add(drum, x, rad * 0.88, z, {
        ry: ry + (r() - 0.5) * 0.4,
        rx: r() * 3,
        s: v3(len, rad, rad),
        c: C(0.2, 0.23, 0.22),
        kind: K.stone,
        seed: r(),
      })
    }
    for (const [x, z] of clump(r, cx, cz, 5, 1.4)) {
      const s = 0.25 + r() * 0.3
      if (inA(x, z, 0.2))
        b.add(shards[Math.floor(r() * 3)]!, x, -0.03, z, {
          ry: r() * 6.28,
          rx: (r() - 0.5) * 0.25,
          rz: (r() - 0.5) * 0.25,
          s: v3(s, 0.07, s * 0.8),
          c: C(0.17, 0.2, 0.19),
          kind: K.stone,
          seed: r(),
        })
    }
  }
  const mat = patch(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.8,
      metalness: 0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.3,
    }),
    ctx,
    {
      vertexHead: AUX_VERT_HEAD,
      vertex: /* glsl */ `${AUX_VERT}
if (abs(aux.z - 1.) < .5) {
  float fy = aux.y * aux.y;
  float ph = uTime * 1.2 + transformed.x * .7 + transformed.z * .5;
  transformed.x += sin(ph) * .06 * fy + fy * .03;
  transformed.z += cos(ph * .8 + 1.) * .045 * fy;
  vec2 dp = transformed.xz - uPlayer.xz; float dl = length(dp); float k = exp(-dl * dl * 1.2);
  transformed.xz += (dl > .01 ? dp / dl : vec2(0.)) * k * .22 * aux.y;
}`,
      fragHead: AUX_FRAG_HEAD + caustic,
      pre: /* glsl */ `
float kind = floor(vAux.z + .5);
float rn = fbm3(vW.xz * 8. + vW.y * 6. + vAux.w * 9.);
vec3 c = vCol * (.75 + .5 * rn);
float up = smoothstep(.3, .9, vWN.y);
float bh = rn * .03, glow = 0.;
if (kind < .5 || kind == 6.) {
  float alg = smoothstep(.45, .75, up * .7 + rn * .5 - .1);
  vec3 ac = mix(vec3(.08, .17, .1), vec3(.3, .12, .2), step(.6, fbm3(vW.xz * 3. + 4.)));
  c = mix(c, ac, alg * (kind == 6. ? .5 : .85));
  bh = rn * .08;
} else if (kind == 1.) {
  c *= mix(.45, 1.3, vAux.y);
  glow = vAux.y * .25;
} else if (kind == 2.) {
  float rib = .5 + .5 * cos(vAux.x * 60.);
  c *= .7 + .4 * rib; c = mix(c, c * 1.3 + .05, smoothstep(.6, 1., vAux.y) * .5);
  bh = rib * .01;
} else if (kind == 3.) {
  float sp = fract(atan(vWN.z, vWN.y) * .8 + vW.x * 40.);
  c *= .7 + .35 * step(.5, sp);
} else if (kind == 4.) {
  float bump = step(.6, vnoise(vW.xz * 160.));
  c *= .8 + .4 * bump; bh = bump * .004;
} else if (kind == 5.) {
  c *= .6 + .6 * rn; glow = .15;
} else if (kind == 7.) {
  glow = .35 * smoothstep(.3, .9, vWN.y);
}
diffuseColor.rgb = c;
float cs = caus(vW.xz) * smoothstep(-.1, .8, vWN.y);`,
      roughness: 'roughnessFactor = kind == 2. || kind == 3. ? .35 : .8;',
      normal: 'normal = bumpN(normal, bh, 1.);',
      emissive: /* glsl */ `
totalEmissiveRadiance += c * vec3(.5, .9, 1.) * cs * 1.15;
totalEmissiveRadiance += c * glow * (.6 + .4 * sin(uTime * 1.5 + vAux.w * 30.));`,
    },
  )
  const mesh = new THREE.Mesh(b.build(), mat)
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  ctx.root.add(mesh)
  tileMesh(mesh)
}

export function* buildAbyss(ctx: Ctx): Job<void> {
  const r = ctx.rng
  ctx.uFogColor.value.setRGB(0.008, 0.07, 0.11)
  ctx.uFogDensity.value = 0.0135

  yield
  /* ------------------------------------------------------------ lights */
  ctx.root.add(new THREE.HemisphereLight(0x2f90b8, 0x061624, 0.32))
  addSun(ctx, 0xbfeeff, 1.15, new THREE.Vector3(0.2, 1, -0.25))
  addRim(ctx, 0xb47cff, 1.5)
  const glow: Array<[number, number, number]> = ctx.high
    ? [
        [-HX - 4, -8, 0x20ffd0],
        [HX + 4, 6, 0xb040ff],
        [-6, -HZ - 4, 0x30a0ff],
        [12, -HZ - 5, 0xff4fb0],
        [-12, HZ + 3, 0x20ffd0],
        [14, HZ + 3, 0x30a0ff],
      ]
    : [
        [-HX - 4, 0, 0x20ffd0],
        [HX + 4, 0, 0xb040ff],
        [0, -HZ - 4, 0x30a0ff],
      ]
  const glowLights = glow.map(([x, z, c]) => {
    const l = new THREE.PointLight(c, 18, 14, 1.7)
    l.position.set(x, 1.2, z)
    ctx.root.add(l)
    return l
  })
  ctx.updaters.push((t) => {
    glowLights.forEach((l, i) => (l.intensity = 14 + 6 * Math.sin(t * 0.9 + i * 1.9)))
  })

  yield
  /* ---------------------------------------------------------- seabed */
  const CAUSTIC = /* glsl */ `
float caus(vec2 p){ float t = uTime * .55;
  float a = caustic(mod(p * .8, 6.2831) - 250., t);
  float b = caustic(mod(p * .55 + vec2(1.7, 3.1), 6.2831) - 250., t * .8 + 9.);
  return min(a + b * .7, 2.2); }`
  const sandMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, envMapIntensity: 0.1 }),
    ctx,
    {
      fragHead: CAUSTIC,
      pre: /* glsl */ `
vec2 p = vW.xz;
float sd = rectSd(p, vec2(${HX}., ${HZ}.));
float n1 = fbm(p * .2);
float n2 = vnoise(p * 4.);
// sand ripples
float warp = fbm3(p * .25) * 4.;
float rip = sin(p.x * 2.4 + p.y * .9 + warp) * .5 + .5;
vec3 sand = mix(vec3(.24, .22, .17), vec3(.4, .36, .28), n1) * (.85 + .25 * n2);
sand *= .9 + .12 * rip;
// arena: ancient tiled plaza under the sand
vec2 tg = abs(fract(p / 3.) - .5) * 3.;
float joint = (1. - smoothstep(.02, .05, 1.5 - max(tg.x, tg.y))) * (1. - smoothstep(-.2, .3, sd));
float sanded = smoothstep(.3, .55, fbm3(p * .3 + 2.));
vec3 stone = mix(vec3(.085, .11, .11), vec3(.17, .2, .19), n1) * (.85 + .3 * n2);
float inA = 1. - smoothstep(-.3, .3, sd);
// per-tile wear: tint, cracked, missing (sand-filled) and carved glyph tiles
vec2 tc = floor(p / 3.); float th = hash12(tc + 5.);
vec2 tl = fract(p / 3.) - .5;
stone *= .8 + .35 * th;
stone = mix(stone, vec3(.1, .15, .12), smoothstep(.5, .8, fbm3(p * .9 + th * 9.)) * .55); // algae film
vec3 tv = voronoi(p * 1.4 + th * 17.);
float tcrack = (1. - smoothstep(0., .03, tv.y)) * step(.6, th);
float missing = step(.93, th);
float glyph = step(th, .08) * (1. - smoothstep(.02, .045, abs(length(tl) - .28))) + step(th, .08) * (1. - smoothstep(.02, .045, abs(max(abs(tl.x), abs(tl.y)) - .12)));
// sand drifts banked in ripples across the tiles
float drift = smoothstep(.35, .6, fbm3(p * .22 + 2.) + rip * .12);
sanded = max(sanded, max(missing, drift * .9));
stone *= 1. - tcrack * .5 - glyph * .3;
vec3 alb = mix(sand, stone, inA * (1. - sanded) * .85);
alb *= 1. - joint * (1. - sanded) * .4;
// reef rubble & algae outside
float out1 = smoothstep(.6, 3., sd);
vec3 vr = voronoi(p * 1.3);
vec3 rubble = mix(vec3(.16, .11, .12), vec3(.09, .16, .13), smoothstep(.3, .7, fbm3(p * .4 + 8.))) * (.85 + .3 * vr.z);
alb = mix(alb, rubble, out1 * smoothstep(.4, .6, n1 + .15) * (1. - smoothstep(10., 18., sd)));
// abyss darkening with depth
alb *= mix(1., .25, smoothstep(-3., -20., vW.y));
alb *= vec3(.6, .85, .95);
diffuseColor.rgb = alb;
float cs = min(caus(p), 1.4) * smoothstep(-25., -2., vW.y) * smoothstep(.2, .7, vWN.y);
`,
      roughness: 'roughnessFactor = mix(.95, .75, inA * (1. - sanded));',
      normal: /* glsl */ `normal = bumpN(normal, rip * .04 * (1. - inA * (1. - sanded)) + n2 * .015 - (joint + tcrack * .6 + glyph * .5) * (1. - sanded) * .03, 1.);`,
      emissive: /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * vec3(.55, .95, 1.) * cs * 1.18;
// bioluminescent border runes
float edge = 1. - smoothstep(0., .08, abs(sd + .1));
float run = .5 + .5 * sin((p.x + p.y) * .5 - uTime * 1.6);
totalEmissiveRadiance += vec3(.15, 1., .85) * edge * (.9 + 1.6 * run);
vec2 dg = abs(fract(p / 2.) - .5);
float dots = (1. - smoothstep(.05, .1, length(vec2(dg.x, abs(sd + .55)) ))) * inA;
totalEmissiveRadiance += vec3(.2, .8, 1.) * dots * (1. + run);
// glow specks in the deep
float spk = step(.985, hash12(floor(p * 3.))) * smoothstep(-4., -14., vW.y);
totalEmissiveRadiance += vec3(.2, .6, 1.) * spk * (.6 + .4 * sin(uTime * 2. + p.x * 7.)) * 2.;`,
    },
  )
  const floor = new THREE.Mesh(yield* heightfieldJob(-85, 85, -85, 55, ctx.high ? 0.6 : 1, seabed), sandMat)
  floor.receiveShadow = true
  ctx.root.add(floor)
  tileMesh(floor)

  yield
  /* ------------------------------------------------------------- reef */
  const coralMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0, envMapIntensity: 0.3 }),
    ctx,
    {
      fragHead: CAUSTIC,
      vertex: /* glsl */ `
float sway = sin(uTime * 1.1 + instO.x * .3 + instO.z * .2) * .06 * max(position.y, 0.);
transformed.x += sway; transformed.z += sway * .6;`,
      pre: /* glsl */ `
float cn = fbm3(vW.xz * 4. + vW.y * 3.);
diffuseColor.rgb *= .7 + .5 * cn;
float tipv = smoothstep(.4, 1.2, vW.y - vIO.y);
float cs = caus(vW.xz) * smoothstep(-.2, .8, vWN.y);`,
      normal: 'normal = bumpN(normal, cn * .04, 1.);',
      emissive: /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * vec3(.5, .9, 1.) * cs * .9;
totalEmissiveRadiance += diffuseColor.rgb * tipv * (.25 + .2 * sin(uTime * 1.7 + vIO.x));`,
    },
  )
  yield
  // branching coral
  const branch = (() => {
    const parts: THREE.BufferGeometry[] = []
    const grow = (
      x: number,
      y: number,
      z: number,
      dir: THREE.Vector3,
      len: number,
      rad: number,
      depth: number,
    ): void => {
      const g = new THREE.CylinderGeometry(rad * 0.7, rad, len, 6).translate(0, len / 2, 0)
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
      g.applyQuaternion(q)
      g.translate(x, y, z)
      parts.push(g)
      const end = new THREE.Vector3(x, y, z).addScaledVector(dir, len)
      if (depth <= 0) {
        parts.push(new THREE.SphereGeometry(rad * 0.85, 6, 5).translate(end.x, end.y, end.z))
        return
      }
      for (let i = 0; i < 2 + (depth > 1 ? 1 : 0); i++) {
        const nd = dir
          .clone()
          .add(new THREE.Vector3(r() - 0.5, r() * 0.4, r() - 0.5).multiplyScalar(1.4))
          .normalize()
        nd.y = Math.max(nd.y, 0.25)
        grow(end.x, end.y, end.z, nd.normalize(), len * 0.75, rad * 0.7, depth - 1)
      }
    }
    grow(0, 0, 0, new THREE.Vector3(0, 1, 0), 0.5, 0.1, 3)
    return merge(parts)
  })()
  const brain = jitter(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0.15, 3.5, 4)
  const tubes = (() => {
    const parts: THREE.BufferGeometry[] = []
    for (let i = 0; i < 7; i++) {
      const a = r() * 6.28
      const d = r() * 0.35
      const h = 0.5 + r() * 1.1
      parts.push(
        new THREE.CylinderGeometry(0.11, 0.08, h, 9, 1, true).translate(
          Math.cos(a) * d,
          h / 2,
          Math.sin(a) * d,
        ),
      )
    }
    return merge(parts)
  })()
  const fan = (() => {
    const g = new THREE.CircleGeometry(1, 18, 0, Math.PI).translate(0, 0.1, 0)
    return jitter(g, 0.08, 3, 2)
  })()
  const palette = [0xff6a8a, 0xff9a3c, 0xb05cff, 0x3ce0c8, 0xffd04a, 0xff4f6e, 0x7a8cff].map(
    (c) => new THREE.Color(c),
  )
  const pick = (): THREE.Color =>
    (palette[Math.floor(r() * palette.length)] ?? palette[0] ?? new THREE.Color())
      .clone()
      .multiplyScalar(0.42)
  const reefSpot = (x: number, z: number): boolean => {
    const sd = rectSd(x, z)
    return sd > 1.0 && sd < 16 && seabed(x, z) > -4 && (z < HZ || sd < 4)
  }
  const place = (
    n: number,
    sMin: number,
    sMax: number,
    southMax: number,
  ): Array<{ x: number; y: number; z: number; s: THREE.Vector3; ry: number; c: THREE.Color }> =>
    scatter(r, n, -45, 45, -40, 26, reefSpot).map(([x, z]) => {
      let s = sMin + r() * (sMax - sMin)
      if (z > HZ) s = Math.min(s, southMax)
      return {
        x,
        y: seabed(x, z) - 0.05,
        z,
        s: new THREE.Vector3(s, s * (0.8 + r() * 0.5), s),
        ry: r() * 6.28,
        c: pick(),
      }
    })
  yield
  // dense reef ring right outside the border
  const ringItems = (k: number): Array<[number, number]> => {
    const out: Array<[number, number]> = []
    for (let i = 0; i < k; i++) {
      const t = r() * 2 * (HX * 2 + HZ * 2)
      const off = 1.2 + r() * 2.2
      if (t < HX * 2) out.push([-HX + t, -HZ - off])
      else if (t < HX * 4) out.push([-HX + t - HX * 2, HZ + off])
      else if (t < HX * 4 + HZ * 2) out.push([-HX - off, -HZ + t - HX * 4])
      else out.push([HX + off, -HZ + t - HX * 4 - HZ * 2])
    }
    return out
  }
  const nB = ctx.high ? 1 : 0.6
  const branchItems = place(Math.round(110 * nB), 0.9, 2.2, 1.2)
  for (const [x, z] of ringItems(Math.round(70 * nB)))
    branchItems.push({
      x,
      y: seabed(x, z),
      z,
      s: new THREE.Vector3(1, 1, 1).multiplyScalar(0.7 + r() * 0.6),
      ry: r() * 6,
      c: pick(),
    })
  instanced(ctx, branch, coralMat, branchItems, { cast: true, receive: true })
  const brainItems = place(Math.round(70 * nB), 0.4, 1.3, 0.8)
  for (const [x, z] of ringItems(Math.round(50 * nB)))
    brainItems.push({
      x,
      y: seabed(x, z) - 0.1,
      z,
      s: new THREE.Vector3(1, 0.7, 1).multiplyScalar(0.3 + r() * 0.5),
      ry: r() * 6,
      c: pick(),
    })
  instanced(ctx, brain, coralMat, brainItems, { cast: true, receive: true })
  instanced(ctx, tubes, coralMat, place(Math.round(60 * nB), 0.7, 1.6, 0.9), { cast: true, receive: true })
  const fanItems = place(Math.round(40 * nB), 0.8, 1.8, 0.9).map((it) => ({ ...it, rx: (r() - 0.5) * 0.3 }))
  instanced(
    ctx,
    fan,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.8,
      side: THREE.DoubleSide,
      envMapIntensity: 0.3,
    }),
    fanItems,
    { cast: true, receive: true },
  )

  yield
  // rocks
  const rockMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, envMapIntensity: 0.3 }),
    ctx,
    {
      fragHead: CAUSTIC,
      pre: /* glsl */ `
float rn = fbm3(vW.xz * 1.2 + vW.y);
vec3 rc = mix(vec3(.14, .17, .18), vec3(.28, .3, .28), rn);
float alg = smoothstep(.4, .85, vWN.y + rn * .4 - .1);
diffuseColor.rgb = mix(rc, mix(vec3(.1, .2, .12), vec3(.35, .15, .25), step(.6, fbm3(vW.xz * .7))), alg);
float cs = caus(vW.xz) * smoothstep(.2, .8, vWN.y);`,
      normal: 'normal = bumpN(normal, rn * .1, 1.);',
      emissive: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.5, .9, 1.) * cs * 1.1;',
    },
  )
  const rockGeo = jitter(new THREE.IcosahedronGeometry(1, 2), 0.6, 1.1, 2)
  const rocks = scatter(
    r,
    ctx.high ? 80 : 45,
    -60,
    60,
    -55,
    28,
    (x, z) => rectSd(x, z) > 2 && (z < HZ || rectSd(x, z) < 6),
  ).map(([x, z]) => {
    const s = 0.5 + Math.pow(r(), 2) * (z > HZ ? 0.8 : 3.5)
    return { x, y: seabed(x, z) - s * 0.3, z, s: new THREE.Vector3(s * 1.3, s * 0.8, s), ry: r() * 6.28 }
  })
  instanced(ctx, rockGeo, rockMat, rocks, { cast: true, receive: true })

  yield
  // kelp forest (north and sides only, so it never hides the arena)
  const kelpGeo = (() => {
    const g = new THREE.PlaneGeometry(0.5, 1, 1, 12).translate(0, 0.5, 0)
    const p = g.attributes['position'] as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      p.setX(i, p.getX(i) * (0.6 + 0.6 * Math.sin(y * 9) ** 2))
    }
    const g2 = g.clone().rotateY(Math.PI / 2)
    return merge([g, g2])
  })()
  const kelpMat = patch(
    new THREE.MeshStandardMaterial({
      color: 0x3a5218,
      roughness: 0.6,
      side: THREE.DoubleSide,
      envMapIntensity: 0.3,
    }),
    ctx,
    {
      vertex: /* glsl */ `
float ky = position.y;
float ph = uTime * .8 + instO.x * .21 + instO.z * .17;
transformed.x += sin(ph + ky * 1.4) * .35 * ky * ky * .12 + ky * .05;
transformed.z += cos(ph * .8 + ky * 1.1) * .3 * ky * ky * .1;`,
      pre: 'diffuseColor.rgb *= .6 + .6 * smoothstep(0., 1., (vW.y - vIO.y) * .1);',
      emissive: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.15, .3, .1);',
    },
  )
  const kelp = scatter(r, ctx.high ? 140 : 70, -55, 55, -55, 10, (x, z) => {
    const sd = rectSd(x, z)
    return sd > 4 && seabed(x, z) > -10 && z < HZ - 2
  }).map(([x, z]) => {
    const h = 6 + r() * 10
    return { x, y: seabed(x, z), z, s: new THREE.Vector3(1, h, 1), ry: r() * 6.28 }
  })
  instanced(ctx, kelpGeo, kelpMat, kelp, { cast: true, receive: true })

  yield
  // glowing anemones lining the border
  const anemone = (() => {
    const parts: THREE.BufferGeometry[] = []
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2
      const t = new THREE.CylinderGeometry(0.012, 0.03, 0.45, 4).translate(0, 0.22, 0).rotateZ(0.5).rotateY(a)
      parts.push(t)
    }
    parts.push(new THREE.CylinderGeometry(0.1, 0.13, 0.12, 8).translate(0, 0.06, 0))
    return merge(parts)
  })()
  const aneMat = patch(new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.5 }), ctx, {
    vertex: 'transformed.xz *= 1. + .25 * sin(uTime * 2.2 + instO.x * 1.3 + instO.z) * position.y;',
    emissive: /* glsl */ `
float tip = smoothstep(.05, .32, vW.y - vIO.y);
vec3 hue = mix(vec3(.1, 1., .8), vec3(.8, .2, 1.), step(.5, hash12(vIO.xz)));
totalEmissiveRadiance += hue * tip * (1.5 + 1.5 * sin(uTime * 1.7 + vIO.x * .4 + vIO.z * .3));`,
  })
  const anes: Array<{ x: number; y: number; z: number; s: number; ry: number }> = []
  for (let x = -HX; x <= HX; x += 2) {
    anes.push({ x: x + r() * 0.6, y: 0, z: -HZ - 0.8 - r() * 0.4, s: 0.9 + r() * 0.5, ry: r() * 6 })
    anes.push({ x: x + r() * 0.6, y: 0, z: HZ + 0.8 + r() * 0.4, s: 0.9 + r() * 0.5, ry: r() * 6 })
  }
  for (let z = -HZ + 2; z <= HZ - 2; z += 2) {
    anes.push({ x: -HX - 0.8 - r() * 0.4, y: 0, z: z + r() * 0.6, s: 0.9 + r() * 0.5, ry: r() * 6 })
    anes.push({ x: HX + 0.8 + r() * 0.4, y: 0, z: z + r() * 0.6, s: 0.9 + r() * 0.5, ry: r() * 6 })
  }
  for (const a of anes) a.y = seabed(a.x, a.z) - 0.02
  instanced(ctx, anemone, aneMat, anes, { cast: false, receive: true })

  seabedDetail(ctx, CAUSTIC)

  yield
  /* -------------------------------------------------------------- fish */
  const fishGeo = (() => {
    const g = new THREE.SphereGeometry(0.5, 10, 6)
    g.scale(1, 0.38, 0.16)
    const tail = new THREE.ConeGeometry(0.18, 0.35, 4)
      .rotateZ(Math.PI / 2)
      .scale(1, 1, 0.2)
      .translate(-0.6, 0, 0)
    return merge([g, tail])
  })()
  const fishMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.5 }),
    ctx,
    {
      vertexHead: 'varying float vSide;',
      vertex: /* glsl */ `
float seed = vhash12(instO.xz);
float school = floor(seed * 3.);
float spd = .16 + .05 * school;
float ang = uTime * spd * (school == 1. ? -1. : 1.) + school * 2.1 + seed * .25;
float rx = 30. + school * 4.;
float rz = 23. + school * 3.;
vec3 c = vec3(cos(ang) * rx, 2.5 + school * 1.3 + sin(uTime * .7 + seed * 20.) * .3, sin(ang) * rz);
vec3 tang = normalize(vec3(-sin(ang) * rx, 0., cos(ang) * rz)) * (school == 1. ? -1. : 1.);
vec3 lp = transformed * (.6 + .5 * fract(seed * 7.));
lp.z += sin(uTime * 9. + seed * 30. + lp.x * 3.) * .08 * smoothstep(.2, -.6, lp.x);
vec3 side = normalize(cross(vec3(0., 1., 0.), tang));
transformed = c + instO * .8 + tang * lp.x + vec3(0., lp.y, 0.) + side * lp.z - instO;
vSide = lp.y;`,
      fragHead: 'varying float vSide;',
      pre: 'diffuseColor.rgb = mix(vec3(.75, .8, .85), vec3(.2, .3, .45), smoothstep(-.05, .12, vSide));',
    },
  )
  const fishItems = Array.from({ length: ctx.high ? 90 : 45 }, () => ({
    x: (r() - 0.5) * 6,
    y: 0,
    z: (r() - 0.5) * 6,
    s: 1,
  }))
  instanced(ctx, fishGeo, fishMat, fishItems, { cast: true, receive: false })

  yield
  /* ------------------------------------------------------------- atmos */
  lightShafts(
    ctx,
    Array.from({ length: ctx.high ? 12 : 7 }, (_, i) => ({
      x: i % 3 === 0 ? (r() - 0.5) * 70 : (i % 2 ? -1 : 1) * (28 + r() * 14),
      z: i % 3 === 0 ? -26 - r() * 12 : -22 + r() * 30,
      w: 2 + r() * 4,
      h: 26,
      tilt: -0.25,
      ry: 0.2 + (r() - 0.5) * 0.5,
    })),
    new THREE.Color(0.35, 0.8, 1),
    0.07,
  )
  particles(ctx, {
    count: ctx.high ? 1600 : 700,
    box: new THREE.Vector3(60, 14, 44),
    y0: -2,
    vel: new THREE.Vector3(0.15, -0.12, 0.05),
    size: new THREE.Vector2(0.04, 0.04),
    color: new THREE.Color(0.7, 0.9, 1),
    opacity: 0.55,
    mode: 'soft',
    jitter: 0.5,
  })
  particles(ctx, {
    count: ctx.high ? 300 : 130,
    box: new THREE.Vector3(60, 14, 44),
    y0: -1,
    vel: new THREE.Vector3(0.05, 1.6, 0),
    size: new THREE.Vector2(0.06, 0.06),
    color: new THREE.Color(0.8, 1, 1.1),
    opacity: 0.6,
    mode: 'soft',
    jitter: 0.15,
    mask: new THREE.Vector4(-1e4, -1e4, 1e4, 1e4),
  })
  particles(ctx, {
    count: ctx.high ? 220 : 100,
    box: new THREE.Vector3(64, 8, 48),
    y0: -6,
    vel: new THREE.Vector3(0.1, 0.05, -0.05),
    size: new THREE.Vector2(0.08, 0.08),
    color: new THREE.Color(0.2, 1.6, 1.4),
    color2: new THREE.Color(1.2, 0.4, 1.8),
    opacity: 1,
    mode: 'soft',
    jitter: 1.4,
    twinkle: 0.9,
  })
}
