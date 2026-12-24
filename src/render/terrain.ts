import * as T from 'three'
import type { Mission } from '../mission.ts'
import { type Ctx, mulberry32 } from './arena/common.ts'
import { buildAtmosphere } from './terrain/atmos.ts'
import { buildDetails } from './terrain/details.ts'
import { analyse } from './terrain/field.ts'
import { weatheringStage, buildLandmarks, landmarkClear, planLandmarks } from './terrain/landmarks.ts'
import { buildProps, propMaterial } from './terrain/props.ts'
import { buildSurface, heightFn } from './terrain/surface.ts'
import { theme } from './terrain/theme.ts'
import { bakeStaticShadows } from './shadow-proxy.ts'
import { freezeStatic } from './static.ts'
import { tileMesh } from './arena/tiles.ts'

export interface Terrain {
  /** time in seconds, player world position */
  update(time: number, x: number, z: number): void
  /** Hides the ground and prop blocks `visible(x, z, radius)` rules out. */
  cull(visible: (x: number, z: number, radius: number) => boolean): void
  dispose(): void
}

/**
 * Free-roam level renderer for a mission grid (TILE metres per cell, cell centred at col*TILE,row*TILE).
 * Walkable cells are flat at y=0; '#' cells become low-edged organic walls, set dressing, weather,
 * lights and fog themed by the mission biome and tinted by its element. Owns everything it adds.
 * `accent` optionally overrides the element colour (e.g. `elements[mission.element].color`).
 */
export function createTerrain(scene: T.Scene, mission: Mission, high: boolean, accent?: string): Terrain {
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
  const field = analyse(mission)
  const height = heightFn(field, th)
  buildAtmosphere(ctx, field, th)
  buildSurface(ctx, field, th)
  const sites = planLandmarks(mission, field, th, height, high)
  const propMat = propMaterial(ctx, th)
  buildProps(ctx, field, th, height, landmarkClear(sites), propMat)
  buildLandmarks(ctx, sites, th, height, propMat, weatheringStage(mission))
  buildDetails(ctx, mission)
  const fog = new T.FogExp2(ctx.uFogColor.value.getHex(), ctx.uFogDensity.value)
  fog.color = ctx.uFogColor.value
  scene.fog = fog
  scene.background = ctx.uFogColor.value
  for (const u of ctx.updaters) u(0, 0, 0)
  // The ground and the props, the heaviest scenery, are culled in 16 m tiles rather than
  // the 32 m chunks they are built in, so the camera draws less of what it cannot see.
  const heavy: T.Mesh[] = []
  root.traverse((o) => {
    if ((o as T.Mesh).isMesh && (o.name === 'terrain:chunk' || o.name === 'terrain:props'))
      heavy.push(o as T.Mesh)
  })
  // Each 32 m block keeps its tiles in one group: a block out of view is skipped whole,
  // and the renderer only tests the tiles of the blocks around the camera.
  const box = new T.Box3()
  const blocks = heavy.map((mesh) => {
    const group = tileMesh(mesh, 16)
    box.setFromObject(group)
    const { min, max } = box
    const radius = Math.hypot(max.x - min.x, max.z - min.z) / 2
    return { group, x: (min.x + max.x) / 2, z: (min.z + max.z) / 2, radius }
  })
  // Static casters draw into the shadow map through merged proxies; rotors spin.
  const rotor = (o: T.Object3D) => o.name === 'terrain:landmark-rotor'
  if (high) bakeStaticShadows(root, rotor, 16)
  freezeStatic(root, rotor)

  let disposed = false
  return {
    cull(visible) {
      for (const b of blocks) b.group.visible = visible(b.x, b.z, b.radius)
    },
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
      if (scene.fog === fog) scene.fog = prevFog
      if (scene.background === ctx.uFogColor.value) scene.background = prevBg
      ctx.updaters.length = 0
    },
  }
}
