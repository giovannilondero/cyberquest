import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Random } from '@typeonce/ritmo'
import { neutral, standard } from '../src/game.ts'
import { Battle } from '../src/sim/battle.ts'
import { bulletKinds } from '../src/sim/catalog.ts'
import { missions } from '../src/campaign.ts'

function expedition(count = 1, id = 1) {
  const b = new Battle({
    mission: id,
    map: 'rain',
    seed: 42,
    pilots: Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      name: 'Pilot',
      loadout: { ...standard, guns: [4] },
    })),
  })
  const rng = Random.make(42)
  return { b, run: b.expedition!, p: b.players[0]!, rng }
}
test('all four mounts fire together regardless of the inventory cursor', () => {
  for (let slot = 0; slot < 4; slot++) {
    const { b, rng, p } = expedition()
    for (const gun of [5, 6, 7]) p.rack.drops.push({ id: gun + 1, gun, x: p.x, z: p.z })
    p.rack.tick(p, undefined)
    p.rack.reset()
    b.command({ ...neutral, id: 1, fire: true, weapon: slot })
    b.pilots(rng)
    assert.deepEqual(
      b.events.filter((e) => e.kind === 'shot').map((e) => e.value),
      [4, 5, 6, 7],
    )
    assert.deepEqual([...new Set(b.bullets.map((b) => b.kind))], bulletKinds.slice(4))
    assert.equal(b.bullets.filter((b) => b.kind === 'cryo').length, 3)
    assert.ok(b.bullets.find((b) => b.kind === 'missile')!.homing > 0)
  }
})
test('Tesla arcs once per target and cryo holds a living target still', () => {
  const { b, rng, p } = expedition()
  const enemies = [2, 4, 6, 8, 10].map((d) => b.spawn('brute', rng, { x: p.x + d, z: p.z })!)
  b.addBullet({ kind: 'arc', x: p.x + 2, z: p.z, vx: 0, vz: 0, owner: 1 })
  b.bulletsTick()
  assert.equal(b.events.filter((e) => e.kind === 'arc').length, 3)
  assert.equal(enemies.filter((e) => e.hp < e.maxHp).length, 4)
  b.addBullet({ kind: 'cryo', x: p.x + 2, z: p.z, vx: 0, vz: 0, owner: 1 })
  b.bulletsTick()
  assert.ok(enemies[0]!.stun > 0)
})
test('a teammate collecting drops credits both wallets, inventory is single-use', () => {
  const { b, run, p, rng } = expedition(2)
  const before = run.view()
  const target = b.spawn('brute', rng, { x: p.x, z: p.z })!
  b.damageEnemy(target, target.hp, 1)
  assert.ok(run.xp > 0)
  assert.equal(p.credits, 0)
  run.tick(b, rng)
  assert.ok(p.credits > 0)
  assert.equal(b.players[1]!.credits, p.credits)
  assert.equal(before.xp, 0)
  p.gear = 'medkit'
  run.use(b, p)
  assert.equal(p.gear, 'medkit')
  p.hp = 1
  run.use(b, p)
  assert.equal(p.gear, undefined)
  assert.ok(p.hp > 1)
  p.gear = 'turret'
  run.use(b, p)
  assert.equal(run.view().turrets.length, 1)
  p.gear = 'extinguisher'
  b.addBullet({ kind: 'hostile', x: p.x, z: p.z, vx: 1, vz: 1 })
  run.use(b, p)
  assert.equal(b.bullets.length, 0)
})
test('XP opens a shop, enforces prices on the server and never spends for an idle pilot', () => {
  const { b, run, p, rng } = expedition(2)
  p.credits = 21
  run.xp = run.nextXp + 7
  b.outcome(rng)
  assert.equal(b.phase, 'draft')
  assert.equal(run.level, 2)
  assert.equal(run.xp, 7)
  const cards = b.view().players[0]!
  assert.deepEqual(cards.prices, [0, 20, 45])
  b.command({ ...neutral, id: 1, choice: 2 })
  assert.equal(p.credits, 21)
  assert.equal(p.upgrades.length, 0)
  b.command({ ...neutral, id: 1, choice: 1 })
  b.command({ ...neutral, id: 1, choice: 0 })
  assert.equal(p.credits, 1)
  assert.deepEqual(p.upgrades, [cards.options[1]])
  const teammate = b.players[1]!
  teammate.credits = 50
  const free = teammate.options[0]
  assert.equal(b.view().draftSeconds, 16)
  for (let i = 0; i < 60; i++) b.director(rng)
  assert.equal(b.view().draftSeconds, 15)
  for (let i = 0; i < 899; i++) b.director(rng)
  assert.equal(b.phase, 'draft')
  b.director(rng)
  assert.equal(b.phase, 'fight')
  assert.equal(teammate.credits, 50)
  assert.deepEqual(teammate.upgrades, [free])
  assert.equal(b.wave, 1)
})
test('intact gates absorb hostile rounds, can be shot or cut, and award XP just once', () => {
  for (const weld of [true, false]) {
    const { b, run, p } = expedition(1, missions.find((m) => m.grid.some((row) => row.includes('G')))!.id)
    const gate = run.terrain.gates[0]!
    const shot = { x: gate.x, z: gate.z, radius: 0.18, owner: 1, damage: 1000 }
    assert.ok(run.intercept(b, { ...shot, kind: 'hostile' }))
    assert.equal(gate.hp, gate.maxHp)
    if (weld) {
      p.x = gate.x + (gate.alongX ? 0 : 3)
      p.z = gate.z + (gate.alongX ? 3 : 0)
      p.gear = 'welder'
      run.use(b, p)
      assert.equal(p.gear, undefined)
    } else assert.ok(run.intercept(b, { ...shot, kind: 'rifle' }))
    assert.equal(gate.hp, 0)
    const xp = run.xp
    assert.ok(xp > 0)
    assert.equal(run.intercept(b, { ...shot, kind: 'rifle' }), false)
    assert.equal(run.xp, xp)
  }
})
test('mission state and boss positions follow the grid on every map', () => {
  for (const m of missions) {
    const { b, run, p, rng } = expedition(1, m.id)
    assert.equal(b.biome, m.map)
    assert.equal(run.terrain.blocked(p.x, p.z, 0.75), false)
    assert.equal(run.stage, 'explore')
    Object.assign(p, run.boss)
    run.tick(b, rng)
    assert.equal(
      b.enemies.some((e) => e.kind === 'boss'),
      false,
    )
    // Complete objectives in reverse order. Defenders keep their progress after leaving.
    for (const obj of [...run.objectives].reverse()) {
      p.x = obj.x
      p.z = obj.z
      if (obj.kind === 'destroy') {
        run.intercept(b, { ...obj, kind: 'rail', radius: 0.3, owner: 1, damage: 5000 })
      } else {
        run.tick(b, rng)
        const value = obj.progress
        assert.ok(value > 0)
        Object.assign(p, run.start)
        run.tick(b, rng)
        if (m.element === 'void') assert.ok(obj.progress < value)
        else assert.equal(obj.progress, value)
        p.x = obj.x
        p.z = obj.z
        for (let i = 0; i < 602 && obj.progress < 1; i++) run.tick(b, rng)
      }
      assert.equal(obj.progress, 1)
    }
    Object.assign(p, run.boss)
    for (let i = 0; i < 5000 && !b.enemies.some((e) => e.kind === 'boss'); i++) {
      b.outcome(rng)
      if (b.phase === 'draft') b.command({ ...neutral, id: 1, choice: 0 })
      b.director(rng)
    }
    const boss = b.enemies.find((e) => e.kind === 'boss')!
    assert.ok(boss, m.name)
    assert.equal(boss.x, run.boss.x)
    assert.equal(boss.z, run.boss.z)
    boss.invuln = 0
    b.damageEnemy(boss, boss.hp * 2, 1)
    b.outcome(rng)
    assert.equal(b.phase, 'won', m.name)
  }
})

test('a level queues in combat, gives grace on return and does not replace a team revive', () => {
  const { b, run, p, rng } = expedition(2)
  const mate = b.players[1]!
  b.hurt(mate, mate.hp)
  const nearby = b.spawn('brute', rng, { x: p.x, z: p.z + 6 })!
  run.xp = run.nextXp
  for (let i = 0; i < 479; i++) b.outcome(rng)
  assert.equal(b.view().phase, 'fight')
  b.outcome(rng)
  assert.equal(b.view().phase, 'draft')
  assert.equal(mate.hp, 0)
  for (const id of [1, 2]) b.command({ ...neutral, id, choice: 0 })
  b.director(rng)
  assert.equal(mate.downed, true)
  assert.equal(b.hurt(p, 50), false)
  b.damageEnemy(nearby, nearby.hp, 1)
  p.gear = 'welder'
  run.use(b, p)
  assert.equal(mate.downed, false)
  assert.ok(mate.hp > 0)
})

test('steering and sentry target the visible enemy instead of a closer one across a gate', () => {
  const { b, run, p, rng } = expedition()
  const gate = run.terrain.gates[0]!
  const place = (d: number) => ({ x: gate.x + (gate.alongX ? 0 : d), z: gate.z + (gate.alongX ? d : 0) })
  Object.assign(p, place(2))
  b.spawn('brute', rng, place(-2))
  const visible = b.spawn('brute', rng, place(8))
  assert.equal(b.nearestEnemy(p.x, p.z), visible)
  p.gear = 'turret'
  run.use(b, p)
  for (let i = 0; i < 12; i++) run.tick(b, rng)
  assert.ok(b.bullets.some((shot) => shot.owner === 1))
})

test('starting the Portovecchio terminal early brings reinforcements on the objective timer', () => {
  const { b, run, rng, p } = expedition()
  const terminal = run.view().objectives.find((o) => o.kind === 'hack')!
  p.x = terminal.x
  p.z = terminal.z
  for (let i = 0; i < 15; i++) run.tick(b, rng)
  const before = b.enemies.length
  run.tick(b, rng)
  assert.ok(b.enemies.length > before)
  assert.equal(
    b.enemies.some((e) => e.openingVolley),
    false,
  )
})
