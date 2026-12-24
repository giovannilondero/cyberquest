import * as T from 'three'
import { enemyStats } from '../sim/catalog.ts'
import { createMech, type Mech, type MechLegs, type MechArmor } from '../render/mech.ts'
import { createMonsters, type EnemyView, type MonsterMap } from '../render/monsters.ts'
import { environment } from '../render/studio.ts'
import { SHADOW_PROXY_LAYER } from '../render/shadow-proxy.ts'
import { mobNames as mobs, type Models } from '../render/baku.ts'

export const maps: MonsterMap[] = ['rain', 'lava', 'forest', 'abyss']
export type Spec = {
  kind: 'cyborg' | 'gun' | 'rack' | 'boss' | 'squad' | 'mob' | 'horde'
  index: number
  legs?: MechLegs
  armor?: MechArmor
}

export function lights(canvas: HTMLCanvasElement, high: boolean) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: high, powerPreference: 'high-performance' })
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.98
  renderer.shadowMap.enabled = high
  renderer.shadowMap.type = T.PCFShadowMap
  const room = new T.Scene()
  const dispose = environment(renderer, room, high)
  return {
    renderer,
    env: room.environment,
    dispose: () => {
      dispose()
      renderer.dispose()
    },
  }
}

export function exhibit(spec: Spec, models: Models | undefined, env: T.Texture | null) {
  const scene = new T.Scene()
  scene.background = new T.Color(0x121921)
  scene.environment = env
  scene.environmentIntensity = 0.38
  const { kind, index } = spec
  const crowd = kind === 'horde'
  const squad = kind === 'squad',
    boss = kind === 'boss',
    gun = kind === 'gun',
    rack = kind === 'rack'
  const mob = kind === 'mob' ? mobs[index] : undefined
  const size = mob ? enemyStats[mob].radius : 0
  const framing = {
    horde: [30, 0],
    squad: [32, 0],
    boss: [9, 1.65],
    rack: [4.7, 0],
    gun: [1.95, 0.07],
    cyborg: [2.9, 1.16],
    mob: [4.7 * size, mob === 'wisp' || mob === 'swarm' ? 0.95 : size * 0.95],
  } as const satisfies Record<Spec['kind'], readonly [number, number]>
  const [span, focus] = framing[kind]
  const fog = new T.Fog(0x121921, 1, 2)
  scene.fog = fog
  const camera = new T.PerspectiveCamera(29, 1, 0.04, 400)
  const key = new T.DirectionalLight(0xfff1de, 2.1)
  key.position.set(-0.8, 1.3, 1).multiplyScalar(span)
  key.castShadow = true
  key.shadow.camera.layers.enable(SHADOW_PROXY_LAYER)
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, {
    left: -span,
    right: span,
    top: span,
    bottom: -span,
    near: 0.1,
    far: 4 * span,
  })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias = 0.002 * span
  key.shadow.bias = -0.0002
  const rim = new T.DirectionalLight(0x87ceff, 3.3)
  rim.position.set(1, 1, -2)
  const fill = new T.DirectionalLight(0xff813d, 1.7)
  fill.position.set(1, 0.2, 0.1)
  scene.add(key, rim, fill, new T.HemisphereLight(0xd0e2fd, 0x92725e, 0.42))
  const floor = new T.Mesh(
    new T.PlaneGeometry(60 * span, 60 * span),
    new T.MeshStandardMaterial({ color: 0x101822, roughness: 1 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.018
  floor.receiveShadow = true
  if (!gun && !rack) scene.add(floor)
  const mechs: Mech[] = []
  const enemies: EnemyView[] = []
  const horde =
    boss || squad || mob || crowd ? createMonsters(scene, boss ? maps[index]! : 'rain', models) : undefined
  if (horde) {
    if (crowd) {
      // Same number of each species. Order, animation seed and distance match across both views.
      for (let row = 0; row < 8; row++)
        for (const [col, kind] of mobs.entries()) {
          enemies.push({
            kind,
            id: row * 8 + col + 1,
            x: (col - 3.5) * 3.1,
            z: (row - 3.5) * 3.1,
            yaw: row * 0.8,
            radius: enemyStats[kind].radius,
            flash: 0,
            charge: 0,
          })
        }
    } else if (mob) enemies.push({ kind: mob, id: 1, x: 0, z: 0, yaw: 0, radius: size, flash: 0, charge: 0 })
    else
      enemies.push({
        kind: 'boss',
        id: 1,
        x: 0,
        z: squad ? -4 : 0,
        yaw: 0,
        radius: enemyStats.boss.radius,
        flash: 0,
        charge: 0,
      })
    if (squad) {
      for (let i = 0; i < 32; i++) {
        const angle = (i * Math.PI) / 16
        const kind = mobs[i % mobs.length]!
        enemies.push({
          kind,
          id: i + 2,
          x: Math.sin(angle) * 13,
          z: Math.cos(angle) * 9,
          yaw: Math.PI + angle,
          radius: enemyStats[kind].radius,
          flash: 0,
          charge: 0,
        })
      }
    }
  }
  for (let i = 0; i < (boss || mob || crowd ? 0 : squad ? 4 : 1); i++) {
    const mech = createMech(
      spec.legs ?? (['biped', 'tracks', 'spider', 'biped'] as const)[i],
      spec.armor ?? 'medium',
      [0xff561c, 0x33dfff, 0x91fd42, 0xc17aff][i],
      models,
    )
    mechs.push(mech)
    if (gun || rack) {
      for (let j = 0; j < (rack ? 8 : 1); j++) {
        const group = mech.weaponModel(rack ? j : index)
        group.visible = true
        group.rotation.y = Math.PI / 2
        group.position.set((rack ? ((j % 2) - 0.5) * 2 : 0) - 0.36, rack ? 1.43 - Math.floor(j / 2) : 0, 0)
        scene.add(group)
      }
    } else {
      if (squad) {
        mech.root.position.set((i - 1.5) * 2.65, 0, 3)
        mech.root.rotation.y = Math.PI + (i - 1.5) * 0.25
      }
      scene.add(mech.root)
    }
  }
  function update(time: number, action: boolean) {
    if (!gun && !rack)
      mechs.forEach((mech, i) => mech.update(time, action ? 0.8 : 0, 0, squad ? i * 2 : index))
    if (horde) {
      const charge = action ? 0.5 + 0.48 * Math.sin(2 * time) : 0
      if (crowd) for (const enemy of enemies) enemy.charge = charge
      else enemies[0]!.charge = charge
      horde.update(enemies, time)
    }
  }
  for (let i = 0; i <= 40; i++) update(i / 30, false)
  return {
    scene,
    camera,
    update,
    frame(aspect: number, yaw: number, pitch: number, zoom: number) {
      const dist = span / (2 * Math.tan((29 * Math.PI) / 360) * Math.min(aspect, 1) * zoom)
      fog.near = dist + 0.7 * span
      fog.far = dist + 2 * span
      camera.aspect = aspect
      camera.position.set(
        Math.sin(yaw) * Math.cos(pitch) * dist,
        focus + Math.sin(pitch) * dist,
        Math.cos(yaw) * Math.cos(pitch) * dist,
      )
      camera.lookAt(0, focus, 0)
      camera.updateProjectionMatrix()
    },
    dispose() {
      for (const mech of mechs) mech.dispose()
      horde?.dispose()
      key.shadow.dispose()
      floor.geometry.dispose()
      floor.material.dispose()
    },
  }
}
