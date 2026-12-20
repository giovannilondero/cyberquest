import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Random } from '@typeonce/ritmo'
import { missions } from '../src/campaign.ts'
import { neutral, standard } from '../src/game.ts'
import type { Element } from '../src/mission.ts'
import { Battle } from '../src/sim/battle.ts'
import { GATE_HP } from '../src/sim/terrain.ts'
import { HZ, enemyStats } from '../src/sim/catalog.ts'

function scenario(element: Element) {
  const m = missions.find((m) => m.element === element)!
  const b = new Battle({
    mission: m.id,
    seed: 3,
    map: m.map,
    pilots: [{ id: 1, name: 'A', loadout: standard }],
  })
  const rng = Random.make(3)
  const p = b.players[0]!,
    run = b.expedition!
  const advance = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      b.pilots(rng)
      run.fields.advance(b, rng)
    }
  }
  return { b, rng, p, run, advance }
}
test('lightning locks its warning to the ground and only strikes those who stay', () => {
  for (const evade of [true, false]) {
    const { p, run, b, advance } = scenario('storm')
    advance(6 * HZ)
    const [mark] = run.view().hazards
    assert.equal(mark?.kind, 'storm')
    if (evade) p.x += 5
    advance(89)
    assert.equal(p.hp, p.maxHp - (evade ? 0 : 25))
    assert.equal(b.events.at(evade ? -1 : -2)?.kind, 'lightning')
    assert.equal(run.view().hazards.length, 0)
  }
})
test('embers burn once per second for three seconds and the extinguisher removes them', () => {
  for (const extinguish of [true, false]) {
    const { p, run, b, advance } = scenario('fire')
    run.kill({ kind: 'crawler', x: p.x, z: p.z })
    advance(HZ)
    assert.equal(p.hp, p.maxHp - 8)
    if (extinguish) {
      p.gear = 'extinguisher'
      run.use(b, p)
    }
    advance(2 * HZ)
    assert.equal(p.hp, p.maxHp - (extinguish ? 8 : 24))
    assert.equal(run.view().hazards.length, 0)
  }
})
test('nature waits for silence and holy restores health only on a kill', () => {
  const n = scenario('nature')
  n.p.hp = 50
  n.advance(2 * HZ)
  assert.equal(n.p.hp, 50)
  n.advance(HZ)
  assert.equal(n.p.hp, 52)
  n.p.fire = true
  n.advance(2 * HZ)
  assert.equal(n.p.hp, 52)
  const { b, p, rng } = scenario('holy')
  p.hp = 50
  const e = b.spawn('brute', rng, p)!
  b.damageEnemy(e, 10, 1)
  assert.equal(p.hp, 50)
  b.damageEnemy(e, e.hp, 1)
  assert.equal(p.hp, 55)
})
test('ice changes braking and cooldown, water slows walking but extends dashes', () => {
  const [base, ice, water] = (['storm', 'ice', 'water'] as const).map(scenario)
  assert.ok(base && ice && water)
  for (const { p, advance } of [base, ice, water]) {
    p.move.x = 1
    advance(12)
  }
  assert.ok(ice.p.drift.x < water.p.drift.x && water.p.drift.x < base.p.drift.x)
  for (const { b } of [base, ice, water]) b.command({ ...neutral, id: 1, x: 1, dash: true })
  assert.ok(ice.p.dashCd < base.p.dashCd)
  assert.ok(water.p.dashVx > base.p.dashVx)
})
test('the fifth ordinary kill returns after two seconds, once, at half HP', () => {
  const { b, p, rng, advance } = scenario('undead')
  for (let i = 0; i < 5; i++) {
    const e = b.spawn('crawler', rng, p)!
    b.damageEnemy(e, e.hp, 1)
  }
  advance(119)
  assert.equal(b.enemies.length, 0)
  advance(1)
  const risen = b.enemies[0]!
  assert.equal(risen.hp, risen.maxHp / 2)
  assert.ok(risen.risen)
  b.damageEnemy(risen, risen.hp, 1)
  advance(120)
  assert.equal(b.enemies.length, 0)
})
test('earth fortifies gates and brutes, metal reduces damage and increases salvage', () => {
  const earth = scenario('earth')
  assert.equal(earth.run.terrain.gates[0]!.hp, GATE_HP * 1.5)
  const brute = earth.b.spawn('brute', earth.rng, earth.p)!
  assert.ok(brute.hp > enemyStats.brute.hp * 1.3)
  const { b, p, run, rng } = scenario('metal')
  const target = b.spawn('brute', rng, p)!
  b.damageEnemy(target, 12, 1)
  assert.equal(target.hp, target.maxHp - 9)
  b.damageEnemy(target, target.hp * 2, 1)
  run.tick(b, rng)
  assert.equal(p.credits, 13)
})
test('wind turns projectiles, gravity shortens lifetime and darkness accelerates enemies', () => {
  const { b, p } = scenario('wind')
  b.addBullet({ kind: 'rifle', x: p.x, z: p.z, vx: 0, vz: 0 })
  b.bulletsTick()
  assert.ok(b.bullets[0]!.x > p.x)
  b.begin(10 * HZ)
  b.bulletsTick()
  assert.ok(b.bullets[0]!.z > p.z)
  const g = scenario('gravity')
  g.b.addBullet({ kind: 'rifle', x: 10, z: 10, vx: 0, vz: 0, life: 100 })
  assert.equal(g.b.bullets[0]!.life, 70)
  const d = scenario('dark')
  const e = d.b.spawn('brute', d.rng, { x: d.p.x - 6, z: d.p.z })!
  const start = e.x
  d.b.enemiesTick(d.rng)
  assert.ok(e.vx > 0)
  assert.ok(Math.abs(((e.x - start) * HZ) / e.vx - 1.25) < 1e-8)
})
test('poison ticks until a medkit is used', () => {
  const { b, p, run, advance } = scenario('toxin')
  b.addBullet({ kind: 'hostile', x: p.x, z: p.z, vx: 0, vz: 0 })
  b.bulletsTick()
  const hit = p.hp
  advance(HZ)
  assert.equal(p.hp, hit - 3)
  assert.equal(b.view().players[0]!.poison, 3)
  p.gear = 'medkit'
  run.use(b, p)
  assert.equal(p.poison, 0)
  advance(HZ)
  assert.equal(p.hp, p.maxHp)
})
test('crystal shots reflect once from walls but always damage closed gates', () => {
  const { b, p, run } = scenario('crystal')
  let x = p.x
  while (!run.terrain.blocked(x + 0.5, p.z, 0.2)) x += 0.5
  assert.equal(run.terrain.gateAt(x + 0.5, p.z, 0.2), undefined)
  b.addBullet({ kind: 'rifle', owner: 1, x, z: p.z, vx: 30, vz: 0, radius: 0.2, damage: 10 })
  b.bulletsTick()
  const shot = b.bullets[0]!
  assert.equal(shot.vx, -30)
  assert.equal(shot.damage, 6)
  shot.vx = 30
  b.bulletsTick()
  assert.equal(b.bullets.length, 0)
  const gate = run.terrain.gates[0]!
  b.addBullet({ kind: 'rifle', owner: 1, x: gate.x, z: gate.z, vx: 0, vz: 0, damage: 10 })
  b.bulletsTick()
  assert.equal(gate.hp, gate.maxHp - 10)
  assert.equal(b.bullets.length, 0)
})

test('overlapping embers share one tick and cannot block bullets or cancel a dash', () => {
  const { b, run, p, advance } = scenario('fire')
  for (let i = 0; i < 5; i++) run.kill({ kind: 'crawler', x: p.x, z: p.z })
  advance(HZ)
  assert.equal(p.hp, p.maxHp - 8)
  assert.equal(b.hurt(p, 10), true)
  assert.ok(b.hurt(p, 3, 'poison'))
  b.command({ ...neutral, id: 1, dash: true })
  assert.equal(b.hurt(p, 25, 'storm'), false)
})
test('heavy enemies still drop supplies when there is no more XP to earn', () => {
  const { run, p } = scenario('holy')
  run.level = 10
  const before = run.view().drops.length
  for (let i = 0; i < 4; i++) run.kill({ kind: 'brute', x: p.x, z: p.z })
  assert.equal(run.xp, 0)
  const drops = run.view().drops
  assert.equal(drops.length, before + 1)
  assert.equal(drops.at(-1)?.kind, 'medkit')
})

test('the defeat report follows the fatal hit, including after a revival', () => {
  const { p, b, advance } = scenario('storm')
  p.hp = 25
  advance(6 * HZ + 89)
  assert.equal(b.view().players[0]!.downedBy, 'storm')
  b.revive(p)
  assert.equal(b.view().players[0]!.downedBy, undefined)
  advance(2 * HZ)
  b.addBullet({ kind: 'hostile', x: p.x, z: p.z, vx: 0, vz: 0, damage: p.hp })
  b.bulletsTick()
  assert.equal(b.view().players[0]!.downedBy, 'shot')
})
