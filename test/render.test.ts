import { createObjects } from '../src/render/objects.ts'
import { cameraScale } from '../src/render/framing.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { InstancedMesh, Scene, Vector3 } from 'three'
import { armors, legs, maps, neutral, standard } from '../src/game.ts'
import { createMech } from '../src/render/mech.ts'
import { solveTwoBone, twoBoneResult } from '../src/render/mech/ik.ts'
import { createMonsters } from '../src/render/monsters.ts'
import { createEffects } from '../src/render/fx.ts'
import { createSimulation } from '../src/sim/index.ts'
import { enemyStats, kinds, MAX_ENEMIES } from '../src/sim/catalog.ts'

test('two-bone solver reaches its target even when it lies along the pole', () => {
  const origin = new Vector3()
  const pole = new Vector3(0, 0, 1)
  for (const target of [new Vector3(0.3, -0.4, 0.1), new Vector3(0, 0, 0.7), new Vector3(0, 0, -0.7)]) {
    const pose = solveTwoBone(origin, target, 0.5, 0.5, pole, 1, twoBoneResult())
    const mid = new Vector3(0, -0.5, 0).applyQuaternion(pose.upper)
    const tip = new Vector3(0, -0.5, 0).applyQuaternion(pose.lower).applyQuaternion(pose.upper).add(mid)
    assert.ok(mid.distanceTo(pose.mid) < 1e-6)
    assert.ok(tip.distanceTo(target) < 1e-6)
  }
})

test('all chassis keep a finite muzzle transform across weapon swaps and gait changes', () => {
  // Keep a pilot alive to exercise ref-counted resources during loadout changes.
  const anchor = createMech('biped', 'medium', 0x3399ff)
  const position = new Vector3()
  try {
    for (const armor of armors)
      for (const drive of legs) {
        const mech = createMech(drive, armor, 0xff561c)
        try {
          for (let i = 0; i < 392; i++) {
            mech.update(i / 60, i % 2, i % 5 === 0 ? 1 : 0, Math.floor(i / 49))
            mech.muzzle.getWorldPosition(position)
            assert.ok(position.length() < 5, drive + ' ' + armor)
          }
        } finally {
          mech.dispose()
        }
      }
    anchor.update(1, 1, 1, 0)
    assert.ok(anchor.muzzle.getWorldPosition(position).length() < 5)
  } finally {
    anchor.dispose()
  }
})

for (const map of maps)
  test('render a full horde, dissolve and release the scene in ' + map, () => {
    const scene = new Scene()
    const monsters = createMonsters(scene, map)
    const fx = createEffects(scene, true)
    const sim = createSimulation({ map, seed: 1, pilots: [{ id: 1, name: 'Test', loadout: standard }] })
    const mobs = kinds.filter((k) => k !== 'boss')
    const group = Array.from({ length: MAX_ENEMIES }, (_, i) => {
      const kind: (typeof kinds)[number] = i === 0 ? 'boss' : mobs[i % mobs.length]!
      return {
        id: i,
        kind,
        x: i % 10,
        z: Math.floor(i / 10),
        yaw: i,
        radius: enemyStats[kind].radius,
        flash: 0,
        charge: 0.8,
      }
    })
    monsters.update(group, 0)
    monsters.update(group, 0.5)
    const view = sim.step([{ ...neutral, id: 1, fire: true, yaw: Math.PI / 2 }])
    fx.emit(view, 1)
    fx.update(view, 1 / 60, 1)
    let instances = 0
    scene.traverse((obj) => {
      if (obj instanceof InstancedMesh) {
        instances += obj.count
        assert.ok(obj.count <= obj.instanceMatrix.count)
        assert.ok(obj.instanceMatrix.array.every(Number.isFinite))
      }
    })
    assert.ok(instances >= MAX_ENEMIES)
    monsters.update([], 1)
    monsters.update([], 2)
    monsters.dispose()
    fx.dispose()
    assert.equal(scene.children.length, 0)
  })

test('a turret firing on its last tick never flashes the pilot’s gun', () => {
  const view = createSimulation({
    map: 'rain',
    mission: 1,
    seed: 1,
    pilots: [{ id: 1, name: 'Test', loadout: standard }],
  }).view()
  const shots: number[] = []
  const fx = createEffects(new Scene(), false, (e) => shots.push(e.value))
  try {
    view.expedition!.turrets = [{ x: 12, z: 17, id: 22, life: 0.01, yaw: 1 }]
    view.events = [{ kind: 'shot', x: 12, z: 17, playerId: 1, value: 4 }]
    fx.emit(view, 1)
    view.expedition!.turrets = []
    fx.emit(view, 1)
    assert.deepEqual(shots, [])
    view.events = [{ kind: 'shot', x: 1, z: 2, playerId: 1, value: 4 }]
    fx.emit(view, 1)
    assert.deepEqual(shots, [4])
  } finally {
    fx.dispose()
  }
})

test('zoom changes exploration scale but always leaves the boss volley in view', () => {
  const wide = cameraScale(90, false)
  const close = cameraScale(130, false)
  assert.ok(close < 1 && wide > 1)
  assert.equal(cameraScale(130, true), cameraScale(90, true))
  assert.ok(cameraScale(130, true) > wide)
})

test('crossing a terminal retracts it locally without changing objective progress or radius', () => {
  const scene = new Scene()
  const objects = createObjects(scene, true)
  const ex = createSimulation({
    map: 'rain',
    mission: 1,
    seed: 1,
    pilots: [{ id: 1, name: 'Test', loadout: standard }],
  }).view().expedition!
  const marker = ex.objectives.find((o) => o.kind === 'hack')!
  marker.progress = 0.4
  const snapshot = structuredClone(ex)
  try {
    objects.update(ex, 0)
    const group = scene.getObjectByName('objective:hack')!
    const scale = group.scale.clone()
    objects.update(ex, 0.1, marker)
    assert.equal(group.scale.x, scale.x)
    assert.equal(group.scale.z, scale.z)
    assert.ok(group.scale.y < scale.y * 0.25)
    objects.update(ex, 0.2, { x: marker.x + 5, z: marker.z })
    assert.deepEqual(group.scale, scale)
    assert.deepEqual(ex, snapshot)
  } finally {
    objects.dispose()
  }
})
