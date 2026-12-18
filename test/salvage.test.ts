import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Random } from '@typeonce/ritmo'
import { missions, getMission } from '../src/campaign.ts'
import { standard } from '../src/game.ts'
import { type Incident, TILE } from '../src/mission.ts'
import { Battle } from '../src/sim/battle.ts'
import { HZ } from '../src/sim/catalog.ts'
import { guardian, barrage } from '../src/sim/guardians.ts'
import { analyse } from '../src/render/terrain/field.ts'
import { planLandmarks } from '../src/render/terrain/landmarks.ts'
import { heightFn } from '../src/render/terrain/surface.ts'
import { theme } from '../src/render/terrain/theme.ts'

function squad(id = 1, seed = 11) {
  const battle = new Battle({
    mission: id,
    map: getMission(id).map,
    seed,
    pilots: [1, 2].map((id) => ({ id, name: 'Test' + id, loadout: standard })),
  })
  const expedition = battle.expedition!
  const rng = Random.make(seed)
  return { battle, expedition, site: expedition.encounter.site, rng, pilot: battle.players[0]! }
}

test('every mission places one reachable bonus, one hidden vault and scattered salvage, reproducibly', () => {
  for (const { id, grid } of missions) {
    const kinds = new Set()
    for (let seed = 1; seed <= 16; seed++) {
      const { expedition, site } = squad(id, seed)
      const { props } = expedition
      kinds.add(site.kind)
      assert.equal(props.filter((p) => p.kind === 'vault').length, 1)
      assert.ok(props.some((p) => p.kind === 'barrel') && props.some((p) => p.kind === 'crate'))
      assert.equal(props.length, new Set(props.map((p) => p.id)).size)
      for (const p of [site, ...props]) {
        assert.equal(grid[Math.round(p.z / TILE)]?.[Math.round(p.x / TILE)], '.')
        assert.equal(expedition.terrain.blocked(p.x, p.z, 0.85), false)
      }
      const repeat = squad(id, seed)
      assert.deepEqual(repeat.site, site)
      assert.deepEqual(repeat.expedition.props, props)
    }
    assert.equal(kinds.size, 3)
  }
})

test('landmark footprints leave the route open in all 30 missions', () => {
  for (const m of missions) {
    const field = analyse(m)
    const th = theme(m.map, m.element)
    const sites = planLandmarks(m, field, th, heightFn(field, th))
    assert.ok(sites.length >= 2 && sites.length <= 5)
    for (const s of sites) {
      for (let j = 0; j < m.grid.length; j++)
        for (let i = 0; i < m.grid[j]!.length; i++) {
          if (field.solidCell(i, j)) continue
          const dx = Math.max(0, Math.abs(s.x - i * TILE) - TILE / 2)
          const dz = Math.max(0, Math.abs(s.z - j * TILE) - TILE / 2)
          assert.ok(dx * dx + dz * dz >= s.radius ** 2, 'mission ' + m.id + ' ' + s.kind)
        }
    }
  }
})

function atSite(kind: Incident['kind']) {
  const setup = squad()
  const { site, pilot, battle, expedition, rng } = setup
  site.kind = kind
  pilot.x = site.x
  pilot.z = site.z
  const tick = (n: number) => {
    for (let i = 0; i < n; i++) expedition.tick(battle, rng)
  }
  pilot.move.x = 1
  tick(90)
  assert.equal(site.state, 'waiting')
  pilot.move.x = 0
  tick(HZ - 1)
  assert.equal(site.state, 'waiting')
  tick(1)
  assert.equal(site.state, 'active')
  return { ...setup, tick }
}
for (const kind of ['storm', 'relay', 'convoy'] as const)
  test(kind + ' side encounter rewards both pilots once without completing the mission', () => {
    const { battle, expedition, site, tick } = atSite(kind)
    if (kind === 'convoy') {
      assert.ok(battle.enemies.length)
      for (let i = 0; i < 5; i++) expedition.kill({ ...site, kind: 'swarm' })
      tick(1)
    } else {
      if (kind === 'storm') {
        const p = battle.players[0]!
        for (const side of [1, -1, 1, -1]) {
          assert.ok(expedition.fields.view().some((h) => h.radius === 2.4))
          p.x = site.x + side * 3
          tick(2 * HZ)
        }
        assert.ok(!p.downed)
      } else tick(6 * HZ)
    }
    assert.equal(site.state, 'won')
    assert.equal(site.progress, 1)
    assert.equal(expedition.stage, 'explore')
    assert.ok(expedition.xp >= 50)
    const credits = battle.players.map((p) => p.credits)
    assert.ok(credits[0]! >= 30)
    assert.equal(credits[0], credits[1])
    tick(120)
    assert.deepEqual(
      battle.players.map((p) => p.credits),
      credits,
    )
  })

test('leaving a relay to expire pays nothing and never blocks the hunt', () => {
  const { pilot, expedition, site, tick } = atSite('relay')
  Object.assign(pilot, expedition.start)
  tick(19 * HZ)
  assert.equal(site.state, 'lost')
  assert.equal(pilot.credits, 0)
  expedition.stage = 'hunt'
  Object.assign(pilot, expedition.boss)
  tick(1)
  assert.equal(expedition.stage, 'boss')
})

test('a rocket blast chains through barrels exactly once, with no friendly fire', () => {
  const { expedition, battle, pilot, rng } = squad()
  const { x, z } = pilot
  expedition.props.splice(
    0,
    expedition.props.length,
    ...[0, 4, 8].map((dx, i) => ({ x: x + dx, z, id: i + 1, hp: 16, maxHp: 16, kind: 'barrel' as const })),
  )
  const foe = battle.spawn('brute', rng, { x: x + 9, z })!
  const before = foe.hp
  battle.addBullet({ kind: 'missile', x: x - 2, z, vx: 0, vz: 0, owner: 1, life: 1 })
  battle.bulletsTick()
  assert.ok(expedition.props.every((p) => p.hp === 0))
  assert.equal(battle.events.filter((e) => e.kind === 'blast' && e.value === 5).length, 3)
  assert.ok(foe.hp < before)
  assert.ok(battle.players.every((p) => p.hp === p.maxHp))
})

test('a vault pays the squad only once and a rail slug continues through a broken case', () => {
  const { battle, expedition } = squad()
  const vault = expedition.props.find((p) => p.kind === 'vault')!
  const before = expedition.view()
  const shot = { x: vault.x, z: vault.z, kind: 'rail' as const, damage: 100, radius: 0.3, owner: 2 }
  assert.equal(expedition.intercept(battle, shot), false)
  expedition.intercept(battle, shot)
  assert.equal(vault.hp, 0)
  assert.equal(before.props?.find((p) => p.kind === 'vault')?.hp, 65)
  assert.equal(expedition.xp, 35)
  assert.deepEqual(
    battle.players.map((p) => p.credits),
    [45, 45],
  )
  assert.ok(expedition.view().drops.some((p) => p.kind === 'turret' && p.x === vault.x && p.z === vault.z))
})

test('the six act finales telegraph and alternate distinct guardian barrages', () => {
  assert.deepEqual(
    missions.filter((m) => guardian(m.id)).map((m) => m.id),
    [5, 10, 15, 20, 25, 30],
  )
  assert.equal(guardian(), undefined)
  for (const kind of ['forge', 'eclipse'] as const) {
    const counts: number[] = []
    for (let cycle = 0; cycle < 2; cycle++) {
      let count = 0
      for (let t = 0; t < 3 * HZ; t++) {
        const charge = barrage(kind, 2, t + 3 * HZ * cycle, 0, (angle, speed, radius) => {
          assert.ok(Number.isFinite(angle) && speed > 0 && radius > 0)
          count++
        })
        if (t < 42) {
          assert.equal(count, 0)
          assert.equal(charge, t / 42)
        }
      }
      assert.ok(count > 0)
      counts.push(count)
    }
    assert.notEqual(counts[0], counts[1])
  }
})

test('magnet extends the pickup radius from 6.5 m to 10 m in campaign', () => {
  for (const chip of ['none', 'magnet'] as const) {
    const b = new Battle({
      mission: 1,
      seed: 1,
      map: 'rain',
      pilots: [{ id: 1, name: 'P', loadout: { ...standard, chip } }],
    })
    const rng = Random.make(1),
      p = b.players[0]!
    const enemy = b.spawn('brute', rng, { x: p.x + 9, z: p.z })!
    b.damageEnemy(enemy, 9999, 1)
    for (let n = 0; n < 40; n++) b.expedition!.tick(b, rng)
    assert.equal(p.credits, chip === 'none' ? 0 : 9)
  }
})
