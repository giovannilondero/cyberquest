import { test } from 'node:test'
import assert from 'node:assert/strict'
import { InstancedBufferGeometry, Mesh, Scene } from 'three'
import { standard } from '../src/game.ts'
import { createEffects } from '../src/render/fx.ts'
import { S } from '../src/render/fx/batch.ts'
import { createSimulation } from '../src/sim/index.ts'
import { kinds } from '../src/sim/catalog.ts'

function inspect(scene: Scene, shape: number) {
  const points = []
  for (const mesh of scene.children) {
    if (!(mesh instanceof Mesh && mesh.geometry instanceof InstancedBufferGeometry)) continue
    const geometry = mesh.geometry
    const axis = geometry.getAttribute('iAxis')
    if (!axis) continue
    const pos = geometry.getAttribute('iPos')
    const param = geometry.getAttribute('iParam')
    for (let i = 0; i < geometry.instanceCount; i++) {
      if (param.getY(i) !== shape) continue
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const endX = x + axis.getX(i)
      const endY = y + axis.getY(i)
      const endZ = z + axis.getZ(i)
      assert.ok([x, y, z, endX, endY, endZ].every(Number.isFinite))
      points.push({ x, y, z, endX, endY, endZ })
    }
  }
  return points
}

function setup(high: boolean) {
  const scene = new Scene()
  const fx = createEffects(scene, high)
  const view = createSimulation({
    map: 'rain',
    seed: 1,
    pilots: [{ id: 1, name: 'Test', loadout: standard }],
  }).view()
  const pilot = view.players.pop()!
  return { scene, fx, view, pilot }
}

test('the reaper leaves its shade even if no previous frame contained the victim', () => {
  const { scene, fx, view } = setup(false)
  try {
    view.events = [{ kind: 'kill', x: 2, z: 3, value: kinds.indexOf('reaper'), playerId: 1 }]
    fx.emit(view, 1)
    fx.update(view, 1 / 60, 1)
    assert.equal(inspect(scene, S.ghost).length, 1)
  } finally {
    fx.dispose()
  }
})

for (const high of [false, true]) {
  test('each reflection adds one chevron and the paired pulse joins both origins, high=' + high, () => {
    const { scene, fx, view } = setup(high)
    const origin = { x: 2, z: 3, playerId: 1 }
    try {
      for (let value = 1; value <= 3; value++) {
        view.events = [{ ...origin, kind: 'echo', value }]
        fx.emit(view, 1)
        fx.update(view, 1 / 60, 1)
        assert.equal(inspect(scene, S.spark).length, value * 2)
        for (let i = 0; i < 6; i++) fx.update(view, 0.1, 1)
        assert.equal(inspect(scene, S.spark).length, 0)
      }
      const chain = { ...origin, kind: 'chain', value: 9, tx: 10, tz: 9 } as const
      view.events = [chain]
      fx.emit(view, 1)
      fx.update(view, 1 / 60, 1)
      const strands = inspect(scene, S.spark)
      assert.equal(strands.filter((p) => p.x === chain.x && p.z === chain.z).length, 2)
      assert.equal(strands.filter((p) => Math.hypot(p.endX - chain.tx, p.endZ - chain.tz) < 1e-5).length, 2)
      assert.ok(strands.some((p) => p.y > 1.5))
      for (let i = 0; i < 6; i++) fx.update(view, 0.1, 1)
      view.events = [{ ...chain, tx: origin.x, tz: origin.z }]
      fx.emit(view, 1)
      fx.update(view, 1 / 60, 1)
      assert.equal(inspect(scene, S.spark).length, 0)
    } finally {
      fx.dispose()
    }
    assert.equal(scene.children.length, 0)
  })
}

test('dash afterimages are spaced by distance and never repeat while blocked', () => {
  function run(positions: number[]) {
    const { scene, fx, view, pilot } = setup(true)
    try {
      view.players.push(pilot)
      pilot.dodging = true
      pilot.z = 0
      view.events = [{ kind: 'dash', x: 0, z: 0, value: 0, playerId: pilot.id }]
      fx.emit(view, 1)
      for (const x of positions) {
        pilot.x = x
        fx.update(view, 1 / 60, 1)
      }
      return inspect(scene, S.ghost)
    } finally {
      fx.dispose()
    }
  }
  const combined = run([4])
  assert.ok(combined.length > 0)
  assert.deepEqual(run([1, 2, 3, 4, 4, 4]), combined)
})
