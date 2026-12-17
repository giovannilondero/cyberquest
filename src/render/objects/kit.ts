import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const _p = new T.Vector3()
const _q = new T.Quaternion()
const _e = new T.Euler()
const _s = new T.Vector3()

/** Translation, YXZ euler rotation (yaw applied last) and scale in one matrix. */
export function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return setMat(new T.Matrix4(), x, y, z, rx, ry, rz, sx, sy, sz)
}

/** Same as mat() but writes into an existing matrix (no per-frame allocation). */
export function setMat(
  out: T.Matrix4,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = sx,
  sz = sx,
) {
  return out.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz))
}

export const box = (w: number, h: number, d: number) => new T.BoxGeometry(w, h, d)
export const cyl = (rt: number, rb: number, h: number, seg = 16, open = false) =>
  new T.CylinderGeometry(rt, rb, h, seg, 1, open)
export const torus = (r: number, tube: number, radial = 6, tubular = 32, arc = Math.PI * 2) =>
  new T.TorusGeometry(r, tube, radial, tubular, arc)

/**
 * Collects primitives with a per-part vertex colour and merges them into one geometry,
 * so a whole detailed prop costs one draw call per material.
 */
export class Kit {
  private parts: T.BufferGeometry[] = []
  add(g: T.BufferGeometry, color: number, m?: T.Matrix4, gain = 1): this {
    const geo = g.index ? g.toNonIndexed() : g
    if (geo !== g) g.dispose()
    if (m) geo.applyMatrix4(m)
    const c = new T.Color(color)
    const n = geo.getAttribute('position').count
    const arr = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r * gain
      arr[i * 3 + 1] = c.g * gain
      arr[i * 3 + 2] = c.b * gain
    }
    geo.setAttribute('color', new T.BufferAttribute(arr, 3))
    for (const name of Object.keys(geo.attributes))
      if (name !== 'position' && name !== 'normal' && name !== 'color') geo.deleteAttribute(name)
    this.parts.push(geo)
    return this
  }
  /** Alternating yellow/black blocks along local X, centred at (x,y,z), rotated by ry. */
  hazard(w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): this {
    const n = Math.max(2, Math.round(w / 0.22))
    const sw = w / n
    for (let i = 0; i < n; i++) {
      const lx = -w / 2 + sw * (i + 0.5)
      this.add(
        box(sw, h, d),
        i % 2 ? 0x15161a : 0xf2b705,
        mat(x + Math.cos(ry) * lx, y, z - Math.sin(ry) * lx, 0, ry, 0),
      )
    }
    return this
  }
  build(after?: T.Matrix4): T.BufferGeometry {
    const g = mergeGeometries(this.parts, false)
    for (const p of this.parts) p.dispose()
    this.parts = []
    if (!g) throw new Error('objects: empty kit')
    if (after) g.applyMatrix4(after)
    g.computeBoundingSphere()
    return g
  }
}

/** Instanced flat ground rings: zones, progress arcs, pickup halos, life gauges, sigils. */
export const RING = { zone: 0, halo: 1, life: 2, sigil: 3, storm: 4, fire: 5 } as const

const decalVert = /* glsl */ `
attribute vec4 aRing; // radius, progress, style, seed
attribute vec3 aColor;
varying vec2 vP;
varying vec4 vR;
varying vec3 vC;
void main() {
  float s = aRing.x + 1.0;
  vec3 p = vec3(position.x * s, 0.0, position.z * s);
  vP = p.xz; vR = aRing; vC = aColor;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
}`

const decalFrag = /* glsl */ `
uniform float uTime;
varying vec2 vP;
varying vec4 vR;
varying vec3 vC;
#define TAU 6.2831853
float band(float d, float a, float b) {
  float w = max(fwidth(d), 0.001);
  return smoothstep(a - w, a + w, d) * (1.0 - smoothstep(b - w, b + w, d));
}
void main() {
  float d = length(vP);
  float r = vR.x, prog = vR.y, style = vR.z, seed = vR.w;
  // 0 at screen-top (-Z), growing clockwise as seen from the camera.
  float u = fract(atan(vP.x, -vP.y) / TAU + 1.0);
  float a = 0.0;
  if (style > 4.5) {
    float flame = sin(u*TAU*13. + d*5. - uTime*7.) * sin(u*TAU*7. - d*4. - uTime*6.);
    float embers = 0.5 + 0.5*sin(d*21. - uTime*5. + 3.*flame);
    a = (1.-smoothstep(r-.55,r,d + .25*flame))*(.21 + .23*flame + .2*embers);
    a += band(d,r-.22+.12*flame,r-.08+.12*flame)*.8;
    a *= 1.-smoothstep(.85,1.,prog);
  } else if (style > 3.5) {
    float countdown = r * (1.-prog);
    float dash = step(.42,fract(u*30. - uTime*.3));
    a = band(d,r-.12,r+.04) + dash*band(d,r+.14,r+.33);
    a += band(d,countdown-.09,countdown+.09)*1.5;
    a += step(d,r) * (.06+prog*prog*.21);
  } else if (style < 0.5) {
    float rim = band(d, r - 0.07, r + 0.07);
    float track = band(d, r + 0.2, r + 0.48);
    float arc = track * step(u, prog);
    float head = track * (1.0 - smoothstep(0.0, 0.012, abs(u - prog))) * step(0.001, prog) * step(prog, 0.999);
    float dash = band(d, r + 0.6, r + 0.68) * step(0.45, fract(u * 40.0 - uTime * 0.3));
    float inside = 1.0 - step(r, d);
    float fill = inside * (0.025 + 0.09 * smoothstep(r * 0.5, r, d));
    float sweep = inside * pow(fract(u - uTime * 0.18), 14.0) * 0.16;
    float ticks = band(d, r - 0.38, r - 0.16) * step(0.9, fract(u * 12.0));
    a = rim * 0.95 + track * 0.16 + arc * 1.0 + head * 1.5 + dash * 0.6 + fill + sweep + ticks * 0.7;
  } else if (style < 1.5) {
    float pulse = 0.78 + 0.22 * sin(uTime * 4.0 + seed * 6.3);
    float rim = band(d, r - 0.045, r + 0.045);
    float notch = band(d, r + 0.1, r + 0.19) * step(0.78, fract(u * 3.0 + uTime * 0.45 + seed));
    float glow = (1.0 - smoothstep(0.0, r, d)) * 0.42;
    a = (rim + notch * 0.9 + glow) * pulse;
  } else if (style < 2.5) {
    float track = band(d, r - 0.08, r + 0.08);
    float seg = step(0.14, fract(u * 24.0));
    float low = step(prog, 0.25) * (0.5 + 0.5 * sin(uTime * 14.0));
    a = track * seg * (0.18 + (0.85 + low * 0.6) * step(u, prog)) + (1.0 - smoothstep(0.0, r, d)) * 0.12;
  } else {
    float pulse = 0.65 + 0.35 * sin(uTime * 3.0);
    float r1 = band(d, r - 0.11, r + 0.11);
    float r2 = band(d, r * 0.7 - 0.06, r * 0.7 + 0.06);
    float runes = band(d, r * 0.78, r * 0.92) * step(0.5, fract(u * 16.0 + uTime * 0.25)) * step(0.15, fract(u * 64.0));
    float spokes = (1.0 - smoothstep(0.0, 0.02, abs(fract(u * 5.0 - uTime * 0.08) - 0.5))) * step(d, r * 0.7);
    float inner = (1.0 - smoothstep(0.0, r * 0.7, d)) * 0.3;
    float wave = band(d, fract(uTime * 0.6) * r, fract(uTime * 0.6) * r + 0.18) * (1.0 - fract(uTime * 0.6));
    a = (r1 + r2 * 0.8 + runes * 0.75 + spokes * 0.6 + inner) * pulse + wave * 0.8;
  }
  gl_FragColor = vec4(vC * a, 1.0);
  #include <colorspace_fragment>
}`

export class Decals {
  readonly mesh: T.InstancedMesh
  private ring: T.InstancedBufferAttribute
  private color: T.InstancedBufferAttribute
  private m = new T.Matrix4()
  private n = 0
  readonly uTime = { value: 0 }
  private cap: number
  constructor(root: T.Object3D, cap: number) {
    this.cap = cap
    const geo = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    this.ring = new T.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(T.DynamicDrawUsage)
    this.color = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(T.DynamicDrawUsage)
    geo.setAttribute('aRing', this.ring)
    geo.setAttribute('aColor', this.color)
    const mat = new T.ShaderMaterial({
      vertexShader: decalVert,
      fragmentShader: decalFrag,
      uniforms: { uTime: this.uTime },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      toneMapped: false,
    })
    this.mesh = new T.InstancedMesh(geo, mat, cap)
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
    this.mesh.count = 0
    root.add(this.mesh)
  }
  begin() {
    this.n = 0
  }
  push(
    x: number,
    z: number,
    radius: number,
    progress: number,
    style: number,
    color: T.Color,
    gain = 1,
    seed = 0,
  ) {
    if (this.n >= this.cap) return
    const i = this.n++
    this.m.makeTranslation(x, 0.035 + i * 0.0004, z)
    this.mesh.setMatrixAt(i, this.m)
    this.ring.setXYZW(i, radius, progress, style, seed)
    this.color.setXYZ(i, color.r * gain, color.g * gain, color.b * gain)
  }
  end() {
    this.mesh.count = this.n
    this.mesh.instanceMatrix.needsUpdate = true
    this.ring.needsUpdate = true
    this.color.needsUpdate = true
  }
}

/** Instanced emissive boxes coloured per instance (hp bars, light strips). */
export class Bars {
  readonly mesh: T.InstancedMesh
  private n = 0
  private cap: number
  constructor(root: T.Object3D, cap: number) {
    this.cap = cap
    this.mesh = new T.InstancedMesh(
      new T.BoxGeometry(1, 1, 1),
      new T.MeshBasicMaterial({ toneMapped: false }),
      cap,
    )
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.setColorAt(0, new T.Color(1, 1, 1))
    this.mesh.instanceColor?.setUsage(T.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    root.add(this.mesh)
  }
  begin() {
    this.n = 0
  }
  push(m: T.Matrix4, color: T.Color) {
    if (this.n >= this.cap) return
    this.mesh.setMatrixAt(this.n, m)
    this.mesh.setColorAt(this.n, color)
    this.n++
  }
  end() {
    this.mesh.count = this.n
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }
}

const screenVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

const screenFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uProg;
varying vec2 vUv;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  vec2 uv = vUv;
  float y = (uv.y + uTime * 0.32) * 11.0;
  float row = floor(y);
  float h = hash(row);
  float ly = fract(y);
  float text = step(0.3, ly) * step(ly, 0.72) * step(0.08, uv.x) * step(uv.x, 0.12 + 0.75 * h) * step(0.3, uv.y) * step(uv.y, 0.92);
  float chars = step(0.28, fract(uv.x * 34.0 + h * 9.0));
  float bar = step(0.07, uv.x) * step(uv.x, 0.93) * step(0.07, uv.y) * step(uv.y, 0.2);
  float fill = bar * step(uv.x, 0.07 + 0.86 * uProg);
  float frame = 1.0 - step(0.025, uv.x) * step(uv.x, 0.975) * step(0.035, uv.y) * step(uv.y, 0.965);
  float scan = 0.82 + 0.18 * sin(uv.y * 140.0 - uTime * 9.0);
  float blink = step(0.5, fract(uTime * 2.0));
  float cursor = step(0.88, uv.x) * step(uv.x, 0.92) * step(0.8, uv.y) * step(uv.y, 0.88) * blink;
  vec3 c = uColor * (0.1 + text * chars * 0.85 + bar * 0.22 + fill * 1.4 + frame * 0.9 + cursor) * scan;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`

export function screenMaterial(color: T.Color) {
  return new T.ShaderMaterial({
    vertexShader: screenVert,
    fragmentShader: screenFrag,
    uniforms: { uColor: { value: color.clone() }, uTime: { value: 0 }, uProg: { value: 0 } },
    toneMapped: false,
  })
}
