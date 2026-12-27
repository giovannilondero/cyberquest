// Prepares a scene for its first frame without blocking the main thread:
// every program the first frames will use is compiled with
// KHR_parallel_shader_compile in small batches, polled until the driver has
// linked it, then introspected one program per slice; textures are uploaded one
// per slice. three.js would otherwise compile, link and introspect every
// program synchronously inside the first `render()`.
//
// Besides the scene's own materials this covers the two kinds of programs
// three.js only creates while rendering: the depth variants of the shadow pass
// and the full-screen materials of the post-processing passes.
import * as T from 'three'
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import type { Job } from './slice.ts'

interface Program {
  isReady(): boolean
  getUniforms(): unknown
  getAttributes(): unknown
}

type Renderable = T.Mesh | T.Line | T.Points | T.Sprite
const renderable = (o: T.Object3D): o is Renderable =>
  (o as T.Mesh).isMesh === true ||
  (o as T.Line).isLine === true ||
  (o as T.Points).isPoints === true ||
  (o as T.Sprite).isSprite === true
const materialsOf = (o: T.Object3D): T.Material[] =>
  renderable(o) ? [o.material].flat().filter((m): m is T.Material => !!m) : []

function hasLight(root: T.Object3D): boolean {
  let lit = false
  root.traverse((o) => {
    if ((o as T.Light).isLight) lit = true
  })
  return lit
}

/**
 * Subtrees that can be compiled on their own. `compile(object, camera, scene)`
 * gathers the lights of both `scene` and `object`, so a subtree that contains
 * lights would count them twice and produce programs for the wrong light setup:
 * split those down to their light-free children (a renderable parent of lights
 * is compiled without its children).
 */
function units(root: T.Object3D, out: T.Object3D[], parents: T.Object3D[]): void {
  for (const child of root.children) {
    if (!hasLight(child)) out.push(child)
    else {
      if (renderable(child)) parents.push(child)
      units(child, out, parents)
    }
  }
}

const flipSide: Record<T.Side, T.Side> = {
  [T.FrontSide]: T.BackSide,
  [T.BackSide]: T.FrontSide,
  [T.DoubleSide]: T.DoubleSide,
}

/**
 * Sets on `d` what the PCF shadow pass copies from the caster's `material` before
 * drawing (mirrors WebGLShadowMap.getDepthMaterial), custom depth materials included.
 */
function mirror(d: T.MeshDepthMaterial, material: T.Material): T.MeshDepthMaterial {
  const m = material as T.MeshStandardMaterial
  d.visible = m.visible
  d.wireframe = m.wireframe
  d.side = m.shadowSide ?? flipSide[m.side]
  d.alphaMap = m.alphaMap ?? null
  d.map = m.map ?? null
  d.alphaTest = m.alphaToCoverage ? 0.5 : m.alphaTest
  d.displacementMap = m.displacementMap ?? null
  d.displacementScale = m.displacementScale ?? 1
  d.displacementBias = m.displacementBias ?? 0
  return d
}

/** The depth material the PCF shadow pass derives from `material`. */
const depthMaterial = (material: T.Material) => mirror(new T.MeshDepthMaterial(), material)

/**
 * Stand-ins for the shadow pass: objects that inherit everything three.js reads
 * to build a program (instancing, instance colours, skinning, morphs, geometry)
 * from the real caster, with the depth material it will be drawn with.
 */
function shadowCasters(scene: T.Scene, owned: T.Material[]): Array<{ proxy: T.Object3D; prepare(): void }> {
  const proxies: Array<{ proxy: T.Object3D; prepare(): void }> = []
  const seen = new Set<string>()
  scene.traverse((o) => {
    if (!o.castShadow || !renderable(o) || (o as T.Sprite).isSprite) return
    const mesh = o as T.Mesh & T.InstancedMesh & T.SkinnedMesh
    for (const material of materialsOf(o)) {
      const custom = o.customDepthMaterial as T.MeshDepthMaterial | undefined
      // A custom depth material is shared by casters of one kind: the shadow pass
      // gives it each caster's side and maps before drawing, and so does this.
      const depth = custom ? mirror(custom, material) : depthMaterial(material)
      const g = mesh.geometry
      const key = [
        custom?.uuid,
        mesh.isInstancedMesh,
        !!mesh.instanceColor,
        !!(mesh as { morphTexture?: unknown }).morphTexture,
        (mesh as unknown as T.BatchedMesh).isBatchedMesh,
        mesh.isSkinnedMesh,
        Object.keys(g.morphAttributes).join(),
        depth.side,
        depth.alphaTest > 0,
        !!depth.map,
        !!depth.alphaMap,
        !!depth.displacementMap,
        !!g.attributes['color'],
        (o as T.Line).isLine,
        (o as T.Points).isPoints,
      ].join()
      if (seen.has(key)) {
        if (!custom) depth.dispose()
        continue
      }
      seen.add(key)
      if (!custom) owned.push(depth)
      const proxy = Object.create(o) as T.Object3D
      Object.assign(proxy, { material: depth, children: [], parent: null })
      // Compiled later: a shared custom material gets this caster's state again then.
      proxies.push({ proxy, prepare: () => custom && mirror(custom, material) })
    }
  })
  return proxies
}

/** OutputPass picks its defines on its first render; pick them now so the program matches. */
function outputDefines(pass: OutputPass, renderer: T.WebGLRenderer): void {
  const defines: Record<string, string> = {}
  if (T.ColorManagement.getTransfer(renderer.outputColorSpace) === T.SRGBTransfer)
    defines['SRGB_TRANSFER'] = ''
  const tone: Partial<Record<T.ToneMapping, string>> = {
    [T.LinearToneMapping]: 'LINEAR_TONE_MAPPING',
    [T.ReinhardToneMapping]: 'REINHARD_TONE_MAPPING',
    [T.CineonToneMapping]: 'CINEON_TONE_MAPPING',
    [T.ACESFilmicToneMapping]: 'ACES_FILMIC_TONE_MAPPING',
    [T.AgXToneMapping]: 'AGX_TONE_MAPPING',
    [T.NeutralToneMapping]: 'NEUTRAL_TONE_MAPPING',
    [T.CustomToneMapping]: 'CUSTOM_TONE_MAPPING',
  }
  const name = tone[renderer.toneMapping]
  if (name) defines[name] = ''
  const state = pass as unknown as { _outputColorSpace: string; _toneMapping: T.ToneMapping }
  state._outputColorSpace = renderer.outputColorSpace
  state._toneMapping = renderer.toneMapping
  pass.material.defines = defines
  pass.material.needsUpdate = true
}

/** Full-screen materials of every pass, split by where they draw. */
function passMaterials(composer: EffectComposer, renderer: T.WebGLRenderer) {
  const offscreen = new Set<T.Material>()
  const screen = new Set<T.Material>()
  const enabled = composer.passes.filter((p) => p.enabled)
  for (const pass of enabled) {
    if (pass instanceof RenderPass) continue
    if (pass instanceof OutputPass) outputDefines(pass, renderer)
    const toScreen = composer.renderToScreen && pass === enabled.at(-1)
    for (const value of Object.values(pass))
      for (const m of [value].flat())
        if ((m as T.Material | undefined)?.isMaterial) (toScreen ? screen : offscreen).add(m as T.Material)
  }
  return { offscreen, screen }
}

function texturesOf(scene: T.Scene): T.Texture[] {
  const textures = new Set<T.Texture>()
  const add = (v: unknown) => {
    const t = v as T.Texture | null
    if (
      t?.isTexture &&
      !(t as T.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture &&
      t.image
    )
      textures.add(t)
  }
  const materials = new Set<T.Material>()
  scene.traverse((o) => materialsOf(o).forEach((m) => materials.add(m)))
  for (const m of materials) {
    for (const v of Object.values(m)) add(v)
    if (m instanceof T.ShaderMaterial) for (const u of Object.values(m.uniforms)) add(u.value)
  }
  return [...textures]
}

export interface Warmed {
  /** Number of programs prepared. */
  readonly programs: number
  /** Releases the stand-in materials (after the first frame has acquired their programs). */
  dispose(): void
}

/**
 * Compiles, links and uploads everything `scene` needs for its first frames.
 * `progress` receives 0..1. Run it with `run` from slice.ts: it waits for the
 * driver between slices.
 */
export function* warmJob(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  camera: T.Camera,
  composer: EffectComposer | null,
  progress: (fraction: number) => void = () => {},
  /** Most programs left compiling at once. A background warm keeps this low so that
   * cancelling it, or a synchronous GL query elsewhere, never waits on a long queue. */
  inFlight: () => number = () => Infinity,
): Job<Warmed> {
  const owned: T.Material[] = []
  const quad = new T.BufferGeometry()
  quad.setAttribute('position', new T.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3))
  quad.setAttribute('uv', new T.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2))
  // Any render target selects the same program variant (linear output, no tone
  // mapping) as the composer's buffers and the shadow maps.
  const offscreen = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType })
  const programs = new Set<Program>()
  const pending = new Set<Program>()
  // Another world may draw between slices: restore the target after every batch.
  const compile = (object: T.Object3D, target: T.WebGLRenderTarget | null, into: T.Scene = scene) => {
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    try {
      for (const m of renderer.compile(object, camera, into)) {
        const entry = renderer.properties.get(m) as { programs?: Map<string, Program> }
        for (const p of entry.programs?.values() ?? [])
          if (!programs.has(p)) {
            programs.add(p)
            pending.add(p)
          }
      }
    } finally {
      renderer.setRenderTarget(previous)
    }
  }
  // Waits (without blocking) until fewer than `limit` programs are still compiling.
  function* settle(limit: number): Job<void> {
    const deadline = performance.now() + 8000
    for (;;) {
      for (const p of pending) if (p.isReady()) pending.delete(p)
      if (pending.size < Math.max(1, limit) || performance.now() > deadline) return
      yield new Promise((resolve) => setTimeout(resolve, 8))
    }
  }
  try {
    scene.updateMatrixWorld()
    // Textures first: any synchronous GL query issued after the compiles below
    // (texture uploads query limits) would wait for the driver to link them all.
    renderer.capabilities.getMaxAnisotropy()
    const textures = texturesOf(scene)
    for (const [i, texture] of textures.entries()) {
      renderer.initTexture(texture)
      progress((0.2 * (i + 1)) / textures.length)
      yield
    }
    const sceneTarget = composer ? offscreen : null
    const list: T.Object3D[] = []
    const parents: T.Object3D[] = []
    units(scene, list, parents)
    const total = list.length + parents.length + 4
    let done = 0
    for (const unit of list) {
      yield* settle(inFlight())
      compile(unit, sceneTarget)
      progress(0.2 + (++done / total) * 0.5)
      yield
    }
    for (const parent of parents) {
      const children = parent.children
      yield* settle(inFlight())
      parent.children = []
      try {
        compile(parent, sceneTarget)
      } finally {
        parent.children = children
      }
      yield
    }
    if (renderer.shadowMap.enabled) {
      // The shadow pass draws without the scene's fog.
      const fog = scene.fog
      scene.fog = null
      try {
        for (const { proxy, prepare } of shadowCasters(scene, owned)) {
          yield* settle(inFlight())
          prepare()
          compile(proxy, offscreen)
          yield
        }
      } finally {
        scene.fog = fog
      }
    }
    if (composer) {
      const { offscreen: inner, screen } = passMaterials(composer, renderer)
      const empty = new T.Scene()
      for (const [set, target] of [
        [inner, offscreen],
        [screen, null],
      ] as const)
        for (const material of set) {
          yield* settle(inFlight())
          compile(new T.Mesh(quad, material), target, empty)
          yield
        }
    }
    progress(0.7)

    // Wait for the driver without blocking on it (KHR_parallel_shader_compile).
    yield* settle(0)
    progress(0.8)
    // First use: error check and uniform/attribute introspection, one program per slice.
    let n = 0
    for (const p of programs) {
      p.getUniforms()
      p.getAttributes()
      progress(0.8 + (0.2 * ++n) / programs.size)
      yield
    }
    return {
      programs: programs.size,
      dispose() {
        for (const m of owned) m.dispose()
      },
    }
  } catch (error) {
    for (const m of owned) m.dispose()
    throw error
  } finally {
    offscreen.dispose()
    quad.dispose()
  }
}
