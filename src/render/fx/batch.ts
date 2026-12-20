import * as THREE from 'three'

/** Billboard shapes understood by the sprite shader. */
export const S = { orb: 0, spark: 1, flare: 2, ring: 3, ghost: 4, shaft: 5, smoke: 6, soft: 7 } as const
/** Flat ground shapes understood by the decal shader. */
export const G = { pool: 0, ring: 1, pulse: 2, sigil: 3, scorch: 4, lane: 5, rush: 6 } as const

const NOISE = /* glsl */ `
float fxHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fxNoise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fxHash(i), fxHash(i + vec2(1.0, 0.0)), f.x), mix(fxHash(i + vec2(0.0, 1.0)), fxHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`

const OUTPUT = /* glsl */ `
#ifdef FX_NORMAL
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
#else
  gl_FragColor = vec4(col, 1.0);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Direct-to-canvas blending adds encoded colours. Compensate for bright
  // overlapping halos there, leaving the linear bloom target unchanged.
#if defined(TONE_MAPPING) && !defined(FX_NORMAL)
  float intensity = max(col.r, max(col.g, col.b));
  gl_FragColor.rgb *= mix(0.36, 0.90, smoothstep(0.02, 0.62, intensity));
#endif
`

const spriteVertex = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iAxis;
attribute vec4 iColor;
attribute vec4 iParam;
varying vec2 vQ;
varying float vRatio;
varying vec4 vColor;
varying vec4 vParam;
void main(){
  vec4 h = modelViewMatrix * vec4(iPos, 1.0);
  vec4 t = modelViewMatrix * vec4(iPos + iAxis, 1.0);
  vec2 d = h.xy - t.xy;
  float len = length(d);
  vec2 dir = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float hw = max(iParam.x, 1e-4);
  float halfLen = len * 0.5;
  vec3 mid = (h.xyz + t.xyz) * 0.5;
  vec3 p = mid + vec3(dir * (halfLen + hw) * position.x + perp * hw * position.y, 0.0);
  vRatio = halfLen / hw;
  vQ = vec2(position.x * (vRatio + 1.0), position.y);
  vColor = iColor;
  vParam = iParam;
  gl_Position = projectionMatrix * vec4(p, 1.0);
}
`

const spriteFragment = /* glsl */ `
uniform float uTime;
varying vec2 vQ;
varying float vRatio;
varying vec4 vColor;
varying vec4 vParam;
${NOISE}
void main(){
  float ax = max(abs(vQ.x) - vRatio, 0.0);
  float d = length(vec2(ax, vQ.y));
  if (d >= 1.0) discard;
  float along = vRatio > 0.001 ? clamp(vQ.x / (vRatio + 1.0) * 0.5 + 0.5, 0.0, 1.0) : 1.0;
  float trail = mix(1.0, along * along, vParam.z);
  int shape = int(vParam.y + 0.5);
  vec3 c = vColor.rgb;
  vec3 col;
  float alpha = 1.0;
  if (shape == 0) {
    float core = smoothstep(0.4, 0.0, d);
    float halo = pow(1.0 - d, 2.4);
    col = c * halo + mix(c, vec3(1.0), 0.82) * core * 1.7;
  } else if (shape == 1) {
    float a = pow(1.0 - d, 2.0);
    col = (c + vec3(pow(1.0 - d, 7.0)) * 0.9) * a;
  } else if (shape == 2) {
    float ang = vParam.w * 6.2831;
    vec2 u = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * vQ;
    float rays = exp(-abs(u.y) * 24.0) * (1.0 - abs(u.x)) + exp(-abs(u.x) * 24.0) * (1.0 - abs(u.y));
    float halo = pow(1.0 - d, 3.0);
    float core = smoothstep(0.32, 0.0, d);
    col = c * (halo + rays * 0.9) + vec3(core * 1.6);
  } else if (shape == 3) {
    float r = abs(d - 0.76);
    float ring = exp(-r * r * 700.0) + exp(-r * 16.0) * 0.2;
    float a = atan(vQ.y, vQ.x) / 6.2831 + vParam.w + uTime * 0.7;
    float seg = step(0.32, fract(a * 6.0));
    col = c * (ring * seg + pow(1.0 - d, 3.0) * 0.15);
  } else if (shape == 4) {
    float edge = smoothstep(0.3, 0.95, d) * smoothstep(1.0, 0.86, d);
    float scan = 0.5 + 0.5 * sin(gl_FragCoord.y * 1.6 - uTime * 40.0);
    float band = step(0.82, fxHash(vec2(floor(gl_FragCoord.y * 0.12), floor(uTime * 24.0) + vParam.w * 31.0)));
    col = c * (edge * 1.3 + 0.22 * (1.0 - d)) * (0.45 + 0.55 * scan) * (1.0 + band * 1.5);
  } else if (shape == 5) {
    float prof = exp(-vQ.y * vQ.y * 6.0);
    float n = fxNoise(vec2(vQ.x * 2.5 + uTime * 1.7, vParam.w * 9.0 + vQ.y));
    float n2 = fxNoise(vec2(vQ.x * 9.0 - uTime * 6.0, vParam.w * 3.0));
    col = c * prof * (0.35 + 0.9 * n * n2 + 0.3 * n) + vec3(exp(-vQ.y * vQ.y * 70.0)) * 0.55;
  } else if (shape == 6) {
    float n = fxNoise(vQ * 2.1 + vParam.w * 17.0) * 0.6 + fxNoise(vQ * 4.6 - vParam.w * 9.0 + uTime * 0.15) * 0.4;
    alpha = smoothstep(1.0, 0.1, d) * (0.35 + 0.85 * n);
    col = c * (0.75 + 0.5 * n);
  } else {
    col = c * pow(1.0 - d, 1.6);
  }
#ifdef FX_NORMAL
  alpha *= vColor.a * trail;
#else
  col *= vColor.a * trail;
#endif
${OUTPUT}
}
`

const decalVertex = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iColor;
attribute vec4 iParam;
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vParam;
varying float vSeed;
void main(){
  vSeed = fract(iPos.x * 1.37 + iPos.z * 2.11);
  // The CCW quad must face +Y when laid onto XZ.
  vec3 p = iPos;
  if (iParam.y >= 5.0) {
    // A warning starts at iPos. Pack length, shape, yaw and charge into
    // iParam; the entire strip stays on the floor, even at grazing angles.
    vec2 dir = vec2(sin(iParam.z), cos(iParam.z));
    float width = iParam.y > 5.5 ? 0.72 : 0.15;
    p.xz += dir * (0.5 - position.y * 0.5) * iParam.x + vec2(dir.y, -dir.x) * position.x * width;
  } else {
    p.xz += vec2(position.x, -position.y) * iParam.x;
  }
  vUv = position.xy;
  vColor = iColor;
  vParam = iParam;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`

const decalFragment = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vParam;
varying float vSeed;
${NOISE}
float band(float d, float at, float th){ return smoothstep(th, 0.0, abs(d - at)); }
void main(){
  float d = length(vUv);
  int shape = int(vParam.y + 0.5);
  if (shape < 5 && d >= 1.0) discard;
  float th = clamp(vParam.z, 0.004, 1.0);
  float ang = atan(vUv.y, vUv.x) / 6.28318 + 0.5;
  vec3 c = vColor.rgb;
  vec3 col;
  float alpha = 1.0;
  if (shape >= 5) {
    float along = 0.5 - vUv.y * 0.5;
    float side = abs(vUv.x);
    float progress = 1.0 - smoothstep(vParam.w, vParam.w + 0.05, along);
    float ink = (1.0 - side) * (1.0 - side);
    if (shape == 6) {
      // Chevrons point down a melee rush, distinct from projectile rays.
      float chevron = abs(fract((along * vParam.x + side * 0.55) / 1.45) - 0.5);
      ink = (1.0 - smoothstep(0.02, 0.13, chevron)) * (1.0 - smoothstep(0.65, 1.0, side));
    }
    col = mix(c, vec3(1.0, 0.48, 0.56), progress * 0.6) * ink * (0.42 + 0.86 * progress);
  } else if (shape == 0) {
    col = c * pow(1.0 - d, 2.2);
  } else if (shape == 1) {
    float r = abs(d - (1.0 - th));
    col = c * (smoothstep(th, 0.0, r) + exp(-r * 11.0) * 0.28 + 0.03);
  } else if (shape == 2) {
    float r = abs(d - (1.0 - th));
    float edge = smoothstep(th, 0.0, r);
    float seg = step(0.22, fract(ang * 56.0 + vParam.w));
    vec2 cell = floor(vUv * 18.0);
    float bits = step(0.62, fxHash(cell + floor(uTime * 18.0)));
    float wash = smoothstep(0.25, 1.0, d) * (1.0 - smoothstep(1.0 - th * 0.5, 1.0, d));
    float grid = max(step(0.9, fract(vUv.x * 18.0)), step(0.9, fract(vUv.y * 18.0)));
    col = c * (edge * (0.5 + 0.8 * seg) + exp(-r * 9.0) * 0.35 + wash * (bits * 0.4 + grid * 0.18));
  } else if (shape == 3) {
    float rot = uTime * 0.25;
    float outer = band(d, 0.95, 0.025) * step(0.18, fract((ang + rot) * 12.0));
    float inner = band(d, 0.62, 0.018) * step(0.5, fract((ang - rot * 1.7) * 3.0 + 0.25));
    float ticks = band(d, 0.8, 0.07) * step(0.86, fract((ang - rot * 0.5) * 40.0));
    float prog = band(d, 0.8, 0.03) * step(ang, vParam.w) * 1.6;
    float glitch = step(0.94, fxHash(vec2(floor(d * 30.0), floor(uTime * 12.0))));
    float core = pow(1.0 - d, 6.0) * 0.6;
    col = c * (outer + inner * 0.8 + ticks * 0.7 + core + glitch * 0.25) + vec3(0.9, 1.0, 1.0) * prog;
  } else {
    float n = fxNoise(vUv * 4.0 + vSeed * 13.0) * 0.7 + fxNoise(vUv * 11.0 - vSeed * 7.0) * 0.3;
    alpha = smoothstep(1.0, 0.15, d) * (0.55 + 0.45 * n) * vColor.a;
    float ember = smoothstep(0.55, 0.0, d) * smoothstep(0.55, 0.9, n);
    col = c + vec3(1.0, 0.25, 0.1) * ember * vParam.w;
  }
#ifndef FX_NORMAL
  col *= vColor.a;
#endif
${OUTPUT}
}
`

const baseQuad = (): THREE.InstancedBufferGeometry => {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  )
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

const instanced = (
  g: THREE.InstancedBufferGeometry,
  name: string,
  n: number,
  size: number,
): THREE.InstancedBufferAttribute => {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size)
  a.setUsage(THREE.DynamicDrawUsage)
  g.setAttribute(name, a)
  return a
}

export interface Blend {
  normal: boolean
  depthTest: boolean
}

const material = (
  vertexShader: string,
  fragmentShader: string,
  uTime: { value: number },
  blend: Blend,
): THREE.ShaderMaterial => {
  const m = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { uTime },
    transparent: true,
    depthWrite: false,
    depthTest: blend.depthTest,
  })
  if (blend.normal) {
    m.defines = { FX_NORMAL: 1 }
    m.blending = THREE.NormalBlending
  } else {
    m.blending = THREE.CustomBlending
    m.blendSrc = THREE.OneFactor
    m.blendDst = THREE.OneFactor
    m.blendEquation = THREE.AddEquation
  }
  return m
}

abstract class Batch {
  readonly mesh: THREE.Mesh
  count = 0
  protected readonly geometry: THREE.InstancedBufferGeometry
  protected readonly attrs: THREE.InstancedBufferAttribute[] = []

  readonly capacity: number

  constructor(capacity: number, mat: THREE.ShaderMaterial, order: number) {
    this.capacity = capacity
    this.geometry = baseQuad()
    this.mesh = new THREE.Mesh(this.geometry, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = order
    this.mesh.matrixAutoUpdate = false
  }

  begin(): void {
    this.count = 0
  }

  flush(): void {
    for (const a of this.attrs) {
      a.clearUpdateRanges()
      if (this.count > 0) a.addUpdateRange(0, this.count * a.itemSize)
      a.needsUpdate = true
    }
    this.geometry.instanceCount = this.count
    this.mesh.visible = this.count > 0
  }

  dispose(): void {
    this.mesh.removeFromParent()
    this.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}

/** Camera facing capsules/orbs. Head at (x,y,z), tail at head + axis. */
export class Sprites extends Batch {
  private readonly pos: Float32Array
  private readonly axis: Float32Array
  private readonly color: Float32Array
  private readonly param: Float32Array

  constructor(capacity: number, uTime: { value: number }, blend: Blend, order: number) {
    super(capacity, material(spriteVertex, spriteFragment, uTime, blend), order)
    const g = this.geometry
    const p = instanced(g, 'iPos', capacity, 3)
    const a = instanced(g, 'iAxis', capacity, 3)
    const c = instanced(g, 'iColor', capacity, 4)
    const q = instanced(g, 'iParam', capacity, 4)
    this.attrs.push(p, a, c, q)
    this.pos = p.array as Float32Array
    this.axis = a.array as Float32Array
    this.color = c.array as Float32Array
    this.param = q.array as Float32Array
  }

  push(
    x: number,
    y: number,
    z: number,
    ax: number,
    ay: number,
    az: number,
    r: number,
    g: number,
    b: number,
    intensity: number,
    halfWidth: number,
    shape: number,
    tail: number,
    seed: number,
  ): void {
    if (this.count >= this.capacity || intensity <= 0.002 || halfWidth <= 0) return
    const i = this.count++
    const i3 = i * 3
    const i4 = i * 4
    this.pos[i3] = x
    this.pos[i3 + 1] = y
    this.pos[i3 + 2] = z
    this.axis[i3] = ax
    this.axis[i3 + 1] = ay
    this.axis[i3 + 2] = az
    this.color[i4] = r
    this.color[i4 + 1] = g
    this.color[i4 + 2] = b
    this.color[i4 + 3] = intensity
    this.param[i4] = halfWidth
    this.param[i4 + 1] = shape
    this.param[i4 + 2] = tail
    this.param[i4 + 3] = seed
  }
}

/** Flat discs on the ground plane. */
export class Decals extends Batch {
  private readonly pos: Float32Array
  private readonly color: Float32Array
  private readonly param: Float32Array

  constructor(capacity: number, uTime: { value: number }, blend: Blend, order: number) {
    const m = material(decalVertex, decalFragment, uTime, blend)
    m.polygonOffset = true
    m.polygonOffsetFactor = -2
    m.polygonOffsetUnits = -4
    super(capacity, m, order)
    const g = this.geometry
    const p = instanced(g, 'iPos', capacity, 3)
    const c = instanced(g, 'iColor', capacity, 4)
    const q = instanced(g, 'iParam', capacity, 4)
    this.attrs.push(p, c, q)
    this.pos = p.array as Float32Array
    this.color = c.array as Float32Array
    this.param = q.array as Float32Array
  }

  push(
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    intensity: number,
    radius: number,
    shape: number,
    thickness: number,
    extra: number,
  ): void {
    if (this.count >= this.capacity || intensity <= 0.002 || radius <= 0) return
    const i = this.count++
    const i3 = i * 3
    const i4 = i * 4
    this.pos[i3] = x
    this.pos[i3 + 1] = y
    this.pos[i3 + 2] = z
    this.color[i4] = r
    this.color[i4 + 1] = g
    this.color[i4 + 2] = b
    this.color[i4 + 3] = intensity
    this.param[i4] = radius
    this.param[i4 + 1] = shape
    this.param[i4 + 2] = thickness
    this.param[i4 + 3] = extra
  }
}
