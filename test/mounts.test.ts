import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, Quaternion, Vector3 } from 'three'
import { createMech, type Mech } from '../src/render/mech.ts'

const FPS = 60

function find(mech: Mech, name: string): Object3D {
  const o = mech.root.getObjectByName(name)
  assert.ok(o, `missing ${name}`)
  return o
}

/** Visible meshes of the weapon parts on a mount kick. */
function shownWeapons(mech: Mech, slot: number): string[] {
  const out: string[] = []
  find(mech, `mountKick${slot}`).children.forEach((c) => {
    if (c.visible && /weapon\d+$/.test(c.name)) out.push(c.name.replace(/.*\//, ''))
  })
  return out
}

function run(
  mech: Mech,
  guns: readonly number[],
  from: number,
  seconds: number,
  each?: (t: number) => void,
): number {
  let t = from
  for (let i = 0; i < seconds * FPS; i++) {
    t += 1 / FPS
    mech.equip(guns)
    each?.(t)
    mech.update(t, 0, 0, guns[0] ?? 0, { x: 0, z: 0, yaw: 0, dodging: false })
  }
  return t
}

const flashOn = (mech: Mech, slot: number, gun: number): boolean =>
  find(mech, `mountKick${slot}/weapon${gun}/flash`).visible

test('legacy single-gun mode keeps the mounts hidden', () => {
  const mech = createMech('biped', 'medium')
  run(mech, [], 0, 0.3)
  for (const s of [1, 2, 3]) assert.equal(find(mech, `mount${s}`).visible, false)
  assert.equal(mech.muzzles[0], mech.muzzle)
  mech.fire(2)
  mech.update(1, 0, 0, 2)
  assert.equal(find(mech, 'weapon2').visible, true)
  mech.dispose()
})

test('equip shows four distinct guns: one in hand, three on mounts', () => {
  for (const legs of ['biped', 'spider', 'tracks'] as const) {
    const mech = createMech(legs, 'heavy')
    run(mech, [0, 3, 5, 7], 0, 0.5)
    assert.equal(find(mech, 'weapon0').visible, true)
    assert.deepEqual(shownWeapons(mech, 1), ['weapon3'])
    assert.deepEqual(shownWeapons(mech, 2), ['weapon5'])
    assert.deepEqual(shownWeapons(mech, 3), ['weapon7'])
    for (const s of [1, 2, 3]) assert.equal(find(mech, `mount${s}`).visible, true)
    mech.dispose()
  }
})

test('mounts aim along the root forward despite the bladed torso', () => {
  const mech = createMech('biped', 'medium')
  run(mech, [1, 2, 4, 6], 0, 1)
  mech.root.updateMatrixWorld(true)
  const q = new Quaternion()
  const fwd = new Vector3()
  for (const s of [1, 2, 3]) {
    find(mech, `mountKick${s}`).getWorldQuaternion(q)
    fwd.set(0, 0, 1).applyQuaternion(q)
    assert.ok(fwd.z > 0.97, `mount ${s} forward ${fwd.toArray()}`)
  }
  // Layout from above: pods either side of the aim line, dorsal centred and highest.
  const p = [1, 2, 3].map((s) => find(mech, `muzzle${s}`).getWorldPosition(new Vector3()))
  const [a, b, c] = p as [Vector3, Vector3, Vector3]
  assert.ok(a.x > 0.25 && b.x < -0.25, `pods ${a.x} ${b.x}`)
  assert.ok(Math.abs(a.x + b.x) < 0.08, 'pods symmetric about the aim')
  assert.ok(Math.abs(c.x) < 0.06, `dorsal centred ${c.x}`)
  assert.ok(c.y > a.y && c.y > b.y && a.y > 1.6, 'dorsal sits above the pods, pods above the shoulders')
  for (const v of p) assert.ok(v.y < 2.8 && Math.abs(v.z) < 1.2, 'mounts stay close to the body')
  mech.dispose()
})

test('fire animates only the slot that holds the fired gun', () => {
  const mech = createMech('biped', 'medium')
  const guns = [0, 3, 5, 7]
  let t = run(mech, guns, 0, 0.5)
  const kick = find(mech, 'mountKick2')
  const rest = kick.rotation.x
  mech.fire(5)
  t = run(mech, guns, t, 1 / FPS)
  assert.equal(flashOn(mech, 2, 5), true)
  assert.equal(flashOn(mech, 1, 3), false)
  assert.equal(flashOn(mech, 3, 7), false)
  assert.ok(kick.rotation.x < rest - 0.01, 'pod recoils')
  assert.ok(Math.abs(find(mech, 'mountKick1').rotation.x) < 1e-3, 'other pod still')
  // Simultaneous volley: every mount flashes on the same frame.
  t = run(mech, guns, t, 0.5)
  for (const g of guns) mech.fire(g)
  run(mech, guns, t, 1 / FPS)
  assert.equal(flashOn(mech, 1, 3), true)
  assert.equal(flashOn(mech, 2, 5), true)
  assert.equal(flashOn(mech, 3, 7), true)
  assert.equal(find(mech, 'flash0').visible, true)
  assert.equal(mech.muzzleOf(7), mech.muzzles[3])
  assert.equal(mech.muzzleOf(0), mech.muzzle)
  mech.dispose()
})

test('duplicate guns take turns and re-equipping does not rebuild', () => {
  const mech = createMech('biped', 'light')
  const guns = [4, 4, 4, 4]
  let t = run(mech, guns, 0, 0.5)
  const kick1 = find(mech, 'mountKick1')
  const before = kick1.children.length
  const fired = new Set<Object3D>()
  for (let i = 0; i < 4; i++) {
    mech.fire(4)
    fired.add(mech.muzzleOf(4))
    t = run(mech, guns, t, 1 / FPS)
  }
  assert.equal(fired.size, 4, 'each slot fires once in a round')
  t = run(mech, [4, 1, 4, 4], t, 0.2)
  t = run(mech, guns, t, 0.2)
  assert.equal(kick1.children.length, before + 1, 'one new gun cached, nothing duplicated')
  // Emptying a slot folds the mount away.
  run(mech, [4, 4], t, 1)
  assert.equal(find(mech, 'mount3').visible, false)
  assert.equal(find(mech, 'mount1').visible, true)
  mech.dispose()
})

test('mounted state stays finite under heavy fire and motion', () => {
  const mech = createMech('tracks', 'medium')
  let x = 0
  run(mech, [7, 7, 1, 2], 0, 3, (t) => {
    x += 0.05
    if (Math.floor(t * 20) % 2 === 0) for (const g of [7, 1, 2]) mech.fire(g)
  })
  mech.update(3.1, 0, 0, 7, { x, z: 0, yaw: 1, dodging: true })
  mech.root.updateMatrixWorld(true)
  for (const m of mech.muzzles) {
    const v = m.getWorldPosition(new Vector3())
    assert.ok(Number.isFinite(v.x + v.y + v.z))
  }
  mech.dispose()
})
