// Materials and textures shared by every mech instance (ref-counted). Colours
// live in vertex colours, so one material set serves every accent and armour.
import * as THREE from 'three'
import type { Slot } from './kit.ts'
import { clothTextures, decalTexture, flashMap, surfaceMaps } from './textures.ts'
import { mechPixels, mechPixelsNow } from './pixels.ts'

export interface MechMaterials {
  readonly slots: Readonly<Record<Slot, THREE.Material>>
  /** Trailing scarf: torn alpha, double sided. */
  readonly scarf: THREE.MeshStandardMaterial
  /** Additive muzzle flash. */
  readonly flash: THREE.MeshBasicMaterial
  /** Emissive glow material (visor, lights); its colour scales intensity. */
  readonly glow: THREE.MeshBasicMaterial
}

// The CPU-side objects are generated once and kept; releasing the last mech
// only frees their GPU resources (three re-uploads them lazily on reuse), so a
// hangar swapping configurations never pays for texture generation twice.
let shared: { materials: MechMaterials; dispose: () => void } | undefined
let refs = 0

function create(): { materials: MechMaterials; dispose: () => void } {
  const pixels = mechPixelsNow()
  const paintTex = surfaceMaps(pixels.paint)
  const metalTex = surfaceMaps(pixels.metal)
  const clothTex = clothTextures(pixels.cloth)
  const atlas = decalTexture(pixels.decal)
  const flashTex = flashMap(pixels.flash)

  const paint = new THREE.MeshPhysicalMaterial({
    name: 'mech/paint',
    vertexColors: true,
    map: paintTex.map,
    roughnessMap: paintTex.roughness,
    normalMap: paintTex.normal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 1,
    metalness: 0.08,
    clearcoat: 0.22,
    clearcoatRoughness: 0.55,
    envMapIntensity: 1,
  })
  const metal = new THREE.MeshStandardMaterial({
    name: 'mech/metal',
    vertexColors: true,
    map: metalTex.map,
    roughnessMap: metalTex.roughness,
    normalMap: metalTex.normal,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughness: 1,
    metalness: 0.82,
  })
  const glow = new THREE.MeshBasicMaterial({ name: 'mech/glow', vertexColors: true })
  const cloth = new THREE.MeshStandardMaterial({
    name: 'mech/cloth',
    vertexColors: true,
    map: clothTex.map,
    roughnessMap: clothTex.roughness,
    normalMap: clothTex.normal,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 1,
    metalness: 0,
  })
  const decal = new THREE.MeshStandardMaterial({
    name: 'mech/decal',
    vertexColors: true,
    map: atlas,
    alphaTest: 0.5,
    roughness: 0.62,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const scarf = new THREE.MeshStandardMaterial({
    name: 'mech/scarf',
    vertexColors: true,
    map: clothTex.map,
    roughnessMap: clothTex.roughness,
    normalMap: clothTex.normal,
    normalScale: new THREE.Vector2(0.35, 0.35),
    alphaMap: clothTex.alpha,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 1,
    metalness: 0,
  })
  // The scarf's UVs run 0..1 along the tail: the weave must tile more densely.
  const flash = new THREE.MeshBasicMaterial({
    name: 'mech/flash',
    vertexColors: true,
    map: flashTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  })
  const materials: MechMaterials = { slots: { paint, metal, glow, cloth, decal }, scarf, flash, glow }
  return {
    materials,
    dispose: () => {
      for (const m of [paint, metal, glow, cloth, decal, scarf, flash]) m.dispose()
      for (const t of [
        paintTex.map,
        paintTex.roughness,
        paintTex.normal,
        metalTex.map,
        metalTex.roughness,
        metalTex.normal,
        clothTex.map,
        clothTex.roughness,
        clothTex.normal,
        clothTex.alpha,
        atlas,
        flashTex,
      ])
        t.dispose()
    },
  }
}

/** Generates the texture pixels off the main thread, so `acquireMaterials` does not block. */
export async function prepareMaterials(): Promise<void> {
  if (!shared) await mechPixels()
}

/** Every texture of the shared set, to upload before the first frame. */
export function materialTextures(): THREE.Texture[] {
  const textures = new Set<THREE.Texture>()
  if (shared)
    for (const m of [
      ...Object.values(shared.materials.slots),
      shared.materials.scarf,
      shared.materials.flash,
    ])
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v)
  return [...textures]
}

export function acquireMaterials(): MechMaterials {
  shared ??= create()
  refs++
  return shared.materials
}

export function releaseMaterials(): void {
  if (!shared || refs <= 0) return
  refs--
  if (refs === 0) shared.dispose()
}
