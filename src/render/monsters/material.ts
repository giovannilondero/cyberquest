// Biomechanical surface shader: MeshStandardMaterial extended with
// procedural chitin seams, flesh veins, pulsing weak spots, molten cracks,
// silhouette rim glow, hit flash, charge-up surge and a noise dissolve used
// for spawn-in / death. Per-instance data arrives in `instFx`
// (x flash, y charge, z seed, w dissolve).
//
// One instance is one creature: every part of the rig is in a single geometry,
// and each vertex takes its part's matrix from the `uBones` texture in place of
// `instanceMatrix`. Creatures are packed one after another, `uBoneStride` texels
// each (four per part copy), in rows of BONE_ROW texels; a matrix never straddles
// two rows because every offset is a multiple of four.

import { Color, MeshDepthMaterial, MeshStandardMaterial, type IUniform, type Texture } from 'three'

export type MapId = 'rain' | 'lava' | 'forest' | 'abyss'
export type KindId =
  | 'crawler'
  | 'spitter'
  | 'brute'
  | 'wisp'
  | 'boss'
  | 'reaper'
  | 'sniper'
  | 'mortar'
  | 'swarm'

export interface Palette {
  shell: string
  flesh: string
  wet: number
  glow: Record<KindId, string>
}

export const PALETTES: Record<MapId, Palette> = {
  rain: {
    shell: '#324858',
    flesh: '#4a2333',
    wet: 1,
    glow: {
      crawler: '#2fe0ff',
      spitter: '#b6ff3c',
      brute: '#6f9dff',
      wisp: '#9af2ff',
      boss: '#3ad8ff',
      reaper: '#e8f4ff',
      sniper: '#ff3b5c',
      mortar: '#ffb02e',
      swarm: '#5cffb0',
    },
  },
  lava: {
    shell: '#1d1714',
    flesh: '#4d170a',
    wet: 0.15,
    glow: {
      crawler: '#ff6a1a',
      spitter: '#ffd23a',
      brute: '#ff2d12',
      wisp: '#ffb36b',
      boss: '#ff5a10',
      reaper: '#fff0c8',
      sniper: '#ff2a6a',
      mortar: '#ffe066',
      swarm: '#ff8f3a',
    },
  },
  forest: {
    shell: '#2b3a1e',
    flesh: '#4a3220',
    wet: 0.45,
    glow: {
      crawler: '#a4ff3a',
      spitter: '#f2ff45',
      brute: '#ff8a2a',
      wisp: '#55ffc6',
      boss: '#c6ff2e',
      reaper: '#e6ffe0',
      sniper: '#ff3d6e',
      mortar: '#ffb347',
      swarm: '#d6ff5c',
    },
  },
  abyss: {
    shell: '#1d1430',
    flesh: '#3a1240',
    wet: 0.7,
    glow: {
      crawler: '#c63aff',
      spitter: '#35ffd8',
      brute: '#ff3a7d',
      wisp: '#8f80ff',
      boss: '#e040ff',
      reaper: '#f2e6ff',
      sniper: '#ff3355',
      mortar: '#ffa53a',
      swarm: '#6cf0ff',
    },
  },
}

const VERT_HEAD = /* glsl */ `
attribute vec3 aPart;
attribute vec4 instFx;
varying vec3 vLocal;
varying vec3 vPart;
varying vec4 vFx;
`

// After three's prefix, so `instanceMatrix` in the stock chunks reads the bone.
/** Width of the bone texture in texels. */
export const BONE_ROW = 1024

const BONE_HEAD = /* glsl */ `
uniform highp sampler2D uBones;
uniform int uBoneStride;
attribute vec2 aBone; // x part copy, y 1 when it casts a shadow
mat4 cqBone;
#define instanceMatrix cqBone
`

const BONE_MAIN = /* glsl */ `void main() {
  {
    int t = gl_InstanceID * uBoneStride + int(aBone.x + 0.5) * 4;
    ivec2 b = ivec2(t % ${BONE_ROW}, t / ${BONE_ROW});
    cqBone = mat4(
      texelFetch(uBones, b, 0),
      texelFetch(uBones, b + ivec2(1, 0), 0),
      texelFetch(uBones, b + ivec2(2, 0), 0),
      texelFetch(uBones, b + ivec2(3, 0), 0));
  }`

function boneVertex(shader: string): string {
  if (!shader.includes('void main() {')) throw new Error('monsters: vertex main missing')
  return BONE_HEAD + shader.replace('void main() {', BONE_MAIN)
}

const FRAG_HEAD = /* glsl */ `
uniform float uTime;
uniform float uDetail;
uniform float uWet;
uniform float uGlowGain;
uniform vec3 uShell;
uniform vec3 uFlesh;
uniform vec3 uGlow;
varying vec3 vLocal;
varying vec3 vPart;
varying vec4 vFx;
float mhash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(mhash(i), mhash(i + vec3(1, 0, 0)), f.x), mix(mhash(i + vec3(0, 1, 0)), mhash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(mhash(i + vec3(0, 0, 1)), mhash(i + vec3(1, 0, 1)), f.x), mix(mhash(i + vec3(0, 1, 1)), mhash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`

const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
vec3 mP = vLocal * uDetail + vec3(vFx.z * 31.0, 0.0, vFx.z * 17.0);
float mN1 = vnoise(mP * 2.2);
// Fade subpixel glints while retaining the broad pattern of the carapace.
float coverage = max(length(dFdx(mP)), length(dFdy(mP)));
float detail = 1.0 - smoothstep(.018, .048, coverage);
float mN2 = vnoise(mP * 7.0 + 3.1);
float mN3 = mix(.5, vnoise(mP * 21.0 - 1.7), detail);
// chitin: contour seams form organic plate boundaries
float plates = mN1 * 3.0 + mN2 * 0.35;
float edge = min(.12, fwidth(plates) * .5);
float mSeam = smoothstep(.015 - edge, .085 + edge, abs(fract(plates) - .5));
vec3 mShell = uShell * (0.6 + 0.65 * mN2) * mix(0.28, 1.0, mSeam);
mShell += uShell * 0.9 * pow(mN3, 5.0);
// flesh: mottled with dark sinew and veins
float mVein = (1.0 - smoothstep(0.0, 0.06, abs(mN2 - 0.5)));
vec3 mFlesh = uFlesh * (0.5 + 0.8 * mN1) * (0.8 + 0.4 * mN3);
mFlesh = mix(mFlesh, uFlesh * 0.25, mVein * 0.7);
diffuseColor.rgb = mix(mFlesh, mShell, vPart.y);
diffuseColor.rgb *= 1.0 - 0.85 * vPart.x; // emissive tissue reads as glow, not paint
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), vFx.x * vFx.x * 0.075);
`

const FRAG_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(0.58 - 0.25 * uWet, 0.34 - 0.2 * uWet + 0.25 * mN3, vPart.y);
roughnessFactor = clamp(roughnessFactor, mix(.29,.08,detail), 1.0);
`

const FRAG_METAL = /* glsl */ `
#include <metalnessmap_fragment>
metalnessFactor = vPart.y * (0.35 + 0.25 * mSeam);
`

const FRAG_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
{
  float flash = vFx.x;
  float charge = vFx.y;
  float seed = vFx.z;
  float pulse = 0.78 + 0.22 * sin(uTime * (2.6 + charge * 16.0) + seed * 6.2831 + vLocal.z * 3.0 * uDetail);
  float g = vPart.x * pulse * (1.0 + charge * 2.8);
  float crack = vPart.z * (1.0 - smoothstep(0.0, 0.045, abs(mN1 - 0.5)));
  crack += vPart.z * 0.55 * (1.0 - smoothstep(0.0, 0.03, abs(mN2 - 0.5)));
  g += mix(.62,1.,detail) * crack * (0.7 + charge * 1.3) * (0.75 + 0.25 * pulse);
  g += mVein * (1.0 - vPart.y) * (0.05 + charge * 0.7) * pulse;
  g += (1.0 - mSeam) * vPart.y * charge * 0.3;
  vec3 vd = normalize(vViewPosition);
  float rim = pow(1.0 - clamp(abs(dot(normal, vd)), 0.0, 1.0), 3.0);
  // A broad coloured edge survives the reduction to gameplay scale.
  totalEmissiveRadiance += uGlow * (.05 * (1.0-detail) * sqrt(rim) + g * uGlowGain);
  totalEmissiveRadiance += mix(uShell * 2.0, uGlow, 0.55 + 0.45 * charge) * rim * (0.35 + charge * 0.7);
  totalEmissiveRadiance += vec3(1.0, 0.80, 0.67) * flash * flash * (0.035 + 0.8 * rim);
  float dis = vFx.w;
  if (dis > 0.0) {
    float dn = vnoise(vLocal * uDetail * 6.0 + seed * 9.0) * 0.8 + mN3 * 0.2;
    if (dn < dis) discard;
    totalEmissiveRadiance += uGlow * 5.0 * (1.0 - smoothstep(0.0, 0.09, dn - dis));
  }
}
`

export interface MonsterMaterial {
  material: MeshStandardMaterial
  /** Shadow pass: same bones, and parts that cast no shadow fall outside the map. */
  depth: MeshDepthMaterial
  time: IUniform<number>
  bones: IUniform<Texture | null>
  /** Texels per creature in `bones`. */
  stride: IUniform<number>
}

export function createMonsterMaterial(map: MapId, kind: KindId, detail: number): MonsterMaterial {
  const pal = PALETTES[map]
  const time: IUniform<number> = { value: 0 }
  const bones: IUniform<Texture | null> = { value: null }
  const stride: IUniform<number> = { value: 0 }
  const uniforms: Record<string, IUniform> = {
    uTime: time,
    uBones: bones,
    uBoneStride: stride,
    uDetail: { value: detail },
    uWet: { value: pal.wet },
    uGlowGain: {
      value:
        kind === 'boss' ? 3.2 : kind === 'wisp' || kind === 'swarm' ? 3.0 : kind === 'sniper' ? 2.8 : 2.4,
    },
    uShell: { value: new Color(pal.shell) },
    uFlesh: { value: new Color(pal.flesh) },
    uGlow: { value: new Color(pal.glow[kind]) },
  }
  const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.2 })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader =
      VERT_HEAD +
      boneVertex(shader.vertexShader).replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLocal = position; vPart = aPart; vFx = instFx;',
      )
    shader.fragmentShader = (FRAG_HEAD + shader.fragmentShader)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <metalnessmap_fragment>', FRAG_METAL)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE)
  }
  material.customProgramCacheKey = () => 'cq-monster-v2'
  const depth = new MeshDepthMaterial()
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uBones = bones
    shader.uniforms.uBoneStride = stride
    if (!shader.vertexShader.includes('#include <project_vertex>')) throw new Error('monsters: depth vertex')
    shader.vertexShader = boneVertex(shader.vertexShader).replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nif (aBone.y < 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);',
    )
  }
  depth.customProgramCacheKey = () => 'cq-monster-depth-v1'
  return { material, depth, time, bones, stride }
}
