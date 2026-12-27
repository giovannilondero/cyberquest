import * as THREE from 'three'
import { finish, type Job } from './slice.ts'
import { type Ctx, mulberry32 } from './arena/common.ts'
import { buildRain } from './arena/rain.ts'
import { buildLava } from './arena/lava.ts'
import { buildForest } from './arena/forest.ts'
import { buildAbyss } from './arena/abyss.ts'
import { bakeStaticShadows } from './shadow-proxy.ts'
import { freezeStatic } from './static.ts'

export type ArenaMap = 'rain' | 'lava' | 'forest' | 'abyss'

export interface Arena {
  /** time in seconds, player world position */
  update(time: number, x: number, z: number): void
  /** Hides scenery blocks `visible(x, z, radius)` rules out (mission terrain only). */
  cull?(visible: (x: number, z: number, radius: number) => boolean): void
  dispose(): void
}

const BUILDERS: Record<ArenaMap, (ctx: Ctx) => Job<void>> = {
  rain: buildRain,
  lava: buildLava,
  forest: buildForest,
  abyss: buildAbyss,
}

/**
 * Builds an atmospheric arena around the playable rectangle x[-22,22] z[-16,16] (y=0).
 * Owns its lights, fog and background; everything is parented to one group.
 */
export function createArena(scene: THREE.Scene, map: ArenaMap, high: boolean): Arena {
  return finish(arenaJob(scene, map, high))
}

/** `createArena` as a resumable job (see slice.ts); a cancelled build removes what it added. */
export function* arenaJob(scene: THREE.Scene, map: ArenaMap, high: boolean): Job<Arena> {
  const prevFog = scene.fog
  const prevBg = scene.background
  const root = new THREE.Group()
  root.name = `arena:${map}`
  scene.add(root)
  const ctx: Ctx = {
    scene,
    root,
    high,
    uTime: { value: 0 },
    uPlayer: { value: new THREE.Vector3() },
    uFogColor: { value: new THREE.Color(0x000000) },
    uFogDensity: { value: 0.01 },
    updaters: [],
    rng: mulberry32(map.length * 7919 + 1337),
  }
  let built = false
  try {
    yield* (BUILDERS[map] ?? buildRain)(ctx)
    yield
    // Static casters draw into the shadow map through merged proxies.
    if (high) bakeStaticShadows(root)
    built = true
  } finally {
    if (!built) {
      scene.remove(root)
      release(root)
    }
  }
  const fog = new THREE.FogExp2(ctx.uFogColor.value.getHex(), ctx.uFogDensity.value)
  fog.color = ctx.uFogColor.value
  scene.fog = fog
  scene.background = ctx.uFogColor.value
  ctx.updaters.push(() => {
    fog.density = ctx.uFogDensity.value
  })
  // prime positions (shadow camera etc.)
  for (const u of ctx.updaters) u(0, 0, 0)
  // the rain arena's beacon beams turn; lights follow the player
  freezeStatic(root, (o) => o.name === 'arena:beam')

  let disposed = false
  return {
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
      release(root)
      if (scene.fog === fog) scene.fog = prevFog
      if (scene.background === ctx.uFogColor.value) scene.background = prevBg
      ctx.updaters.length = 0
    },
  }
}

function release(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>()
  const materials = new Set<THREE.Material>()
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.geometry) m.geometry.dispose()
    if (m.material)
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) materials.add(mat)
    if (o instanceof THREE.InstancedMesh) o.dispose()
    if ((o instanceof THREE.DirectionalLight || o instanceof THREE.PointLight) && o.shadow.map)
      o.shadow.map.dispose()
  })
  for (const mat of materials) {
    for (const v of Object.values(mat)) if (v instanceof THREE.Texture) textures.add(v)
    if (mat instanceof THREE.ShaderMaterial)
      for (const u of Object.values(mat.uniforms)) if (u.value instanceof THREE.Texture) textures.add(u.value)
    mat.dispose()
  }
  for (const t of textures) t.dispose()
}
