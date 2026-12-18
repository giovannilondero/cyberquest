import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Scene } from 'three'
import { createWeaponLoot, LOOT_CAP } from '../src/render/weapon-loot.ts'

const drops = (scene: Scene) => scene.getObjectByName('weaponLoot')?.children ?? []
const gunMeshes = (scene: Scene) => {
  let n = 0
  scene.traverse((o) => {
    if (o instanceof Mesh && o.name.startsWith('weaponLoot:gun/')) n++
  })
  return n
}

test('weapon loot floats every gun over a holo pad, recycles slots and disposes cleanly', () => {
  const scene = new Scene()
  const loot = createWeaponLoot(scene, undefined)
  loot.update([], 0)
  assert.equal(drops(scene).length, 0)
  const all = Array.from({ length: 8 }, (_, gun) => ({ id: gun + 1, x: gun * 2, z: -gun, gun }))
  loot.update(all, 0)
  assert.equal(drops(scene).length, 8)
  assert.ok(gunMeshes(scene) >= 8)
  loot.update(all, 1)
  for (const [i, d] of drops(scene).entries()) {
    assert.equal(d.position.x, all[i]!.x)
    assert.equal(d.scale.x, 1)
    const gun = d.getObjectByName('weaponLoot:gun')!
    assert.ok(gun.position.y > 0.7, 'gun hovers above the pad')
  }
  loot.update(all.slice(0, 2), 1.1)
  assert.equal(drops(scene).length, 2)
  loot.update([{ id: 50, x: 0, z: 0, gun: 4 }, ...all.slice(0, 2)], 1.2)
  assert.equal(drops(scene).length, 3)
  const many = Array.from({ length: 40 }, (_, i) => ({ id: 100 + i, x: i, z: 0, gun: i % 8 }))
  loot.update(many, 2)
  assert.equal(drops(scene).length, LOOT_CAP)
  loot.dispose()
  loot.dispose()
  assert.equal(scene.children.length, 0)
  loot.update(many, 3)
  assert.equal(scene.children.length, 0)
})
