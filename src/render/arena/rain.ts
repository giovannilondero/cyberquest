import * as THREE from 'three'
import type { Job } from '../slice.ts'
import { tileMesh } from './tiles.ts'
import { type Ctx, HX, HZ, addRim, addSun, instanced, merge, particles, patch } from './common.ts'
import { AUX_FRAG_HEAD, AUX_VERT, AUX_VERT_HEAD, Bake, clump } from './ground.ts'

/** Night industrial megacity rooftop: wet concrete, hazard markings, amber beacons, rain. */

const RX0 = -31
const RX1 = 31
const RZ0 = -25
const RZ1 = 21
const AMBER = new THREE.Color(1.0, 0.55, 0.12)

// Shared GLSL: chase pulse for perimeter beacons and corner beacon rotation.
const BEACON_GLSL = /* glsl */ `
float chase(vec2 b, float t){ float a = atan(b.y, b.x); return .25 + .75 * pow(.5 + .5 * sin(a * 4. - t * 3.2), 6.); }
float cornerBeam(float i, float t){ return t * 2.6 + i * 1.7; }
`

/** Deck hardware baked into one mesh: drain grates, hatches, conduit runs, tie-downs, signal studs, scrap. */
function deckHardware(ctx: Ctx): void {
  const r = ctx.rng
  const b = new Bake()
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const disc = new THREE.CylinderGeometry(1, 1, 1, 14, 1).translate(0, 0.5, 0)
  const hexBolt = new THREE.CylinderGeometry(1, 1, 1, 6, 1).translate(0, 0.5, 0)
  const ring = new THREE.TorusGeometry(1, 0.22, 5, 14).rotateX(Math.PI / 2)
  const DARK = new THREE.Color(0.05, 0.055, 0.06)
  const STEEL = new THREE.Color(0.32, 0.34, 0.36)
  const PAINT = new THREE.Color(0.42, 0.3, 0.05)
  const RUBBER = new THREE.Color(0.025, 0.025, 0.028)
  const K = { metal: 0, painted: 1, rubber: 2, lamp: 3, grate: 4 } as const
  const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z)
  const bolts = (x: number, z: number, hx: number, hz: number, ry: number): void => {
    const c = Math.cos(ry)
    const s = Math.sin(ry)
    for (const [dx, dz] of [
      [-hx, -hz],
      [hx, -hz],
      [-hx, hz],
      [hx, hz],
      [0, -hz],
      [0, hz],
    ] as const)
      b.add(hexBolt, x + dx * c + dz * s, 0, z - dx * s + dz * c, {
        ry: r() * 1,
        s: v3(0.028, 0.03, 0.028),
        c: STEEL,
        kind: K.metal,
        seed: r(),
      })
  }
  // drain grates sitting on panel seams (low frame + slats)
  const grates: Array<[number, number, number]> = [
    [-12, 4, 0],
    [12, -4, 0],
    [-4, -12, Math.PI / 2],
    [8, 12, Math.PI / 2],
    [-16, -8, 0],
    [16, 8, Math.PI / 2],
  ]
  for (const [x, z, ry] of grates) {
    const w = 1.3
    const d = 0.55
    b.add(box, x, 0, z, { ry, s: v3(w + 0.12, 0.012, d + 0.12), c: DARK, kind: K.metal, seed: r() })
    b.add(box, x, 0.012, z, { ry, s: v3(w, 0.022, d), c: DARK, kind: K.grate, seed: r() })
    bolts(x, z, w / 2 + 0.02, d / 2 + 0.02, ry)
  }
  // access hatches with hinges + handles
  for (const [x, z, ry] of [
    [-8, -4, 0],
    [4, 8, Math.PI / 2],
    [18.5, -2, 0],
  ] as const) {
    b.add(box, x, 0, z, { ry, s: v3(1.15, 0.03, 1.15), c: PAINT, kind: K.painted, seed: r() })
    b.add(box, x, 0.03, z, { ry, s: v3(0.95, 0.01, 0.95), c: PAINT, kind: K.painted, seed: r() })
    const c = Math.cos(ry)
    const s = Math.sin(ry)
    for (const o of [-0.3, 0.3])
      b.add(disc, x + o * c - 0.6 * s, 0.035, z - o * s - 0.6 * c, {
        rz: Math.PI / 2,
        ry,
        s: v3(0.035, 0.18, 0.035),
        c: STEEL,
        kind: K.metal,
        seed: r(),
      })
    b.add(box, x + 0.35 * s, 0.04, z + 0.35 * c, {
      ry,
      s: v3(0.3, 0.02, 0.05),
      c: STEEL,
      kind: K.metal,
      seed: r(),
    })
    bolts(x, z, 0.52, 0.52, ry)
  }
  // rubber conduit runs along two seams, with clamp blocks
  for (const [x0, x1, z] of [
    [-20, -9, 8],
    [10, 20, -8],
  ] as const) {
    b.add(box, (x0 + x1) / 2, 0, z, { s: v3(x1 - x0, 0.03, 0.14), c: RUBBER, kind: K.rubber, seed: r() })
    b.add(disc, (x0 + x1) / 2, 0.035, z + 0.04, {
      rz: Math.PI / 2,
      s: v3(0.025, x1 - x0, 0.025),
      c: RUBBER,
      kind: K.rubber,
      seed: r(),
    })
    b.add(disc, (x0 + x1) / 2, 0.035, z - 0.04, {
      rz: Math.PI / 2,
      s: v3(0.022, x1 - x0, 0.022),
      c: new THREE.Color(0.25, 0.08, 0.02),
      kind: K.rubber,
      seed: r(),
    })
    for (let x = x0 + 0.5; x < x1; x += 1.2)
      b.add(box, x, 0, z, { s: v3(0.12, 0.05, 0.22), c: PAINT, kind: K.painted, seed: r() })
  }
  // tie-down rings at panel intersections around the pad
  for (let x = -12; x <= 12; x += 4)
    for (let z = -8; z <= 8; z += 4) {
      if (Math.hypot(x, z) < 7 || r() < 0.35) continue
      b.add(disc, x, 0, z, { s: v3(0.11, 0.01, 0.11), c: DARK, kind: K.metal, seed: r() })
      b.add(ring, x, 0.018, z, { ry: r() * 3, s: v3(0.075, 0.07, 0.075), c: STEEL, kind: K.metal, seed: r() })
    }
  // flush signal studs: runway lane lines + pad ring
  for (let x = -18; x <= 18; x += 2)
    for (const z of [-9.5, 9.5]) {
      b.add(disc, x + 1, 0, z, { s: v3(0.1, 0.012, 0.1), c: DARK, kind: K.metal, seed: r() })
      b.add(disc, x + 1, 0.012, z, {
        s: v3(0.06, 0.008, 0.06),
        c: new THREE.Color(0.2, 0.9, 1),
        kind: K.lamp,
        seed: (x + 18) / 36,
      })
    }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26
    const x = Math.cos(a) * 6.35
    const z = Math.sin(a) * 6.35
    b.add(disc, x, 0, z, { s: v3(0.11, 0.014, 0.11), c: DARK, kind: K.metal, seed: r() })
    b.add(disc, x, 0.014, z, {
      s: v3(0.065, 0.008, 0.065),
      c: new THREE.Color(1, 0.55, 0.12),
      kind: K.lamp,
      seed: 2 + i / 12,
    })
  }
  // scrap: loose bolts, washers, bent strips swept against the edges
  for (const [cx, cz] of [
    [-20.5, 14.5],
    [21, -14.8],
    [-21, -6],
    [20.6, 5],
    [-3, 14.8],
  ] as const)
    for (const [x, z] of clump(r, cx, cz, 6 + Math.floor(r() * 6), 0.7)) {
      if (Math.abs(x) > HX - 0.2 || Math.abs(z) > HZ - 0.2) continue
      const k = r()
      if (k < 0.4)
        b.add(box, x, 0, z, {
          ry: r() * 6.28,
          rz: (r() - 0.5) * 0.2,
          s: v3(0.18 + r() * 0.25, 0.008, 0.03 + r() * 0.04),
          c: r() < 0.5 ? STEEL : PAINT,
          kind: k < 0.2 ? K.metal : K.painted,
          seed: r(),
        })
      else if (k < 0.75)
        b.add(hexBolt, x, 0, z, {
          ry: r() * 6.28,
          s: v3(0.025, 0.02, 0.025),
          c: STEEL,
          kind: K.metal,
          seed: r(),
        })
      else b.add(ring, x, 0.005, z, { s: v3(0.03, 0.03, 0.03), c: STEEL, kind: K.metal, seed: r() })
    }
  const mat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.6, envMapIntensity: 0.6 }),
    ctx,
    {
      vertexHead: AUX_VERT_HEAD,
      vertex: AUX_VERT,
      fragHead: AUX_FRAG_HEAD,
      pre: /* glsl */ `
float kind = floor(vAux.z + .5);
float rn = fbm3(vW.xz * 9. + vAux.w * 13.);
vec3 c = vCol * (.75 + .45 * rn);
float up = smoothstep(.5, .9, vWN.y);
// painted parts: chipped to bare steel on edges, rain grime
float chip = kind == 1. ? smoothstep(.72, .82, vnoise(vW.xz * 6. + vW.y * 30.) * .8 + vnoise(vW.xz * 23.) * .2 + (1. - up) * .25) : 0.;
c = mix(c, vec3(.25, .26, .27), chip);
// grate slats
float slat = kind == 4. ? step(.45, fract((vW.x + vW.z) * 9.)) : 1.;
c *= mix(.15, 1., slat);
float met = kind == 0. || kind == 4. ? .85 : kind == 1. ? chip * .8 : 0.;
diffuseColor.rgb = c;`,
      roughness:
        'roughnessFactor = kind == 2. ? .5 : kind == 3. ? .1 : mix(.18, .5, rn) * (up > .5 ? .6 : 1.);',
      metalness: 'metalnessFactor = met;',
      normal: 'normal = bumpN(normal, rn * .01 + (1. - slat) * -.01, 1.);',
      emissive: /* glsl */ `
if (kind == 3.) {
  float lane = step(vAux.w, 1.5);
  float ph = lane > .5 ? fract(uTime * .55 - vAux.w) : fract(uTime * .35 + vAux.w);
  float pulse = lane > .5 ? pow(1. - ph, 10.) * 5. + .35 : .5 + 2.5 * pow(.5 + .5 * sin(uTime * 3. + vAux.w * 25.), 8.);
  totalEmissiveRadiance += vCol * pulse * up;
}`,
    },
  )
  const mesh = new THREE.Mesh(b.build(), mat)
  mesh.receiveShadow = true
  mesh.castShadow = true
  mesh.frustumCulled = false
  ctx.root.add(mesh)
  tileMesh(mesh)
}

export function* buildRain(ctx: Ctx): Job<void> {
  ctx.uFogColor.value.setRGB(0.035, 0.045, 0.07)
  ctx.uFogDensity.value = 0.0105
  const uFlash = { value: 0 }

  yield
  /* ------------------------------------------------------------ lights */
  const hemi = new THREE.HemisphereLight(0x34446a, 0x120d14, 0.55)
  ctx.root.add(hemi)
  const moon = addSun(ctx, 0xa8bcff, 1.15, new THREE.Vector3(-0.6, 1, 0.45))
  addRim(ctx, 0xff8a3a, 1.5)
  const corners: Array<[number, number, number]> = [
    [-HX - 0.9, -HZ - 0.9, 2.6],
    [HX + 0.9, -HZ - 0.9, 2.6],
    [-HX - 0.9, HZ + 0.9, 1.6],
    [HX + 0.9, HZ + 0.9, 1.6],
  ]
  const beaconLights = corners.map(([x, z, h]) => {
    const l = new THREE.PointLight(AMBER, 26, 16, 1.8)
    l.position.set(x, h, z)
    ctx.root.add(l)
    return l
  })
  if (ctx.high) {
    // magenta / cyan neon spill from the city
    const n1 = new THREE.PointLight(0xff2a9a, 40, 30, 1.6)
    n1.position.set(-26, 6, -24)
    const n2 = new THREE.PointLight(0x22c8ff, 40, 30, 1.6)
    n2.position.set(27, 6, -22)
    ctx.root.add(n1, n2)
  }
  const hemiBase = hemi.intensity
  const moonBase = moon.intensity
  ctx.updaters.push((t) => {
    // lightning: one strike roughly every 11s, double flicker
    const win = Math.floor(t / 11)
    const r = Math.abs(Math.sin(win * 91.7) * 43758.5453) % 1
    const dt = t - (win * 11 + r * 7)
    let f = 0
    if (dt > 0 && dt < 0.9) f = Math.exp(-dt * 14) + (dt > 0.16 ? 0.7 * Math.exp(-(dt - 0.16) * 9) : 0)
    uFlash.value = f
    hemi.intensity = hemiBase + f * 3.2
    moon.intensity = moonBase + f * 2.5
    beaconLights.forEach((l, i) => {
      const a = t * 2.6 + i * 1.7
      l.intensity = 14 + 16 * Math.pow(0.5 + 0.5 * Math.cos(a), 2)
    })
  })

  yield
  /* ------------------------------------------------------------- floor */
  const floorMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: 0.2 }),
    ctx,
    {
      uniforms: { uFlash },
      fragHead: /* glsl */ `${BEACON_GLSL}
float ripple(vec2 p, float t){ vec2 c = floor(p); vec2 f = fract(p) - .5; vec2 o = hash22(c) - .5;
  float ph = fract(t * 1.1 + hash12(c + 3.1)); float d = length(f - o * .45); float r = ph * .5;
  return sin((d - r) * 48.) * smoothstep(.09, 0., abs(d - r)) * (1. - ph) * (1. - ph); }
vec3 skyRefl(vec3 R){ float el = clamp(R.y, 0., 1.);
  vec2 q = R.xz / (R.y + .25) * 2.2 + vec2(uTime * .04, uTime * .01);
  float cl = fbm3(q);
  vec3 base = mix(vec3(.012, .016, .03), vec3(.16, .07, .2), smoothstep(.35, .8, cl)) * (1.1 - el * .6);
  float az = atan(R.z, R.x);
  vec3 neon = mix(vec3(1., .2, .6), vec3(.1, .7, 1.), .5 + .5 * sin(az * 3. + 1.));
  base += neon * pow(1. - el, 3.) * .35;
  return base + vec3(.5, .55, .9) * uFlash * 1.5; }
vec3 beaconRefl(vec3 P, vec3 R, vec3 B, float k){ vec3 d = normalize(B - P); float c = max(dot(R, d), 0.);
  return vec3(1., .55, .12) * k * (pow(c, 900.) * 10. + pow(c, 60.) * .35); }
`,
      pre: /* glsl */ `
vec2 p = vW.xz;
float sd = rectSd(p, vec2(${HX}., ${HZ}.));
float n1 = fbm(p * .3);
float n2 = vnoise(p * 3.7);
float n3 = fbm3(p * 1.1 + 7.);
// concrete / tar membrane
vec3 conc = mix(vec3(.085, .09, .095), vec3(.16, .16, .165), n1) * (.82 + .3 * n2);
vec3 tar = mix(vec3(.045, .045, .05), vec3(.08, .075, .08), n3);
float outside = smoothstep(.6, 1.2, sd);
// slab seams (4m panels inside, membrane strips outside)
vec2 gp = fract(p / 4.); float dseam = min(min(gp.x, 1. - gp.x), min(gp.y, 1. - gp.y)) * 4.;
float seam = (1. - smoothstep(.025, .07, dseam)) * (1. - outside);
float strip = (1. - smoothstep(.02, .06, abs(fract(p.x / 1.8) - .5) * 1.8 - .86)) * outside;
// per-panel cast variation, a few replaced (darker, newer) slabs
vec2 pc = floor(p / 4.); float ph = hash12(pc + 17.);
conc *= mix(1., .78 + .38 * ph, 1. - outside);
conc = mix(conc, vec3(.06, .065, .072) * (.9 + .2 * n2), step(.88, ph) * (1. - outside));
// trowel swirls + hairline cracks
conc *= 1. - .06 * sin(length(gp - .5) * 40. + ph * 30.) * (1. - outside);
vec3 vk = voronoi(p * .9 + 13.);
float hair = (1. - smoothstep(0., .02, vk.y)) * smoothstep(.55, .7, fbm3(p * .5 + 3.)) * (1. - outside);
// panel corner bolts (4 per panel corner) with rust bleed
vec2 cq = abs(fract(p / 4. + .5) - .5) * 4.;
float bolt = (1. - smoothstep(.045, .065, length(cq - vec2(.32)))) * (1. - outside);
float rust = (1. - smoothstep(.06, .4, length(cq - vec2(.32)))) * smoothstep(.45, .7, vnoise(p * 3.)) * (1. - outside);
// tyre skids: long dark arcs crossing the deck
vec2 sq = vec2(p.x * .94 + p.y * .34, p.y * .94 - p.x * .34);
float skid = smoothstep(.62, .75, vnoise(vec2(sq.x * .18, sq.y * 6.))) * smoothstep(.55, .7, fbm3(sq * .09 + 5.)) * (1. - outside);
vec3 alb = mix(conc, tar, outside) * (1. - seam * .55) * (1. - strip * .3);
alb *= 1. - hair * .45;
alb = mix(alb, vec3(.16, .07, .03), rust * .5);
alb *= 1. - skid * .35;
alb = mix(alb, vec3(.12, .125, .13), bolt);
// oil / grime stains
alb *= mix(1., .6, smoothstep(.55, .75, fbm3(p * .45 + 21.)));
// paint wear mask
float wear = smoothstep(.32, .52, fbm(p * 1.7 + 3.) + n2 * .15);
float paint = 0.; vec3 pcol = vec3(0.);
// hazard border band
float band = step(-1.05, sd) * step(sd, -.15);
float stripes = step(.5, fract((p.x + p.y) * .55));
vec3 hz = mix(vec3(.02), vec3(.95, .62, .05), stripes);
pcol = mix(pcol, hz, band); paint = max(paint, band);
// inner white lines
float wl = (1. - smoothstep(.04, .07, abs(sd + 1.45))) ;
pcol = mix(pcol, vec3(.85), wl); paint = max(paint, wl);
// lane ticks every 2m along the inner line
float tick = (1. - smoothstep(.03, .05, abs(fract((abs(p.x) > ${HX - 1.5} ? p.y : p.x) * .5) - .5) - .45)) * step(-2.3, sd) * step(sd, -1.45);
pcol = mix(pcol, vec3(.8), tick); paint = max(paint, tick * .9);
// helipad
float rr = length(p);
float ring = (1. - smoothstep(.12, .16, abs(rr - 5.8))) + (1. - smoothstep(.04, .07, abs(rr - 4.9)));
vec2 hp = abs(p);
float H = step(rectSd(vec2(hp.x - 1.25, hp.y), vec2(.32, 1.9)), 0.) + step(rectSd(p, vec2(1.2, .26)), 0.);
float pad = clamp(ring + H, 0., 1.);
pcol = mix(pcol, mix(vec3(.85), vec3(.95, .62, .05), step(5.3, rr)), pad); paint = max(paint, pad);
// dashed lane crosses
float dash = step(.5, fract(p.x * .35)) * (1. - smoothstep(.05, .08, abs(abs(p.y) - 9.5))) * step(abs(p.x), 18.);
pcol = mix(pcol, vec3(.75), dash); paint = max(paint, dash * .8);
// stencilled approach chevrons on both short sides, pointing at the pad
float cx = abs(p.x) - 17.5; float cz = p.y;
float chev = (1. - smoothstep(.03, .06, abs(fract((cx * .5 - abs(cz) * .45) * 1.) - .5) - .32)) * step(abs(cz), 2.2) * step(abs(cx), 1.6);
pcol = mix(pcol, vec3(.85, .8, .7), chev); paint = max(paint, chev * .85);
// keep-out boxes (yellow hatched) in two corners
vec2 kb = vec2(abs(p.x) - 18.2, p.y + 11.3 * sign(p.x));
float kbox = step(rectSd(kb, vec2(1.6, 1.4)), 0.) * (1. - step(rectSd(kb, vec2(1.42, 1.22)), 0.)) + step(rectSd(kb, vec2(1.42, 1.22)), 0.) * step(.72, fract((kb.x - kb.y) * 1.4));
pcol = mix(pcol, vec3(.95, .62, .05), kbox); paint = max(paint, clamp(kbox, 0., 1.));
paint *= wear * (1. - outside) * .81;
alb = mix(alb, pcol * (.85 + .15 * n2), paint);
// wetness / puddles
float puddle = smoothstep(.56, .64, fbm(p * .16 + 3.) + .22 * vnoise(p * .8) + seam * .12 + strip * .1);
puddle = max(puddle, (1. - smoothstep(0., 1.2, min(min(p.x - ${RX0}., ${RX1}. - p.x), min(p.y - ${RZ0}., ${RZ1}. - p.y)))) * .9);
alb *= mix(.6, .18, puddle);
diffuseColor.rgb = alb;
`,
      roughness: /* glsl */ `roughnessFactor = mix(mix(.38, .3, paint) + n2 * .1 - bolt * .2 + skid * .1, .13, puddle);`,
      metalness: 'metalnessFactor = bolt * .8;',
      normal: /* glsl */ `
float hgt = n2 * .006 - seam * .02 + paint * .002 - hair * .006 + bolt * .015;
float rp = ripple(p * 1.7, uTime) + ripple(p * 1.7 + vec2(.5, .37), uTime * 1.13 + .5) + .5 * ripple(p * 2.6 + 9., uTime * 1.3);
hgt = mix(hgt, rp * .0032, puddle);
normal = bumpN(normal, hgt, 1.);
`,
      emissive: /* glsl */ `
vec3 nW = toWorldN(normal);
vec3 V = normalize(vW - cameraPosition);
vec3 R = reflect(V, nW);
float fres = .1 + .9 * pow(1. - max(dot(-V, nW), 0.), 4.);
vec3 refl = skyRefl(R);
// nearest perimeter bollards (4 candidates)
vec2 sx = vec2(clamp(floor(p.x / 4. + .5) * 4., -20., 20.), 0.);
vec2 sz = vec2(0., clamp(floor(p.y / 4. + .5) * 4., -12., 12.));
vec3 bt = vec3(sx.x, .78, -${HZ + 0.7}); vec3 bb = vec3(sx.x, .78, ${HZ + 0.7});
vec3 bl = vec3(-${HX + 0.7}, .78, sz.y); vec3 br = vec3(${HX + 0.7}, .78, sz.y);
refl += beaconRefl(vW, R, bt, chase(bt.xz, uTime)) + beaconRefl(vW, R, bb, chase(bb.xz, uTime));
refl += beaconRefl(vW, R, bl, chase(bl.xz, uTime)) + beaconRefl(vW, R, br, chase(br.xz, uTime));
totalEmissiveRadiance += refl * fres * mix(.23, 1.12, puddle);
// rotating corner beacon sweeps on the floor
for (int i = 0; i < 4; i++) {
  vec2 c = vec2(i == 0 || i == 2 ? -${HX + 0.9} : ${HX + 0.9}, i < 2 ? -${HZ + 0.9} : ${HZ + 0.9});
  vec2 d = p - c; float dist = length(d);
  float a = cornerBeam(float(i), uTime);
  float cone = pow(max(dot(d / max(dist, .001), vec2(cos(a), sin(a))), 0.), 10.);
  totalEmissiveRadiance += vec3(1., .5, .1) * cone * exp(-dist * .22) * smoothstep(.4, 2., dist) * .55 * (alb.r * 2. + .25 + puddle * .6);
}
// glowing boundary line
float edge = (1. - smoothstep(.0, .06, abs(sd + .06)));
totalEmissiveRadiance += vec3(1., .5, .1) * edge * (1.4 + .6 * sin(uTime * 2. + p.x * .3 + p.y * .3));
`,
    },
  )
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(RX1 - RX0, RZ1 - RZ0).rotateX(-Math.PI / 2).translate(0, 0, (RZ0 + RZ1) / 2),
    floorMat,
  )
  floor.receiveShadow = true
  ctx.root.add(floor)
  deckHardware(ctx)

  /* ------------------------------------------------- shared materials */
  const wetGLSL = /* glsl */ `
float streak = vnoise(vec2(vW.x * 6. + vW.z * 6., vW.y * .35)) * vnoise(vec2(vW.x * 1.3 + vW.z * 1.3, vW.y * .1 - uTime * .05));
float grime = fbm3(vW.xz * .7 + vW.y * .9);
diffuseColor.rgb *= mix(.55, 1.05, grime) * (1. - streak * .4 * (1. - abs(vWN.y)));
`
  const concreteMat = patch(
    new THREE.MeshStandardMaterial({ color: 0x5a5c62, roughness: 0.5, metalness: 0 }),
    ctx,
    {
      pre: wetGLSL,
      roughness: `roughnessFactor = mix(.18, .55, grime) * (vWN.y > .5 ? .5 : 1.);`,
    },
  )
  const metalMat = patch(
    new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.3, metalness: 0.75 }),
    ctx,
    {
      pre: wetGLSL,
      roughness: `roughnessFactor = mix(.12, .45, grime);`,
    },
  )
  const darkMaterial = () =>
    patch(new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.35, metalness: 0.6 }), ctx, {
      pre: wetGLSL,
    })
  const darkMat = darkMaterial()
  // the instanced posts and masts get their own copy: a material drawn both plain and
  // instanced switches program every frame
  const darkInstMat = darkMaterial()
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1424,
    roughness: 0.08,
    metalness: 0.9,
    envMapIntensity: 1.2,
  })

  /* ---------------------------------------------- parapet + props */
  const conc: THREE.BufferGeometry[] = []
  const metal: THREE.BufferGeometry[] = []
  const dark: THREE.BufferGeometry[] = []
  const glass: THREE.BufferGeometry[] = []
  const box = (
    arr: THREE.BufferGeometry[],
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    ry = 0,
  ): void => {
    arr.push(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y + h / 2, z))
  }
  const cyl = (
    arr: THREE.BufferGeometry[],
    r: number,
    h: number,
    x: number,
    y: number,
    z: number,
    seg = 14,
    r2 = r,
  ): void => {
    arr.push(new THREE.CylinderGeometry(r2, r, h, seg).translate(x, y + h / 2, z))
  }
  const pipe = (
    arr: THREE.BufferGeometry[],
    r: number,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
  ): void => {
    const len = Math.hypot(x1 - x0, z1 - z0)
    const g = new THREE.CylinderGeometry(r, r, len, 10).rotateZ(Math.PI / 2)
    g.rotateY(-Math.atan2(z1 - z0, x1 - x0))
    g.translate((x0 + x1) / 2, y, (z0 + z1) / 2)
    arr.push(g)
  }
  // parapet walls with coping
  const pw = 0.6
  const ph = 1.0
  box(conc, RX1 - RX0 + pw, ph, pw, 0, 0, RZ0)
  box(conc, RX1 - RX0 + pw, ph * 0.8, pw, 0, 0, RZ1)
  box(conc, pw, ph, RZ1 - RZ0, RX0, 0, (RZ0 + RZ1) / 2)
  box(conc, pw, ph, RZ1 - RZ0, RX1, 0, (RZ0 + RZ1) / 2)
  box(metal, RX1 - RX0 + 0.8, 0.08, 0.8, 0, ph, RZ0)
  box(metal, 0.8, 0.08, RZ1 - RZ0, RX0, ph, (RZ0 + RZ1) / 2)
  box(metal, 0.8, 0.08, RZ1 - RZ0, RX1, ph, (RZ0 + RZ1) / 2)
  box(metal, RX1 - RX0 + 0.8, 0.08, 0.8, 0, ph * 0.8, RZ1)
  // HVAC units along the sides
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = sx * 27
      const z = -10 + i * 8
      box(metal, 3.2, 1.5, 2.4, x, 0, z)
      box(dark, 3.4, 0.12, 2.6, x, 1.5, z)
      cyl(dark, 0.85, 0.18, x - 0.75, 1.55, z, 20)
      cyl(dark, 0.85, 0.18, x + 0.75, 1.55, z, 20)
      box(dark, 0.3, 0.6, 2.0, x + sx * 1.75, 0.3, z)
    }
    // duct + pipes
    pipe(metal, 0.22, sx * 24.2, -22, sx * 24.2, 18.5, 0.35)
    pipe(metal, 0.12, sx * 24.8, -22, sx * 24.8, 18.5, 0.25)
    pipe(dark, 0.18, sx * 29.5, -23, sx * 29.5, 19, 0.6)
    for (let z = -20; z <= 18; z += 3.5) {
      box(dark, 0.9, 0.25, 0.18, sx * 24.5, 0, z)
    }
  }
  // north service zone: solar array, water tower, antenna
  for (let i = 0; i < 6; i++) {
    const x = -14 + i * 5.2
    const g = new THREE.BoxGeometry(4.4, 0.08, 2.2).rotateX(-0.45).translate(x, 1.0, -20.8)
    glass.push(g)
    box(dark, 4.2, 0.1, 0.1, x, 0.55, -20.0)
    box(dark, 0.12, 1.3, 0.12, x - 2, 0, -21.6)
    box(dark, 0.12, 1.3, 0.12, x + 2, 0, -21.6)
    box(dark, 0.12, 0.6, 0.12, x - 2, 0, -20.0)
    box(dark, 0.12, 0.6, 0.12, x + 2, 0, -20.0)
  }
  // water tower (north-west)
  for (const [dx, dz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const)
    cyl(dark, 0.12, 4, -26.5 + dx * 1.3, 0, -21 + dz * 1.3, 8)
  cyl(metal, 2.1, 3.4, -26.5, 4, -21, 24)
  cyl(dark, 0.2, 1.2, -26.5, 7.4, -21, 24, 2.3)
  // antenna mast (north-east)
  cyl(dark, 0.18, 14, 27, 0, -22, 8, 0.06)
  for (let y = 2; y < 13; y += 2.5) box(dark, 1.4, 0.06, 0.06, 27, y, -22)
  box(metal, 2.5, 2.2, 2.5, 27, 0, -22)
  // vents and stacks
  for (const [x, z] of [
    [-12, -19],
    [-4, -19.5],
    [6, -19],
    [14, -19.6],
    [-18, 18.8],
    [-6, 19.2],
    [8, 18.9],
    [18, 19.1],
  ] as const) {
    const north = z < 0
    cyl(metal, 0.35, north ? 1.6 : 0.6, x, 0, z, 12)
    cyl(dark, 0.5, 0.12, x, north ? 1.6 : 0.6, z, 12)
  }
  // low pipe run along south edge
  pipe(metal, 0.16, -29, 19.8, 29, 19.8, 0.22)
  pipe(dark, 0.1, -29, 20.25, 29, 20.25, 0.16)
  // access stairwell (north-west)
  box(conc, 5, 3.2, 3.6, -19, 0, -22.4)
  box(metal, 1.6, 2.4, 0.1, -19, 0, -20.55)

  const addMerged = (arr: THREE.BufferGeometry[], mat: THREE.Material): void => {
    const m = new THREE.Mesh(merge(arr), mat)
    m.castShadow = true
    m.receiveShadow = true
    ctx.root.add(m)
  }
  addMerged(conc, concreteMat)
  addMerged(metal, metalMat)
  addMerged(dark, darkMat)
  addMerged(glass, glassMat)

  /* --------------------------------------------- perimeter beacons */
  const posts: Array<{ x: number; y: number; z: number; s: number }> = []
  for (let x = -20; x <= 20; x += 4) {
    posts.push({ x, y: 0, z: -HZ - 0.7, s: 1 }, { x, y: 0, z: HZ + 0.7, s: 1 })
  }
  for (let z = -12; z <= 12; z += 4) {
    posts.push({ x: -HX - 0.7, y: 0, z, s: 1 }, { x: HX + 0.7, y: 0, z, s: 1 })
  }
  const postGeo = merge([
    new THREE.CylinderGeometry(0.11, 0.14, 0.62, 10).translate(0, 0.31, 0),
    new THREE.CylinderGeometry(0.2, 0.22, 0.06, 12).translate(0, 0.03, 0),
    new THREE.CylinderGeometry(0.13, 0.11, 0.05, 10).translate(0, 0.9, 0),
  ])
  instanced(ctx, postGeo, darkInstMat, posts, { cast: true, receive: true })
  const capMat = patch(
    new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.2, emissive: 0xffffff }),
    ctx,
    {
      fragHead: BEACON_GLSL,
      emissive: /* glsl */ `totalEmissiveRadiance = vec3(1., .5, .1) * (1. + 9. * chase(vIO.xz, uTime));`,
    },
  )
  instanced(ctx, new THREE.CylinderGeometry(0.1, 0.1, 0.24, 10).translate(0, 0.76, 0), capMat, posts, {
    cast: false,
    receive: false,
  })

  // corner masts with rotating beacons
  const mastItems = corners.map(([x, z, h]) => ({ x, y: 0, z, s: new THREE.Vector3(1, h, 1) }))
  instanced(
    ctx,
    merge([new THREE.CylinderGeometry(0.09, 0.12, 1, 8).translate(0, 0.5, 0)]),
    darkInstMat,
    mastItems,
    { cast: true, receive: true },
  )
  const domeMat = patch(
    new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.1, emissive: 0xffffff }),
    ctx,
    {
      fragHead: BEACON_GLSL,
      emissive: /* glsl */ `
float ci = (vIO.x > 0. ? 1. : 0.) + (vIO.z > 0. ? 2. : 0.);
float a = cornerBeam(ci, uTime);
vec2 dd = normalize(vW.xz - vIO.xz + 1e-4);
float lobe = pow(max(dot(dd, vec2(cos(a), sin(a))), 0.), 4.);
totalEmissiveRadiance = vec3(1., .5, .1) * (2. + 22. * lobe);`,
    },
  )
  instanced(
    ctx,
    new THREE.SphereGeometry(0.22, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    domeMat,
    corners.map(([x, z, h]) => ({ x, y: h, z, s: 1 })),
    { cast: false, receive: false },
  )
  // rotating beam cones (additive)
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uFogDensity: ctx.uFogDensity },
    vertexShader: /* glsl */ `varying float vT; varying float vD; void main(){ vT = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `uniform float uFogDensity; varying float vT; varying float vD; void main(){ float a = pow(max(vT, 0.), 2.2) * .22 * exp(-uFogDensity * uFogDensity * vD * vD); gl_FragColor = vec4(vec3(1., .5, .12) * a, 1.); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
  const beamGeo = new THREE.ConeGeometry(1.4, 7, 20, 1, true)
    .translate(0, -3.5, 0)
    .rotateZ(Math.PI / 2 + 0.12)
  const beams = corners.map(([x, z, h], i) => {
    const m = new THREE.Mesh(beamGeo, beamMat)
    m.name = 'arena:beam'
    m.position.set(x, h + 0.1, z)
    m.renderOrder = 4
    m.userData['i'] = i
    ctx.root.add(m)
    return m
  })
  ctx.updaters.push((t) => {
    for (const b of beams) {
      const a = t * 2.6 + (b.userData['i'] as number) * 1.7
      b.rotation.y = -a
    }
  })

  /* ---------------------------------------------------------- city */
  const city: Array<{ x: number; y: number; z: number; s: THREE.Vector3 }> = []
  // our own building
  city.push({
    x: 0,
    y: -110,
    z: (RZ0 + RZ1) / 2,
    s: new THREE.Vector3(RX1 - RX0 + 0.62, 110 - 0.02, RZ1 - RZ0 + 0.62),
  })
  const step = 16
  const extent = ctx.high ? 10 : 7
  for (let gx = -extent; gx <= extent; gx++) {
    for (let gz = -extent; gz <= 4; gz++) {
      const cx = gx * step + (ctx.rng() - 0.5) * 3
      const cz = gz * step + (ctx.rng() - 0.5) * 3 - 2
      if (Math.abs(cx) < 42 && cz > -36 && cz < 33) continue
      const w = 6 + ctx.rng() * 7
      const d = 6 + ctx.rng() * 7
      let top = -6 - ctx.rng() * 45
      const behind = cz < -34 || Math.abs(cx) > 46
      if (behind && ctx.rng() < 0.45) top = 4 + ctx.rng() * 46
      if (cz > 20) top = Math.min(top, -8 - ctx.rng() * 20)
      city.push({ x: cx, y: -110, z: cz, s: new THREE.Vector3(w, top + 110, d) })
      if (ctx.rng() < 0.35 && top > -30) {
        // stacked setback tower
        city.push({
          x: cx + (ctx.rng() - 0.5) * 2,
          y: top,
          z: cz,
          s: new THREE.Vector3(w * 0.6, 4 + ctx.rng() * 12, d * 0.6),
        })
      }
    }
  }
  const towerMat = patch(
    new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.5, metalness: 0.4 }),
    ctx,
    {
      vertexHead: 'varying vec3 vSize;',
      vertex: 'vSize = vec3(length(instR[0]), length(instR[1]), length(instR[2]));',
      fragHead: 'varying vec3 vSize;',
      pre: /* glsl */ `
vec3 lp = (vW - vIO) / vSize; // x,z in [-.5,.5], y in [0,1]
float bid = hash12(vIO.xz * .37);
float wallU = abs(vWN.x) > .5 ? vW.z : vW.x;
vec2 cell = vec2(wallU / 1.5, vW.y / 1.15);
vec2 cf = fract(cell); vec2 ci = floor(cell);
float win = step(.18, cf.x) * step(cf.x, .82) * step(.22, cf.y) * step(cf.y, .8);
float side = 1. - step(.5, abs(vWN.y));
float lit = step(.7 - bid * .25, hash12(ci + bid * 71.)) * win * side;
vec3 wcol = mix(vec3(1., .72, .4), vec3(.55, .8, 1.), step(.55, hash12(ci * 1.7 + bid)));
wcol = mix(wcol, vec3(1., .3, .7), step(.93, hash12(ci + 9. + bid)));
float flick = .75 + .25 * step(.2, fract(sin(dot(ci, vec2(12.9, 78.2)) + floor(uTime * 3.) * .1) * 43758.5));
vec3 base = vec3(.06, .065, .08) * (.7 + .6 * fbm3(vW.xz * .2 + vW.y * .05));
diffuseColor.rgb = mix(base, vec3(.02, .03, .05), win * side);
float neonOn = step(.72, bid);
float corner = step(.485, abs(lp.x)) * step(.485, abs(lp.z));
float crown = step(.992, lp.y) * side;
vec3 ncol = mix(vec3(1., .15, .55), vec3(.1, .85, 1.), step(.86, bid));
`,
      roughness: `roughnessFactor = mix(.6, .1, win * side);`,
      emissive: /* glsl */ `
totalEmissiveRadiance += wcol * lit * flick * 1.25;
totalEmissiveRadiance += ncol * neonOn * max(corner * side, crown) * 4.;
float top = step(.5, vWN.y);
float bl = step(.5, fract(uTime * .5 + bid * 3.)) * step(length((vW.xz - vIO.xz)), .35) * top * step(-40., vW.y);
totalEmissiveRadiance += vec3(1., .05, .02) * bl * 12.;
`,
    },
  )
  instanced(ctx, new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), towerMat, city, {
    cast: false,
    receive: false,
  })

  // street level with moving traffic light trails
  const streetMat = new THREE.ShaderMaterial({
    uniforms: { uTime: ctx.uTime, uFogColor: ctx.uFogColor, uFogDensity: ctx.uFogDensity },
    vertexShader: /* glsl */ `varying vec3 vP; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `uniform float uTime; uniform vec3 uFogColor; uniform float uFogDensity; varying vec3 vP; varying float vD;
      float h(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        vec2 p = vP.xz + 8.;
        vec2 g = abs(fract(p / 16.) - .5) * 16.;
        float roadX = step(g.y, 1.6); float roadZ = step(g.x, 1.6);
        vec3 col = vec3(.01, .012, .018);
        float lane = floor(p.y / 16.);
        float dirA = g.y < .8 ? 1. : -1.;
        float tA = fract((p.x * .08 + uTime * .9 * dirA + h(lane) * 10.)) ;
        float carA = smoothstep(.0, .05, tA) * smoothstep(.35, .05, tA) * roadX * step(.4, h(floor(p.x * .08 + uTime * .9 * dirA + h(lane) * 10.) + lane));
        col += mix(vec3(1., .1, .05), vec3(1., .9, .7), step(0., dirA)) * carA * 3.;
        float laneZ = floor(p.x / 16.);
        float dirB = g.x < .8 ? 1. : -1.;
        float tB = fract((p.y * .08 + uTime * .8 * dirB + h(laneZ + 5.) * 10.));
        float carB = smoothstep(.0, .05, tB) * smoothstep(.35, .05, tB) * roadZ * step(.4, h(floor(p.y * .08 + uTime * .8 * dirB + h(laneZ + 5.) * 10.) + laneZ));
        col += mix(vec3(1., .1, .05), vec3(1., .9, .7), step(0., dirB)) * carB * 3.;
        col += vec3(.9, .5, .2) * (roadX + roadZ) * .04;
        float f = 1. - exp(-uFogDensity * uFogDensity * vD * vD);
        gl_FragColor = vec4(mix(col, uFogColor, f), 1.);
      }`,
  })
  const street = new THREE.Mesh(
    new THREE.PlaneGeometry(420, 320).rotateX(-Math.PI / 2).translate(0, -110, -60),
    streetMat,
  )
  ctx.root.add(street)

  // holographic billboards on the skyline
  const holoMat = new THREE.ShaderMaterial({
    uniforms: { uTime: ctx.uTime, uFogColor: ctx.uFogColor, uFogDensity: ctx.uFogDensity },
    vertexShader: /* glsl */ `attribute float aSeed; varying vec2 vUv; varying float vS; varying float vD; void main(){ vUv = uv; vS = aSeed; vec4 mv = modelViewMatrix * vec4(position, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `uniform float uTime; uniform float uFogDensity; varying vec2 vUv; varying float vS; varying float vD;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec3 a = mix(vec3(1., .15, .6), vec3(.1, .8, 1.), step(.5, vS));
        vec3 b = mix(vec3(1., .6, .1), vec3(.7, .2, 1.), fract(vS * 7.));
        float t = uTime * .6 + vS * 10.;
        vec2 g = floor(vUv * vec2(10., 4.) + vec2(floor(t), 0.));
        float glyph = step(.45, h(g + floor(t * .5))) * step(.12, fract(vUv.x * 10.)) * step(.15, fract(vUv.y * 4.));
        float wave = .5 + .5 * sin(vUv.x * 12. - t * 2. + vUv.y * 4.);
        vec3 col = mix(a, b, wave) * (.35 + glyph * .9);
        col *= .85 + .15 * sin(vUv.y * 160. + uTime * 8.);
        float frame = step(vUv.x, .02) + step(.98, vUv.x) + step(vUv.y, .03) + step(.97, vUv.y);
        col += a * frame * 1.5;
        float flick = step(.04, fract(sin(floor(uTime * 12.) + vS * 99.) * 43758.5));
        col *= (.6 + .4 * flick) * 2.2;
        col *= exp(-uFogDensity * uFogDensity * vD * vD * .45);
        gl_FragColor = vec4(col, .92);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
  const boards: THREE.BufferGeometry[] = []
  const boardSpots = [
    { x: -30, y: 14, z: -44, w: 14, h: 6 },
    { x: 12, y: 22, z: -52, w: 18, h: 7 },
    { x: 44, y: 10, z: -30, w: 10, h: 12 },
    { x: -50, y: 18, z: -16, w: 10, h: 14 },
    { x: -6, y: 30, z: -66, w: 22, h: 8 },
    { x: 52, y: 26, z: -58, w: 14, h: 6 },
  ]
  for (const b of boardSpots.slice(0, ctx.high ? 6 : 4)) {
    const g = new THREE.PlaneGeometry(b.w, b.h)
    g.rotateX(-0.35)
    if (Math.abs(b.x) > 40) g.rotateY(-Math.sign(b.x) * 1.1)
    g.translate(b.x, b.y, b.z)
    g.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(4).fill(ctx.rng()), 1))
    boards.push(g)
  }
  const holo = new THREE.Mesh(
    (() => {
      const geos = boards
      const out = new THREE.BufferGeometry()
      const pos: number[] = []
      const uv: number[] = []
      const seed: number[] = []
      for (const g of geos) {
        const ng = g.toNonIndexed()
        pos.push(...(ng.attributes['position'] as THREE.BufferAttribute).array)
        uv.push(...(ng.attributes['uv'] as THREE.BufferAttribute).array)
        seed.push(...(ng.attributes['aSeed'] as THREE.BufferAttribute).array)
        ng.dispose()
        g.dispose()
      }
      out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      out.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1))
      return out
    })(),
    holoMat,
  )
  holo.renderOrder = 3
  ctx.root.add(holo)

  /* --------------------------------------------------------- weather */
  particles(ctx, {
    count: ctx.high ? 7000 : 2600,
    box: new THREE.Vector3(64, 26, 46),
    y0: -6,
    vel: new THREE.Vector3(2.2, -24, 1.2),
    size: new THREE.Vector2(0.022, 1.0),
    color: new THREE.Color(0.55, 0.65, 0.85),
    opacity: 0.27,
    mode: 'streak',
  })
  particles(ctx, {
    count: ctx.high ? 1100 : 450,
    box: new THREE.Vector3(44, 0, 32),
    y0: 0.02,
    vel: new THREE.Vector3(),
    size: new THREE.Vector2(0.22, 0.22),
    color: new THREE.Color(0.55, 0.62, 0.8),
    opacity: 0.26,
    mode: 'splash',
    rate: 1.7,
    mask: new THREE.Vector4(RX0 + 0.4, RZ0 + 0.4, RX1 - 0.4, RZ1 - 0.4),
  })
  // drifting mist / spray near the floor
  particles(ctx, {
    count: ctx.high ? 160 : 60,
    box: new THREE.Vector3(60, 2.5, 44),
    y0: 0,
    vel: new THREE.Vector3(0.6, 0, 0.25),
    size: new THREE.Vector2(5, 5),
    color: new THREE.Color(0.11, 0.12, 0.16),
    opacity: 0.25,
    mode: 'soft',
    jitter: 0.6,
  })
}
