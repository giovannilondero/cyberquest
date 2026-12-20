import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Random } from '@typeonce/ritmo'
import { type Biome, standard, type View } from '../src/game.ts'
import { Battle } from '../src/sim/battle.ts'
import { Decals, G } from '../src/render/fx/batch.ts'
import { createWarnings } from '../src/render/fx/warnings.ts'

const setup = (map: Biome, mission = 0) => {
  const b = new Battle({
    map,
    mission,
    seed: 1,
    pilots: [1, 2].map((id) => ({ id, name: String(id), loadout: standard })),
  })
  const rng = Random.make(9)
  const ground = new Decals(20, { value: 0 }, { normal: false, depthTest: true }, 11)
  const draw = createWarnings(ground, map)
  function marks(view: View) {
    ground.begin()
    draw(view)
    ground.flush()
    const params = ground.mesh.geometry.getAttribute('iParam')
    return Array.from({ length: ground.count }, (_, i) => ({
      shape: params.getY(i),
      extent: params.getX(i),
      detail: params.getZ(i),
      progress: params.getW(i),
    }))
  }
  return { b, rng, marks, dispose: () => ground.dispose() }
}

test('mortar warnings match all three fans aimed at the living pilot, even while retreating', (t) => {
  const { b, rng, marks, dispose } = setup('rain')
  t.after(dispose)
  const mob = b.spawn('mortar', rng, { x: 0, z: 0 })!
  mob.windup = 2
  b.players[0]!.hp = 0
  b.players[0]!.downed = true
  b.players[1]!.x = 6
  b.players[1]!.z = 0
  b.enemiesTick(rng)
  const warnings = marks(b.view())
  assert.equal(warnings.length, 5)
  b.enemiesTick(rng)
  assert.equal(b.bullets.length, 15)
  for (const [i, bullet] of b.bullets.entries()) {
    const ray = warnings[i % 5]!
    assert.equal(ray.shape, G.lane)
    const dot = Math.sin(ray.detail) * bullet.vx + Math.cos(ray.detail) * bullet.vz
    assert.ok(dot / Math.hypot(bullet.vx, bullet.vz) > 0.99999)
  }
  assert.equal(marks(b.view()).length, 0)
})

test('the sniper retains its locked bearing, clipped by a live gate until it opens', (t) => {
  const { b, rng, marks, dispose } = setup('rain', 1)
  t.after(dispose)
  const gate = b.expedition!.terrain.gates[0]!
  const sniper = b.spawn('sniper', rng, { x: gate.x - 7, z: gate.z })!
  sniper.yaw = Math.PI / 2
  sniper.charge = 0.5
  const [closed] = marks(b.view())
  assert.ok(closed && closed.extent > 6 && closed.extent < 6.5)
  assert.equal(closed.progress, 0.5)
  assert.ok(Math.abs(closed.detail - sniper.yaw) < 1e-6)
  gate.hp = 0
  const [open] = marks(b.view())
  assert.ok(open && open.extent > 15)
  sniper.frost = 8
  assert.deepEqual(marks(b.view()), [])
})

for (const map of ['abyss', 'lava'] as const)
  test('shockwave warning has a fixed damage boundary in ' + map, (t) => {
    const { b, rng, marks, dispose } = setup(map)
    t.after(dispose)
    const brute = b.spawn('brute', rng, { x: 0, z: 0 })!
    brute.windup = 2
    brute.charge = 0.4
    const first = marks(b.view())
    b.enemiesTick(rng)
    const final = marks(b.view())
    b.enemiesTick(rng)
    const impact = b.events.find((e) => e.kind === 'blast')!
    for (const rings of [first, final]) {
      assert.equal(rings.length, 2)
      const rim = rings[0]!
      assert.equal(rim.shape, G.ring)
      assert.ok(Math.abs(rim.extent * (1 - rim.detail) - impact.value) < 1e-5)
    }
    assert.ok(first[1]!.extent < final[1]!.extent)
  })

for (const kind of ['reaper', 'brute'] as const)
  test(kind + ' rush tells match the unobstructed dash', (t) => {
    const { b, rng, marks, dispose } = setup('rain')
    t.after(dispose)
    const mob = b.spawn(kind, rng, { x: 0, z: 0 })!
    mob.windup = 1
    mob.charge = 0.9
    for (const p of b.players) {
      p.x = -14
      p.z = 0
    }
    const [rush] = marks(b.view())
    assert.ok(rush && rush.shape === G.rush)
    do {
      b.enemiesTick(rng)
    } while (mob.dashLeft > 0)
    assert.ok(Math.abs(mob.x - Math.sin(rush.detail) * rush.extent) < 1e-4)
    assert.ok(Math.abs(mob.z - Math.cos(rush.detail) * rush.extent) < 1e-4)
  })

for (const mission of [5, 10, 15, 20, 25, 30]) {
  test(
    'mission ' + mission + ' shows the first salvo through all 42 charge ticks, even when the target dodges',
    (t) => {
      const { b, rng, marks, dispose } = setup('rain', mission)
      t.after(dispose)
      const center = b.expedition!.boss
      const boss = b.spawn('boss', rng, center)!
      const pilot = b.players[0]!
      b.players[1]!.downed = true
      boss.goalZ += 6
      // Charge is also nonzero behind the opening shield.
      b.enemiesTick(rng)
      assert.ok(boss.charge > 0)
      assert.deepEqual(marks(b.view()), [])
      boss.invuln = 0
      for (const phase of [1, 2, 3]) {
        boss.phase = phase
        boss.hp = boss.maxHp * (phase === 1 ? 1 : phase === 2 ? 0.5 : 0.2)
        for (const cycle of [0, 1]) {
          boss.slotTicks = cycle * 180
          b.bullets.length = 0
          let locked: number[] = []
          for (let i = 0; i < 42; i++) {
            pilot.x = boss.x + (i === 29 ? 10 : 0)
            pilot.z = boss.z + (i === 29 ? 0 : -10)
            b.enemiesTick(rng)
            const warnings = marks(b.view())
            assert.ok(warnings.length)
            assert.ok(
              warnings.every(
                (w) => w.shape === G.lane && w.extent <= 8 && Math.abs(w.progress - i / 42) < 1e-6,
              ),
            )
            const angles = warnings.map((w) => w.detail)
            if (i === 29) {
              assert.ok(Math.abs(boss.yaw - boss.locked) > 1)
              locked = angles
            }
            if (i >= 30) assert.deepEqual(angles, locked)
          }
          assert.equal(b.bullets.length, 0)
          b.enemiesTick(rng)
          assert.equal(locked.length, b.bullets.length)
          for (const [i, bullet] of b.bullets.entries()) {
            const angle = locked[i]!
            const dot = Math.sin(angle) * bullet.vx + Math.cos(angle) * bullet.vz
            assert.ok(dot / Math.hypot(bullet.vx, bullet.vz) > 0.99999)
          }
          assert.deepEqual(marks(b.view()), [])
        }
      }
    },
  )
}
