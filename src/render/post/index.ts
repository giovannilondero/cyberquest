import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import type { Biome, View } from '../../game.ts'
import { kinds } from '../../sim/catalog.ts'
import { GradePass } from './grade.ts'
import { looks } from './looks.ts'

export { looks } from './looks.ts'
export { GradePass } from './grade.ts'

/** Bloom tuned per biome: only emissive parts (bullets, visors, lava, neon, loot) cross the threshold. */
const bloom: Record<Biome, readonly [strength: number, radius: number, threshold: number]> = {
  rain: [0.3, 0.42, 1.05],
  lava: [0.26, 0.4, 1.25],
  forest: [0.26, 0.4, 1.1],
  abyss: [0.3, 0.42, 1.05],
}

/**
 * Multisample count of the HDR target, per GL context: the query is synchronous and
 * can wait for the driver (100 ms or more while shaders compile in the background).
 */
const sampleCounts = new WeakMap<WebGL2RenderingContext, number>()

export interface Post {
  readonly composer: EffectComposer
  readonly grade: GradePass
}

/**
 * High profile chain: scene into a multisampled HDR target, bloom in place,
 * then one grade pass to the canvas. Returns null without float targets.
 */
export function postprocess(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  camera: T.Camera,
  biome: Biome,
  reduced: { readonly matches: boolean },
): Post | null {
  // The scene is drawn into the composer, not the canvas. Request samples
  // on the actual HDR target and respect the driver's per-format limit.
  const gl = renderer.getContext() as WebGL2RenderingContext
  if (
    !renderer.extensions.has('EXT_color_buffer_float') &&
    !renderer.extensions.has('EXT_color_buffer_half_float')
  )
    return null
  let samples = sampleCounts.get(gl)
  if (samples === undefined) {
    const supported: Int32Array = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) ?? []
    samples = Math.max(0, ...Array.from(supported).filter((n) => n <= 4))
    sampleCounts.set(gl, samples)
  }
  const composer = new EffectComposer(
    renderer,
    new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples }),
  )
  composer.addPass(new RenderPass(scene, camera))
  const [strength, radius, threshold] = bloom[biome]
  composer.addPass(new UnrealBloomPass(new T.Vector2(1, 1), strength, radius, threshold))
  // Bloom composites in place and the grade writes straight to the screen.
  // Reuse the same multisampled buffer instead of alternating two.
  const grade = new GradePass(looks[biome], reduced)
  composer.addPass(grade)
  return { composer, grade }
}

const BOSS = kinds.indexOf('boss')

/** Turn one tick of world events into screen weight for the local pilot `id`. */
export function react(grade: GradePass, view: View, id: number) {
  for (const e of view.events) {
    if (e.kind === 'hack') grade.shock(e.x, e.z, Math.max(4, e.value), 1)
    else if (e.kind === 'blast') grade.shock(e.x, e.z, Math.max(2.5, e.value * 1.4), 0.55)
    else if (e.kind === 'lightning') grade.shock(e.x, e.z, 3.5, 0.4)
    else if (e.kind === 'kill' && e.value === BOSS) grade.shock(e.x, e.z, 11, 1)
    else if (e.kind === 'hurt' && e.playerId === id) {
      const me = view.players.find((p) => p.id === id)
      grade.hurt(me ? e.value / me.maxHp : 0.1)
    }
  }
}
