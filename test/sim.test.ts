import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Random } from '@typeonce/ritmo'
import { maps, neutral, standard, type Command, type Run, type View } from '../src/game.ts'
import { Battle } from '../src/sim/battle.ts'
import { stats, upgrades } from '../src/sim/catalog.ts'
import { createSimulation } from '../src/sim/index.ts'

const pilot = (id: number) => ({ id, name: `P${id}`, loadout: standard })
const run = (seed: number, players = 1, map: Run['map'] = 'rain'): Run => ({
  seed,
  map,
  pilots: Array.from({ length: players }, (_, i) => pilot(i + 1)),
})
const idle = (id: number): Command => ({ ...neutral, id })

/** A scripted pilot: kites the nearest enemy, aims, dashes through danger, hacks dense fire. */
export const bot = (view: View, id: number, tick: number, weaponPick = true): Command => {
  const me = view.players.find((p) => p.id === id)
  const base: Command = {
    id,
    x: 0,
    z: 0,
    yaw: 0,
    fire: false,
    weapon: 0,
    dash: false,
    hack: false,
    choice: -1,
  }
  if (!me) return base
  if (view.phase === 'draft') return { ...base, choice: me.options.length > 0 ? 0 : -1 }
  let target = view.enemies[0]
  let best = Number.MAX_VALUE
  for (const e of view.enemies) {
    const d = (e.x - me.x) ** 2 + (e.z - me.z) ** 2
    if (d < best) {
      best = d
      target = e
    }
  }
  let near = 0
  for (const b of view.bullets) if (b.kind === 'hostile' && (b.x - me.x) ** 2 + (b.z - me.z) ** 2 < 9) near++
  const toward = target ? { x: target.x - me.x, z: target.z - me.z } : { x: -me.x, z: -me.z }
  const dist = Math.sqrt(toward.x ** 2 + toward.z ** 2) || 1
  const away = dist < 8 ? -1 : 0.3
  const side = Math.sin(tick / 90) > 0 ? 1 : -1
  let x = (toward.x / dist) * away + (toward.z / dist) * side * 0.8
  let z = (toward.z / dist) * away - (toward.x / dist) * side * 0.8
  // Stay off the walls.
  x += -me.x / 30
  z += -me.z / 22
  const yaw = Math.atan2(toward.x, toward.z)
  const weapon = !weaponPick
    ? 0
    : target?.kind === 'boss' || target?.kind === 'brute'
      ? 2
      : dist < 5
        ? 1
        : (tick >> 7) % 4 === 3
          ? 3
          : 0
  return {
    ...base,
    x,
    z,
    yaw,
    fire: target !== undefined,
    weapon,
    dash: near >= 3 && me.dash >= 1,
    hack: near >= 8 && me.breach >= 1,
  }
}

const play = (r: Run, until: (v: View) => boolean, limit = 60 * 240) => {
  const sim = createSimulation(r)
  let v = sim.view()
  const views: View[] = []
  while (!until(v) && v.tick < limit) {
    const at = v
    v = sim.step(at.players.map((p) => bot(at, p.id, at.tick)))
    views.push(v)
  }
  return { sim, v, views }
}

/** Empties the wave but parks a stunned brute in a corner, so the wave does not end. */
const quiet = (b: Battle, rng: Random.Random) => {
  b.queue = []
  b.enemies = []
  b.spawnTimer = 99999
  const anchor = b.spawn('brute', rng, { x: 20, z: 14 })
  if (anchor) anchor.stun = 99999
  return anchor
}

/** Drives a Battle directly, one tick, the way the Ritmo schedule does. */
const tickBattle = (b: Battle, rng: Random.Random, commands: Command[] = []) => {
  b.begin(b.tick + 1)
  for (const c of commands) b.command(c)
  b.pilots(rng)
  b.director(rng)
  b.enemiesTick(rng)
  b.bulletsTick()
  b.outcome(rng)
}

test('seeded replay: same run and commands give identical views, other seeds diverge', () => {
  for (const map of maps) {
    const a = play(run(42, 2, map), (v) => v.tick >= 1800)
    const b = play(run(42, 2, map), (v) => v.tick >= 1800)
    assert.equal(JSON.stringify(a.views), JSON.stringify(b.views), map)
    const c = play(run(43, 2, map), (v) => v.tick >= 1800)
    assert.notEqual(JSON.stringify(a.views), JSON.stringify(c.views), map)
  }
})

test('command arrival order does not matter', () => {
  const a = createSimulation(run(9, 2))
  const b = createSimulation(run(9, 2))
  for (let t = 0; t < 600; t++) {
    const cmds = [1, 2].map((id) => ({
      ...idle(id),
      x: Math.sin(t / 30 + id),
      z: 0.5,
      fire: true,
      yaw: t / 50,
      dash: t % 97 === id,
    }))
    const va = a.step(cmds)
    const vb = b.step([...cmds].reverse())
    assert.equal(JSON.stringify(va), JSON.stringify(vb))
  }
})

test('starts in wave 1 with a full Breccia and the wave event', () => {
  const sim = createSimulation(run(1))
  const v = sim.step([idle(1)])
  assert.equal(v.wave, 1)
  assert.equal(v.phase, 'fight')
  assert.equal(v.players[0]?.breach, 1)
  assert.ok(v.events.some((e) => e.kind === 'wave' && e.value === 1))
  assert.ok(v.remaining > 0)
})

test('loadout stats differ meaningfully', () => {
  const light = stats({ ...standard, armor: 'light' })
  const heavy = stats({ ...standard, armor: 'heavy' })
  assert.ok(heavy.hp > light.hp && light.speed > heavy.speed)
  assert.ok(stats({ ...standard, legs: 'spider' }).cooldown < stats({ ...standard, legs: 'tracks' }).cooldown)
  assert.ok(stats({ ...standard, role: 'assault' }).damage > stats({ ...standard, role: 'engineer' }).damage)
  assert.ok(stats({ ...standard, role: 'ghost' }).cooldown < stats(standard).cooldown)
  for (const u of Object.values(upgrades)) assert.ok(u.name.length > 0 && u.description.length > 0)
})

test('each weapon fires its own bullets and deals damage', () => {
  for (let weapon = 0; weapon < 8; weapon++) {
    const setup = run(3)
    setup.pilots[0]!.loadout = { ...standard, guns: [weapon] }
    const b = new Battle(setup)
    const rng = Random.make(1)
    tickBattle(b, rng)
    quiet(b, rng)
    const spawned = b.spawn('brute', rng, { x: 0, z: 2 })
    assert.ok(spawned)
    spawned.stun = 9999
    const before = spawned.hp
    let shots = 0
    let hits = 0
    for (let t = 0; t < 90; t++) {
      tickBattle(b, rng, [{ ...idle(1), fire: true, weapon: 3, yaw: 0 }])
      shots += b.events.filter((ev) => ev.kind === 'shot' && ev.value === weapon).length
      hits += b.events.filter((ev) => ev.kind === 'hit' && ev.value > 0).length
    }
    assert.ok(shots > 0, `weapon ${weapon} fired`)
    assert.ok(hits > 0 && spawned.hp < before, `weapon ${weapon} hurt the brute`)
  }
})

test('hostile bullets hurt, dash i-frames dodge them, grazes charge the Breccia', () => {
  const b = new Battle(run(5))
  const rng = Random.make(2)
  tickBattle(b, rng)
  quiet(b, rng)
  const p = b.players[0]!
  const hp = p.hp
  b.addBullet({ kind: 'hostile', x: p.x, z: p.z + 1, vx: 0, vz: -5, damage: 12 })
  tickBattle(b, rng, [idle(1)])
  for (let t = 0; t < 20; t++) tickBattle(b, rng, [idle(1)])
  assert.ok(p.hp < hp, 'the bullet hit')
  // Dash straight through a bullet.
  for (let t = 0; t < 120; t++) tickBattle(b, rng, [idle(1)])
  const before = p.hp
  b.addBullet({ kind: 'hostile', x: p.x, z: p.z + 0.3, vx: 0, vz: -2, damage: 12 })
  tickBattle(b, rng, [{ ...idle(1), dash: true, x: 1 }])
  assert.ok(b.view().players[0]?.dodging)
  assert.ok(b.events.some((e) => e.kind === 'dash'))
  for (let t = 0; t < 10; t++) tickBattle(b, rng, [idle(1)])
  assert.equal(p.hp, before, 'dash invulnerability')
  // A graze: a bullet passing close but not touching.
  p.breach = 0.5
  b.addBullet({ kind: 'hostile', x: p.x + 1.4, z: p.z + 3, vx: 0, vz: -8, damage: 12 })
  let grazed = false
  for (let t = 0; t < 60; t++) {
    tickBattle(b, rng, [idle(1)])
    grazed ||= b.events.some((e) => e.kind === 'graze')
  }
  assert.ok(grazed && p.breach > 0.5)
})

test('hack converts nearby hostile bullets and damages enemies, then empties the meter', () => {
  const b = new Battle(run(6))
  const rng = Random.make(3)
  tickBattle(b, rng)
  const anchor = quiet(b, rng)
  const near = b.spawn('crawler', rng, { x: -3, z: -4 })
  assert.ok(anchor && near)
  near.stun = 9999
  const p = b.players[0]!
  for (let i = 0; i < 6; i++) b.addBullet({ kind: 'hostile', x: p.x + 2, z: p.z + i * 0.5, vx: -1, vz: 0 })
  const hp = near.hp
  tickBattle(b, rng, [{ ...idle(1), hack: true }])
  assert.ok(b.events.some((e) => e.kind === 'hack' && e.value >= 6))
  assert.ok(near.hp < hp || !b.enemies.includes(near), 'the hack jolts nearby enemies')
  assert.equal(anchor.hp, anchor.maxHp, 'far enemies are untouched')
  assert.ok(p.breach < 0.2)
  assert.ok(b.view().bullets.filter((x) => x.kind === 'hacked').length >= 6)
  assert.equal(b.view().bullets.filter((x) => x.kind === 'hostile').length, 0)
  // Empty meter: a second hack does nothing.
  tickBattle(b, rng, [{ ...idle(1), hack: true }])
  assert.ok(!b.events.some((e) => e.kind === 'hack'))
})

test('clearing a wave opens a seeded 3-choice draft; solo waits, choosing starts the next wave', () => {
  const b = new Battle(run(8))
  const rng = Random.make(4)
  tickBattle(b, rng)
  b.queue = []
  b.enemies = []
  const p = b.players[0]!
  p.hp = 10
  tickBattle(b, rng, [idle(1)])
  const v = b.view()
  assert.equal(v.phase, 'draft')
  const options = v.players[0]?.options ?? []
  assert.equal(options.length, 3)
  assert.equal(new Set(options).size, 3)
  for (const o of options) assert.ok(o in upgrades)
  assert.ok(p.hp > 10, 'the draft heals')
  for (let t = 0; t < 60 * 30; t++) tickBattle(b, rng, [idle(1)])
  assert.equal(b.view().phase, 'draft', 'solo drafts never time out')
  tickBattle(b, rng, [{ ...idle(1), choice: 1 }])
  assert.deepEqual(b.view().players[0]?.upgrades, [options[1]])
  tickBattle(b, rng, [idle(1)])
  assert.equal(b.view().phase, 'fight')
  assert.equal(b.view().wave, 2)
  assert.ok(b.events.some((e) => e.kind === 'wave' && e.value === 2))
})

test('drafts are seeded and multiplayer drafts auto-pick on timeout', () => {
  const draftOf = (seed: number) => {
    const b = new Battle(run(seed, 2))
    const rng = Random.make(seed)
    tickBattle(b, rng)
    b.queue = []
    b.enemies = []
    tickBattle(b, rng)
    return b
  }
  assert.deepEqual(
    draftOf(11)
      .view()
      .players.map((p) => p.options),
    draftOf(11)
      .view()
      .players.map((p) => p.options),
  )
  const b = draftOf(12)
  const v = b.view()
  assert.equal(v.phase, 'draft')
  assert.ok(v.draftSeconds > 10)
  tickBattle(b, Random.make(1), [{ ...idle(1), choice: 2 }])
  for (let t = 0; t < 60 * 16 && b.phase === 'draft'; t++) tickBattle(b, Random.make(1), [idle(2)])
  assert.equal(b.phase, 'fight')
  const [p1, p2] = b.view().players
  assert.deepEqual(p1?.upgrades, [v.players[0]?.options[2]])
  assert.deepEqual(p2?.upgrades, [v.players[1]?.options[0]])
})

test('a downed pilot is revived by a teammate standing close; all down loses', () => {
  const b = new Battle(run(13, 2))
  const rng = Random.make(5)
  tickBattle(b, rng)
  quiet(b, rng)
  const [a, c] = b.players
  assert.ok(a && c)
  b.hurt(a, 9999)
  assert.ok(a.hp === 0 && b.view().players[0]?.revive === 0)
  c.x = a.x + 1
  c.z = a.z
  let revived = false
  for (let t = 0; t < 60 * 4 && !revived; t++) {
    tickBattle(b, rng, [idle(1), idle(2)])
    revived = b.events.some((e) => e.kind === 'revive')
  }
  assert.ok(revived && a.hp > 0)
  for (let t = 0; t < 120; t++) tickBattle(b, rng, [idle(1), idle(2)])
  b.hurt(a, 9999)
  b.hurt(c, 9999)
  tickBattle(b, rng, [idle(1), idle(2)])
  assert.equal(b.phase, 'lost')
})

test('wave 4 is a multi-phase boss that summons adds and ends in victory', () => {
  for (const map of maps) {
    const b = new Battle(run(21, 1, map))
    b.wave = 4
    const rng = Random.make(7)
    const phases = new Set<number>()
    let maxBullets = 0
    for (let t = 0; t < 60 * 400 && b.phase === 'fight'; t++) {
      const v = b.view()
      tickBattle(b, rng, [{ ...bot(v, 1, t), weapon: 2 }])
      const p = b.players[0]!
      p.hp = p.maxHp
      const boss = b.enemies.find((e) => e.kind === 'boss')
      if (boss) {
        const status = b.view().enemies.find((e) => e.id === boss.id)!.guardian!
        assert.equal(status.phase, boss.phase)
        assert.equal(status.shieldSeconds, boss.invuln / 60)
        phases.add(status.phase)
      }
      maxBullets = Math.max(maxBullets, b.bullets.length)
    }
    assert.equal(b.phase, 'won', map)
    assert.deepEqual([...phases].sort(), [1, 2, 3], map)
    assert.ok(maxBullets > 120, `${map} is a bullet hell (${maxBullets})`)
  }
})

test('never more than 80 enemies, removed pilots leave the match', () => {
  const { sim, views } = play(run(77, 4, 'abyss'), (v) => v.tick >= 60 * 60)
  assert.ok(views.every((v) => v.enemies.length <= 80))
  sim.remove(2)
  const v = sim.step([idle(1), idle(3), idle(4)])
  assert.deepEqual(
    v.players.map((p) => p.id),
    [1, 3, 4],
  )
})

test('malformed commands are ignored safely', () => {
  const sim = createSimulation(run(2))
  const v = sim.step([
    { ...idle(1), x: Number.NaN, z: 99, yaw: Number.POSITIVE_INFINITY, weapon: 7, choice: 5 },
    { ...idle(99), fire: true },
  ])
  const p = v.players[0]
  assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.yaw))
  assert.equal(p.weapon, 0)
})

test('grace after a hit does not reward absorbing the rest of a volley', () => {
  const b = new Battle(run(99))
  const rng = Random.make(9)
  tickBattle(b, rng)
  quiet(b, rng)
  const p = b.players[0]!
  p.breach = 0
  for (let i = 0; i < 20; i++) b.addBullet({ kind: 'hostile', x: p.x + 0.85, z: p.z, vx: 0, vz: 3 })
  tickBattle(b, rng, [idle(1)])
  assert.equal(b.events.filter((e) => e.kind === 'hurt').length, 1)
  assert.equal(p.breach, 0)
})
test('draft holds pilot movement, cooldowns and regeneration until selection', () => {
  const b = new Battle(run(78))
  const rng = Random.make(2)
  tickBattle(b, rng)
  b.enemies = []
  b.queue = []
  const p = b.players[0]!
  p.mods.regen = 10
  p.hp = 10
  tickBattle(b, rng)
  assert.equal(b.phase, 'draft')
  const before = b.view().players[0]!
  for (let i = 0; i < 180; i++) tickBattle(b, rng, [{ ...idle(1), x: 1, fire: true }])
  const after = b.view().players[0]!
  assert.equal(after.x, before.x)
  assert.equal(after.hp, before.hp)
  assert.equal(b.bullets.length, 0)
})

test('two nearby pilots can link pulses, but the bonus expires after one second', () => {
  for (const wait of [0, 60, 61]) {
    const b = new Battle(run(18, 2))
    const rng = Random.make(12)
    tickBattle(b, rng)
    quiet(b, rng)
    b.command({ ...idle(1), hack: true })
    for (let i = 0; i < wait; i++) tickBattle(b, rng)
    const p = b.players[1]!
    b.addBullet({ kind: 'hostile', x: p.x + 8, z: p.z, vx: 0, vz: 3 })
    b.command({ ...idle(2), hack: true })
    assert.equal(
      b.events.some((e) => e.kind === 'chain'),
      wait <= 60,
    )
    assert.equal(b.bullets.at(-1)?.kind, wait <= 60 ? 'hacked' : 'hostile')
  }
})

test('Tre colpi counters one shot per dash and releases an extra pulse on every third counter', () => {
  const b = new Battle(run(8, 2))
  const rng = Random.make(2)
  tickBattle(b, rng)
  quiet(b, rng)
  const p = b.players[0]!
  const other = b.players[1]!
  other.x = -20
  p.breach = 0.35
  for (let count = 1; count <= 6; count++) {
    p.x = p.z = p.dashCd = 0
    b.bullets = []
    for (const x of [-4, 0, 0, 4, 12]) b.addBullet({ kind: 'hostile', x, z: 0.4, vx: 0, vz: 0 })
    tickBattle(b, rng, [{ ...idle(1), dash: true, z: 1 }])
    const third = count % 3 === 0
    assert.deepEqual(
      b.events.filter((e) => e.kind === 'echo').map((e) => e.value),
      [((count - 1) % 3) + 1],
    )
    assert.equal(
      b.events.some((e) => e.kind === 'hack'),
      third,
    )
    assert.equal(b.bullets.filter((s) => s.kind === 'hacked' && s.owner === 1).length, third ? 4 : 1)
    assert.equal(b.bullets.at(-1)?.kind, 'hostile')
    assert.equal(p.breach, 0.35)
    tickBattle(b, rng)
    assert.equal(b.view().players[0]!.echoes, count)
    assert.equal(other.echoes, 0)
  }
})
test('Tre colpi requires contact during movement, not a graze or the protection after a dash', () => {
  const b = new Battle(run(77))
  const rng = Random.make(2)
  tickBattle(b, rng)
  quiet(b, rng)
  const p = b.players[0]!
  b.addBullet({ kind: 'hostile', x: p.x + 1.5, z: p.z, vx: 0, vz: 0 })
  tickBattle(b, rng, [{ ...idle(1), dash: true, z: 1 }])
  assert.ok(b.events.some((e) => e.kind === 'graze'))
  while (p.dashLeft > 0) tickBattle(b, rng)
  b.addBullet({ kind: 'hostile', x: p.x, z: p.z, vx: 0, vz: 0 })
  tickBattle(b, rng)
  assert.ok(p.iframes > 0)
  assert.equal(p.echoes, 0)
  assert.ok(b.bullets.every((b) => b.kind === 'hostile'))
})

test('the third counter can link to a teammate’s pulse without borrowing their progress', () => {
  const b = new Battle(run(42, 2))
  const rng = Random.make(2)
  tickBattle(b, rng)
  quiet(b, rng)
  const [pilot, ally] = b.players
  assert.ok(pilot && ally)
  pilot.x = pilot.z = ally.z = 0
  ally.x = -8
  pilot.echoes = 2
  pilot.breach = 0
  b.command({ ...idle(2), hack: true })
  assert.equal(b.view().players[0]!.breachRadius, 9)
  const origin = { tx: ally.x, tz: ally.z }
  ally.x = -15
  b.addBullet({ kind: 'hostile', x: 0, z: 0.4, vx: 0, vz: 0 })
  b.addBullet({ kind: 'hostile', x: 8, z: 0.4, vx: 0, vz: 0 })
  tickBattle(b, rng, [{ ...idle(1), dash: true, z: 1 }])
  const chain = b.events.find((e) => e.kind === 'chain')
  assert.ok(chain)
  assert.deepEqual({ tx: chain.tx, tz: chain.tz }, origin)
  assert.equal(chain.value, 9)
  assert.equal(pilot.breach, 0)
  assert.equal(ally.echoes, 0)
  assert.equal(b.bullets.at(-1)?.kind, 'hacked')
})
