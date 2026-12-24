import * as THREE from 'three'
import { finish, type Job } from '../slice.ts'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Playable rectangle (half extents around origin). */
export const HX = 22
export const HZ = 16

export type Updater = (time: number, x: number, z: number) => void

export interface Ctx {
  readonly scene: THREE.Scene
  readonly root: THREE.Group
  readonly high: boolean
  readonly uTime: { value: number }
  readonly uPlayer: { value: THREE.Vector3 }
  readonly uFogColor: { value: THREE.Color }
  readonly uFogDensity: { value: number }
  readonly updaters: Updater[]
  readonly rng: () => number
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Signed distance from point to the playable rectangle (negative inside). */
export function rectSd(x: number, z: number, hx = HX, hz = HZ): number {
  const dx = Math.abs(x) - hx
  const dz = Math.abs(z) - hz
  const ox = Math.max(dx, 0)
  const oz = Math.max(dz, 0)
  return Math.hypot(ox, oz) + Math.min(Math.max(dx, dz), 0)
}

export const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** Cheap CPU value noise (deterministic). */
function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123
  return s - Math.floor(s)
}
// Direct-mapped memo of `hash2` on integer lattice points. Terrain queries are
// spatially coherent, so most lattice corners repeat; the value is the same bits.
const MEMO = 1 << 14
const memoX = new Int32Array(MEMO)
const memoZ = new Int32Array(MEMO)
const memoV = new Float64Array(MEMO).fill(-1)
function lattice(x: number, z: number): number {
  if ((x | 0) !== x || (z | 0) !== z) return hash2(x, z)
  const k = (Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) & (MEMO - 1)
  if (memoV[k]! >= 0 && memoX[k] === x && memoZ[k] === z) return memoV[k]!
  const v = hash2(x, z)
  memoX[k] = x
  memoZ[k] = z
  memoV[k] = v
  return v
}
export function noise2(x: number, z: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const ux = fx * fx * (3 - 2 * fx)
  const uz = fz * fz * (3 - 2 * fz)
  const a = lattice(ix, iz)
  const b = lattice(ix + 1, iz)
  const c = lattice(ix, iz + 1)
  const d = lattice(ix + 1, iz + 1)
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz
}
export function fbm2(x: number, z: number, oct = 4): number {
  let s = 0
  let a = 0.5
  let px = x
  let pz = z
  for (let i = 0; i < oct; i++) {
    s += a * noise2(px, pz)
    const nx = 1.6 * px + 1.2 * pz
    pz = -1.2 * px + 1.6 * pz
    px = nx
    a *= 0.5
  }
  return s
}

/* ------------------------------------------------------------------ GLSL */

export const GLSL_NOISE_BASE = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1., 0.)), u.x), mix(hash12(i + vec2(0., 1.)), hash12(i + 1.), u.x), u.y); }
const mat2 OCT_M = mat2(1.6, 1.2, -1.2, 1.6);
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = OCT_M * p; a *= .5; } return s; }
float fbm3(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = OCT_M * p; a *= .5; } return s; }
// x: F1, y: F2-F1 (edge), z: cell id
vec3 voronoi(vec2 x){ vec2 n = floor(x); vec2 f = fract(x); float f1 = 8., f2 = 8., id = 0.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(float(i), float(j)); vec2 o = hash22(n + g); vec2 r = g + o - f; float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; id = hash12(n + g); } else if (d < f2) { f2 = d; } }
  f1 = sqrt(f1); f2 = sqrt(f2); return vec3(f1, f2 - f1, id); }
float rectSd(vec2 p, vec2 h){ vec2 d = abs(p) - h; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
float caustic(vec2 p, float t){ vec2 i = p; float c = 1.; const float inten = .005;
  for (int n = 0; n < 4; n++) { float tt = t * (1. - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1. / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten))); }
  c /= 4.; c = 1.17 - pow(c, 1.4); return pow(abs(c), 8.); }
`

export const GLSL_NOISE = /* glsl */ `${GLSL_NOISE_BASE}
// screen-space derivative bump (view-space normal in, view-space normal out)
vec3 bumpN(vec3 n, float h, float k){ vec3 p = -vViewPosition; vec3 dpx = dFdx(p); vec3 dpy = dFdy(p);
  float dhx = dFdx(h) * k; float dhy = dFdy(h) * k; vec3 r1 = cross(dpy, n); vec3 r2 = cross(n, dpx);
  float det = dot(dpx, r1); vec3 g = sign(det) * (dhx * r1 + dhy * r2); return normalize(abs(det) * n - g); }
vec3 toWorldN(vec3 n){ return normalize((vec4(n, 0.) * viewMatrix).xyz); }
vec3 toViewN(vec3 n){ return normalize((viewMatrix * vec4(n, 0.)).xyz); }
`

/* -------------------------------------------------------- material patch */

export interface Patch {
  /** extra uniforms (shared objects allowed) */
  readonly uniforms?: Record<string, THREE.IUniform>
  readonly vertexHead?: string
  /** runs after begin_vertex; may modify `transformed`; has `instO` (instance world origin) */
  readonly vertex?: string
  readonly fragHead?: string
  /** runs after map_fragment; declare shared locals here; has vW, vWN, vIO */
  readonly pre?: string
  readonly roughness?: string
  readonly metalness?: string
  /** modify view-space `normal` */
  readonly normal?: string
  readonly emissive?: string
  /** modify `outgoingLight` */
  readonly post?: string
}

const patchSources = new Map<string, number>()

export function patch<M extends THREE.MeshStandardMaterial>(mat: M, ctx: Ctx, p: Patch): M {
  const uniDecl = Object.keys(p.uniforms ?? {})
    .map((k) => {
      const v = (p.uniforms ?? {})[k]?.value as unknown
      const t =
        typeof v === 'number'
          ? 'float'
          : v instanceof THREE.Color || v instanceof THREE.Vector3
            ? 'vec3'
            : v instanceof THREE.Vector2
              ? 'vec2'
              : v instanceof THREE.Vector4
                ? 'vec4'
                : v instanceof THREE.Texture
                  ? 'sampler2D'
                  : Array.isArray(v)
                    ? `vec3`
                    : 'float'
      if (Array.isArray(v)) return `uniform vec3 ${k}[${v.length}];`
      return `uniform ${t} ${k};`
    })
    .join('\n')
  // Materials with the same generated source share one program, within a world
  // and across worlds (a new mission does not relink the biome's shaders).
  const source = JSON.stringify([
    uniDecl,
    p.vertexHead,
    p.vertex,
    p.fragHead,
    p.pre,
    p.roughness,
    p.metalness,
    p.normal,
    p.emissive,
    p.post,
  ])
  let id = patchSources.get(source)
  if (id === undefined) patchSources.set(source, (id = patchSources.size))
  const key = `arena-patch-${id}`
  mat.onBeforeCompile = (shader) => {
    shader.uniforms['uTime'] = ctx.uTime
    shader.uniforms['uPlayer'] = ctx.uPlayer
    if (p.uniforms) Object.assign(shader.uniforms, p.uniforms)
    const head = `uniform float uTime;\nuniform vec3 uPlayer;\n${uniDecl}\nvarying vec3 vW;\nvarying vec3 vWN;\nvarying vec3 vIO;\n`
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${head}\n${GLSL_NOISE_VERT}\n${p.vertexHead ?? ''}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec3 instO = (modelMatrix * vec4(0., 0., 0., 1.)).xyz;
mat3 instR = mat3(modelMatrix);
#ifdef USE_INSTANCING
instO = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
instR = mat3(modelMatrix) * mat3(instanceMatrix);
#endif
vIO = instO;
vWN = normalize(instR * objectNormal);
${p.vertex ?? ''}`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
{ vec4 aw = vec4(transformed, 1.);
#ifdef USE_INSTANCING
aw = instanceMatrix * aw;
#endif
vW = (modelMatrix * aw).xyz; }`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${head}\n${GLSL_NOISE}\n${p.fragHead ?? ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${p.pre ?? ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${p.roughness ?? ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${p.metalness ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${p.normal ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${p.emissive ?? ''}`)
      .replace('#include <opaque_fragment>', `${p.post ?? ''}\n#include <opaque_fragment>`)
  }
  mat.customProgramCacheKey = () => key
  return mat
}

/** Vertex-side noise (subset; avoids bumpN which needs vViewPosition in frag). */
export const GLSL_NOISE_VERT = /* glsl */ `
float vhash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoiseV(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(vhash12(i), vhash12(i + vec2(1., 0.)), u.x), mix(vhash12(i + vec2(0., 1.)), vhash12(i + 1.), u.x), u.y); }
`

/* ---------------------------------------------------------- geometry kit */

export function heightfield(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  step: number,
  h: (x: number, z: number) => number,
): THREE.BufferGeometry {
  return finish(heightfieldJob(x0, x1, z0, z1, step, h))
}

/** `heightfield`, pausing between rows of samples. */
export function* heightfieldJob(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  step: number,
  h: (x: number, z: number) => number,
): Job<THREE.BufferGeometry> {
  const nx = Math.round((x1 - x0) / step)
  const nz = Math.round((z1 - z0) / step)
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz)
  g.rotateX(-Math.PI / 2)
  g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2)
  yield
  const pos = g.attributes['position'] as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    if (i % (nx + 1) === 0) yield
    pos.setY(i, h(pos.getX(i), pos.getZ(i)))
  }
  yield
  g.computeVertexNormals()
  g.deleteAttribute('uv')
  return g
}

/** Rejection-sample positions within bounds. */
export function scatter(
  rng: () => number,
  count: number,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  accept: (x: number, z: number) => boolean,
  maxTries = 40,
): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let tries = 0
  while (out.length < count && tries < count * maxTries) {
    tries++
    const x = x0 + rng() * (x1 - x0)
    const z = z0 + rng() * (z1 - z0)
    if (accept(x, z)) out.push([x, z])
  }
  return out
}

export function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = geos.map((g) => {
    const n = g.index ? g.toNonIndexed() : g
    for (const k of Object.keys(n.attributes))
      if (k !== 'position' && k !== 'normal' && k !== 'color') n.deleteAttribute(k)
    if (!n.attributes['normal']) n.computeVertexNormals()
    return n
  })
  const m = mergeGeometries(norm, false)
  if (!m) throw new Error('arena: merge failed')
  for (const g of geos) g.dispose()
  return m
}

/** Displace vertices of a geometry along normal by noise (organic rocks). */
export function jitter(
  g: THREE.BufferGeometry,
  amp: number,
  freq: number,
  seed: number,
): THREE.BufferGeometry {
  const pos = g.attributes['position'] as THREE.BufferAttribute
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const len = v.length() || 1
    const n = fbm2(v.x * freq + seed, v.z * freq + v.y * freq * 0.7 + seed * 1.3, 3) - 0.5
    v.multiplyScalar(1 + (n * amp) / len)
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  return g
}

export function instanced(
  ctx: Ctx,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: Array<{
    x: number
    y: number
    z: number
    s: number | THREE.Vector3
    ry?: number
    rx?: number
    rz?: number
    c?: THREE.Color
  }>,
  shadows: { cast: boolean; receive: boolean },
): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length))
  m.count = items.length
  const o = new THREE.Object3D()
  items.forEach((it, i) => {
    o.position.set(it.x, it.y, it.z)
    o.rotation.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0)
    if (typeof it.s === 'number') o.scale.setScalar(it.s)
    else o.scale.copy(it.s)
    o.updateMatrix()
    m.setMatrixAt(i, o.matrix)
    if (it.c) m.setColorAt(i, it.c)
  })
  m.instanceMatrix.needsUpdate = true
  if (m.instanceColor) m.instanceColor.needsUpdate = true
  m.castShadow = shadows.cast
  m.receiveShadow = shadows.receive
  m.computeBoundingSphere()
  m.frustumCulled = false
  ctx.root.add(m)
  return m
}

/* --------------------------------------------------------------- lights */

export function addSun(
  ctx: Ctx,
  color: THREE.ColorRepresentation,
  intensity: number,
  dir: THREE.Vector3,
  extent = 32,
): THREE.DirectionalLight {
  const l = new THREE.DirectionalLight(color, intensity)
  l.castShadow = true
  const size = ctx.high ? 2048 : 1024
  l.shadow.mapSize.set(size, size)
  const cam = l.shadow.camera
  cam.left = -extent
  cam.right = extent
  cam.top = extent
  cam.bottom = -extent
  cam.near = 1
  cam.far = 160
  l.shadow.bias = -0.0005
  l.shadow.normalBias = 0.04
  l.shadow.radius = 3
  ctx.root.add(l, l.target)
  const d = dir.clone().normalize().multiplyScalar(70)
  const texel = (extent * 2) / size
  ctx.updaters.push((_t, x, z) => {
    const sx = Math.round(x / texel) * texel
    const sz = Math.round(z / texel) * texel
    l.target.position.set(sx, 0, sz)
    l.position.set(sx + d.x, d.y, sz + d.z)
  })
  return l
}

/**
 * Coloured back light from beyond the far side of the frame. The camera looks
 * along -z, so it edges every silhouette against the ground. No shadows.
 */
export function addRim(
  ctx: Ctx,
  color: THREE.ColorRepresentation,
  intensity: number,
): THREE.DirectionalLight {
  const l = new THREE.DirectionalLight(color, intensity)
  l.position.set(0.35, 0.42, -1)
  ctx.root.add(l)
  return l
}

/* ------------------------------------------------------------ particles */

export interface ParticleOpts {
  readonly count: number
  readonly box: THREE.Vector3
  /** y of box bottom */
  readonly y0: number
  readonly vel: THREE.Vector3
  readonly size: THREE.Vector2
  readonly color: THREE.Color
  readonly opacity: number
  readonly mode: 'streak' | 'soft' | 'splash' | 'leaf'
  readonly jitter?: number
  readonly additive?: boolean
  /** optional rect mask (x0,z0,x1,z1) in world where particles may appear */
  readonly mask?: THREE.Vector4
  /** splash cycle rate */
  readonly rate?: number
  /** flicker / twinkle amount */
  readonly twinkle?: number
  readonly color2?: THREE.Color
}

export function particles(ctx: Ctx, o: ParticleOpts): THREE.Mesh {
  const base = new THREE.PlaneGeometry(1, 1)
  const geo = new THREE.InstancedBufferGeometry()
  geo.index = base.index
  geo.setAttribute('position', base.attributes['position'] as THREE.BufferAttribute)
  const seeds = new Float32Array(o.count * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = ctx.rng()
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4))
  geo.instanceCount = o.count
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: ctx.uTime,
      uPlayer: ctx.uPlayer,
      uFogColor: ctx.uFogColor,
      uFogDensity: ctx.uFogDensity,
      uBox: { value: o.box },
      uY0: { value: o.y0 },
      uVel: { value: o.vel },
      uSize: { value: o.size },
      uColor: { value: o.color },
      uColor2: { value: o.color2 ?? o.color },
      uOpacity: { value: o.opacity },
      uJitter: { value: o.jitter ?? 0 },
      uMask: { value: o.mask ?? new THREE.Vector4(-1e4, -1e4, 1e4, 1e4) },
      uRate: { value: o.rate ?? 1 },
      uTwinkle: { value: o.twinkle ?? 0 },
    },
    defines: { [`MODE_${o.mode.toUpperCase()}`]: 1 },
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec3 uPlayer; uniform vec3 uBox; uniform float uY0; uniform vec3 uVel; uniform vec2 uSize;
      uniform float uJitter; uniform vec4 uMask; uniform float uRate; uniform float uTwinkle;
      attribute vec4 aSeed;
      varying vec2 vUv; varying float vA; varying float vDepth; varying float vMix;
      float h11(float n){ return fract(sin(n) * 43758.5453); }
      void main(){
        vUv = position.xy + .5;
        vec3 c = vec3(uPlayer.x, uY0 + uBox.y * .5, uPlayer.z);
        vec3 lo = c - uBox * .5;
        float a = 1.;
        vMix = aSeed.w;
      #ifdef MODE_SPLASH
        float ph = uTime * uRate + aSeed.w * 7.;
        float cyc = floor(ph); float f = fract(ph);
        vec3 p = vec3(h11(aSeed.x * 91.7 + cyc * 13.1), 0., h11(aSeed.z * 53.3 + cyc * 7.7)) * uBox;
        p.xz = lo.xz + mod(p.xz - lo.xz, uBox.xz); p.y = uY0;
        float r = mix(.05, 1., f) * uSize.x;
        vec3 w = p + vec3(position.x, 0., -position.y) * r * 2.;
        a = (1. - f) * (1. - f);
        if (p.x < uMask.x || p.x > uMask.z || p.z < uMask.y || p.z > uMask.w) a = 0.;
        vUv = position.xy;
        vec4 mv = modelViewMatrix * vec4(w, 1.);
      #else
        float sp = .7 + .6 * aSeed.w;
        vec3 p = aSeed.xyz * uBox + uVel * uTime * sp;
        p += sin(uTime * vec3(.7, .9, .6) * (.5 + aSeed.w) + aSeed.w * 30.) * uJitter;
        p = lo + mod(p - lo, uBox);
        vec2 e = min(p.xz - lo.xz, lo.xz + uBox.xz - p.xz);
        a = smoothstep(0., 3., min(e.x, e.y));
        a *= smoothstep(0., .08, (p.y - lo.y) / uBox.y) * smoothstep(1., .85, (p.y - lo.y) / uBox.y);
        if (p.x < uMask.x || p.x > uMask.z || p.z < uMask.y || p.z > uMask.w) a = 0.;
        a *= 1. - uTwinkle * (.5 + .5 * sin(uTime * (2. + 3. * aSeed.y) + aSeed.x * 40.));
        #ifdef MODE_STREAK
          vec3 dir = normalize(uVel);
          vec4 va = viewMatrix * vec4(p, 1.);
          vec4 vb = viewMatrix * vec4(p - dir * uSize.y, 1.);
          vec2 d2 = vb.xy - va.xy; float L = length(d2); d2 = L > 1e-4 ? d2 / L : vec2(0., 1.);
          vec2 perp = vec2(-d2.y, d2.x);
          vec4 mv = mix(va, vb, position.y + .5); mv.xy += perp * position.x * uSize.x;
        #elif defined(MODE_LEAF)
          float ang = uTime * (1. + 2. * aSeed.y) + aSeed.z * 20.;
          vec3 q = vec3(position.x * uSize.x, position.y * uSize.y * cos(ang), position.y * uSize.y * sin(ang));
          float ca = cos(ang * .7 + aSeed.x * 6.), sa = sin(ang * .7 + aSeed.x * 6.);
          q.xz = mat2(ca, -sa, sa, ca) * q.xz;
          vec4 mv = viewMatrix * vec4(p + q, 1.);
        #else
          vec4 mv = viewMatrix * vec4(p, 1.);
          mv.xy += position.xy * uSize.x * (.6 + .8 * aSeed.y);
        #endif
      #endif
        vA = a; vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform vec3 uColor2; uniform float uOpacity; uniform vec3 uFogColor; uniform float uFogDensity;
      varying vec2 vUv; varying float vA; varying float vDepth; varying float vMix;
      void main(){
        float a = vA * uOpacity;
      #ifdef MODE_STREAK
        float w = 1. - abs(vUv.x * 2. - 1.); a *= w * w * smoothstep(0., .5, vUv.y) * (.4 + .6 * vUv.y);
      #elif defined(MODE_SPLASH)
        float r = length(vUv) * 2.; a *= smoothstep(.12, 0., abs(r - .85)) * step(r, 1.);
      #elif defined(MODE_LEAF)
        vec2 q = vUv * 2. - 1.; float d = length(vec2(q.x * 1.6, q.y)); a *= step(d, 1.);
      #else
        float d = length(vUv * 2. - 1.); a *= exp(-d * d * 4.) * step(d, 1.);
      #endif
        float fog = exp(-uFogDensity * uFogDensity * vDepth * vDepth);
        vec3 col = mix(uColor, uColor2, vMix);
      #ifdef MODE_LEAF
        col = mix(uFogColor, col, fog); a *= 1.;
      #else
        a *= fog;
      #endif
        if (a < .002) discard;
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
  if (o.mode === 'leaf') {
    mat.transparent = false
    mat.depthWrite = true
    mat.blending = THREE.NormalBlending
    mat.alphaTest = 0.5
  }
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  ctx.root.add(mesh)
  return mesh
}

/** A soft additive light shaft (god ray). */
export function lightShafts(
  ctx: Ctx,
  items: Array<{ x: number; z: number; w: number; h: number; tilt: number; ry: number }>,
  color: THREE.Color,
  strength: number,
): THREE.Mesh {
  const geos: THREE.BufferGeometry[] = []
  for (const it of items) {
    const g = new THREE.PlaneGeometry(it.w, it.h, 1, 1)
    g.translate(0, it.h / 2, 0)
    g.rotateZ(it.tilt)
    g.rotateY(it.ry)
    g.translate(it.x, 0, it.z)
    const n = g.attributes['position'] as THREE.BufferAttribute
    const uv = new Float32Array(n.count * 2)
    const src = g.attributes['uv'] as THREE.BufferAttribute
    for (let i = 0; i < n.count; i++) {
      uv[i * 2] = src.getX(i)
      uv[i * 2 + 1] = src.getY(i)
    }
    const seed = new Float32Array(n.count).fill(ctx.rng())
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
    geos.push(g)
  }
  const geo = mergeGeometries(geos, false)
  for (const g of geos) g.dispose()
  if (!geo) throw new Error('arena: shafts merge failed')
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: ctx.uTime, uColor: { value: color }, uK: { value: strength } },
    vertexShader: /* glsl */ `attribute float aSeed; varying vec2 vUv; varying float vS; void main(){ vUv = uv; vS = aSeed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: /* glsl */ `uniform float uTime; uniform vec3 uColor; uniform float uK; varying vec2 vUv; varying float vS;
      void main(){ float edge = smoothstep(0., .35, vUv.x) * smoothstep(1., .65, vUv.x);
        float band = .6 + .4 * sin(vUv.x * 9. + uTime * .3 + vS * 20.) * sin(vUv.x * 23. - uTime * .17);
        float fall = smoothstep(0., .25, vUv.y) * smoothstep(1., .4, vUv.y);
        float pulse = .75 + .25 * sin(uTime * .4 + vS * 10.);
        gl_FragColor = vec4(uColor * edge * band * fall * pulse * uK, 1.); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
  const m = new THREE.Mesh(geo, mat)
  m.renderOrder = 6
  ctx.root.add(m)
  return m
}

/** Simple procedural canvas texture. */
export function canvasTexture(
  size: number,
  draw: (g: CanvasRenderingContext2D, s: number) => void,
  srgb = true,
): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  if (!g) throw new Error('arena: no 2d context')
  draw(g, size)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  t.generateMipmaps = true
  return t
}
