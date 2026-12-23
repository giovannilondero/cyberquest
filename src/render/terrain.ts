import * as T from 'three'
import type { Mission } from '../mission.ts'
import { type Ctx, mulberry32 } from './arena/common.ts'
import { buildAtmosphere } from './terrain/atmos.ts'
import { detailsJob } from './terrain/details.ts'
import { analyse } from './terrain/field.ts'
import { weatheringStage, buildLandmarks, landmarkClear, planJob } from './terrain/landmarks.ts'
import { propsJob, propMaterial } from './terrain/props.ts'
import { surfaceJob, heightFn } from './terrain/surface.ts'
import { finish, type Job } from './slice.ts'
import { theme } from './terrain/theme.ts'

export interface Terrain {
  /** time in seconds, player world position */
  update(time: number, x: number, z: number): void
  dispose(): void
}

/**
 * Free-roam level renderer for a mission grid (TILE metres per cell, cell centred at col*TILE,row*TILE).
 * Walkable cells are flat at y=0; '#' cells become low-edged organic walls, set dressing, weather,
 * lights and fog themed by the mission biome and tinted by its element. Owns everything it adds.
 * `accent` optionally overrides the element colour (e.g. `elements[mission.element].color`).
 */
export function createTerrain(scene: T.Scene, mission: Mission, high: boolean, accent?: string): Terrain {
  return finish(terrainJob(scene, mission, high, accent))
}

/** `createTerrain` as a resumable job (see slice.ts). Disposes what it built when cancelled. */
export function* terrainJob(scene: T.Scene, mission: Mission, high: boolean, accent?: string): Job<Terrain> {
  const prevFog = scene.fog
  const prevBg = scene.background
  const root = new T.Group()
  root.name = `terrain:${mission.id}`
  scene.add(root)
  let seed = mission.id * 7919 + 1337
  for (const row of mission.grid)
    for (let i = 0; i < row.length; i++) seed = (Math.imul(seed, 31) + row.charCodeAt(i)) | 0
  const ctx: Ctx = {
    scene,
    root,
    high,
    uTime: { value: 0 },
    uPlayer: { value: new T.Vector3() },
    uFogColor: { value: new T.Color(0) },
    uFogDensity: { value: 0.02 },
    updaters: [],
    rng: mulberry32(seed),
  }
  const th = theme(mission.map, mission.element, accent)
  let fog: T.FogExp2 | undefined
  let disposed = false
  const terrain: Terrain = {
    update(time, x, z) {
      if (disposed) return
      ctx.uTime.value = time
      ctx.uPlayer.value.set(x, 0, z)
      for (const u of ctx.updaters) u(time, x, z)
    },
    dispose() {
      if (disposed) return
      disposed = true
      scene.remove(root)
      const materials = new Set<T.Material>()
      const textures = new Set<T.Texture>()
      root.traverse((o) => {
        const m = o as T.Mesh
        if (m.geometry) m.geometry.dispose()
        if (m.material)
          for (const mat of Array.isArray(m.material) ? m.material : [m.material]) materials.add(mat)
        if (o instanceof T.InstancedMesh) o.dispose()
        if (o instanceof T.DirectionalLight || o instanceof T.PointLight) o.shadow.map?.dispose()
      })
      for (const mat of materials) {
        for (const v of Object.values(mat)) if (v instanceof T.Texture) textures.add(v)
        if (mat instanceof T.ShaderMaterial)
          for (const u of Object.values(mat.uniforms)) if (u.value instanceof T.Texture) textures.add(u.value)
        mat.dispose()
      }
      for (const t of textures) t.dispose()
      if (fog && scene.fog === fog) scene.fog = prevFog
      if (scene.background === ctx.uFogColor.value) scene.background = prevBg
      ctx.updaters.length = 0
    },
  }
  let built = false
  try {
    const field = analyse(mission)
    yield
    const height = heightFn(field, th)
    buildAtmosphere(ctx, field, th)
    yield* surfaceJob(ctx, field, th)
    const sites = yield* planJob(mission, field, th, height, high)
    const propMat = propMaterial(ctx, th)
    yield* propsJob(ctx, field, th, height, landmarkClear(sites), propMat)
    buildLandmarks(ctx, sites, th, height, propMat, weatheringStage(mission))
    yield
    yield* detailsJob(ctx, mission)
    fog = new T.FogExp2(ctx.uFogColor.value.getHex(), ctx.uFogDensity.value)
    fog.color = ctx.uFogColor.value
    scene.fog = fog
    scene.background = ctx.uFogColor.value
    for (const u of ctx.updaters) u(0, 0, 0)
    built = true
    return terrain
  } finally {
    if (!built) terrain.dispose()
  }
}
