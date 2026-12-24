// Procedural PBR detail textures, generated on the CPU into DataTextures so that
// no external assets (and no DOM canvas) are needed. All are tileable. The pixel
// generators live in `paint.ts` (pure, also run in a Worker by `pixels.ts`).
import * as THREE from 'three'
import {
  clothData,
  decalData,
  flashData,
  metalData,
  paintData,
  type ClothData,
  type MapData,
} from './paint.ts'

function texture(data: Uint8Array, size: number, srgb: boolean, repeat = true): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

const side = (data: Uint8Array) => Math.round(Math.sqrt(data.length / 4))

export interface SurfaceMaps {
  readonly map: THREE.DataTexture
  readonly roughness: THREE.DataTexture
  readonly normal: THREE.DataTexture
}

export interface ClothMaps extends SurfaceMaps {
  /** Torn edges + holes for the trailing scarf (u across, v along the tail). */
  readonly alpha: THREE.DataTexture
}

export function surfaceMaps(data: MapData): SurfaceMaps {
  const size = side(data.albedo)
  return {
    map: texture(data.albedo, size, true),
    roughness: texture(data.rough, size, false),
    normal: texture(data.normal, size, false),
  }
}

export function clothTextures(data: ClothData): ClothMaps {
  return { ...surfaceMaps(data), alpha: texture(data.alpha, side(data.alpha), false, false) }
}

export function decalTexture(data: Uint8Array): THREE.DataTexture {
  const t = texture(data, side(data), true, false)
  t.premultiplyAlpha = false
  return t
}

export function flashMap(data: Uint8Array): THREE.DataTexture {
  return texture(data, side(data), true, false)
}

/** Battle-worn painted armour: mottling, grime, rain streaks, chips, scratches. */
export const paintMaps = (size = 512): SurfaceMaps => surfaceMaps(paintData(size))
/** Machined / brushed metal with oily grime. */
export const metalMaps = (size = 512): SurfaceMaps => surfaceMaps(metalData(size))
export const clothMaps = (size = 256): ClothMaps => clothTextures(clothData(size))
export const decalAtlas = (size = 1024): THREE.DataTexture => decalTexture(decalData(size))
/** Star-shaped muzzle flash sprite (white, alpha in A). */
export const flashTexture = (size = 128): THREE.DataTexture => flashMap(flashData(size))
