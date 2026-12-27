import * as THREE from 'three'
import type { Job } from '../slice.ts'
import { tileMesh } from './tiles.ts'
import {
  type Ctx,
  GLSL_NOISE_BASE,
  HX,
  HZ,
  addRim,
  addSun,
  fbm2,
  heightfieldJob,
  instanced,
  jitter,
  particles,
  patch,
  rectSd,
  scatter,
  smooth,
} from './common.ts'
import { AUX_FRAG_HEAD, AUX_VERT, AUX_VERT_HEAD, Bake, clump, pebble, slab } from './ground.ts'

/** Volcanic basalt island surrounded by a flowing lava moat. */

const LAVA_Y = -0.55

function lavaHeight(x: number, z: number): number {
  const sd = rectSd(x, z)
  if (sd < 0.35) return 0
  const n = fbm2(x * 0.09, z * 0.09, 4)
  const rough = fbm2(x * 0.35 + 11, z * 0.35 - 3, 3)
  // jagged island cliff
  const cliff = -1.7 * smooth(0.35, 1.5 + rough * 0.6, sd)
  // outer rising crags
  const rise = smooth(5 + n * 3, 13, sd) * (2.5 + n * 7 + Math.pow(rough, 2) * 4)
  let h = cliff + rise
  // lava rivers flowing away
  const rv = Math.abs(fbm2(x * 0.035 + 4, z * 0.035 - 7, 3) - 0.48)
  h = Math.min(h, -1.7 + smooth(0.025, 0.07, rv) * 40)
  // distant volcano to the north
  const vd = Math.hypot(x + 12, z + 72)
  h = Math.max(h, 40 * Math.exp(-vd * 0.065) - 4 - (vd < 7 ? (7 - vd) * 2.2 : 0) + rough * 2)
  // keep the camera side low so nothing occludes the arena
  if (z > HZ) h = Math.min(h, -1.7 + (z - HZ - 4) * 0.9)
  return h
}

/** Low-lying volcanic debris baked into one mesh: heaved crust slabs, toppled basalt columns, obsidian shards, scoria. */
function lavaFloor(ctx: Ctx): void {
  const r = ctx.rng
  const b = new Bake()
  const C = (r0: number, g0: number, b0: number, v = 0.3): THREE.Color => {
    const k = 1 - v / 2 + r() * v
    return new THREE.Color(r0 * k, g0 * k, b0 * k)
  }
  const ok = (x: number, z: number, m = 0.4): boolean => rectSd(x, z) < -m
  // heaved crust: a broken plate in 2-4 pieces, edges lifted, hot seams between them
  const slabs = Array.from({ length: 6 }, () => slab(r, 5 + Math.floor(r() * 3), 1, 0.18))
  const groups = scatter(
    r,
    16,
    -HX + 2,
    HX - 2,
    -HZ + 2,
    HZ - 2,
    (x, z) => Math.hypot(x, z) > 4 && ok(x, z, 1.5),
  )
  for (const [cx, cz] of groups) {
    const n = 2 + Math.floor(r() * 3)
    const base = r() * 6.28
    const w = 0.7 + r() * 0.6
    for (let i = 0; i < n; i++) {
      const a = base + (i / n) * 6.28 + (r() - 0.5) * 0.5
      const d = w * (0.55 + r() * 0.25)
      const x = cx + Math.cos(a) * d
      const z = cz + Math.sin(a) * d
      const s = w * (0.55 + r() * 0.35)
      // tilt so the outer edge lifts (pressure ridge)
      b.add(slabs[Math.floor(r() * slabs.length)]!, x, -0.06, z, {
        ry: r() * 6.28,
        rx: Math.sin(a) * (0.16 + r() * 0.2),
        rz: -Math.cos(a) * (0.16 + r() * 0.2),
        s: new THREE.Vector3(s, 0.16 + r() * 0.1, s * (0.7 + r() * 0.4)),
        c: C(0.045, 0.04, 0.04),
        kind: 0,
        seed: r(),
      })
    }
    // crumbs around the heave
    for (const [x, z] of clump(r, cx, cz, 6 + Math.floor(r() * 8), w * 1.8)) {
      const s2 = 0.06 + r() * 0.1
      if (ok(x, z))
        b.add(slabs[Math.floor(r() * slabs.length)]!, x, -0.01, z, {
          ry: r() * 6.28,
          rx: (r() - 0.5) * 0.5,
          rz: (r() - 0.5) * 0.5,
          s: new THREE.Vector3(s2, s2 * 0.6, s2 * 0.8),
          c: C(0.04, 0.035, 0.035),
          kind: 0,
          seed: r(),
        })
    }
  }
  // toppled basalt column segments, broken in rows near the rim
  const colGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1).rotateZ(Math.PI / 2)
  const colSpots = scatter(r, 12, -HX, HX, -HZ, HZ, (x, z) => rectSd(x, z) > -3.2 && ok(x, z, 0.7))
  for (const [cx, cz] of colSpots) {
    const ry = r() * 6.28
    const rad = 0.11 + r() * 0.07
    let off = 0
    const segs = 2 + Math.floor(r() * 3)
    for (let i = 0; i < segs; i++) {
      const len = 0.3 + r() * 0.35
      const x = cx + Math.cos(ry) * (off + len / 2)
      const z = cz - Math.sin(ry) * (off + len / 2)
      off += len + 0.04 + r() * 0.18
      if (!ok(x, z, 0.5)) continue
      b.add(colGeo, x, rad * 0.82, z, {
        ry: ry + (r() - 0.5) * 0.35,
        rx: r() * 1.05,
        s: new THREE.Vector3(len, rad, rad),
        c: C(0.085, 0.075, 0.07),
        kind: 1,
        seed: r(),
      })
    }
  }
  // obsidian shards: glassy blades jutting from the cracks, in small sprays
  const shard = new THREE.ConeGeometry(1, 1, 4, 1).translate(0, 0.5, 0).scale(1, 1, 0.35)
  const shardSpots = scatter(r, 22, -HX, HX, -HZ, HZ, (x, z) => ok(x, z, 0.8) && Math.hypot(x, z) > 3)
  for (const [cx, cz] of shardSpots) {
    for (const [x, z] of clump(r, cx, cz, 3 + Math.floor(r() * 5), 0.35)) {
      const h = 0.07 + Math.pow(r(), 2) * 0.22
      b.add(shard, x, -0.02, z, {
        ry: r() * 6.28,
        rx: (r() - 0.5) * 1.1,
        rz: (r() - 0.5) * 1.1,
        s: new THREE.Vector3(h * 0.22, h, h * 0.3),
        c: C(0.012, 0.01, 0.016, 0.2),
        kind: 2,
        seed: r(),
      })
    }
  }
  // scoria gravel and ash-dusted cinders, drifting along the cracks
  const pebs = [0, 1, 2].map((i) => pebble(i * 2.3 + 1, 0))
  const gravel = scatter(r, 40, -HX, HX, -HZ, HZ, (x, z) => ok(x, z, 0.3))
  for (const [cx, cz] of gravel) {
    for (const [x, z] of clump(r, cx, cz, 6 + Math.floor(r() * 14), 0.4 + r() * 0.6)) {
      if (!ok(x, z, 0.2)) continue
      const s = 0.02 + Math.pow(r(), 2.2) * 0.07
      const red = r() < 0.35
      b.add(pebs[Math.floor(r() * 3)]!, x, s * 0.1, z, {
        ry: r() * 6.28,
        s: new THREE.Vector3(s * 1.2, s * 0.8, s),
        c: red ? C(0.1, 0.035, 0.02) : C(0.035, 0.032, 0.032),
        kind: 3,
        seed: r(),
      })
    }
  }
  const mat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, envMapIntensity: 0.4 }),
    ctx,
    {
      vertexHead: AUX_VERT_HEAD,
      vertex: AUX_VERT,
      fragHead: AUX_FRAG_HEAD,
      pre: /* glsl */ `
float kind = floor(vAux.z + .5);
float rn = fbm3(vW.xz * 6. + vW.y * 4. + vAux.w * 11.);
vec3 c = vCol * (.7 + .6 * rn);
float up = smoothstep(.4, .9, vWN.y);
// ash settles on top faces, soot on sides
c = mix(c, vec3(.15, .14, .135) * (.8 + .3 * rn), up * smoothstep(.55, .8, fbm3(vW.xz * 3. + vAux.w * 5.)) * (kind == 2. ? .1 : .35));
vec3 vr = voronoi(vW.xz * 7. + vW.y * 5. + vAux.w * 3.);
float cr = (1. - smoothstep(0., .05, vr.y)) * (kind < .5 ? 1. : kind < 1.5 ? .6 : 0.);
float under = (1. - smoothstep(.2, .7, abs(vWN.y))) * exp(-max(vW.y + .02, 0.) * 7.);
float glassy = kind == 2. ? 1. : 0.;
diffuseColor.rgb = c * (1. - cr * .6);`,
      roughness: 'roughnessFactor = mix(.9 - up * .1, .06, glassy);',
      normal:
        'normal = bumpN(normal, rn * .06 - cr * .04 + (1. - glassy) * vnoise(vW.xz * 30. + vW.y * 20.) * .01, 1.);',
      emissive: /* glsl */ `
float pl = .55 + .45 * sin(uTime * 1.5 + vW.x * .4 + vW.z * .3 + vAux.w * 6.);
totalEmissiveRadiance += vec3(1., .28, .04) * (cr * (.25 + .7 * pl) * (kind < .5 ? up : .3) + under * (kind < .5 ? 3. : kind < 1.5 ? 1.2 : .4) * (.4 + .6 * pl));
totalEmissiveRadiance += vec3(1., .35, .1) * glassy * pow(max(vWN.y, 0.), 6.) * .03;`,
    },
  )
  const mesh = new THREE.Mesh(b.build(), mat)
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  ctx.root.add(mesh)
  tileMesh(mesh)
}

export function* buildLava(ctx: Ctx): Job<void> {
  ctx.uFogColor.value.setRGB(0.07, 0.03, 0.022)
  ctx.uFogDensity.value = 0.0105

  yield
  /* ------------------------------------------------------------ lights */
  ctx.root.add(new THREE.HemisphereLight(0x4a2a22, 0xff4a10, 0.42))
  addSun(ctx, 0xffb486, 1.3, new THREE.Vector3(0.35, 1, -0.6))
  addRim(ctx, 0xff7a30, 1.4)
  const lavaLights: THREE.PointLight[] = []
  const spots: Array<[number, number]> = ctx.high
    ? [
        [-HX - 3.5, -6],
        [-HX - 3.5, 8],
        [HX + 3.5, -6],
        [HX + 3.5, 8],
        [-10, -HZ - 3.5],
        [10, -HZ - 3.5],
        [-8, HZ + 3.5],
        [8, HZ + 3.5],
      ]
    : [
        [-HX - 3.5, 0],
        [HX + 3.5, 0],
        [0, -HZ - 3.5],
        [0, HZ + 3.5],
      ]
  for (const [x, z] of spots) {
    const l = new THREE.PointLight(0xff5a14, 30, 15, 1.6)
    l.position.set(x, 0.6, z)
    ctx.root.add(l)
    lavaLights.push(l)
  }
  ctx.updaters.push((t) => {
    lavaLights.forEach((l, i) => {
      l.intensity = 26 + 7 * Math.sin(t * 1.7 + i * 2.1) + 4 * Math.sin(t * 5.3 + i)
    })
  })

  yield
  /* ----------------------------------------------------------- terrain */
  const terrainMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, envMapIntensity: 0.25 }),
    ctx,
    {
      fragHead: /* glsl */ `
float pulse(vec2 p, float t){ return .5 + .5 * sin(dot(p, vec2(.21, .17)) - t * 1.3) * sin(dot(p, vec2(-.13, .23)) + t * .9); }`,
      pre: /* glsl */ `
vec2 p = vW.xz;
float sd = rectSd(p, vec2(${HX}., ${HZ}.));
float n1 = fbm(p * .22);
float n2 = vnoise(p * 2.6);
vec3 bas = mix(vec3(.02, .018, .018), vec3(.085, .07, .065), n1) * (.75 + .45 * n2);
float up = smoothstep(.6, .95, vWN.y);
float ash = up * smoothstep(.42, .7, fbm3(p * .55 + 4.));
bas = mix(bas, vec3(.16, .15, .145) * (.8 + .3 * n2), ash * .5);
// arena flagstones: fractured basalt plates
vec3 vo = voronoi(p * .33 + vec2(fbm3(p * .5), fbm3(p * .5 + 4.)) * .5);
float crack = 1. - smoothstep(0., .04, vo.y);
float live = smoothstep(.42, .6, fbm3(p * .18 + 2.));
vec3 vo2 = voronoi(p * 1.9 + 3.);
float crack2 = 1. - smoothstep(0., .035, vo2.y);
float inA = 1. - smoothstep(-.1, .4, sd);
bas *= mix(1., .75 + .5 * vo.z, inA);
float obs = smoothstep(.62, .7, fbm3(p * .3 + 9.)) * (1. - inA * .6);
bas = mix(bas, vec3(.015, .012, .018), obs);
// scorched rim near edge
float rim = smoothstep(-1.4, 0., sd) * inA;
bas = mix(bas, bas * vec3(.6, .4, .35), rim * .6);
// interior surface: ropy pahoehoe folds, fine crazing, sulphur + soot around live seams
vec2 wq = p + vec2(fbm3(p * .35), fbm3(p * .35 + 5.)) * 3.;
float rope = sin(dot(wq, vec2(.8, .55)) * 5.5 + fbm3(p * 1.4) * 5.) * .5 + .5;
float ropeA = smoothstep(.45, .7, fbm3(p * .2 + 13.)) * inA;
bas *= mix(1., .8 + .35 * rope, ropeA);
vec3 vc = voronoi(p * 5.2 + 7.);
float craze = (1. - smoothstep(0., .03, vc.y)) * inA * smoothstep(.35, .6, fbm3(p * .7 + 1.));
float nearC = (1. - smoothstep(.02, .16, vo.y)) * (1. - crack);
float sulf = nearC * smoothstep(.5, .75, vnoise(p * 6.) * .6 + live * .6) * inA;
bas = mix(bas, vec3(.36, .3, .07) * (.7 + .5 * n2), sulf * .55);
bas = mix(bas, vec3(.01, .008, .008), nearC * live * .7 * inA);
float ashA = smoothstep(.55, .8, fbm(p * .4 + 21.) + n2 * .15) * inA;
bas = mix(bas, vec3(.2, .19, .185) * (.75 + .4 * vnoise(p * 9.)), ashA * .35);
bas *= mix(1., mix(.55, 1.12, hash12(floor(vo.zz * 97.))), inA);
bas *= 1. - craze * .35;
diffuseColor.rgb = bas * (1. - crack * .7);
float heat = exp(-max(vW.y - ${LAVA_Y}, 0.) * 4.5);
`,
      roughness: `roughnessFactor = mix(mix(.88, .65, crack), .12, obs) + ashA * .08 - ropeA * rope * .2;`,
      normal: /* glsl */ `
float hh = n2 * .04 - crack * .07 - crack2 * .025 + fbm3(p * .8) * .15 * (1. - inA * .7) + rope * ropeA * .035 - craze * .012 + (1. - smoothstep(0., .4, vo.y)) * vo.y * .12 * inA;
normal = bumpN(normal, hh, .88);`,
      emissive: /* glsl */ `
float pl = pulse(p, uTime);
float vein = crack * mix((.05 + 1.3 * pl) * live, (.3 + 1.2 * pl) * (.25 + live), 1. - inA);
float hot = smoothstep(.3, 1., crack) * (1. - inA * .55);
totalEmissiveRadiance += vec3(1., .28, .04) * vein * (.6 + hot) * (1. - .32 * inA) * (1. - obs * .8);
totalEmissiveRadiance += vec3(1., .25, .05) * crack2 * .08 * (1. - inA) * pl * live;
// lava underglow on cliffs
totalEmissiveRadiance += vec3(1., .3, .06) * heat * (.35 + .25 * pl) * (1. - up * .5);
// arena border: glowing seam
float edge = 1. - smoothstep(0., .07, abs(sd + .12));
totalEmissiveRadiance += vec3(1., .45, .1) * edge * (2.2 + .8 * sin(uTime * 2.4 + (p.x + p.y) * .4));
totalEmissiveRadiance += vec3(1., .2, .03) * rim * rim * .35 * (.6 + .4 * pl);
// dull ember bleed in the soot beside live seams
totalEmissiveRadiance += vec3(.9, .18, .02) * nearC * live * inA * (.03 + .1 * pl);`,
    },
  )
  const step = ctx.high ? 0.5 : 0.8
  const terrain = new THREE.Mesh(yield* heightfieldJob(-80, 80, -95, 50, step, lavaHeight), terrainMat)
  terrain.receiveShadow = true
  terrain.castShadow = true
  ctx.root.add(terrain)
  tileMesh(terrain)

  yield
  /* --------------------------------------------------------------- lava */
  const lavaMat = new THREE.ShaderMaterial({
    uniforms: { uTime: ctx.uTime, uFogColor: ctx.uFogColor, uFogDensity: ctx.uFogDensity },
    vertexShader: /* glsl */ `varying vec3 vP; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `uniform float uTime; uniform vec3 uFogColor; uniform float uFogDensity; varying vec3 vP; varying float vD;
${GLSL_NOISE_BASE}
      void main(){
        vec2 p = vP.xz * .16;
        float t = uTime;
        // flow outward from the island
        vec2 dir = normalize(vP.xz + vec2(.001)) * .05;
        vec2 q = vec2(fbm(p + dir * t * 6. + t * .03), fbm(p + vec2(5.2, 1.3) - t * .025));
        vec2 r = vec2(fbm(p + 3. * q + vec2(1.7, 9.2) + t * .05), fbm(p + 3. * q + vec2(8.3, 2.8) - t * .04));
        float n = fbm(p + 2.5 * r - dir * t * 4.);
        vec3 vo = voronoi(vP.xz * .45 + r * 2. - dir * t * 10.);
        float crust = smoothstep(.5, .66, n + (vo.z - .5) * .12) * smoothstep(.0, .1, vo.y);
        vec3 hot = mix(vec3(1., .22, .02), vec3(1., .75, .25), smoothstep(.3, .1, n));
        vec3 col = mix(hot * (1.05 + .45 * sin(t * 1.5 + n * 9.)) * (.7 + .6 * smoothstep(.2, .6, r.x)), vec3(.03, .01, .008) + hot * .06 * (1. - vo.x), crust);
        col += vec3(1., .4, .08) * pow(1. - smoothstep(0., .06, vo.y), 3.) * crust * 1.1;
        float f = 1. - exp(-uFogDensity * uFogDensity * vD * vD);
        gl_FragColor = vec4(mix(col, uFogColor * 1.4, f), 1.);
      }`,
  })
  const lava = new THREE.Mesh(
    new THREE.PlaneGeometry(220, 180).rotateX(-Math.PI / 2).translate(0, LAVA_Y, -25),
    lavaMat,
  )
  ctx.root.add(lava)

  yield
  /* -------------------------------------------------------------- rocks */
  const rockMat = patch(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 }),
    ctx,
    {
      pre: /* glsl */ `
float rn = fbm3(vW.xz * 1.3 + vW.y * 1.1);
vec3 rc = mix(vec3(.03, .028, .028), vec3(.12, .1, .09), rn);
float glassy = smoothstep(.55, .65, vnoise(vW.xz * .9 + vW.y * .7 + vIO.xz));
diffuseColor.rgb = mix(rc, vec3(.012, .01, .016), glassy);
float heat = exp(-max(vW.y - ${LAVA_Y}, 0.) * 1.6);`,
      roughness: `roughnessFactor = mix(.85, .1, glassy);`,
      emissive: /* glsl */ `
vec3 vr = voronoi(vW.xz * 2.2 + vW.y * 1.7);
float cr = 1. - smoothstep(0., .05, vr.y);
totalEmissiveRadiance += vec3(1., .3, .05) * (heat * (.5 + 1.8 * cr) + cr * .12) * (.7 + .3 * sin(uTime * 1.6 + vIO.x));`,
    },
  )
  yield
  // boulders
  const boulderGeo = jitter(new THREE.IcosahedronGeometry(1, 2), 0.55, 1.3, 3)
  const r = ctx.rng
  const boulders = scatter(r, ctx.high ? 160 : 90, -60, 60, -60, 32, (x, z) => {
    const sd = rectSd(x, z)
    return sd > 1.2 && (z < HZ || sd < 6) && lavaHeight(x, z) > -1.2
  }).map(([x, z]) => {
    const s = 0.35 + Math.pow(r(), 2.5) * (z > HZ ? 0.8 : 2.2)
    return {
      x,
      y: lavaHeight(x, z) - s * 0.25,
      z,
      s: new THREE.Vector3(s * (0.8 + r() * 0.6), s * (0.6 + r() * 0.5), s * (0.8 + r() * 0.6)),
      ry: r() * 6.28,
      rx: (r() - 0.5) * 0.4,
    }
  })
  yield
  // rim rocks hugging the island edge (border definition)
  for (let i = 0; i < (ctx.high ? 110 : 60); i++) {
    const t = r() * 2 * (HX * 2 + HZ * 2)
    let x: number
    let z: number
    if (t < HX * 2) {
      x = -HX + t
      z = -HZ - 0.9
    } else if (t < HX * 4) {
      x = -HX + (t - HX * 2)
      z = HZ + 0.9
    } else if (t < HX * 4 + HZ * 2) {
      x = -HX - 0.9
      z = -HZ + (t - HX * 4)
    } else {
      x = HX + 0.9
      z = -HZ + (t - HX * 4 - HZ * 2)
    }
    x += Math.sign(x) * r() * 0.5
    z += Math.sign(z) * r() * 0.5
    const s = 0.25 + r() * 0.45
    boulders.push({
      x,
      y: lavaHeight(x, z) - 0.15,
      z,
      s: new THREE.Vector3(s, s * 0.7, s),
      ry: r() * 6.28,
      rx: 0,
    })
  }
  instanced(ctx, boulderGeo, rockMat, boulders, { cast: true, receive: true })

  yield
  // basalt column clusters
  const colGeo = new THREE.CylinderGeometry(0.5, 0.52, 1, 6, 1).translate(0, 0.5, 0)
  const cols: Array<{ x: number; y: number; z: number; s: THREE.Vector3; ry: number }> = []
  const centers = scatter(
    r,
    ctx.high ? 26 : 16,
    -55,
    55,
    -50,
    10,
    (x, z) => rectSd(x, z) > 7 && lavaHeight(x, z) > -0.5,
  )
  for (const [cx, cz] of centers) {
    const n = 6 + Math.floor(r() * 14)
    const base = 2 + r() * 6
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28
      const d = Math.sqrt(r()) * 2.4
      const x = cx + Math.cos(a) * d
      const z = cz + Math.sin(a) * d
      if (rectSd(x, z) < 5) continue
      const h = base * (0.4 + r() * 0.8) * (1 - d / 3.2)
      const w = 0.7 + r() * 0.5
      cols.push({ x, y: lavaHeight(x, z) - 0.5, z, s: new THREE.Vector3(w, h + 0.5, w), ry: r() * 1.05 })
    }
  }
  instanced(ctx, colGeo, rockMat, cols, { cast: true, receive: true })

  yield
  // obsidian spires behind the arena
  const spireGeo = jitter(new THREE.ConeGeometry(1, 1, 7, 3).translate(0, 0.5, 0), 0.25, 2.5, 7)
  const spires = scatter(
    r,
    ctx.high ? 40 : 22,
    -60,
    60,
    -55,
    0,
    (x, z) => rectSd(x, z) > 6 && lavaHeight(x, z) > -1,
  ).map(([x, z]) => {
    const h = 3 + r() * 9
    const w = 0.6 + r() * 1.2
    return {
      x,
      y: lavaHeight(x, z) - 0.4,
      z,
      s: new THREE.Vector3(w, h, w),
      rx: (r() - 0.5) * 0.35,
      rz: (r() - 0.5) * 0.35,
      ry: r() * 6,
    }
  })
  instanced(ctx, spireGeo, rockMat, spires, { cast: true, receive: true })

  lavaFloor(ctx)

  yield
  /* ------------------------------------------------------------ atmos */
  particles(ctx, {
    count: ctx.high ? 900 : 380,
    box: new THREE.Vector3(60, 14, 44),
    y0: -0.5,
    vel: new THREE.Vector3(0.5, 1.6, -0.3),
    size: new THREE.Vector2(0.07, 0.07),
    color: new THREE.Color(3.5, 1.1, 0.25),
    color2: new THREE.Color(3.0, 2.0, 0.6),
    opacity: 1,
    mode: 'soft',
    jitter: 0.8,
    twinkle: 0.7,
  })
  particles(ctx, {
    count: ctx.high ? 1400 : 600,
    box: new THREE.Vector3(60, 18, 44),
    y0: 0,
    vel: new THREE.Vector3(0.7, -0.8, 0.25),
    size: new THREE.Vector2(0.05, 0.05),
    color: new THREE.Color(0.35, 0.32, 0.3),
    opacity: 0.8,
    mode: 'soft',
    jitter: 0.9,
    additive: false,
  })
  particles(ctx, {
    count: ctx.high ? 120 : 50,
    box: new THREE.Vector3(70, 10, 50),
    y0: -1,
    vel: new THREE.Vector3(0.4, 0.5, -0.2),
    size: new THREE.Vector2(6, 6),
    color: new THREE.Color(0.09, 0.05, 0.04),
    opacity: 0.28,
    mode: 'soft',
    jitter: 1.2,
    additive: false,
  })
  yield
  // faint heat haze glow over the moat
  particles(ctx, {
    count: ctx.high ? 90 : 40,
    box: new THREE.Vector3(64, 1.5, 48),
    y0: -0.4,
    vel: new THREE.Vector3(0.2, 0, 0.1),
    size: new THREE.Vector2(4, 4),
    color: new THREE.Color(0.35, 0.08, 0.01),
    opacity: 0.2,
    mode: 'soft',
    jitter: 0.6,
    mask: new THREE.Vector4(-1e4, -1e4, 1e4, 1e4),
  })
}
