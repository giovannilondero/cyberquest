import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Random } from '@typeonce/ritmo'
import { neutral, standard, defaultGuns, type Run } from '../src/game.ts'
import { Battle } from '../src/sim/battle.ts'
import { Rack } from '../src/sim/rack.ts'
import { Terrain } from '../src/sim/terrain.ts'
import { getMission } from '../src/campaign.ts'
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

function collect(rack: Rack, guns: number[]) {
  for (const gun of guns) rack.drops.push({ ...at, id: gun + 1, gun })
  rack.tick(at, undefined)
  for (let t = 0; t < 20; t++) rack.tick(at, undefined)
}

test('each starter fires alone in both modes, even with an empty slot selected or extra guns requested', () => {
  for (const mission of [0, 1])
    for (let gun = 0; gun < 8; gun++) {
      const setup = run()
      if (mission) setup.mission = mission
      setup.pilots[0]!.loadout.guns = [gun, (gun + 1) % 8, (gun + 2) % 8, (gun + 3) % 8]
      const b = new Battle(setup)
      const p = b.players[0]!
      assert.deepEqual(p.rack.guns, [gun, -1, -1, -1])
      assert.deepEqual(p.rack.drops, [])
      b.command({ ...neutral, id: 1, fire: true, weapon: 3 })
      b.pilots(Random.make(1))
      assert.deepEqual(
        b.events.filter((e) => e.kind === 'shot').map((e) => e.value),
        [gun],
      )
      assert.ok(b.view().players[0]!.recharge!.every(Number.isFinite))
    }
})

test('personal loot fills the selected free slot first, then remaining mounts before the reserve', () => {
  const r = new Rack(standard, 8, 1)
  for (let i = 0; i < 4; i++) r.drop(at)
  const ids = r.drops.map((d) => d.gun)
  r.tick(at, undefined, 3)
  assert.deepEqual(r.guns, [0, ids[1], ids[2], ids[0]])
  assert.deepEqual(r.reserve, [ids[3]])
  assert.deepEqual(r.drops, [])
})

test('promotion preserves the primary, gun timers and empty slots', () => {
  const rack = new Rack(standard, 3, 1)
  collect(rack, [2])
  rack.fired(1, 55)
  rack.install(0, 2)
  assert.deepEqual(rack.guns, [2, 0, -1, -1])
  assert.deepEqual(rack.reserve, [])
  for (let t = 0; t < 54; t++) rack.tick(at, undefined)
  assert.equal(rack.ready(0), false)
  rack.tick(at, undefined)
  assert.equal(rack.ready(0), true)
  assert.equal(rack.ready(2), false)
  rack.install(0, 0)
  assert.deepEqual(rack.guns, [0, 2, -1, -1])
})

test('selecting a different mount every tick has no effect on a sustained four-gun salvo', () => {
  const counts = Array<number>(8).fill(0)
  const simulate = (rotate: boolean) => {
    const b = new Battle(run())
    collect(b.players[0]!.rack, [1, 2, 3])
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
  assert.equal(rack.drops.length, 7)
  collect(rack, [])
  const original = [...rack.guns]
  const replaced = original[2]!
  assert.equal(new Set([...rack.reserve, ...rack.guns]).size, 8)
  const backup = rack.reserve[0]!
  rack.fired(2, 70)
  rack.install(2, backup)
  assert.deepEqual(rack.guns, [0, original[1], backup, original[3]])
  assert.equal(rack.reserve[0], replaced)
  rack.install(0, replaced)
  for (let t = 0; t < 69; t++) rack.tick(at, undefined)
  assert.equal(rack.ready(0), false)
  assert.equal(rack.ready(2), false)
  rack.tick(at, undefined)
  assert.ok(rack.ready(0) && rack.ready(2))
  rack.install(0, 0)
  assert.deepEqual(rack.guns, [0, original[1], backup, original[3]])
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
  assert.deepEqual(rack.guns, [0, -1, -1, -1])
  gate.hp = 0
  rack.tick(pilot, terrain)
  assert.deepEqual(rack.reserve, [])
  for (const slot of [NaN, 0.5, -1, 4, 91]) rack.install(slot, gun)
  for (const id of [NaN, 0, -1, 8]) rack.install(1, id)
  assert.deepEqual(rack.guns, [0, gun, -1, -1])
  assert.deepEqual(rack.reserve, [])
})

test('a personal drop and promotion leave the other pilot, snapshots and starting gear intact', () => {
  for (const mission of [0, 1]) {
    const setup = run(2)
    if (mission) setup.mission = mission
    const saved = structuredClone(setup)
    const b = new Battle(setup)
    const initial = b.view()
    const p = b.players[0]!
    for (const pilot of b.players) pilot.rack.drop(p)
    const gun = p.rack.drops[0]!.gun
    b.command({ ...neutral, id: 1, weapon: 2 })
    b.pilots(Random.make(1))
    const found = b.view()
    assert.deepEqual(found.players[0]!.loadout.guns, [0, -1, gun, -1])
    assert.deepEqual(found.players[1]!.loadout.guns, [0, -1, -1, -1])
    assert.equal(found.players[1]!.weaponDrops!.length, 1)
    b.command({ ...neutral, id: 1, swap: gun })
    assert.deepEqual(b.view().players[0]!.loadout.guns, [gun, -1, 0, -1])
    assert.deepEqual(found.players[0]!.loadout.guns, [0, -1, gun, -1])
    assert.equal(checksum(initial), checksum(new Battle(saved).view()))
    assert.deepEqual(setup, saved)
  }
})

test('team kills release seven personal weapons at scaled thresholds and crates offer an earlier find', () => {
  for (const count of [1, 2, 4]) {
    const b = new Battle(run(count))
    const rng = Random.make(27)
    const first = count === 1 ? 4 : count === 2 ? 6 : 11
    for (let i = 1; i <= 280; i++) {
      const enemy = b.spawn('crawler', rng, at)!
      b.damageEnemy(enemy, enemy.hp, (i % count) + 1)
      if (i <= first) for (const p of b.players) assert.equal(p.rack.drops.length, Number(i === first))
    }
    for (const p of b.players) assert.equal(p.rack.drops.length, 7)
  }
  const b = new Battle({ ...run(2), mission: 1 })
  const exp = b.expedition!
  const crate = exp.props.find((prop) => prop.kind === 'crate')!
  exp.intercept(b, { kind: 'rail', x: crate.x, z: crate.z, damage: 1000, owner: 1, radius: 0.2 })
  for (const p of b.players) assert.equal(p.rack.drops.length, 1)
})

test('four fully upgraded pilots keep live enemy patterns under the projectile cap', () => {
  const setup = run(4)
  const b = new Battle(setup)
  const rng = Random.make(42)
  for (const p of b.players) {
    collect(p.rack, [1, 4, 5])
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
