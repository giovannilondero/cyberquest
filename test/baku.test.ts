import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Mesh, Vector3 } from 'three'
import { mobRigs } from '../src/render/monsters.ts'
import { mobNames, groups, type Family, type Models } from '../src/render/baku.ts'
import { decodeModels, modelPath, type ModelSource } from '../src/render/load-models.ts'
import { createMech } from '../src/render/mech.ts'
import { WEAPONS } from '../src/render/mech/weapons.ts'
import { bossRig } from '../src/render/monsters/bosses.ts'
import { loosePieces } from './model-solids.ts'
import { RIG } from '../src/render/mech/rig.ts'
import { scratchFor } from '../src/render/monsters/rig.ts'
import { armors, legs, maps } from '../src/game.ts'

const raw = async (family: Family, source: ModelSource) =>
  Uint8Array.from(await readFile(new URL('../public' + modelPath(family, source), import.meta.url))).buffer
const models = async (source: ModelSource): Promise<Models> =>
  new Map(
    (
      await Promise.all(
        (Object.keys(groups) as Family[]).map(async (id) => decodeModels(id, await raw(id, source))),
      )
    ).flatMap((parts) => [...parts]),
  )
const bloodshot = await models('bloodshot')
const baku = await models('baku')

function rigTest(title: string, run: (pack: Models) => void) {
  test('Bloodshot · ' + title, () => run(bloodshot))
  test('Baku · ' + title, () => run(baku))
}

test('rig contracts reject a GLB in the wrong slot', async () => {
  for (const source of ['bloodshot', 'baku'] as const) {
    await assert.rejects(decodeModels('cyborg', await raw('bosses', source)), /Invalid GLB mesh/)
  }
})

rigTest('baked meshes stay finite, indexed, correctly scaled and within budget', (models) => {
  assert.equal(models.size, 25)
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

rigTest('each rigid part forms one connected assembly across materials', (models) => {
  for (const [name, surfaces] of models) assert.deepEqual(loosePieces(surfaces), [], name)
  const head = models.get('head')!
  const loose = { finish: 'steel', geometry: head[0]!.geometry.clone().translate(1, 0, 0) }
  assert.ok(loosePieces([...head, loose]).length > 0)
})

rigTest('all eight weapons meet the muzzle plane and both grip sockets', (models) => {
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

rigTest('blueprint caches coexist, survive swaps and share only identical variants', (models) => {
  const make = (assets?: Models) => createMech('spider', 'heavy', 0x3399ff, assets)
  const a = make(),
    b = make(models),
    c = make(models),
    other = make(models === bloodshot ? baku : bloodshot)
  // The rig is skinned: one merged mesh per material, shared by identical blueprints.
  const head = (mech: ReturnType<typeof make>) => (mech.root.getObjectByName('mech/paint') as Mesh).geometry
  try {
    assert.notEqual(head(a), head(b))
    assert.equal(head(b), head(c))
    assert.notEqual(head(b), head(other))
    for (let i = 0; i < 400; i++) {
      for (const mech of [a, b]) mech.update(i / 60, 0.83, 0, Math.floor(i / 50))
      const muzzle = (m: typeof a) => m.muzzle.getWorldPosition(new Vector3())
      assert.ok(muzzle(a).distanceTo(muzzle(b)) < 1e-6)
    }
  } finally {
    a.dispose()
    b.dispose()
    c.dispose()
    other.dispose()
  }
})

for (const map of [...maps, ...mobNames] as const)
  rigTest('keeps animated sockets and materials for ' + map, (models) => {
    const make = (assets?: Models) =>
      map === 'rain' || map === 'forest' || map === 'abyss' || map === 'lava'
        ? bossRig(map, assets)
        : mobRigs[map](assets)
    const a = make(),
      b = make(models)
    try {
      assert.deepEqual(
        a.parts.map((p) => p.count),
        b.parts.map((p) => p.count),
      )
      const original = scratchFor(a),
        replacement = scratchFor(b)
      for (const charge of [0, 0.5, 1]) {
        const pose = {
          t: 1 + charge,
          dt: 1 / 60,
          seed: 0.3,
          gait: 0.2,
          move: 0.7,
          speed: 2,
          dirX: 0,
          dirZ: 1,
          turn: 0.3,
          charge,
          flash: 0,
          recoil: 1 - charge,
          death: 0,
        }
        a.pose(pose, original)
        b.pose(pose, replacement)
        assert.deepEqual(replacement, original)
      }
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

for (const chassis of legs)
  for (const armor of armors)
    rigTest('both hands hold every gun during motion and swaps on ' + chassis + ' / ' + armor, (models) => {
      const mech = createMech(chassis, armor, 0xff561c, models)
      const guns = WEAPONS.map((_, i) => mech.root.getObjectByName('weapon' + i)!)
      const hands = [mech.root.getObjectByName('handL')!, mech.root.getObjectByName('handR')!]
      const seen = new Set<number>()
      try {
        for (let i = 0; i < 640; i++) {
          const t = i / 60
          mech.update(t, 0.8, i % 20 < 5 ? 1 : 0, Math.floor(i / 80), {
            x: 6 * Math.sin(t),
            z: 6 * Math.cos(t),
            yaw: 3 * t,
            dodging: i % 77 < 7,
          })
          const active = guns.findIndex((g) => g.visible)
          seen.add(active)
          const gun = guns[active]!
          const spec = WEAPONS[active]!
          for (const [index, hand] of hands.entries()) {
            const handPoint = hand.localToWorld(new Vector3(...RIG.handGrip))
            const socket = gun.localToWorld(new Vector3(...(index ? spec.right : spec.left).pos))
            assert.ok(handPoint.distanceTo(socket) < 0.001, hand.name + ' weapon ' + active + ' tick ' + i)
          }
          const barrel = gun.localToWorld(new Vector3(...spec.muzzle))
          assert.ok(mech.muzzle.getWorldPosition(new Vector3()).distanceTo(barrel) < 0.001)
        }
        assert.equal(seen.size, WEAPONS.length)
      } finally {
        mech.dispose()
      }
    })

test('a shot interrupts the visual swap and flashes only its actual barrel', () => {
  for (const pack of [undefined, baku, bloodshot]) {
    const mech = createMech('biped', 'medium', 0xff561c, pack)
    const flashes = WEAPONS.map((_, i) => mech.root.getObjectByName('flash' + i)!)
    try {
      mech.update(0, 0, 0, 7)
      for (const [i, spec] of WEAPONS.entries()) {
        const time = i + 1
        mech.update(time, 0, 0, i)
        mech.fire(i)
        mech.update(time + 0.01, 0, 1 / 3, i)
        assert.ok(flashes[i]!.parent!.visible)
        assert.deepEqual(
          flashes.map((f) => f.visible),
          WEAPONS.map((_, j) => i === j),
        )
        assert.deepEqual(mech.muzzle.position.toArray(), [...spec.muzzle])
        mech.update(time + 0.1, 0, 1 / 3, i)
        assert.ok(flashes.every((f) => !f.visible))
      }
      mech.fire(1)
      mech.update(10, 0, 0.7, 4)
      assert.ok(flashes.every((f) => !f.visible))
    } finally {
      mech.dispose()
    }
  }
})

test('Bloodshot solids have closed oriented edges, unit normals and nonzero triangle area', () => {
  for (const [part, surfaces] of bloodshot) {
    for (const { finish, geometry } of surfaces) {
      const label = part + ' / ' + finish
      const position = geometry.getAttribute('position')
      const normals = geometry.getAttribute('normal')
      const indices = geometry.index!
      const vertex = (i: number) => new Vector3().fromBufferAttribute(position, i)
      const normal = (i: number) => new Vector3().fromBufferAttribute(normals, i)
      assert.equal(indices.count % 3, 0, label)
      // Flat caps and beveled faces duplicate positions at a normal split.
      // Compare exact coordinates so a cap displaced by one float is caught.
      const ids = new Map<string, number>()
      const welded = Array.from({ length: position.count }, (_, i) => {
        assert.ok(Math.abs(normal(i).length() - 1) < 0.001, label)
        const xyz = vertex(i).toArray().join(',')
        if (!ids.has(xyz)) ids.set(xyz, ids.size)
        return ids.get(xyz)!
      })
      const edges = new Set<number>()
      for (let i = 0; i < indices.count; i += 3) {
        const a = indices.getX(i)
        const b = indices.getX(i + 1)
        const c = indices.getX(i + 2)
        const face = vertex(b)
          .sub(vertex(a))
          .cross(vertex(c).sub(vertex(a)))
        assert.ok(face.length() > 1e-10, label)
        assert.ok(face.dot(normal(a).add(normal(b)).add(normal(c))) > 0, label)
        for (let j = 0; j < 3; j++) {
          const from = welded[indices.getX(i + j)]!
          const to = welded[indices.getX(i + ((j + 1) % 3))]!
          const edge = from * ids.size + to
          assert.ok(!edges.has(edge), label)
          edges.add(edge)
        }
      }
      for (const edge of edges)
        assert.ok(edges.has((edge % ids.size) * ids.size + Math.floor(edge / ids.size)), label)
    }
  }
})
