// Skinned drawing of the cyborg rig. Every rigid group and every hydraulic, wheel
// and track link is one bone with a single full weight, so a whole cyborg draws
// one mesh per material slot (about five draws) plus one shadow-only proxy,
// instead of one mesh per group and slot (60 to 100 draws).
//
// The groups stay in the scene graph: animation, tests, muzzles and flashes use
// them as before. Their visibility decides which pieces the merged geometry
// holds; the geometry is rebuilt only when that set changes (a weapon swap, a
// mount folding away) and is shared by every cyborg with the same blueprint.
import * as THREE from 'three'
import { SLOTS, type Part, type Slot } from './kit.ts'
import { SHADOW_PROXY_LAYER } from '../shadow-proxy.ts'

export interface SkinBone {
  /** Geometry per slot, in the bone's own space. */
  readonly part: Part
  /**
   * Rigid group that moves the bone. Its visibility, and its ancestors' up to the
   * root, shows or hides the bone's geometry. Without a group the bone is shown
   * when `shown` is true; a reserved bone (a mount gun not built yet) has neither.
   */
  group?: THREE.Object3D
  readonly shown?: boolean
}

/** Slots that cast a shadow, merged into one depth-only proxy. */
const OPAQUE: readonly Slot[] = ['paint', 'metal', 'cloth']

interface Built {
  readonly slots: ReadonlyMap<Slot, THREE.BufferGeometry>
  readonly shadow: THREE.BufferGeometry | null
  refs: number
}

/** Merged geometry per family (one blueprint) and visibility signature. */
const built = new WeakMap<object, Map<string, Built>>()
/** Never drawn by a camera: the shadow pass replaces it with a depth material. */
const depthOnly = new THREE.MeshBasicMaterial({ name: 'mech/shadow', colorWrite: false })

/*
 * Every vertex of the rig follows exactly one bone with weight 1 (255/255) and the bind
 * matrix is the identity, so three's four-bone blend reduces to one matrix: the same
 * result, without three of the four bone lookups per vertex.
 */
const ONE_BONE = {
  '#include <skinbase_vertex>':
    '#ifdef USE_SKINNING\n  mat4 boneMatX = getBoneMatrix( skinIndex.x );\n#endif',
  '#include <skinnormal_vertex>': [
    '#ifdef USE_SKINNING',
    '  objectNormal = vec4( boneMatX * vec4( objectNormal, 0.0 ) ).xyz;',
    '  #ifdef USE_TANGENT',
    '    objectTangent = vec4( boneMatX * vec4( objectTangent, 0.0 ) ).xyz;',
    '  #endif',
    '#endif',
  ].join('\n'),
  '#include <skinning_vertex>':
    '#ifdef USE_SKINNING\n  transformed = ( boneMatX * vec4( transformed, 1.0 ) ).xyz;\n#endif',
}
const oneBone = new WeakSet<THREE.Material>()
/** Makes `material`'s skinned programs use one bone per vertex; its other programs are unchanged. */
function useOneBone(material: THREE.Material) {
  if (oneBone.has(material)) return
  oneBone.add(material)
  const before = material.onBeforeCompile
  const key = material.customProgramCacheKey.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer)
    for (const [chunk, code] of Object.entries(ONE_BONE)) {
      if (!shader.vertexShader.includes(chunk)) continue
      shader.vertexShader = shader.vertexShader.replace(chunk, code)
    }
  }
  material.customProgramCacheKey = () => `${key()}|one-bone`
}
const shadowDepth = new THREE.MeshDepthMaterial({ name: 'mech/shadow-depth' })
useOneBone(depthOnly)
useOneBone(shadowDepth)
const empty = new THREE.BufferGeometry()

function merge(bones: readonly SkinBone[], visible: Uint8Array, slots: readonly Slot[], depthOnly: boolean) {
  let count = 0
  for (let b = 0; b < bones.length; b++) {
    if (!visible[b]) continue
    for (const slot of slots) count += bones[b]!.part.get(slot)?.getAttribute('position').count ?? 0
  }
  if (count === 0) return null
  const position = new Float32Array(count * 3)
  const normal = depthOnly ? null : new Float32Array(count * 3)
  const uv = depthOnly ? null : new Float32Array(count * 2)
  const color = depthOnly ? null : new Float32Array(count * 3)
  const index = new Uint16Array(count * 4)
  const weight = new Uint8Array(count * 4)
  let at = 0
  for (let b = 0; b < bones.length; b++) {
    if (!visible[b]) continue
    for (const slot of slots) {
      const g = bones[b]!.part.get(slot)
      if (!g) continue
      const n = g.getAttribute('position').count
      position.set(g.getAttribute('position').array as Float32Array, at * 3)
      if (normal) normal.set(g.getAttribute('normal').array as Float32Array, at * 3)
      if (uv) uv.set(g.getAttribute('uv').array as Float32Array, at * 2)
      if (color) color.set(g.getAttribute('color').array as Float32Array, at * 3)
      for (let i = at; i < at + n; i++) {
        index[i * 4] = b
        weight[i * 4] = 255
      }
      at += n
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  if (normal) geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  if (uv) geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  if (color) geometry.setAttribute('color', new THREE.BufferAttribute(color, 3))
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4))
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true))
  return geometry
}

export class MechSkin {
  /** One matrix per bone, relative to the mech root. Write them, then call `commit`. */
  readonly matrices: Float32Array
  private readonly skeleton: THREE.Skeleton
  private readonly meshes = new Map<Slot, THREE.SkinnedMesh>()
  private readonly proxy: THREE.SkinnedMesh
  private readonly visible: Uint8Array
  private readonly previous: Uint8Array
  private readonly sphere = new THREE.Sphere()
  private entry: Built | undefined
  private key = ''

  private readonly root: THREE.Object3D
  private readonly bones: readonly SkinBone[]
  /** Geometry with the same family and bones is shared (the blueprint). */
  private readonly family: object

  constructor(
    root: THREE.Object3D,
    bones: readonly SkinBone[],
    materials: Readonly<Record<Slot, THREE.Material>>,
    family: object,
    radius: number,
  ) {
    this.root = root
    this.bones = bones
    this.family = family
    const dummies = bones.map(() => new THREE.Bone())
    this.skeleton = new THREE.Skeleton(
      dummies,
      dummies.map(() => new THREE.Matrix4()),
    )
    this.skeleton.computeBoneTexture()
    this.matrices = this.skeleton.boneMatrices!
    const texture = this.skeleton.boneTexture!
    // Matrices are written by the rig, not derived from bone objects.
    this.skeleton.update = () => void (texture.needsUpdate = true)
    this.visible = new Uint8Array(bones.length)
    this.previous = new Uint8Array(bones.length)
    // The rig never leaves this sphere around the root (pose space).
    this.sphere.set(new THREE.Vector3(0, 1.1, 0.2), radius)
    for (const slot of SLOTS) {
      useOneBone(materials[slot])
      const mesh = this.skinned(empty, materials[slot], `mech/${slot}`)
      mesh.castShadow = false
      mesh.receiveShadow = slot !== 'glow'
      this.meshes.set(slot, mesh)
    }
    this.proxy = this.skinned(empty, depthOnly, 'mech/shadow')
    this.proxy.castShadow = true
    this.proxy.customDepthMaterial = shadowDepth
    this.proxy.layers.set(SHADOW_PROXY_LAYER)
  }

  private skinned(geometry: THREE.BufferGeometry, material: THREE.Material, name: string) {
    const mesh = new THREE.SkinnedMesh(geometry, material)
    mesh.name = name
    mesh.bindMode = THREE.DetachedBindMode
    mesh.bind(this.skeleton, new THREE.Matrix4())
    mesh.boundingSphere = this.sphere
    mesh.visible = false
    this.root.add(mesh)
    return mesh
  }

  /** Visibility of a bone: its group and every ancestor below the root. */
  private shown(bone: SkinBone) {
    if (!bone.group) return bone.shown === true
    for (let o: THREE.Object3D | null = bone.group; o && o !== this.root; o = o.parent)
      if (!o.visible) return false
    return true
  }

  /** Rebuilds (or fetches) the merged geometry when the set of visible pieces changed. */
  sync() {
    let changed = !this.entry
    for (let b = 0; b < this.bones.length; b++) {
      const v = this.shown(this.bones[b]!) ? 1 : 0
      this.visible[b] = v
      if (v !== this.previous[b]) changed = true
    }
    if (!changed) return
    this.previous.set(this.visible)
    let key = ''
    for (let b = 0; b < this.visible.length; b++) key += this.visible[b] ? '1' : '0'
    if (key === this.key) return
    this.release()
    let cache = built.get(this.family)
    if (!cache) built.set(this.family, (cache = new Map()))
    let entry = cache.get(key)
    if (!entry) {
      const slots = new Map<Slot, THREE.BufferGeometry>()
      for (const slot of SLOTS) {
        const g = merge(this.bones, this.visible, [slot], false)
        if (g) slots.set(slot, g)
      }
      entry = { slots, shadow: merge(this.bones, this.visible, OPAQUE, true), refs: 0 }
      cache.set(key, entry)
    }
    entry.refs++
    this.entry = entry
    this.key = key
    for (const [slot, mesh] of this.meshes) {
      const g = entry.slots.get(slot)
      mesh.visible = !!g
      if (g) mesh.geometry = g
    }
    this.proxy.visible = !!entry.shadow
    if (entry.shadow) this.proxy.geometry = entry.shadow
  }

  /** Whether bone `b` is part of the merged geometry (as of the last `sync`). */
  shows(b: number) {
    return this.visible[b] === 1
  }

  /** Writes the root-relative matrix of bone `b`. */
  set(b: number, m: THREE.Matrix4) {
    m.toArray(this.matrices, b * 16)
  }

  private release() {
    const entry = this.entry
    if (!entry) return
    this.entry = undefined
    if (--entry.refs > 0) return
    built.get(this.family)?.delete(this.key)
    for (const g of entry.slots.values()) g.dispose()
    entry.shadow?.dispose()
  }

  dispose() {
    this.release()
    this.skeleton.dispose()
  }
}
