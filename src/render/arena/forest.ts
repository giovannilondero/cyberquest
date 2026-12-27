import * as THREE from 'three'
import type { Job } from '../slice.ts'
import { tileMesh } from './tiles.ts'
import {
  type Ctx,
  HX,
  HZ,
  addRim,
  addSun,
  canvasTexture,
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

/** Lush golden-hour woodland clearing. */

const TX0 = -80
const TX1 = 80
const TZ0 = -75
const TZ1 = 50

function forestHeight(x: number, z: number): number {
  const sd = rectSd(x, z)
  if (sd < 1.6) return 0
  const n = fbm2(x * 0.06, z * 0.06, 4)
  let h = smooth(1.6, 9, sd) * (n * 5.5 - 0.6) + smooth(8, 30, sd) * fbm2(x * 0.02 + 3, z * 0.02, 3) * 9
  if (z > HZ) h = Math.min(h, (z - HZ) * 0.35)
  return h
}

/** Meandering worn deer trail crossing the clearing (centreline z). */
const trailZ = (x: number): number => -1.5 + 3.2 * Math.sin(x * 0.12 + 0.7) + 1.3 * Math.sin(x * 0.29 + 2.1)
function trailDist(x: number, z: number): number {
  const d = (trailZ(x + 0.05) - trailZ(x - 0.05)) * 10
  return Math.abs(z - trailZ(x)) / Math.sqrt(1 + d * d)
}
const TRAIL_GLSL = /* glsl */ `
float trailZ(float x){ return -1.5 + 3.2 * sin(x * .12 + .7) + 1.3 * sin(x * .29 + 2.1); }
float trailDist(vec2 p){ float d = (trailZ(p.x + .05) - trailZ(p.x - .05)) * 10.; return abs(p.y - trailZ(p.x)) / sqrt(1. + d * d); }
// dappled canopy light: drifting leaf-shadow blotches, strongest near the tree line
float dapple(vec2 p, float sd){
  vec2 w = vec2(uTime * .045, uTime * .028);
  float a = vnoise(p * 1.1 + w) * .55 + vnoise(p * 2.6 - w * 1.6 + 4.) * .3 + vnoise(p * 5.3 + w * 2.) * .15;
  a += .05 * sin(uTime * 1.4 + p.x * .8 + p.y * .5);
  float lit = smoothstep(.36, .64, a);
  float cover = clamp(smoothstep(.3, .7, fbm3(p * .065 + 3.)) * .75 + smoothstep(-7., -1., sd) * .6, 0., 1.);
  return mix(1., mix(.62, 1.12, lit), cover);
}`
/** Damp leaf-litter patches where the grass thins out (0..1). */
function litterAt(x: number, z: number): number {
  const sd = rectSd(x, z)
  if (sd > 0.4) return 0
  const wx = x + (fbm2(x * 0.21 + 3, z * 0.21, 2) - 0.5) * 5
  const wz = z + (fbm2(x * 0.21, z * 0.21 + 9, 2) - 0.5) * 5
  return Math.max(
    smooth(0.6, 0.72, fbm2(wx * 0.11 + wz * 0.09 + 40, wz * 0.13 - wx * 0.07 - 7, 3)),
    smooth(-2.2, -0.4, sd) * 0.7,
  )
}

/** grass density / height scale */
function grassAt(x: number, z: number): [number, number] {
  const sd = rectSd(x, z)
  const path = 1 - smooth(0.3, 0.55, Math.abs(sd - 0.95) - 0.35)
  if (sd < 0.4) {
    const bare = Math.max(litterAt(x, z) * 0.85, 1 - smooth(0.45, 1.1, trailDist(x, z)))
    return [
      (0.55 + fbm2(x * 0.2, z * 0.2, 2) * 0.5) * (1 - bare),
      (0.22 + fbm2(x * 0.3, z * 0.3, 2) * 0.22) * (1 - bare * 0.5),
    ]
  }
  const n = fbm2(x * 0.12 + 9, z * 0.12, 3)
  return [Math.max(0, (0.35 + n) * (1 - path)), 0.75 + n * 1.0]
}

function leafTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (g, s) => {
    g.clearRect(0, 0, s, s)
    const leaves = 14
    for (let i = 0; i < leaves; i++) {
      const a = (i / leaves) * Math.PI * 2 + Math.sin(i * 7.3) * 0.4
      const d = 30 + ((i * 37) % 50)
      const x = s / 2 + Math.cos(a) * d
      const y = s / 2 + Math.sin(a) * d
      g.save()
      g.translate(x, y)
      g.rotate(a + Math.PI / 2 + Math.sin(i) * 0.5)
      const l = 34 + ((i * 13) % 20)
      const hue = 85 + ((i * 17) % 35)
      const light = 22 + ((i * 11) % 18)
      g.fillStyle = `hsl(${hue}, 55%, ${light}%)`
      g.beginPath()
      g.moveTo(0, -l)
      g.quadraticCurveTo(l * 0.55, -l * 0.2, 0, l)
      g.quadraticCurveTo(-l * 0.55, -l * 0.2, 0, -l)
      g.fill()
      g.strokeStyle = `hsla(${hue}, 40%, ${light + 15}%, 0.6)`
      g.lineWidth = 1.5
      g.beginPath()
      g.moveTo(0, -l * 0.9)
      g.lineTo(0, l * 0.9)
      g.stroke()
      g.restore()
    }
  })
}

/** Leaf-card canopy: clusters of quads with spherical normals. */
function foliageGeometry(
  rng: () => number,
  clusters: Array<[number, number, number, number]>,
  cardsPer: number,
): THREE.BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const v = new THREE.Vector3()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const corners = [
    [-0.5, -0.5, 0, 0],
    [0.5, -0.5, 1, 0],
    [0.5, 0.5, 1, 1],
    [-0.5, 0.5, 0, 1],
  ] as const
  for (const [cx, cy, cz, r] of clusters) {
    for (let i = 0; i < cardsPer; i++) {
      const dir = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 0.7, rng() * 2 - 1).normalize()
      const d = r * (0.45 + Math.sqrt(rng()) * 0.6)
      const center = new THREE.Vector3(cx, cy, cz).addScaledVector(dir, d)
      const size = (0.9 + rng() * 0.7) * (r / 2)
      e.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI)
      q.setFromEuler(e)
      const base = pos.length / 3
      const n = new THREE.Vector3(center.x - cx, (center.y - cy) * 1.2 + r * 0.3, center.z - cz).normalize()
      for (const [px, py, u, w] of corners) {
        v.set(px * size * 2, py * size * 2, 0)
          .applyQuaternion(q)
          .add(center)
        pos.push(v.x, v.y, v.z)
        nor.push(n.x, n.y, n.z)
        uv.push(u, w)
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

/* Fallen leaf: curled lanceolate blade, uv = (across -1..1, along 0..1). */
function leafGeo(): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  const N = 6
  const pt = (t: number, side: number): [number, number, number, number, number] => {
    const w = Math.sin(Math.PI * Math.pow(t, 0.8)) * 0.32 * side
    return [w, Math.abs(w) * 0.35 + Math.sin(t * Math.PI) * 0.03, t - 0.5, side, t]
  }
  for (let i = 0; i < N; i++) {
    const t0 = i / N
    const t1 = (i + 1) / N
    for (const side of [-1, 1]) {
      const a = [0, Math.sin(t0 * Math.PI) * 0.03, t0 - 0.5, 0, t0]
      const b = [0, Math.sin(t1 * Math.PI) * 0.03, t1 - 0.5, 0, t1]
      const c = pt(t0, side)
      const d = pt(t1, side)
      const quad = side > 0 ? [a, c, d, a, d, b] : [a, d, c, a, b, d]
      for (const q of quad) {
        pos.push(q[0] ?? 0, q[1] ?? 0, q[2] ?? 0)
        uv.push(q[3] ?? 0, q[4] ?? 0)
      }
    }
  }
  return tris(pos, uv)
}

/* Fern frond along +z, arching up then drooping; pinnate leaflets. uv = (along leaflet, along frond). */
function frondGeo(): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  const P = (t: number): THREE.Vector3 => new THREE.Vector3(0, t * 1.05 - t * t * 0.85, t)
  const n = 13
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1)
    const t2 = (i + 0.7) / (n + 1)
    const a = P(t)
    const b = P(Math.min(t2, 1))
    const L = 0.3 * Math.sin(Math.PI * Math.pow(t, 0.75)) + 0.03
    for (const side of [-1, 1]) {
      const tip = new THREE.Vector3(side * L, -L * 0.25 - t * 0.04, L * 0.35).add(a)
      const tri = side > 0 ? [a, tip, b] : [a, b, tip]
      const us = side > 0 ? [0, 1, 0] : [0, 0, 1]
      tri.forEach((v, k) => {
        pos.push(v.x, v.y, v.z)
        uv.push(us[k] ?? 0, t)
      })
    }
  }
  return tris(pos, uv)
}

const DETAIL_KIND = { stone: 0, leaf: 1, fern: 2, twig: 3, cap: 4, stem: 5 } as const

/** Low-lying forest-floor detail baked into one mesh: stepping stones, leaf drifts, ferns, twigs, fungi. */
function forestFloor(ctx: Ctx, fragHead: string): void {
  const r = ctx.rng
  const b = new Bake()
  const C = (r0: number, g0: number, b0: number, v = 0.25): THREE.Color => {
    const k = 1 - v / 2 + r() * v
    return new THREE.Color(r0 * k, g0 * k, b0 * k)
  }
  const hAt = (x: number, z: number): number => (rectSd(x, z) < 1.6 ? 0 : forestHeight(x, z))
  const inside = (x: number, z: number): boolean => rectSd(x, z) < -0.3

  // worn stepping stones along the trail
  const stones = [0, 1, 2, 3].map(() => slab(r, 6 + Math.floor(r() * 3), 1, 0.3))
  for (let x = -HX - 1.5; x <= HX + 1.5; x += 0.75 + r() * 0.55) {
    if (r() < 0.22) continue
    const z = trailZ(x) + (r() - 0.5) * 0.55
    const s = 0.22 + r() * 0.2
    b.add(stones[Math.floor(r() * 4)] ?? stones[0]!, x, -0.015, z, {
      ry: r() * 6.28,
      rx: (r() - 0.5) * 0.06,
      rz: (r() - 0.5) * 0.06,
      s: new THREE.Vector3(s * (1 + r() * 0.5), 0.045 + r() * 0.04, s),
      c: C(0.17, 0.165, 0.15),
      kind: DETAIL_KIND.stone,
      seed: r(),
    })
  }
  // pebble clumps hugging the trail edges and stones
  const pebs = [0, 1, 2].map((i) => pebble(i * 3.7, 0))
  for (let i = 0; i < 26; i++) {
    const x = (r() * 2 - 1) * (HX - 1)
    const z = trailZ(x) + (r() < 0.5 ? -1 : 1) * (0.75 + r() * 0.5)
    for (const [px, pz] of clump(r, x, z, 5 + Math.floor(r() * 9), 0.45)) {
      if (!inside(px, pz)) continue
      const s = 0.025 + Math.pow(r(), 2) * 0.07
      b.add(pebs[i % 3]!, px, s * 0.15, pz, {
        ry: r() * 6.28,
        s: new THREE.Vector3(s * 1.3, s * 0.6, s),
        c: C(0.28, 0.27, 0.24, 0.5),
        kind: DETAIL_KIND.stone,
        seed: r(),
      })
    }
  }
  // wet leaf drifts in the litter patches + trail verges, plus sparse strays
  const leaf = leafGeo()
  const LEAF = [
    [0.42, 0.24, 0.05],
    [0.36, 0.11, 0.03],
    [0.19, 0.11, 0.045],
    [0.5, 0.36, 0.07],
    [0.18, 0.22, 0.05],
  ] as const
  const addLeaf = (x: number, z: number, k: number): void => {
    const p = LEAF[Math.floor(r() * LEAF.length)] ?? LEAF[0]
    const s = 0.1 + r() * 0.09
    b.add(leaf, x, 0.008 + k * 0.004, z, {
      ry: r() * 6.28,
      rx: (r() - 0.5) * 0.3,
      rz: (r() - 0.5) * 0.3,
      s: new THREE.Vector3(s, s * (0.6 + r() * 0.8), s * 1.2),
      c: C(p[0], p[1], p[2], 0.45),
      kind: DETAIL_KIND.leaf,
      seed: r(),
    })
  }
  const drifts = scatter(
    r,
    46,
    -HX + 0.5,
    HX - 0.5,
    -HZ + 0.5,
    HZ - 0.5,
    (x, z) => litterAt(x, z) > 0.35 || Math.abs(trailDist(x, z) - 1) < 0.25,
  )
  for (const [cx, cz] of drifts) {
    const pts = clump(r, cx, cz, 22 + Math.floor(r() * 40), 0.5 + r() * 0.9)
    pts.forEach(([x, z], k) => inside(x, z) && addLeaf(x, z, k % 4))
  }
  for (let i = 0; i < 420; i++) addLeaf((r() * 2 - 1) * HX, (r() * 2 - 1) * HZ, 0)

  // fern clumps: corners and edges of the clearing, a denser band just past the path
  const frond = frondGeo()
  const fern = (x: number, z: number, s: number): void => {
    const y = hAt(x, z) - 0.02
    const n = 6 + Math.floor(r() * 4)
    const col = C(0.06, 0.16, 0.035, 0.4)
    for (let i = 0; i < n; i++) {
      const fs = s * (0.7 + r() * 0.45)
      b.add(frond, x, y, z, {
        ry: (i / n) * 6.28 + r() * 0.5,
        rx: -(r() * 0.35),
        s: new THREE.Vector3(fs, fs * (0.8 + r() * 0.5), fs),
        c: col,
        kind: DETAIL_KIND.fern,
        seed: r(),
      })
    }
  }
  const fernSpots = scatter(r, 16, -HX, HX, -HZ, HZ, (x, z) => {
    const sd = rectSd(x, z)
    return sd > -2.6 && sd < -0.7 && trailDist(x, z) > 1.6
  })
  for (const [x, z] of fernSpots)
    for (const [fx, fz] of clump(r, x, z, 1 + Math.floor(r() * 3), 0.7)) fern(fx, fz, 0.8 + r() * 0.35)
  const outerFerns = scatter(r, ctx.high ? 70 : 40, -HX - 7, HX + 7, -HZ - 7, HZ + 2.5, (x, z) => {
    const sd = rectSd(x, z)
    return sd > 1.45 && sd < 6
  })
  for (const [x, z] of outerFerns) fern(x, z, 0.65 + r() * 0.5)

  // fallen twigs (some forked)
  const twig = new THREE.CylinderGeometry(1, 1, 1, 5, 1).rotateZ(Math.PI / 2)
  for (let i = 0; i < 46; i++) {
    const x = (r() * 2 - 1) * (HX - 0.5)
    const z = (r() * 2 - 1) * (HZ - 0.5)
    const len = 0.25 + r() * 0.6
    const rad = 0.01 + r() * 0.014
    const ry = r() * 6.28
    const c = C(0.15, 0.1, 0.065, 0.4)
    b.add(twig, x, rad, z, {
      ry,
      rz: (r() - 0.5) * 0.08,
      s: new THREE.Vector3(len, rad, rad),
      c,
      kind: DETAIL_KIND.twig,
      seed: r(),
    })
    if (r() < 0.5) {
      const a = ry + (r() < 0.5 ? 0.6 : -0.6)
      const l2 = len * (0.35 + r() * 0.3)
      const ox = x + Math.cos(ry) * len * (r() - 0.5) * 0.6
      const oz = z - Math.sin(ry) * len * (r() - 0.5) * 0.6
      b.add(twig, ox + Math.cos(a) * l2 * 0.5, rad * 0.8, oz - Math.sin(a) * l2 * 0.5, {
        ry: a,
        s: new THREE.Vector3(l2, rad * 0.7, rad * 0.7),
        c,
        kind: DETAIL_KIND.twig,
        seed: r(),
      })
    }
  }
  // little fungus clusters on the margins
  const stem = new THREE.CylinderGeometry(0.6, 1, 1, 6, 1).translate(0, 0.5, 0)
  const cap = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1)
  const fung = scatter(r, 12, -HX, HX, -HZ, HZ, (x, z) => rectSd(x, z) > -2.2 && rectSd(x, z) < -0.5)
  for (const [cx, cz] of fung) {
    const capC = r() < 0.6 ? C(0.5, 0.27, 0.11) : C(0.62, 0.57, 0.46)
    for (const [x, z] of clump(r, cx, cz, 3 + Math.floor(r() * 5), 0.18)) {
      const h = 0.03 + r() * 0.05
      const w = 0.018 + r() * 0.03
      const tilt = (r() - 0.5) * 0.3
      b.add(stem, x, 0, z, {
        rz: tilt,
        s: new THREE.Vector3(w * 0.35, h, w * 0.35),
        c: C(0.6, 0.55, 0.45),
        kind: DETAIL_KIND.stem,
        seed: r(),
      })
      b.add(cap, x - Math.sin(tilt) * h, h * 0.95, z, {
        rz: tilt,
        s: w,
        c: capC,
        kind: DETAIL_KIND.cap,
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
      envMapIntensity: 0.35,
    }),
    ctx,
    {
      vertexHead: AUX_VERT_HEAD,
      vertex: /* glsl */ `${AUX_VERT}
if (abs(aux.z - 2.) < .5) {
  float fy = aux.y * aux.y;
  transformed.x += sin(uTime * 1.6 + transformed.x * .9 + transformed.z * .6) * .03 * fy;
  transformed.z += cos(uTime * 1.3 + transformed.z * .8) * .02 * fy;
  vec2 dp = transformed.xz - uPlayer.xz; float dl = length(dp); float k = exp(-dl * dl * 1.4);
  transformed.xz += (dl > .01 ? dp / dl : vec2(0.)) * k * .3 * aux.y; transformed.y -= k * .12 * aux.y;
}`,
      fragHead: AUX_FRAG_HEAD + fragHead,
      pre: /* glsl */ `
float kind = floor(vAux.z + .5);
float rn = fbm3(vW.xz * 7. + vW.y * 5. + vAux.w * 9.);
vec3 c = vCol * (.8 + .4 * rn);
float wet = 0., bh = rn * .02, glow = 0.;
if (kind < .5) {
  float moss = smoothstep(.55, .85, vWN.y * .6 + (fbm3(vW.xz * 5. + vAux.w * 20.) - .5) * 1.4 + vAux.w * .25);
  float lich = step(.8, vnoise(vW.xz * 24. + vAux.w * 40.)) * (1. - moss);
  c = mix(c, vec3(.075, .16, .03) * (.7 + .6 * rn), moss);
  c = mix(c, vec3(.42, .45, .32), lich * .6);
  wet = (1. - moss) * smoothstep(.5, .8, vAux.w) * .7;
  bh = rn * .05 + moss * vnoise(vW.xz * 40.) * .015;
} else if (kind < 1.5) {
  vec2 u = vAux.xy;
  float vein = 1. - smoothstep(.0, .09, abs(u.x));
  float rib = 1. - smoothstep(0., .1, abs(fract(u.y * 5. - abs(u.x) * 1.6) - .5) - .38);
  c *= .8 + .35 * vnoise(u * 9. + vAux.w * 30.);
  c = mix(c, c * 1.4 + .03, vein * .7 + rib * abs(u.x) * .2);
  float rot = smoothstep(.55, .9, vnoise(u * 3.5 + vAux.w * 17.) + abs(u.x) * .2);
  c = mix(c, vec3(.06, .04, .02), rot * .65);
  wet = smoothstep(.25, .55, vAux.w);
  bh = vein * .006 + rib * .002;
} else if (kind < 2.5) {
  float t = vAux.y;
  c *= mix(.5, 1.25, t) * (1. - .3 * vAux.x);
  c = mix(c, vec3(.3, .2, .06), smoothstep(.75, 1., t + vAux.w * .3) * .5);
  glow = t;
  bh = 0.;
} else if (kind < 3.5) {
  c *= .65 + .55 * vnoise(vec2((vW.x + vW.z) * 40., vW.y * 60.));
  c = mix(c, vec3(.08, .15, .03), smoothstep(.4, .8, vWN.y + rn - .5) * .6);
} else if (kind < 4.5) {
  c = vWN.y < -.05 ? vec3(.32, .26, .2) : c * (.8 + .35 * smoothstep(.3, 1., vWN.y)) + step(.82, vnoise(vW.xz * 140.)) * .25 * step(.5, c.g / max(c.r, .01));
  wet = .6;
}
diffuseColor.rgb = c;`,
      roughness: 'roughnessFactor = mix(kind > 1.5 && kind < 2.5 ? .6 : .88, .28, wet);',
      normal: 'normal = bumpN(normal, bh, 1.);',
      emissive: 'totalEmissiveRadiance += c * vec3(.35, .45, .05) * glow * .35;',
      post: `outgoingLight *= dapple(vW.xz, rectSd(vW.xz, vec2(${HX}., ${HZ}.)));`,
    },
  )
  const mesh = new THREE.Mesh(b.build(), mat)
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  ctx.root.add(mesh)
  tileMesh(mesh)
}

export function* buildForest(ctx: Ctx): Job<void> {
  const r = ctx.rng
  ctx.uFogColor.value.setRGB(0.06, 0.13, 0.1)
  ctx.uFogDensity.value = 0.009

  yield
  /* ------------------------------------------------------------ lights */
  ctx.root.add(new THREE.HemisphereLight(0x9cc0e0, 0x22300f, 0.3))
  addSun(ctx, 0xffd8a8, 2.1, new THREE.Vector3(0.55, 0.85, -0.65), 36)
  addRim(ctx, 0xffc46a, 1.5)

  yield
  /* ----------------------------------------------------------- terrain */
  yield
  /* ------------------------------------------------- terrain data tex */
  const res = 1
  const nx = Math.round((TX1 - TX0) / res) + 1
  const nz = Math.round((TZ1 - TZ0) / res) + 1
  const data = new Float32Array(nx * nz * 4)
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      const x = TX0 + ix * res
      const z = TZ0 + iz * res
      const [dens, hs] = grassAt(x, z)
      const o = (iz * nx + ix) * 4
      data[o] = forestHeight(x, z)
      data[o + 1] = dens
      data[o + 2] = hs
      data[o + 3] = litterAt(x, z)
    }
  const terrTex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.FloatType)
  terrTex.magFilter = THREE.NearestFilter
  terrTex.minFilter = THREE.NearestFilter
  terrTex.needsUpdate = true
  const terrU = {
    uTerrTex: { value: terrTex },
    uTerr: { value: new THREE.Vector4(TX0, TZ0, TX1 - TX0, TZ1 - TZ0) },
  }
  const TERR_AT = /* glsl */ `
vec4 terrAt(vec2 wp){ vec2 res = vec2(textureSize(uTerrTex, 0)); vec2 t = (wp - uTerr.xy) / uTerr.zw * (res - 1.);
  vec2 i = floor(t); vec2 f = t - i; ivec2 ii = ivec2(clamp(i, vec2(0.), res - 2.));
  vec4 a = texelFetch(uTerrTex, ii, 0); vec4 b = texelFetch(uTerrTex, ii + ivec2(1, 0), 0);
  vec4 c = texelFetch(uTerrTex, ii + ivec2(0, 1), 0); vec4 d = texelFetch(uTerrTex, ii + ivec2(1, 1), 0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }`

  const groundMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, envMapIntensity: 0.3 }),
    ctx,
    {
      uniforms: terrU,
      fragHead: TERR_AT + TRAIL_GLSL,
      pre: /* glsl */ `
vec2 p = vW.xz;
float sd = rectSd(p, vec2(${HX}., ${HZ}.));
float n1 = fbm(p * .16);
float n2 = vnoise(p * 2.2);
float n3 = fbm3(p * .6 + 5.);
vec3 grass = mix(vec3(.07, .15, .03), vec3(.19, .29, .06), n1);
grass = mix(grass, vec3(.3, .3, .1), smoothstep(.55, .78, n3) * .55);
grass *= .8 + .35 * n2;
vec3 dirt = mix(vec3(.13, .09, .055), vec3(.25, .18, .11), n2 * .7 + n3 * .3);
float path = 1. - smoothstep(.3, .55, abs(sd - .95) - .35);
vec3 vp = voronoi(p * 3.2);
dirt = mix(dirt, vec3(.36, .33, .29) * (.7 + .5 * vp.z), step(vp.x, .2) * step(.55, vp.z) * path);
// leaf litter in the woods
vec3 vl = voronoi(p * 5.);
float woods = smoothstep(2.5, 6., sd);
vec3 litter = mix(vec3(.12, .08, .04), vec3(.24, .15, .06), vl.z) * (.6 + .5 * smoothstep(0., .3, vl.x));
vec3 alb = mix(grass, litter, woods * smoothstep(.35, .6, n3 + .2));
// flowers
vec3 vf = voronoi(p * 2.7 + 11.);
float flower = step(vf.x, .07) * step(.8, vf.z) * (1. - path) * (1. - woods * .7);
vec3 fcol = vf.z > .93 ? vec3(.9, .85, .75) : vf.z > .87 ? vec3(.95, .75, .1) : vec3(.55, .3, .8);
alb = mix(alb, fcol, flower);
alb = mix(alb, dirt, path);
// ---- clearing floor: damp leaf litter, worn trail, mossy flagstones
float inA = 1. - smoothstep(-.5, .25, sd);
float lit = smoothstep(.3, .75, terrAt(p).a + (fbm3(p * 1.6 + 3.) - .5) * .55 + (n2 - .5) * .12) * inA;
vec2 lp = vec2(p.x * .8 + p.y * .35, p.y * 1.25 - p.x * .2) * 6.5;
vec3 lv = voronoi(lp + vec2(fbm3(p * 2.3), fbm3(p * 2.3 + 7.)) * .9);
float lh = fract(lv.z * 7.31);
vec3 leafC = lh < .3 ? vec3(.2, .1, .035) : lh < .55 ? vec3(.24, .17, .05) : lh < .8 ? vec3(.12, .085, .04) : vec3(.12, .15, .04);
float lEdge = smoothstep(.02, .14, lv.y);
vec3 soil = mix(vec3(.05, .035, .02), vec3(.1, .07, .04), n2);
float leafy = smoothstep(.25, .6, lit + (vl.z - .5) * .4);
vec3 litterC = mix(soil, leafC * (.6 + .5 * lv.z) * (.55 + .45 * lEdge), leafy);
// litter thins into grass with a soft dark damp rim
alb = mix(alb * mix(1., .7, smoothstep(.0, .25, lit)), litterC, smoothstep(.2, .55, lit));
float td = trailDist(p) + (fbm3(p * 1.1) - .5) * .7;
float trail = (1. - smoothstep(.45, 1.05, td)) * inA;
vec3 vs = voronoi(vec2(p.x * 1.15, p.y * 1.5) + 31.);
float flag = step(.42, vs.z) * (1. - smoothstep(.35, .75, td)) * inA;
float joint = 1. - smoothstep(.04, .13, vs.y);
vec3 trailC = mix(vec3(.11, .08, .05), vec3(.2, .155, .1), n2 * .6 + n3 * .4);
trailC = mix(trailC, leafC * .6, smoothstep(.55, 1., td) * .6);
vec3 stoneC = mix(vec3(.13, .125, .11), vec3(.24, .23, .2), vs.z) * (.8 + .35 * n2);
stoneC = mix(stoneC, vec3(.09, .17, .03) * (.8 + .5 * n3), clamp(joint * 1.4 + smoothstep(.55, .8, fbm3(p * 3.1 + 2.)) * .6, 0., 1.));
trailC = mix(trailC, stoneC, flag * (1. - joint * .35));
alb = mix(alb, trailC, trail);
float wetL = max(lit * smoothstep(.4, .7, vnoise(p * 1.4 + 3.)), trail * smoothstep(.5, .75, fbm3(p * .6 + 9.)));
alb *= 1. - wetL * .25;
// rock on slopes
float slope = 1. - smoothstep(.7, .9, vWN.y);
alb = mix(alb, vec3(.2, .19, .17) * (.7 + .5 * n2), slope);
// drifting cloud shadows
float cl = smoothstep(.45, .75, fbm3(p * .035 + uTime * vec2(.012, .006)));
alb *= mix(1., .72, cl);
diffuseColor.rgb = alb;
`,
      roughness: `roughnessFactor = mix(mix(.95, .85, path), .45, wetL) - flag * .12;`,
      normal: /* glsl */ `normal = bumpN(normal, n2 * .03 + path * step(vp.x, .2) * step(.55, vp.z) * .03 - vl.x * woods * .02 + lEdge * lit * .012 + flag * (1. - joint) * .03 + (1. - flag) * trail * n2 * .015, .86);`,
      emissive: /* glsl */ `
float edge = 1. - smoothstep(0., .05, abs(sd + .05));
totalEmissiveRadiance += vec3(1., .85, .45) * edge * .35;`,
      post: 'outgoingLight *= dapple(p, sd);',
    },
  )
  const terrain = new THREE.Mesh(
    yield* heightfieldJob(TX0, TX1, TZ0, TZ1, ctx.high ? 0.6 : 1, forestHeight),
    groundMat,
  )
  terrain.receiveShadow = true
  ctx.root.add(terrain)
  tileMesh(terrain)

  yield
  /* -------------------------------------------------------------- grass */
  const bladeBase = new THREE.PlaneGeometry(0.11, 1, 1, 4).translate(0, 0.5, 0)
  {
    const p = bladeBase.attributes['position'] as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      p.setX(i, p.getX(i) * (1 - y * 0.92))
      p.setZ(i, y * y * 0.12)
    }
  }
  const grassGeo = new THREE.InstancedBufferGeometry()
  grassGeo.index = bladeBase.index
  grassGeo.setAttribute('position', bladeBase.attributes['position'] as THREE.BufferAttribute)
  grassGeo.setAttribute('normal', bladeBase.attributes['normal'] as THREE.BufferAttribute)
  const gCount = ctx.high ? 90000 : 38000
  const offs = new Float32Array(gCount * 4)
  for (let i = 0; i < offs.length; i++) offs[i] = r()
  grassGeo.setAttribute('aOff', new THREE.InstancedBufferAttribute(offs, 4))
  grassGeo.instanceCount = gCount
  const grassBox = new THREE.Vector2(62, 46)
  const grassMat = patch(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.75,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
    ctx,
    {
      uniforms: { ...terrU, uBox: { value: grassBox } },
      vertexHead: /* glsl */ `
attribute vec4 aOff; varying float vGH; varying float vGR;
vec4 terrAt(vec2 wp){ vec2 res = vec2(textureSize(uTerrTex, 0)); vec2 t = (wp - uTerr.xy) / uTerr.zw * (res - 1.);
  vec2 i = floor(t); vec2 f = t - i; ivec2 ii = ivec2(clamp(i, vec2(0.), res - 2.));
  vec4 a = texelFetch(uTerrTex, ii, 0); vec4 b = texelFetch(uTerrTex, ii + ivec2(1, 0), 0);
  vec4 c = texelFetch(uTerrTex, ii + ivec2(0, 1), 0); vec4 d = texelFetch(uTerrTex, ii + ivec2(1, 1), 0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }`,
      vertex: /* glsl */ `
vec2 lo = uPlayer.xz - uBox * .5;
vec2 wp = lo + mod(aOff.xy * uBox - lo, uBox);
wp += (vec2(vhash12(aOff.zw * 91.), vhash12(aOff.wz * 37.)) - .5) * .3;
vec4 td = terrAt(wp);
float hs = td.b * (.55 + .9 * aOff.z);
hs *= step(aOff.w, td.g);
vec2 eg = min(wp - lo, lo + uBox - wp);
hs *= smoothstep(0., 3., min(eg.x, eg.y));
float ang = aOff.z * 43.98;
float ca = cos(ang), sa = sin(ang);
float y = position.y;
vec3 bp = vec3(position.x * ca + position.z * sa, y * hs, -position.x * sa + position.z * ca);
float wind = vnoiseV(wp * .12 + uTime * vec2(.45, .25));
float gust = vnoiseV(wp * .5 - uTime * vec2(1.3, .7));
vec2 wdir = normalize(vec2(1., .45));
vec2 bend = wdir * (.04 + wind * .3 + gust * .1) * y * y * hs;
vec2 dp = wp - uPlayer.xz; float dl = length(dp);
bend += (dl > .01 ? dp / dl : vec2(0.)) * exp(-dl * dl * .8) * .55 * y * hs;
bp.xz += bend; bp.y -= dot(bend, bend) * .5;
transformed = vec3(wp.x, td.r, wp.y) + bp;
vGH = y; vGR = aOff.z;
vNormal = normalize(normalMatrix * normalize(vec3(sa * .35 + bend.x, 1., ca * .35 + bend.y)));`,
      fragHead: 'varying float vGH; varying float vGR;' + TRAIL_GLSL,
      pre: /* glsl */ `
vec3 gb = mix(vec3(.02, .045, .01), vec3(.06, .12, .02), vGR);
vec3 gt = mix(vec3(.14, .25, .05), vec3(.26, .32, .08), vGR * vGR);
float dry = smoothstep(.5, .8, fbm3(vW.xz * .1 + 3.));
gt = mix(gt, vec3(.36, .33, .14), dry * .5);
diffuseColor.rgb = mix(gb, gt, smoothstep(0., 1., vGH));`,
      normal: 'normal = normalize(vNormal);',
      emissive: 'totalEmissiveRadiance += vec3(.5, .45, .15) * vGH * vGH * .025;',
      post: `outgoingLight *= dapple(vW.xz, rectSd(vW.xz, vec2(${HX}., ${HZ}.)));`,
    },
  )
  const grass = new THREE.Mesh(grassGeo, grassMat)
  grass.frustumCulled = false
  grass.receiveShadow = true
  ctx.root.add(grass)

  yield
  /* -------------------------------------------------------------- trees */
  const barkMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 }),
    ctx,
    {
      pre: /* glsl */ `
float bk = vnoise(vec2(atan(vW.x - vIO.x, vW.z - vIO.z) * 6., vW.y * .7)) * .6 + vnoise(vW.xz * 9. + vW.y * 2.) * .4;
vec3 bc = mix(vec3(.08, .06, .045), vec3(.22, .17, .12), bk);
float moss = smoothstep(.2, .7, -(normalize(vWN).z) * .6 + .5 - vW.y * .08 + fbm3(vW.xz * 2. + vW.y) * .4 - .2);
diffuseColor.rgb = mix(bc, vec3(.12, .2, .04), moss * .8);`,
      normal: 'normal = bumpN(normal, bk * .05, 1.);',
    },
  )
  const leafTex = leafTexture()
  const leafMat = patch(
    new THREE.MeshStandardMaterial({
      map: leafTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.7,
      metalness: 0,
    }),
    ctx,
    {
      vertex: /* glsl */ `
float sw = vnoiseV(instO.xz * .1 + uTime * .3) - .5;
float hf = max(transformed.y - 2., 0.) * .12;
transformed.x += sw * hf * hf * 2. + sin(uTime * 2.3 + transformed.y + instO.x) * .04 * hf;
transformed.z += sw * hf * hf * 1.2 + cos(uTime * 2.1 + transformed.x + instO.z) * .04 * hf;`,
      pre: /* glsl */ `
float tv = vhash(vIO.xz);
diffuseColor.rgb *= mix(vec3(.9, 1., .75), vec3(1.15, 1.05, .7), tv) * (.75 + .5 * vnoise(vW.xz * .8 + vW.y));`,
      fragHead: 'float vhash(vec2 p){ return hash12(p * .713); }',
      normal: 'normal = normalize(vNormal);',
      emissive:
        'totalEmissiveRadiance += diffuseColor.rgb * vec3(.35, .32, .12) * smoothstep(3., 8., vW.y - vIO.y);',
    },
  )
  const trunkGeo = (() => {
    const parts: THREE.BufferGeometry[] = [
      jitter(new THREE.CylinderGeometry(0.2, 0.36, 5.4, 9, 6).translate(0, 2.7, 0), 0.06, 3, 2),
    ]
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4
      const b = new THREE.CylinderGeometry(0.06, 0.13, 2.4, 6).translate(0, 1.2, 0)
      b.rotateZ(0.85 + i * 0.1)
      b.rotateY(a)
      b.translate(0, 3.2 + i * 0.35, 0)
      parts.push(b)
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2
      const root = new THREE.ConeGeometry(0.22, 1.4, 6).rotateZ(Math.PI / 2 - 0.35)
      root.translate(-0.55, 0.15, 0)
      root.rotateY(a)
      parts.push(root)
    }
    return merge(parts)
  })()
  const canopyGeo = foliageGeometry(
    r,
    [
      [0, 6.2, 0, 2.4],
      [1.6, 5.2, 0.6, 1.7],
      [-1.5, 5.4, -0.7, 1.7],
      [0.4, 5.0, -1.7, 1.6],
      [-0.5, 4.8, 1.6, 1.6],
      [0.2, 7.4, 0.3, 1.5],
    ],
    ctx.high ? 70 : 40,
  )
  const bushGeo = foliageGeometry(
    r,
    [
      [0, 0.7, 0, 1.0],
      [0.7, 0.5, 0.3, 0.7],
      [-0.6, 0.5, -0.2, 0.75],
    ],
    ctx.high ? 40 : 24,
  )

  const trees = scatter(r, ctx.high ? 95 : 55, -62, 62, -62, 45, (x, z) => {
    const sd = rectSd(x, z)
    if (z > HZ) return z > HZ + 13 && sd > 12
    return sd > 6.8
  }).map(([x, z]) => {
    const s = 0.85 + r() * 0.6
    return {
      x,
      y: forestHeight(x, z) - 0.1,
      z,
      s: new THREE.Vector3(s, s * (0.9 + r() * 0.3), s),
      ry: r() * 6.28,
    }
  })
  instanced(ctx, trunkGeo, barkMat, trees, { cast: true, receive: true })
  instanced(ctx, canopyGeo, leafMat, trees, { cast: true, receive: true })

  const bushes = scatter(r, ctx.high ? 120 : 70, -50, 50, -45, 32, (x, z) => {
    const sd = rectSd(x, z)
    return sd > 2.4 && sd < 16
  }).map(([x, z]) => {
    const s = 0.6 + r() * (z > HZ ? 0.5 : 0.9)
    return { x, y: forestHeight(x, z) - 0.15, z, s: new THREE.Vector3(s * 1.2, s, s * 1.2), ry: r() * 6.28 }
  })
  instanced(ctx, bushGeo, leafMat, bushes, { cast: true, receive: true })

  yield
  /* -------------------------------------------------- rocks & logs */
  const mossyMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 }),
    ctx,
    {
      pre: /* glsl */ `
float rn = fbm3(vW.xz * 1.4 + vW.y * 1.2);
vec3 rc = mix(vec3(.18, .17, .16), vec3(.38, .36, .33), rn);
float moss = smoothstep(.35, .8, vWN.y + fbm3(vW.xz * 2.1) * .5 - .1);
diffuseColor.rgb = mix(rc, mix(vec3(.08, .17, .03), vec3(.2, .3, .06), rn), moss);`,
      normal: 'normal = bumpN(normal, rn * .08, 1.);',
    },
  )
  const rockGeo = jitter(new THREE.IcosahedronGeometry(1, 2), 0.5, 1.2, 9)
  const rocks = scatter(r, ctx.high ? 70 : 40, -50, 50, -45, 30, (x, z) => rectSd(x, z) > 2.2).map(
    ([x, z]) => {
      const s = 0.3 + Math.pow(r(), 2) * (z > HZ ? 0.6 : 1.6)
      return {
        x,
        y: forestHeight(x, z) - s * 0.3,
        z,
        s: new THREE.Vector3(s * 1.2, s * 0.75, s),
        ry: r() * 6.28,
      }
    },
  )
  yield
  // river stones lining the path (border marker)
  for (let i = 0; i < (ctx.high ? 160 : 90); i++) {
    const t = r()
    const side = Math.floor(r() * 4)
    const off = 0.35 + r() * 0.15
    const outer = 1.55 + r() * 0.2
    const d = r() < 0.5 ? off : outer
    let x = 0
    let z = 0
    if (side === 0) [x, z] = [-HX - d + t * (HX * 2 + d * 2), -HZ - d]
    else if (side === 1) [x, z] = [-HX - d + t * (HX * 2 + d * 2), HZ + d]
    else if (side === 2) [x, z] = [-HX - d, -HZ - d + t * (HZ * 2 + d * 2)]
    else [x, z] = [HX + d, -HZ - d + t * (HZ * 2 + d * 2)]
    const s = 0.1 + r() * 0.12
    rocks.push({ x, y: -s * 0.35, z, s: new THREE.Vector3(s * 1.3, s * 0.7, s), ry: r() * 6.28 })
  }
  instanced(ctx, rockGeo, mossyMat, rocks, { cast: true, receive: true })

  const logs = scatter(r, 9, -40, 40, -34, 18, (x, z) => {
    const sd = rectSd(x, z)
    return sd > 3 && sd < 10
  }).map(([x, z]) => {
    const s = 0.8 + r() * 0.5
    return { x, y: forestHeight(x, z) + 0.28 * s, z, s, ry: r() * 6.28 }
  })
  instanced(
    ctx,
    jitter(new THREE.CylinderGeometry(0.3, 0.36, 5, 10, 4).rotateZ(Math.PI / 2), 0.05, 2, 5),
    barkMat,
    logs,
    { cast: true, receive: true },
  )

  yield
  // wooden posts + rope along the border, lanterns at corners
  const postItems: Array<{ x: number; y: number; z: number; s: number; ry: number }> = []
  const ropes: THREE.BufferGeometry[] = []
  const ring: Array<[number, number]> = []
  const PD = 1.7
  for (let x = -HX - PD; x <= HX + PD + 0.01; x += (HX + PD) / 6) ring.push([x, -HZ - PD])
  for (let z = -HZ - PD + (HZ + PD) / 4; z <= HZ + PD + 0.01; z += (HZ + PD) / 4) ring.push([HX + PD, z])
  for (let x = HX + PD - (HX + PD) / 6; x >= -HX - PD - 0.01; x -= (HX + PD) / 6) ring.push([x, HZ + PD])
  for (let z = HZ + PD - (HZ + PD) / 4; z > -HZ - PD + 0.01; z -= (HZ + PD) / 4) ring.push([-HX - PD, z])
  ring.forEach(([x, z], i) => {
    postItems.push({ x, y: 0, z, s: 1, ry: r() * 6 })
    const nx2 = ring[(i + 1) % ring.length]
    if (!nx2) return
    const [x2, z2] = nx2
    const len = Math.hypot(x2 - x, z2 - z)
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x, 0.72, z),
      new THREE.Vector3((x + x2) / 2, 0.45, (z + z2) / 2),
      new THREE.Vector3(x2, 0.72, z2),
    )
    ropes.push(new THREE.TubeGeometry(curve, Math.max(6, Math.round(len)), 0.025, 4, false))
  })
  instanced(
    ctx,
    jitter(new THREE.CylinderGeometry(0.08, 0.1, 0.85, 7, 2).translate(0, 0.42, 0), 0.03, 6, 1),
    barkMat,
    postItems,
    { cast: true, receive: true },
  )
  const rope = new THREE.Mesh(
    merge(ropes),
    new THREE.MeshStandardMaterial({ color: 0x8a7350, roughness: 0.9 }),
  )
  rope.castShadow = true
  ctx.root.add(rope)
  const lanternSpots = ring.filter((_, i) => i % 2 === 0)
  const lanternMat = patch(
    new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, roughness: 0.4 }),
    ctx,
    {
      emissive:
        'totalEmissiveRadiance = vec3(1., .62, .25) * (3.5 + .8 * sin(uTime * 7. + vIO.x * 3.) * sin(uTime * 3.1 + vIO.z));',
    },
  )
  instanced(
    ctx,
    new THREE.SphereGeometry(0.09, 10, 8).translate(0, 0.95, 0),
    lanternMat,
    lanternSpots.map(([x, z]) => ({ x, y: 0, z, s: 1 })),
    { cast: false, receive: false },
  )

  forestFloor(ctx, TRAIL_GLSL)

  yield
  /* ------------------------------------------------------------- atmos */
  lightShafts(
    ctx,
    Array.from({ length: ctx.high ? 9 : 5 }, (_, i) => {
      const side = i % 3
      const x = side === 0 ? -30 - r() * 6 : side === 1 ? 30 + r() * 6 : -20 + r() * 40
      const z = side === 2 ? -24 - r() * 6 : -16 + r() * 28
      return { x, z, w: 2.5 + r() * 3, h: 18, tilt: -0.5, ry: 0.9 + (r() - 0.5) * 0.4 }
    }),
    new THREE.Color(1, 0.85, 0.55),
    0.09,
  )
  particles(ctx, {
    count: ctx.high ? 260 : 120,
    box: new THREE.Vector3(60, 4, 44),
    y0: 0.2,
    vel: new THREE.Vector3(0.15, 0.05, 0.1),
    size: new THREE.Vector2(0.09, 0.09),
    color: new THREE.Color(2.2, 2.6, 0.6),
    opacity: 1,
    mode: 'soft',
    jitter: 1.2,
    twinkle: 0.95,
  })
  particles(ctx, {
    count: ctx.high ? 700 : 300,
    box: new THREE.Vector3(60, 8, 44),
    y0: 0,
    vel: new THREE.Vector3(0.3, 0.06, 0.12),
    size: new THREE.Vector2(0.035, 0.035),
    color: new THREE.Color(1.3, 1.15, 0.8),
    opacity: 0.7,
    mode: 'soft',
    jitter: 0.6,
    twinkle: 0.5,
  })
  particles(ctx, {
    count: ctx.high ? 220 : 90,
    box: new THREE.Vector3(60, 10, 44),
    y0: 0,
    vel: new THREE.Vector3(0.9, -0.7, 0.35),
    size: new THREE.Vector2(0.12, 0.09),
    color: new THREE.Color(0.55, 0.35, 0.06),
    color2: new THREE.Color(0.28, 0.4, 0.06),
    opacity: 1,
    mode: 'leaf',
    jitter: 0.8,
  })
}
