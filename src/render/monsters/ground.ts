// Ground decals for every monster: a soft contact shadow that anchors the
// creature to the floor, and an additive attack telegraph (outer ring,
// filling disc and rotating ticks) that grows with charge.

import {
  AdditiveBlending,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  type Color,
  type Scene,
} from 'three'

const VERT = /* glsl */ `
attribute vec4 aDecal;
varying vec2 vP;
varying vec4 vDecal;
void main() {
  vP = position.xz;
  vDecal = aDecal;
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
  p = instanceMatrix * p;
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * p;
}
`

const SHADOW_FRAG = /* glsl */ `
varying vec2 vP;
varying vec4 vDecal;
void main() {
  float d = length(vP);
  float a = (1.0 - smoothstep(0.15, 1.0, d)) * vDecal.w;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * 0.72);
}
`

const TELE_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vP;
varying vec4 vDecal;
void main() {
  float c = vDecal.w;
  float d = length(vP);
  if (d > 1.0) discard;
  float ang = atan(vP.y, vP.x);
  float rim = 1.0 - smoothstep(0.0, 0.035, abs(d - 0.93));
  float ticks = step(0.5, fract(ang * 3.8197 + uTime * (0.6 + c * 2.5))) * (1.0 - smoothstep(0.0, 0.06, abs(d - 0.82)));
  float front = 1.0 - smoothstep(0.0, 0.04, abs(d - c * 0.93));
  float fill = step(d, c * 0.93) * (0.03 + 0.06 * c) * (0.6 + 0.4 * sin(d * 30.0 - uTime * 8.0));
  float a = (rim * (0.3 + 0.5 * c) + ticks * 0.35 * c + front * 0.7 + fill) * smoothstep(0.0, 0.12, c);
  gl_FragColor = vec4(vDecal.rgb * a * (0.6 + c * 0.6), 1.0);
}
`

export class GroundFx {
  private readonly shadow: InstancedMesh
  private readonly tele: InstancedMesh
  private readonly shadowData: InstancedBufferAttribute
  private readonly teleData: InstancedBufferAttribute
  private readonly geo: PlaneGeometry
  private readonly teleGeo: PlaneGeometry
  private readonly time = { value: 0 }
  private readonly m = new Matrix4()
  private ns = 0
  private nt = 0
  private ax = 0
  private az = 0
  private readonly scene: Scene
  private readonly cap: number

  constructor(scene: Scene, cap: number) {
    this.scene = scene
    this.cap = cap
    this.geo = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    this.teleGeo = this.geo.clone()
    this.shadowData = new InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(DynamicDrawUsage)
    this.teleData = new InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(DynamicDrawUsage)
    this.geo.setAttribute('aDecal', this.shadowData)
    this.teleGeo.setAttribute('aDecal', this.teleData)
    const shadowMat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SHADOW_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    const teleMat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: TELE_FRAG,
      uniforms: { uTime: this.time },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    this.shadow = new InstancedMesh(this.geo, shadowMat, cap)
    this.tele = new InstancedMesh(this.teleGeo, teleMat, cap)
    for (const m of [this.shadow, this.tele]) {
      m.instanceMatrix.setUsage(DynamicDrawUsage)
      m.frustumCulled = false
      m.count = 0
      m.name = 'monster-decals'
      scene.add(m)
    }
    this.shadow.renderOrder = -2
    this.tele.renderOrder = -1
  }

  /** `ax, az`: floating-origin anchor; decals are stored relative to it. */
  begin(time: number, ax = 0, az = 0): void {
    this.time.value = time
    this.ns = 0
    this.nt = 0
    this.ax = ax
    this.az = az
  }

  shadowAt(x: number, z: number, size: number, strength: number): void {
    if (this.ns >= this.cap || strength <= 0.01) return
    this.m.makeScale(size, 1, size).setPosition(x - this.ax, 0.012, z - this.az)
    this.m.toArray(this.shadow.instanceMatrix.array, this.ns * 16)
    this.shadowData.setXYZW(this.ns, 0, 0, 0, strength)
    this.ns++
  }

  telegraph(x: number, z: number, size: number, charge: number, color: Color): void {
    if (this.nt >= this.cap || charge <= 0.01) return
    this.m.makeScale(size, 1, size).setPosition(x - this.ax, 0.02, z - this.az)
    this.m.toArray(this.tele.instanceMatrix.array, this.nt * 16)
    this.teleData.setXYZW(this.nt, color.r, color.g, color.b, charge)
    this.nt++
  }

  end(): void {
    this.shadow.count = this.ns
    this.tele.count = this.nt
    for (const m of [this.shadow, this.tele]) {
      m.position.set(this.ax, 0, this.az)
      m.visible = m.count > 0
    }
    this.shadow.instanceMatrix.needsUpdate = true
    this.tele.instanceMatrix.needsUpdate = true
    this.shadowData.needsUpdate = true
    this.teleData.needsUpdate = true
  }

  dispose(): void {
    for (const m of [this.shadow, this.tele]) {
      this.scene.remove(m)
      m.dispose()
      const mat = m.material
      if (!Array.isArray(mat)) mat.dispose()
    }
    this.geo.dispose()
    this.teleGeo.dispose()
  }
}
