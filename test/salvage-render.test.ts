import { test } from 'node:test'
import assert from 'node:assert/strict'
import { InstancedMesh, Matrix4, Mesh, Scene, Vector3 } from 'three'
import { maps } from '../src/game.ts'
import type { Expedition, Incident, Prop } from '../src/mission.ts'
import { createSalvage } from '../src/render/salvage.ts'

const view = (props: Prop[], incident?: Incident) => ({ props, incident }) as unknown as Expedition
const named = (scene: Scene, name: string) => scene.getObjectByName(name) as InstancedMesh
const fx = (scene: Scene, kind: string) => {
  const out: InstancedMesh[] = []
  scene.traverse((o) => {
    if (o instanceof InstancedMesh && o.name === `salvage:fx:${kind}`) out.push(o)
  })
  return out
}
const live = (meshes: InstancedMesh[]) => meshes.reduce((n, m) => n + m.count, 0)
const positions = (meshes: InstancedMesh[]) => {
  const m = new Matrix4()
  const p = new Vector3()
  const out: Vector3[] = []
  for (const mesh of meshes)
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m)
      out.push(p.setFromMatrixPosition(m).clone())
    }
  return out
}

const props = (): Prop[] => [
  { id: 1, x: 0, z: 0, kind: 'barrel', hp: 30, maxHp: 30 },
  { id: 2, x: 4, z: 0, kind: 'crate', hp: 40, maxHp: 40 },
  { id: 3, x: -4, z: 2, kind: 'vault', hp: 120, maxHp: 120 },
]

test('salvage props render intact per biome and quality, then dispose cleanly', () => {
  for (const map of maps)
    for (const high of [true, false]) {
      const scene = new Scene()
      const salvage = createSalvage(scene, map, high)
      salvage.update(view(props()), 0)
      for (const kind of ['barrel', 'crate', 'vault']) {
        assert.equal(named(scene, `salvage:${kind}`).count, 1, `${map} ${kind}`)
        assert.equal(named(scene, `salvage:${kind}:wreck`).count, 0)
      }
      salvage.update(undefined, 0.1)
      assert.equal(named(scene, 'salvage:barrel').count, 0)
      salvage.dispose()
      assert.equal(scene.children.length, 0)
    }
})

test('shattered props leave a wreck and throw debris that bounces and settles on the ground', () => {
  const scene = new Scene()
  const salvage = createSalvage(scene, 'lava', true)
  const list = props()
  salvage.update(view(list), 0)
  for (const p of list) p.hp = 0
  salvage.update(view(list), 1 / 60)
  for (const kind of ['barrel', 'crate', 'vault']) {
    assert.equal(named(scene, `salvage:${kind}`).count, 0)
    assert.equal(named(scene, `salvage:${kind}:wreck`).count, 1)
  }
  assert.ok(live(fx(scene, 'shard')) > 30)
  assert.ok(live(fx(scene, 'spark')) > 50)
  assert.ok(live(fx(scene, 'smoke')) > 10)
  assert.ok(live(fx(scene, 'flash')) >= 2)
  const start = positions(fx(scene, 'shard'))
  let peak = 0
  for (let f = 2; f < 60 * 5; f++) {
    salvage.update(view(list), f / 60)
    for (const p of positions(fx(scene, 'shard'))) {
      assert.ok(p.y > -0.01, 'debris never sinks through the ground while live')
      assert.ok(Number.isFinite(p.x + p.y + p.z))
      peak = Math.max(peak, p.y)
    }
  }
  assert.ok(peak > 1.2, 'debris is thrown upward')
  const settled = positions(fx(scene, 'shard'))
  assert.equal(settled.length, start.length, 'debris persists after landing')
  assert.ok(
    settled.every((p) => p.y < 0.3),
    'debris comes to rest on the ground',
  )
  const spread = Math.max(...settled.map((p) => Math.hypot(p.x, p.z)))
  assert.ok(spread > 1.5, 'debris scatters away from the prop')
  assert.equal(live(fx(scene, 'flash')), 0, 'flashes burn out')
  assert.equal(named(scene, 'salvage:relic').count, 1, 'the vault reveals its relic')
  salvage.dispose()
})

test('props already broken when first seen show only their wreck', () => {
  const scene = new Scene()
  const salvage = createSalvage(scene, 'abyss', false)
  salvage.update(view(props().map((p) => ({ ...p, hp: 0 }))), 3)
  assert.equal(named(scene, 'salvage:vault:wreck').count, 1)
  assert.equal(live(fx(scene, 'shard')), 0)
  salvage.dispose()
})

test('incident site lights up, tracks progress, and powers down when resolved', () => {
  for (const kind of ['relay', 'storm', 'convoy'] as const) {
    const scene = new Scene()
    const salvage = createSalvage(scene, 'rain', true)
    const incident: Incident = { x: 10, z: -6, kind, state: 'waiting', progress: 0, seconds: 30 }
    salvage.update(view([], incident), 0)
    const site = scene.getObjectByName(`incident:${kind}`)!
    const beacon = site.getObjectByName('beacon') as Mesh
    assert.ok(site.visible && beacon.visible)
    assert.deepEqual([site.position.x, site.position.z], [10, -6])
    incident.state = 'active'
    incident.progress = 0.5
    for (let f = 1; f < 30; f++) salvage.update(view([], incident), f / 60)
    assert.ok(beacon.visible)
    incident.state = kind === 'storm' ? 'lost' : 'won'
    incident.progress = 1
    salvage.update(view([], incident), 0.5)
    assert.ok(live(fx(scene, 'spark')) > 20, 'resolution bursts')
    for (let f = 0; f < 120; f++) salvage.update(view([], incident), 0.5 + f / 60)
    assert.equal(beacon.visible, false, 'resolved site deactivates')
    salvage.update(view([]), 3)
    assert.equal(site.visible, false)
    salvage.dispose()
  }
})
