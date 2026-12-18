import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Random } from '@typeonce/ritmo'
import { neutral, standard, defaultGuns, type Run } from '../src/game.ts'
import { Battle } from '../src/sim/battle.ts'
import { Rack } from '../src/sim/rack.ts'
import { Terrain } from '../src/sim/terrain.ts'
import { getMission } from '../src/campaign.ts'
import { createSimulation } from '../src/sim/index.ts'
import { checksum } from '../src/net/checksum.ts'
import { MAX_BULLETS } from '../src/sim/catalog.ts'

const run = (count = 1): Run => ({
  map: 'rain',
  seed: 714,
  pilots: Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: 'P' + i,
    loadout: { ...standard, guns: [...defaultGuns] },
  })),
})
const at = { x: 0, z: 0 }

test('selecting a different mount every tick has no effect on a sustained four-gun salvo', () => {
  const counts = Array<number>(8).fill(0)
  const simulate = (rotate: boolean) => {
    const b = new Battle(run())
    const rng = Random.make(9)
    const log = []
    for (let i = 0; i < 240; i++) {
      b.begin(i)
      b.command({ ...neutral, id: 1, fire: true, weapon: rotate ? i % 4 : 0 })
      b.pilots(rng)
      const shots = b.events.filter((e) => e.kind === 'shot')
      if (i === 0) {
        assert.deepEqual(
          shots.map((e) => e.value),
          [0, 1, 2, 3],
        )
        assert.equal(new Set(shots.map((e) => e.x)).size, 4)
      }
      if (!rotate) for (const e of shots) counts[e.value]!++
      if (i === 1) assert.equal(shots.length, 0)
      log.push(...shots.map((e) => [i, e.value, e.x, e.z]))
    }
    return log
  }
  assert.deepEqual(simulate(false), simulate(true))
  assert.ok(counts[0]! > counts[3]! && counts[3]! > counts[1]! && counts[1]! > counts[2]! && counts[2]! > 1)
})

test('salvage never duplicates a gun, transfers both ways and keeps the longer reload on refit', () => {
  const rack = new Rack(standard, 17, 1)
  for (let i = 0; i < 9; i++) rack.drop(at)
  assert.equal(rack.drops.length, 4)
  rack.tick(at, undefined)
  assert.equal(new Set([...rack.reserve, ...rack.guns]).size, 8)
  const backup = rack.reserve[0]!
  rack.fired(2, 70)
  rack.install(2, backup)
  assert.deepEqual(rack.guns, [0, 1, backup, 3])
  assert.equal(rack.reserve[0], 2)
  rack.install(0, 2)
  for (let t = 0; t < 69; t++) rack.tick(at, undefined)
  assert.equal(rack.ready(0), false)
  assert.equal(rack.ready(2), false)
  rack.tick(at, undefined)
  assert.ok(rack.ready(0) && rack.ready(2))
  rack.install(0, 0)
  assert.deepEqual(rack.guns, [0, 1, backup, 3])
  assert.equal(rack.ready(0), false)
})

test('weapon pickup respects gates and no action can synthesize a gun', () => {
  const rack = new Rack(standard, 89, 1)
  const terrain = new Terrain(getMission(1))
  const gate = terrain.gates[0]!
  const side = gate.alongX ? 'z' : 'x'
  const pilot = { x: gate.x, z: gate.z }
  const drop = { ...pilot }
  pilot[side]++
  drop[side]--
  rack.drop(drop)
  const gun = rack.drops[0]!.gun
  rack.tick(pilot, terrain)
  rack.install(0, gun)
  assert.deepEqual(rack.guns, defaultGuns)
  gate.hp = 0
  rack.tick(pilot, terrain)
  assert.deepEqual(rack.reserve, [gun])
  for (const slot of [NaN, 0.5, -1, 4, 91]) rack.install(slot, gun)
  for (const id of [NaN, 0, -1, 8]) rack.install(1, id)
  assert.deepEqual(rack.guns, defaultGuns)
  assert.deepEqual(rack.reserve, [gun])
})

test('a personal find is reversible in co-op, leaves starting gear and snapshots intact, and replays identically', () => {
  for (const mission of [0, 1]) {
    const setup = run(2)
    if (mission) setup.mission = mission
    const saved = structuredClone(setup)
    const a = createSimulation(setup),
      b = createSimulation(structuredClone(setup))
    const initial = a.view()
    const gun = initial.players[0]!.weaponDrops![0]!.gun
    let view = initial
    for (let tick = 0; tick < 150; tick++) {
      const cmd = {
        ...neutral,
        id: 1,
        z: tick < 55 ? -1 : 0,
        weapon: 1,
        fire: tick >= 60,
        ...(tick === 60 ? { swap: gun } : tick === 130 ? { swap: 1 } : {}),
      }
      view = a.step([cmd, { ...neutral, id: 2 }])
      assert.equal(checksum(view), checksum(b.step([cmd, { ...neutral, id: 2 }])))
      if (tick === 60) {
        assert.deepEqual(view.players[0]!.loadout.guns, [0, gun, 2, 3])
        assert.deepEqual(view.players[0]!.reserve, [1])
        assert.equal(view.players[1]!.weaponDrops!.length, 1)
        assert.deepEqual(view.players[1]!.reserve, [])
      }
    }
    assert.deepEqual(view.players[0]!.reserve, [gun])
    assert.deepEqual(view.players[0]!.loadout.guns, defaultGuns)
    assert.deepEqual(initial.players[0]!.loadout.guns, defaultGuns)
    assert.deepEqual(initial.players[0]!.reserve, [])
    assert.deepEqual(setup, saved)
  }
})

test('new guns drop on team kills and destructible crates even after the initial pickup', () => {
  const b = new Battle({ ...run(2), mission: 1 })
  const rng = Random.make(27)
  for (let i = 0; i < 5; i++) {
    const enemy = b.spawn('crawler', rng, b.expedition!.start)!
    b.damageEnemy(enemy, enemy.hp, (i % 2) + 1)
  }
  for (const p of b.players) assert.equal(p.rack.drops.length, 2)
  const exp = b.expedition!
  const crate = exp.props.find((prop) => prop.kind === 'crate')!
  exp.intercept(b, { kind: 'rail', x: crate.x, z: crate.z, damage: 1000, owner: 1, radius: 0.2 })
  for (const p of b.players) assert.equal(p.rack.drops.length, 3)
})

test('four fully upgraded pilots keep live enemy patterns under the projectile cap', () => {
  const setup = run(4)
  for (const p of setup.pilots) p.loadout.guns = [0, 1, 4, 5]
  const b = new Battle(setup)
  const rng = Random.make(42)
  for (const p of b.players) {
    for (const upgrade of ['gemella', 'gemella', 'overclock', 'overclock'] as const) b.grant(p, upgrade)
    b.command({ ...neutral, id: p.pilot.id, fire: true })
  }
  let peak = 0
  for (let t = 0; t < 300; t++) {
    b.begin(t)
    b.pilots(rng)
    if (t % 20 === 0)
      for (let i = 0; i < 32; i++) b.addBullet({ kind: 'hostile', x: 20, z: 15, vx: 0, vz: 0, life: 100 })
    b.bulletsTick()
    peak = Math.max(peak, b.bullets.length)
    if (t === 90) assert.equal(b.bullets.filter((b) => b.kind === 'hostile').length, 160)
  }
  assert.ok(peak < MAX_BULLETS)
})
