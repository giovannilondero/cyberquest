import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Mesh, Vector3 } from 'three'
import { groups, type Family, type Models } from '../src/render/baku.ts'
import { decodeModels } from '../src/render/load-models.ts'
import { createMech } from '../src/render/mech.ts'
import { WEAPONS } from '../src/render/mech/weapons.ts'
import { bossRig } from '../src/render/monsters/bosses.ts'
import { maps } from '../src/game.ts'

const raw = async (family: Family) =>
  Uint8Array.from(await readFile(new URL('../public/models/' + family + '.glb', import.meta.url))).buffer
const models: Models = new Map(
  (
    await Promise.all((Object.keys(groups) as Family[]).map(async (id) => decodeModels(id, await raw(id))))
  ).flatMap((parts) => [...parts]),
)

test('rig contracts reject a GLB in the wrong slot', async () => {
  await assert.rejects(decodeModels('cyborg', await raw('bosses')), /Invalid Baku mesh/)
})

test('baked meshes stay finite, indexed, correctly scaled and within budget', () => {
  assert.equal(models.size, 17)
  for (const [name, pieces] of models) {
    let triangles = 0
    for (const { geometry } of pieces) {
      for (const attribute of ['position', 'normal'])
        assert.ok(geometry.getAttribute(attribute).array.every(Number.isFinite), name)
      const count = geometry.getAttribute('position').count
      assert.ok(geometry.index!.array.every((i) => i < count))
      triangles += geometry.index!.count / 3
      geometry.computeBoundingSphere()
      const sphere = geometry.boundingSphere!
      assert.ok(sphere.center.length() + sphere.radius < 9, name)
    }
    assert.ok(triangles > 100 && triangles < (name.startsWith('weapon') ? 3500 : 7500), name)
  }
})

test('all eight weapons meet the muzzle plane and both grip sockets', () => {
  for (const [i, spec] of WEAPONS.entries()) {
    const gun = models.get('weapon' + i)!
    const points = gun.flatMap(({ geometry }) => {
      const position = geometry.getAttribute('position')
      return Array.from({ length: position.count }, (_, j) => new Vector3().fromBufferAttribute(position, j))
    })
    for (const grip of [spec.right, spec.left]) {
      const center = new Vector3(...grip.pos)
      assert.ok(
        points.some((p) => p.distanceTo(center) < 0.11),
        'grip ' + i,
      )
    }
    const [x, y, z] = spec.muzzle
    assert.ok(
      points.some((p) => Math.abs(p.z - z) < 0.012 && Math.hypot(p.x - x, p.y - y) < 0.135),
      'muzzle ' + i,
    )
  }
})

test('both blueprint caches coexist, survive swaps and share only identical variants', () => {
  const make = (assets?: Models) => createMech('spider', 'heavy', 0x3399ff, assets)
  const a = make(),
    b = make(models),
    c = make(models)
  const head = (mech: ReturnType<typeof make>) =>
    (mech.root.getObjectByName('head')!.children.find((o) => o instanceof Mesh) as Mesh).geometry
  try {
    assert.notEqual(head(a), head(b))
    assert.equal(head(b), head(c))
    for (let i = 0; i < 400; i++) {
      for (const mech of [a, b]) mech.update(i / 60, 0.83, 0, Math.floor(i / 50))
      const muzzle = (m: typeof a) => m.muzzle.getWorldPosition(new Vector3())
      assert.ok(muzzle(a).distanceTo(muzzle(b)) < 1e-6)
    }
  } finally {
    a.dispose()
    b.dispose()
    c.dispose()
  }
})

for (const map of maps)
  test('boss replacement keeps animated sockets and materials for ' + map, () => {
    const a = bossRig(map),
      b = bossRig(map, models)
    try {
      assert.deepEqual(
        a.parts.map((p) => p.count),
        b.parts.map((p) => p.count),
      )
      const slots = map === 'forest' || map === 'abyss' ? 2 : 1
      for (const [i, part] of b.parts.entries()) {
        const g = part.geometry,
          prior = a.parts[i]!.geometry
        assert.equal(g.getAttribute('aPart').count, g.getAttribute('position').count)
        if (i < slots) assert.ok(g.index!.count < prior.index!.count)
        else assert.equal(g.index!.count, prior.index!.count)
      }
    } finally {
      for (const part of [...a.parts, ...b.parts]) part.geometry.dispose()
    }
  })
