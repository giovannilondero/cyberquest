import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Matrix4, Vector3 } from 'three'
import { eclipseRig, forgeRig } from '../src/render/monsters/special.ts'
import { scratchFor, type PoseCtx, type Rig } from '../src/render/monsters/rig.ts'

const ctx = (over: Partial<PoseCtx> = {}): PoseCtx => ({
  t: 1.3,
  dt: 1 / 60,
  seed: 0.4,
  gait: 0.3,
  move: 0.6,
  speed: 2,
  dirX: 0,
  dirZ: 1,
  turn: 0.2,
  charge: 0,
  flash: 0,
  recoil: 0,
  death: 0,
  ...over,
})

function posed(rig: Rig, c: PoseCtx): Matrix4[][] {
  const out = scratchFor(rig)
  rig.pose(c, out)
  return out
}

/** Root-space bounds of every posed vertex. */
function bounds(rig: Rig, out: Matrix4[][]): Box3 {
  const box = new Box3()
  const v = new Vector3()
  for (const [i, part] of rig.parts.entries()) {
    const pos = part.geometry.getAttribute('position')
    for (const m of out[i]!)
      for (let k = 0; k < pos.count; k += 7) box.expandByPoint(v.fromBufferAttribute(pos, k).applyMatrix4(m))
  }
  return box
}

const translation = (m: Matrix4) => new Vector3().setFromMatrixPosition(m)

for (const [name, make] of [
  ['Forgia', forgeRig],
  ['Eclisse', eclipseRig],
] as const) {
  test(name + ' builds tagged geometry at boss scale', () => {
    const rig = make()
    assert.equal(rig.nominalRadius, 2.45)
    assert.ok(rig.strideLen > 0 && rig.detail > 0)
    let tris = 0
    for (const part of rig.parts) {
      const g = part.geometry
      assert.ok(part.count >= 1)
      assert.equal(g.getAttribute('aPart').count, g.getAttribute('position').count)
      assert.ok(g.getAttribute('normal'))
      tris += ((g.index?.count ?? g.getAttribute('position').count) / 3) * part.count
    }
    assert.ok(tris > 20_000, 'high detail: ' + tris)
    assert.ok(tris < 250_000, 'bounded cost: ' + tris)
  })

  test(name + ' poses finite, deterministic matrices across its states', () => {
    const rig = make()
    for (const over of [
      {},
      { charge: 1 },
      { recoil: 1 },
      { death: 1, move: 0 },
      { move: 1, gait: 0.75, dirX: 0.6, dirZ: -0.8 },
    ]) {
      const a = posed(rig, ctx(over))
      const b = posed(rig, ctx(over))
      assert.deepEqual(a, b)
      for (const m of a.flat()) for (const e of m.elements) assert.ok(Number.isFinite(e))
    }
  })

  test(name + ' keeps a clear top-down silhouette near its hit radius', () => {
    const rig = make()
    const box = bounds(rig, posed(rig, ctx()))
    const half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2
    assert.ok(half > rig.nominalRadius * 0.9 && half < rig.nominalRadius * 1.6, 'half extent ' + half)
    assert.ok(box.max.y > 2.5, 'tall enough to read: ' + box.max.y)
  })

  test(name + ' telegraphs charge, kicks on recoil and collapses on death', () => {
    const rig = make()
    const idle = posed(rig, ctx())
    const charged = posed(rig, ctx({ charge: 1 }))
    const fired = posed(rig, ctx({ recoil: 1 }))
    const dead = posed(rig, ctx({ death: 1 }))
    const moved = (a: Matrix4[][], b: Matrix4[][]) =>
      a.flat().reduce((s, m, i) => s + translation(m).distanceTo(translation(b.flat()[i]!)), 0)
    assert.ok(moved(idle, charged) > 1, 'charge cue')
    assert.ok(moved(idle, fired) > 1, 'recoil cue')
    const top = (o: Matrix4[][]) => translation(o[0]![0]!).y
    assert.ok(top(dead) < top(idle) - 0.7, 'sinks when dying')
  })
}

test('Forgia cannons slide back on recoil and step with the gait', () => {
  const rig = forgeRig()
  const gun = (o: Matrix4[][]) => translation(o[5]![0]!)
  assert.ok(gun(posed(rig, ctx({ recoil: 1 }))).z < gun(posed(rig, ctx())).z - 0.2)
  const feet = (g: number) => posed(rig, ctx({ move: 1, gait: g }))[7]!.map((m) => translation(m).z)
  assert.notDeepEqual(feet(0.1), feet(0.6))
})

test('Eclisse blade wings orbit over time and fold up while charging', () => {
  const rig = eclipseRig()
  const wing = (o: Matrix4[][]) => translation(o[2]![0]!)
  const a = wing(posed(rig, ctx({ t: 1 })))
  const b = wing(posed(rig, ctx({ t: 2 })))
  assert.ok(a.distanceTo(b) > 0.1)
  const tipY = (o: Matrix4[][]) => new Vector3(0, 0, 2.5).applyMatrix4(o[2]![0]!).y
  assert.ok(tipY(posed(rig, ctx({ charge: 1 }))) > tipY(posed(rig, ctx())) + 0.8)
})
