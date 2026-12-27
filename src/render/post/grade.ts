import * as T from 'three'
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import type { Look } from './looks.ts'

/** Concurrent screen-space shock rings. */
const RINGS = 4
/** Ring life in seconds and its thickness as a share of the ring radius. */
const LIFE = 0.62
const WIDTH = 0.3
/** Peak UV displacement of a full strength ring, in screen heights. */
const REFRACTION = 0.016

const vertexShader = /* glsl */ `
precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

// One pass, no extra targets: refraction rings and hurt aberration move the
// lookup, then ACES, sRGB, grade, atmosphere, vignette, damage and grain.
const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform float uAspect;
uniform vec4 uRing[${RINGS}];
uniform vec2 uRingShape[${RINGS}];
uniform float uRefraction;
uniform float uAberration;
uniform float uSharpen;
uniform vec3 uShadows;
uniform vec3 uHighlights;
uniform float uContrast;
uniform float uBlack;
uniform float uSaturation;
uniform vec3 uHaze;
uniform float uHazeAmount;
uniform float uVignette;
uniform float uHurt;
uniform float uLow;
uniform float uPulse;
uniform float uGrain;
uniform float uSeed;
varying vec2 vUv;

#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec2 uv = vUv;
  // Screen in height units, so rings stay round on any aspect.
  vec2 s = vec2(uv.x * uAspect, uv.y);
  vec2 shift = vec2(0.0);
  float crest = 0.0;
  for (int i = 0; i < ${RINGS}; i++) {
    vec4 ring = uRing[i];
    if (ring.w <= 0.0) continue;
    vec2 d = s - ring.xy;
    vec2 e = vec2(d.x * uRingShape[i].x, d.y);
    float dist = length(e);
    float x = (dist - ring.z) / uRingShape[i].y;
    float g = exp(-x * x);
    // Derivative of a gaussian: a lens bead that pulls inward behind the
    // front and pushes outward ahead of it.
    shift += (d / max(dist, 1e-4)) * (-x * g * 2.33) * ring.w;
    crest += g * ring.w;
  }
  shift *= uRefraction;
  uv -= vec2(shift.x / uAspect, shift.y);

  // Lateral aberration: zero at the centre, growing to the frame edge.
  vec2 fromCentre = vUv - 0.5;
  float ca = uAberration * dot(fromCentre, fromCentre) * 4.0 + crest * uRefraction * 0.35;
  vec3 c;
  if (ca > 0.00005) {
    vec2 dir = normalize(fromCentre + shift + 1e-5) * ca;
    c.r = texture2D(tDiffuse, uv + dir).r;
    c.g = texture2D(tDiffuse, uv).g;
    c.b = texture2D(tDiffuse, uv - dir).b;
  } else {
    c = texture2D(tDiffuse, uv).rgb;
  }

  // Luminance unsharp mask in a compressed domain so bright bullets do not ring.
  vec3 n = texture2D(tDiffuse, uv + vec2(uTexel.x, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(uTexel.x, 0.0)).rgb
    + texture2D(tDiffuse, uv + vec2(0.0, uTexel.y)).rgb + texture2D(tDiffuse, uv - vec2(0.0, uTexel.y)).rgb;
  float lc = luma(c), ln = luma(n) * 0.25;
  float detail = clamp(lc / (1.0 + lc) - ln / (1.0 + ln), -0.06, 0.06);

  c = ACESFilmicToneMapping(c * (1.0 + crest * 0.12));
  c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
  c += detail * uSharpen;

  // Grade: split tone, contrast around mid grey, black point, saturation.
  float y = luma(c);
  c += uShadows * (1.0 - smoothstep(0.0, 0.55, y)) + uHighlights * smoothstep(0.3, 1.0, y);
  c = (c - 0.45) * uContrast + 0.45;
  // Soft black point: deepens the toe without clipping it, so dark
  // silhouettes keep their shape against darker ground.
  c = max(c, 0.0);
  c = c * c / (c + uBlack) * (1.0 + uBlack);
  y = luma(c);
  float sat = uSaturation * (1.0 - 0.45 * uLow);
  c = mix(vec3(y), c, sat);

  // Top-down camera: the top of the frame is the far ground. Lay atmosphere there.
  float far = smoothstep(0.42, 1.05, vUv.y);
  c = mix(c, uHaze, far * far * uHazeAmount);

  // Vignette, wider and beating with the heart at low integrity.
  vec2 v = fromCentre * vec2(1.0, 0.82);
  float r = dot(v, v) * 4.0;
  float vig = uVignette + uLow * (0.18 + 0.22 * uPulse);
  c *= 1.0 - vig * smoothstep(0.25, 1.35, r);
  float edge = smoothstep(0.45, 1.5, r);
  c = mix(c, vec3(0.55, 0.03, 0.05), clamp(edge * (uHurt * 0.7 + uLow * (0.18 + 0.4 * uPulse)), 0.0, 0.8));

  // Film grain, strongest in the mid tones where it reads as texture, not noise.
  float grain = hash12(gl_FragCoord.xy + uSeed) - 0.5;
  c += grain * uGrain * (0.35 + 2.6 * y * (1.0 - y));

  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`

interface Shock {
  x: number
  z: number
  radius: number
  strength: number
  age: number
}

/**
 * Final pass of the high profile, replacing `OutputPass`. Its small state
 * object is fed by world events: `shock`, `hurt`, `vitals`, then `update`
 * once per drawn frame.
 */
export class GradePass extends Pass {
  readonly uniforms
  private readonly material: T.RawShaderMaterial
  private readonly quad: FullScreenQuad
  private readonly shocks: Shock[] = []
  private readonly point = new T.Vector3()
  private hurtLevel = 0
  private low = 0
  private time = 0
  private size = new T.Vector2(1, 1)

  private readonly reduced: { readonly matches: boolean }

  constructor(look: Look, reduced: { readonly matches: boolean }) {
    super()
    this.reduced = reduced
    this.needsSwap = false
    this.uniforms = {
      tDiffuse: { value: null as T.Texture | null },
      toneMappingExposure: { value: look.exposure },
      uTexel: { value: new T.Vector2(1, 1) },
      uAspect: { value: 1 },
      uRing: { value: Array.from({ length: RINGS }, () => new T.Vector4()) },
      uRingShape: { value: Array.from({ length: RINGS }, () => new T.Vector2(1, 1)) },
      uRefraction: { value: REFRACTION },
      uAberration: { value: 0 },
      uSharpen: { value: 0.35 },
      uShadows: { value: new T.Vector3(...look.shadows) },
      uHighlights: { value: new T.Vector3(...look.highlights) },
      uContrast: { value: look.contrast },
      uBlack: { value: look.black },
      uSaturation: { value: look.saturation },
      uHaze: { value: new T.Vector3(...look.haze) },
      uHazeAmount: { value: look.hazeAmount },
      uVignette: { value: look.vignette },
      uHurt: { value: 0 },
      uLow: { value: 0 },
      uPulse: { value: 0 },
      uGrain: { value: 0.028 },
      uSeed: { value: 0 },
    }
    this.material = new T.RawShaderMaterial({
      name: 'CinematicGrade',
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    })
    this.quad = new FullScreenQuad(this.material)
  }

  /** World-space impact; `radius` in world units, `strength` 0..1. */
  shock(x: number, z: number, radius: number, strength: number) {
    if (strength <= 0) return
    let slot = this.shocks.length < RINGS ? undefined : 0
    // Replace the most spent ring when all four are busy.
    if (slot !== undefined)
      for (let i = 1; i < this.shocks.length; i++)
        if (this.energy(this.shocks[i]!) < this.energy(this.shocks[slot]!)) slot = i
    const shock = { x, z, radius, strength: Math.min(1, strength), age: 0 }
    if (slot === undefined) this.shocks.push(shock)
    else if (this.energy(this.shocks[slot]!) < shock.strength) this.shocks[slot] = shock
  }

  /** Local pilot took damage; `amount` is the share of max integrity, 0..1. */
  hurt(amount: number) {
    this.hurtLevel = Math.min(1, Math.max(this.hurtLevel, 0.45 + amount * 4))
  }

  /** Integrity fraction of the local pilot. */
  vitals(fraction: number) {
    this.low = fraction <= 0 ? 1 : T.MathUtils.clamp((0.32 - fraction) / 0.2, 0, 1)
  }

  update(dt: number, camera: T.Camera) {
    const reduced = this.reduced.matches
    const u = this.uniforms
    this.time += dt
    this.hurtLevel *= Math.exp(-dt * 5.5)
    u.uHurt.value = this.hurtLevel
    u.uAberration.value = reduced ? 0 : this.hurtLevel * 0.006
    u.uLow.value += (this.low - u.uLow.value) * (1 - Math.exp(-dt * 3))
    // Heartbeat near 70 bpm: a strong beat and a softer echo.
    const beat = this.time % 0.86
    u.uPulse.value = reduced
      ? 0.5
      : Math.exp(-(((beat - 0.08) / 0.07) ** 2)) + 0.6 * Math.exp(-(((beat - 0.32) / 0.08) ** 2))
    u.uSeed.value = reduced ? 0 : (Math.floor(this.time * 24) % 64) * 17.3
    u.uRefraction.value = reduced ? REFRACTION * 0.2 : REFRACTION
    const aspect = this.size.x / this.size.y
    u.uAspect.value = aspect
    let n = 0
    for (let i = this.shocks.length - 1; i >= 0; i--) {
      const s = this.shocks[i]!
      s.age += dt / LIFE
      if (s.age >= 1) this.shocks.splice(i, 1)
    }
    for (const s of this.shocks) {
      // Fast start, slow settle, fading as it grows.
      const grow = 1 - (1 - s.age) ** 3
      const radius = Math.max(0.3, s.radius * grow)
      const c = this.project(s.x, s.z, camera, aspect)
      if (!c) continue
      const cx = c.x,
        cy = c.y
      const rx = this.project(s.x + radius, s.z, camera, aspect)
      const rz = this.project(s.x, s.z + radius, camera, aspect)
      if (!rx || !rz) continue
      const sx = Math.hypot(rx.x - cx, rx.y - cy)
      const sy = Math.hypot(rz.x - cx, rz.y - cy)
      if (
        sy < 1e-4 ||
        Math.abs(cx - aspect / 2) > aspect / 2 + sx * 1.3 ||
        Math.abs(cy - 0.5) > 0.5 + sy * 1.3
      )
        continue
      u.uRing.value[n]!.set(cx, cy, sy, this.energy(s))
      u.uRingShape.value[n]!.set(sy / Math.max(sx, 1e-4), Math.max(0.006, sy * WIDTH))
      n++
    }
    for (; n < RINGS; n++) u.uRing.value[n]!.w = 0
  }

  private energy(s: Shock) {
    return s.strength * (1 - s.age) ** 2
  }

  private project(x: number, z: number, camera: T.Camera, aspect: number) {
    const p = this.point.set(x, 0.4, z).project(camera)
    if (p.z > 1) return undefined
    return { x: ((p.x + 1) / 2) * aspect, y: (p.y + 1) / 2 }
  }

  override setSize(width: number, height: number) {
    this.size.set(width, height)
    this.uniforms.uTexel.value.set(1 / width, 1 / height)
  }

  override render(
    renderer: T.WebGLRenderer,
    writeBuffer: T.WebGLRenderTarget,
    readBuffer: T.WebGLRenderTarget,
  ) {
    this.uniforms.tDiffuse.value = readBuffer.texture
    this.uniforms.toneMappingExposure.value = renderer.toneMappingExposure
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    this.quad.render(renderer)
  }

  override dispose() {
    this.material.dispose()
    this.quad.dispose()
  }
}
