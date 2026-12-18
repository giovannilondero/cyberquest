import { test } from 'node:test'
import assert from 'node:assert/strict'
import { standard, type Enemy } from '../src/game.ts'
import { createSimulation } from '../src/sim/index.ts'
import { kinds } from '../src/sim/catalog.ts'
import { blastOffset, finale, FINALE_SECONDS } from '../src/render/finale.ts'
import { createFinale } from '../src/render/fx/finale.ts'
import { Particles, Rings } from '../src/render/fx/pools.ts'

function squad() {
  return createSimulation({
    seed: 7,
    map: 'rain',
    pilots: [1, 2].map((id) => ({ id, name: 'P' + id, loadout: standard })),
  }).view()
}
test('victory focuses the slain boss even after collateral kills empty the final view', () => {
  const prev = squad()
  const end = squad()
  end.phase = 'won'
  end.events.push(
    { kind: 'kill', playerId: 2, x: 12, z: 10, value: kinds.indexOf('boss') },
    { kind: 'kill', playerId: 1, x: -9, z: 8, value: kinds.indexOf('crawler') },
  )
  assert.deepEqual(finale(prev, end, 1, false), { x: 12, z: 10, won: true, elapsed: 0, reduced: false })
})
test('defeat follows the last standing ally and never displaces enemies in the simulation', () => {
  const prev = squad()
  prev.players[0]!.hp = 0
  const end = structuredClone(prev)
  end.phase = 'lost'
  const ally = end.players[1]!
  ally.hp = 0
  const scene = finale(prev, end, 1, false)
  assert.equal(scene.x, ally.x)
  assert.equal(scene.z, ally.z)
  const enemy: Enemy = {
    kind: 'brute',
    id: 10,
    x: ally.x,
    z: ally.z,
    hp: 3,
    maxHp: 5,
    radius: 1,
    flash: 0,
    charge: 0,
    yaw: 0,
  }
  scene.elapsed = 1
  assert.ok(blastOffset(enemy, scene).x > ally.x)
  assert.equal(enemy.x, ally.x)
  assert.equal(blastOffset(enemy, { ...scene, reduced: true }), enemy)
})
test('a late frame fires each death effect once and reduced motion skips lightning', () => {
  for (const won of [true, false]) {
    let flashes = 0
    const render = createFinale({
      sparks: new Particles(300),
      smoke: new Particles(100),
      rings: new Rings(60),
      flare() {
        flashes++
      },
      bolt() {
        assert.fail('reduced motion')
      },
      q: 1,
      high: true,
      recentBlast: () => false,
    })
    render(won, 3, 7, 0, true)
    render(won, 3, 7, FINALE_SECONDS, true)
    const total = flashes
    assert.ok(total > 0)
    render(won, 3, 7, FINALE_SECONDS, true)
    assert.equal(flashes, total)
  }
})
