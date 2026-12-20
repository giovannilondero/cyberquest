import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Random } from '@typeonce/ritmo'
import { neutral, type Chip, type Loadout, type Run } from '../src/game.ts'
import { Battle } from '../src/sim/battle.ts'
import { upgradeIds, upgradeLimit, type UpgradeId } from '../src/sim/catalog.ts'
import { evolutions, evolved, offer, rarity } from '../src/sim/evolution.ts'

const loadout = (guns: number[] = [0], chip?: Chip): Loadout => ({
  role: 'assault',
  armor: 'medium',
  legs: 'biped',
  guns,
  ...(chip ? { chip } : {}),
})
const arena = (guns?: number[], seed = 7): Run => ({
  seed,
  map: 'rain',
  pilots: [{ id: 1, name: 'P1', loadout: loadout(guns) }],
})

/** An arena battle with no wave running: the pilot stands at (0,-4) facing +z. */
function lab(gun: number, upgrades: UpgradeId[] = [], seed = 7) {
  const b = new Battle(arena([gun], seed))
  const rng = Random.make(seed)
  b.queue = []
  b.enemies = []
  b.bullets = []
  b.spawnTimer = 99999
  const p = b.players[0]!
  for (const id of upgrades) b.grant(p, id)
  p.chose = false
  return { b, rng, p }
}
/** A stationary target: stunned so it neither moves nor shoots. */
function dummy(b: Battle, rng: Random.Random, x: number, z: number, kind: 'brute' | 'crawler' = 'brute') {
  const e = b.spawn(kind, rng, { x, z })
  assert.ok(e)
  e.stun = 99999
  e.timer = 99999
  return e
}
/** One tick of the trigger held at `yaw`, without enemy AI (targets stay put). */
function fire(b: Battle, rng: Random.Random, yaw = 0) {
  b.begin(b.tick + 1)
  b.command({ ...neutral, id: 1, fire: true, weapon: 0, yaw })
  b.pilots(rng)
}
function settle(b: Battle, n: number) {
  const events = []
  for (let i = 0; i < n; i++) {
    b.begin(b.tick + 1)
    b.bulletsTick()
    events.push(...b.events)
  }
  return events
}
const lost = (e: { hp: number; maxHp: number }) => e.maxHp - e.hp

test('recipes: each of the eight guns has a distinct two-part recipe of real upgrades', () => {
  assert.equal(evolutions.length, 8)
  const keys = new Set<string>()
  for (const [gun, r] of evolutions.entries()) {
    assert.notEqual(r.pair[0], r.pair[1])
    for (const id of r.pair) assert.ok(upgradeIds.includes(id), id)
    keys.add([...r.pair].sort().join('+'))
    assert.equal(evolved(gun, [r.pair[0]]), false)
    assert.equal(evolved(gun, [...r.pair]), true)
    assert.equal(evolved(gun, ['piastre', r.pair[1], 'calibro', r.pair[0]]), true)
  }
  assert.equal(keys.size, 8)
  assert.equal(evolved(8, ['fase', 'traccianti']), false)
  assert.equal(evolved(-1, []), false)
  for (const id of upgradeIds) assert.ok([0, 1, 2].includes(rarity(id)), id)
  assert.equal(rarity('servo'), 0)
  assert.equal(rarity('overclock'), 1)
  assert.equal(rarity('calibro'), 2)
})

test('offer: arena draws 3 distinct legal upgrades and features a finishing component', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = Random.make(seed)
    // Rail (gun 2) already has rasoio: calibro finishes Fulcro and must be offered first.
    const options = offer(rng, loadout([2, 2, 2, 2]), ['rasoio'], false)
    assert.equal(options.length, 3)
    assert.equal(new Set(options).size, 3)
    assert.equal(options[0], 'calibro', `seed ${seed}`)
  }
})

test('offer: an already evolved gun cannot masquerade as a finish for another gun', () => {
  const rack = loadout([0, 1, 2, -1])
  const installed: UpgradeId[] = ['fase', 'traccianti', 'servo']
  // Rifle evolved, shotgun needs Gemella, untouched railgun needs two parts.
  for (const campaign of [true, false]) {
    const alternatives = new Set<string>()
    for (let seed = 1; seed <= 200; seed++) {
      const rng = Random.make(seed)
      const options = offer(rng, rack, installed, campaign)
      assert.equal(options[campaign ? 2 : 0], 'gemella', 'seed ' + seed)
      assert.equal(new Set(options).size, 3)
      if (campaign) assert.deepEqual(options.map(rarity), [0, 1, 2])
      alternatives.add(options.filter((id) => id !== 'gemella').join())
      // Ranking choices must never take an extra random draw from the battle.
      const baseline = Random.make(seed)
      baseline.shuffle(upgradeIds.filter((id) => id !== 'traccianti'))
      assert.equal(rng.integer(0, 100000), baseline.integer(0, 100000))
    }
    assert.ok(alternatives.size > 3)
  }
})

test('offer: drops capped upgrades and gun-gated ones the loadout cannot use', () => {
  // Plasma/missile/arc/cryo: no rifle, shotgun or cryo slot for gemella.
  const guns = [2, 3, 6, 6]
  const maxed: UpgradeId[] = upgradeIds.flatMap((id) =>
    id === 'overclock' ? [] : Array.from({ length: upgradeLimit[id] }, () => id),
  )
  for (let seed = 1; seed <= 30; seed++) {
    const options = offer(Random.make(seed), loadout(guns), maxed, false)
    assert.deepEqual(options, ['overclock'])
    const open = offer(Random.make(seed), loadout([2, 2, 2, 2]), [], false)
    assert.ok(!open.includes('gemella') && !open.includes('traccianti'), open.join())
  }
  assert.deepEqual(
    offer(Random.make(1), loadout(guns), [...maxed, 'overclock', 'overclock', 'overclock'], true),
    [],
  )
})

test('offer: campaign drafts one upgrade per rarity tier, in price order', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const options = offer(Random.make(seed), loadout(), [], true)
    assert.equal(options.length, 3)
    assert.deepEqual(options.map(rarity), [0, 1, 2], `seed ${seed}: ${options.join()}`)
  }
  // An evolution part is still featured within its tier when nothing finishes.
  let featured = 0
  for (let seed = 1; seed <= 60; seed++) {
    const options = offer(Random.make(seed), loadout([4, 4, 4, 4]), ['propulsori'], true)
    if (options.includes('overclock')) featured++
  }
  assert.equal(featured, 60, 'overclock finishes Vulcano and must survive the tier pass')
})

test('Ago fantasma: an evolved rifle round pierces the first target and hits a second', () => {
  const run = (ups: UpgradeId[]) => {
    const { b, rng } = lab(0, ups)
    const near = dummy(b, rng, 0, 2)
    const far = dummy(b, rng, 0, 7)
    fire(b, rng)
    settle(b, 40)
    return { near: lost(near), far: lost(far) }
  }
  const plain = run(['traccianti'])
  const evo = run(['traccianti', 'fase'])
  assert.ok(plain.near > 0 && plain.far === 0, JSON.stringify(plain))
  assert.ok(evo.near > 0 && evo.far > 0, JSON.stringify(evo))
})

test('Ariete: the evolved shotgun adds a piercing rail slug that knocks targets back', () => {
  const { b, rng } = lab(1, ['servo', 'gemella'])
  fire(b, rng)
  const rails = b.bullets.filter((x) => x.kind === 'rail')
  assert.equal(rails.length, 1)
  assert.equal(b.bullets.filter((x) => x.kind === 'shotgun').length > 1, true)
  const { b: b2, rng: r2 } = lab(1, ['servo'])
  fire(b2, r2)
  assert.equal(b2.bullets.filter((x) => x.kind === 'rail').length, 0)
  // The slug passes through a line of targets.
  const { b: b3, rng: r3 } = lab(1, ['servo', 'gemella'])
  b3.bullets = []
  b3.addBullet({ kind: 'rail', x: 0, z: -3, vx: 0, vz: 44, damage: 24, life: 18, owner: 1, radius: 0.35 })
  const line = [dummy(b3, r3, 0, 1), dummy(b3, r3, 0, 6)]
  settle(b3, 20)
  for (const e of line) {
    assert.ok(lost(e) > 0)
    assert.ok(e.impulseZ > 0, 'pushed along the shot')
  }
})

test('Fulcro: an evolved rail impact arcs to one nearby enemy off the line of fire', () => {
  const run = (ups: UpgradeId[]) => {
    const { b, rng } = lab(2, ups)
    dummy(b, rng, 0, 4)
    const side = dummy(b, rng, 4, 4)
    fire(b, rng)
    const events = settle(b, 30)
    return { side: lost(side), arcs: events.filter((e) => e.kind === 'arc').length }
  }
  assert.deepEqual(run(['rasoio']), { side: 0, arcs: 0 })
  const evo = run(['rasoio', 'calibro'])
  assert.equal(evo.arcs, 1)
  assert.ok(evo.side > 0)
})

test('Supernova: an evolved plasma ball bursts into eight radial shards on impact', () => {
  const count = (ups: UpgradeId[]) => {
    const { b, rng } = lab(3, ups)
    dummy(b, rng, 0, 4)
    fire(b, rng)
    let shards = 0
    for (let i = 0; i < 40; i++) {
      b.begin(b.tick + 1)
      b.bulletsTick()
      shards = Math.max(shards, b.bullets.filter((x) => x.kind === 'rifle').length)
    }
    return shards
  }
  assert.equal(count(['breccia']), 0)
  assert.equal(count(['breccia', 'frammenti']), 8)
})

test('Vulcano: the minigun only evolves at full spool and then explodes on hit', () => {
  const { b, rng, p } = lab(4, ['propulsori', 'overclock'])
  fire(b, rng)
  assert.equal(b.bullets.at(-1)?.evolved, false, 'cold barrel')
  for (let i = 0; i < 80; i++) fire(b, rng)
  assert.equal(p.spool, 60)
  const hot = b.bullets.filter((x) => x.kind === 'minigun').at(-1)
  assert.equal(hot?.evolved, true)
  // Splash: a hit on one target also hurts a neighbour within 2 m.
  b.bullets = []
  const a = dummy(b, rng, 0, 2)
  const c = dummy(b, rng, 1.8, 2.4, 'crawler')
  b.addBullet({
    kind: 'minigun',
    evolved: true,
    x: 0,
    z: -1,
    vx: 0,
    vz: 43,
    damage: 5,
    owner: 1,
    radius: 0.14,
  })
  const events = settle(b, 10)
  assert.ok(lost(a) > 0 && lost(c) > 0)
  assert.ok(events.some((e) => e.kind === 'blast' && e.value === 2))
})

test('Permafrost: evolved cryo freezes enemies within 3 m of the struck one, not beyond', () => {
  const run = (ups: UpgradeId[]) => {
    const { b, rng } = lab(5, ups)
    const hit = dummy(b, rng, 0, 3)
    const near = dummy(b, rng, 2.5, 4.5, 'crawler')
    const far = dummy(b, rng, 8, 3, 'crawler')
    for (const e of [hit, near, far]) e.stun = 0
    b.bullets = []
    b.addBullet({ kind: 'cryo', evolved: ups.length === 2, x: 0, z: 0, vx: 0, vz: 26, damage: 13, owner: 1 })
    settle(b, 10)
    const stuns = [hit.stun, near.stun, far.stun]
    assert.deepEqual(
      b.view().enemies.map((e) => e.frost ?? 0),
      stuns.map((ticks) => ticks / 60),
    )
    for (let i = 0; i < 16; i++) b.enemiesTick(rng)
    assert.ok(b.view().enemies.every((e) => e.frost === undefined))
    return stuns
  }
  assert.deepEqual(run(['fase']), [16, 0, 0])
  assert.deepEqual(run(['fase', 'condensatore']), [16, 16, 0])
  // And the shot from a real trigger pull is flagged evolved.
  const { b, rng } = lab(5, ['fase', 'condensatore'])
  fire(b, rng)
  assert.ok(b.bullets.length > 0 && b.bullets.every((x) => x.kind === 'cryo' && x.evolved))
})

test('Tempesta: evolved arcs chain six times across 7 m gaps that plain arcs (6 m reach) cannot bridge', () => {
  const run = (ups: UpgradeId[]) => {
    const { b, rng } = lab(6, ups)
    // A snake of targets 7 m apart beyond the first: only the evolved chain bridges them.
    dummy(b, rng, 0, 4)
    const row = [
      [7, 4],
      [14, 4],
      [21, 4],
      [21, 11],
      [14, 11],
      [7, 11],
    ].map(([x, z]) => dummy(b, rng, x!, z!))
    fire(b, rng)
    const arcs = settle(b, 20).filter((e) => e.kind === 'arc')
    return { arcs: arcs.length, struck: row.filter((e) => lost(e) > 0).length }
  }
  const plain = run(['rasoio'])
  const evo = run(['rasoio', 'breccia'])
  assert.deepEqual(plain, { arcs: 0, struck: 0 })
  assert.deepEqual(evo, { arcs: 6, struck: 6 })
})

test('Idra: every evolved launch adds two homing micro-missiles, the main one stays plain', () => {
  const { b, rng } = lab(7, ['servo', 'traccianti'])
  fire(b, rng)
  const missiles = b.bullets.filter((x) => x.kind === 'missile')
  assert.equal(missiles.length, 3)
  assert.equal(missiles.filter((m) => m.evolved).length, 2)
  assert.ok(missiles.filter((m) => m.evolved).every((m) => m.homing === 5 && m.damage < missiles[0]!.damage))
  const { b: b2, rng: r2 } = lab(7, ['servo'])
  fire(b2, r2)
  assert.equal(b2.bullets.length, 1)
})

test('knockback: directional hits push enemies away and decay; bosses and dirless hits do not', () => {
  const { b, rng } = lab(0)
  const grunt = dummy(b, rng, 0, 0, 'crawler')
  const brute = dummy(b, rng, 6, 0)
  b.damageEnemy(grunt, 20, 1, 1, 0)
  b.damageEnemy(brute, 20, 1, 1, 0)
  assert.ok(grunt.impulseX > 0 && grunt.impulseZ === 0)
  assert.ok(grunt.impulseX > brute.impulseX, 'small bodies fly further')
  const x0 = grunt.x
  const k0 = grunt.impulseX
  b.begin(b.tick + 1)
  b.enemiesTick(rng)
  assert.ok(grunt.x > x0, 'impulse moves the body')
  assert.ok(Math.abs(grunt.impulseX - k0 * 0.85) < 1e-9, 'and decays 15% per tick')
  for (let i = 0; i < 200; i++) b.enemiesTick(rng)
  assert.equal(grunt.impulseX, 0)
  // Huge hits are capped.
  const tank = dummy(b, rng, -6, 0, 'crawler')
  tank.hp = tank.maxHp = 1e9
  for (let i = 0; i < 5; i++) b.damageEnemy(tank, 1e6, 1, 0, -1)
  assert.ok(tank.impulseZ >= -10 && tank.impulseZ < -8)
  // No direction: no push.
  const still = dummy(b, rng, -6, 6, 'crawler')
  b.damageEnemy(still, 5, 1)
  assert.equal(still.impulseX + still.impulseZ, 0)
  const boss = b.spawn('boss', rng, { x: 0, z: 9 })!
  boss.invuln = 0
  b.damageEnemy(boss, 50, 1, 0, 1)
  assert.equal(boss.impulseZ, 0)
})

test('knockback: a rifle hit nudges the target along the bullet direction', () => {
  const { b, rng } = lab(0)
  const e = dummy(b, rng, 0, 3, 'crawler')
  e.hp = e.maxHp = 1e6
  fire(b, rng)
  settle(b, 20)
  assert.ok(e.impulseZ > 0)
  assert.ok(Math.abs(e.impulseX) < e.impulseZ)
})

const mission = (chip: Chip, seed = 3): Run => ({
  seed,
  map: 'rain',
  mission: 1,
  pilots: [{ id: 1, name: 'P1', loadout: loadout(undefined, chip) }],
})

function withoutMission({ seed, map, pilots }: Run): Run {
  return { seed, map, pilots }
}

test('chips change the pilot only in campaign runs', () => {
  const base = new Battle(mission('none')).players[0]!
  const plain = (chip: Chip) => new Battle(withoutMission(mission(chip))).players[0]!
  const camp = (chip: Chip) => new Battle(mission(chip)).players[0]!
  for (const chip of ['reserve', 'hull', 'sprint', 'pulse', 'medic', 'surge', 'phoenix'] as const) {
    const a = plain(chip)
    assert.equal(a.maxHp, new Battle(withoutMission(mission('none'))).players[0]!.maxHp, chip)
    assert.equal(a.credits, 0)
    assert.equal(a.gear, undefined)
    assert.equal(a.phoenix, false)
  }
  assert.equal(camp('reserve').credits, 20)
  assert.equal(camp('hull').maxHp, base.maxHp + 15)
  assert.equal(camp('hull').hp, camp('hull').maxHp)
  assert.ok(Math.abs(camp('sprint').mods.dashCooldown - base.mods.dashCooldown * 0.88) < 1e-9)
  assert.ok(camp('sprint').dashTotal < base.dashTotal)
  assert.ok(Math.abs(camp('pulse').mods.hackRadius - base.mods.hackRadius * 1.15) < 1e-9)
  assert.equal(camp('medic').gear, 'medkit')
  assert.ok(Math.abs(camp('surge').mods.fireRate - base.mods.fireRate / 1.1) < 1e-9)
  assert.equal(camp('phoenix').phoenix, true)
  assert.equal(base.phoenix, false)
})

test('reserve credits buy a 20 CR campaign draft pick that a chipless pilot cannot afford', () => {
  for (const [chip, expected] of [
    ['reserve', 1],
    ['none', 0],
  ] as const) {
    const b = new Battle(mission(chip))
    const p = b.players[0]!
    b.phase = 'draft'
    p.options = ['servo', 'overclock', 'calibro']
    p.chose = false
    b.command({ ...neutral, id: 1, choice: 1 })
    assert.equal(p.upgrades.length, expected, chip)
    assert.equal(p.credits, 0, chip)
  }
})

test('phoenix: the first lethal hit leaves 25% hull, the second one downs the pilot', () => {
  const b = new Battle(mission('phoenix'))
  const p = b.players[0]!
  b.begin(1)
  assert.equal(b.hurt(p, p.hp + 50), true)
  assert.equal(p.downed, false)
  assert.equal(p.hp, p.maxHp * 0.25)
  assert.equal(p.phoenix, false)
  assert.ok(b.events.some((e) => e.kind === 'revive'))
  assert.equal(b.hurt(p, 1), false, 'brief protection after rising')
  p.protection = p.mercy = 0
  b.hurt(p, p.hp + 50)
  assert.equal(p.downed, true)
  assert.equal(p.hp, 0)
  const arenaPhoenix = new Battle(withoutMission(mission('phoenix')))
  const q = arenaPhoenix.players[0]!
  arenaPhoenix.hurt(q, q.hp + 1)
  assert.equal(q.downed, true)
})

/** Shots fired by a campaign pilot holding the trigger for ten seconds on `weapon`. */
const volley = (chip: Chip, weapon: number) => {
  const setup = mission(chip)
  setup.pilots[0]!.loadout.guns = [weapon]
  const b = new Battle(setup)
  const rng = Random.make(1)
  b.enemies = []
  let n = 0
  for (let t = 0; t < 600; t++) {
    b.begin(b.tick + 1)
    b.command({ ...neutral, id: 1, fire: true, weapon, yaw: 0 })
    b.pilots(rng)
    n += b.events.filter((e) => e.kind === 'shot' && e.playerId === 1 && e.value === weapon).length
  }
  return n
}

test('surge fires measurably faster over ten campaign seconds than no chip', () => {
  assert.ok(volley('surge', 1) > volley('none', 1), `${volley('surge', 1)} vs ${volley('none', 1)}`)
})

test('surge also speeds up the assault rifle', () => {
  assert.ok(volley('surge', 0) > volley('none', 0), `${volley('surge', 0)} vs ${volley('none', 0)}`)
})
