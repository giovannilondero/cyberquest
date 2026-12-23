import { test } from 'node:test'
import assert from 'node:assert/strict'
import { standard, type Bullet, type Enemy, type GameEvent, type Player, type View } from '../src/game.ts'
import { createPresenter, IdIndex, isPresentation, SNAP_DISTANCE } from '../src/render/interpolate.ts'
import { FixedStep, FrameTimer, Playout, presentAt, SnapshotRing } from '../src/render/playout.ts'

const pilot = (id: number, x: number, z: number, yaw = 0, extra: Partial<Player> = {}): Player => ({
  id,
  name: 'P' + id,
  loadout: { ...standard, guns: [0, -1, -1, -1] },
  x,
  z,
  yaw,
  radius: 0.5,
  hp: 100,
  maxHp: 100,
  flash: 0,
  speed: 0,
  recoil: 0,
  weapon: 0,
  dash: 1,
  breach: 0,
  breachRadius: 4,
  revive: 0,
  dodging: false,
  kills: 0,
  upgrades: [],
  options: [],
  ...extra,
})
const enemy = (id: number, x: number, z: number, yaw = 0, hp = 10): Enemy => ({
  id,
  kind: 'crawler',
  x,
  z,
  yaw,
  radius: 0.6,
  hp,
  maxHp: 10,
  flash: 0,
  charge: 0,
})
const bullet = (id: number, x: number, z: number, vx = 0, vz = 30): Bullet => ({
  id,
  x,
  z,
  vx,
  vz,
  radius: 0.2,
  kind: 'rifle',
})
const view = (tick: number, parts: Partial<View> = {}): View => ({
  tick,
  wave: 1,
  remaining: 0,
  phase: 'fight',
  draftSeconds: 0,
  players: [],
  enemies: [],
  bullets: [],
  events: [],
  ...parts,
})
const near = (actual: number, expected: number, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${actual} ≉ ${expected}`)

test('players and enemies interpolate by id, yaw along the shortest arc', () => {
  const presenter = createPresenter()
  const a = view(10, { players: [pilot(1, 0, 0, 3)], enemies: [enemy(5, 4, 4, -3), enemy(6, 0, 0)] })
  // Order changes between ticks: matching is by id, not by index.
  const b = view(11, { players: [pilot(1, 1, 2, -3)], enemies: [enemy(6, 1, 0), enemy(5, 5, 4, 3)] })
  const shown = presenter.present(a, b, 0.25)
  near(shown.players[0]!.x, 0.25)
  near(shown.players[0]!.z, 0.5)
  // 3 → −3 rad crosses ±π: a quarter of the 0.283 rad short way, not of the 6 rad long way.
  near(shown.players[0]!.yaw, 3 + (2 * Math.PI - 6) * 0.25)
  assert.deepEqual(
    shown.enemies.map((e) => [e.id, e.x]),
    [
      [6, 0.25],
      [5, 4.25],
    ],
  )
  near(shown.enemies[1]!.yaw, -3 - (2 * Math.PI - 6) * 0.25)
  // At alpha 1 the presentation is exactly the newest tick.
  const end = presenter.present(a, b, 1)
  assert.deepEqual(
    end.enemies.map((e) => [e.x, e.z, e.yaw]),
    b.enemies.map((e) => [e.x, e.z, e.yaw]),
  )
  assert.equal(end.players[0]!.yaw, -3)
})

test('teleports and spawns snap, deaths follow the newest tick', () => {
  const presenter = createPresenter()
  const far = SNAP_DISTANCE + 0.5
  const a = view(1, { players: [pilot(1, 0, 0)], enemies: [enemy(1, 0, 0), enemy(2, 3, 3)] })
  const b = view(2, { players: [pilot(1, far, 0)], enemies: [enemy(1, 0, far), enemy(3, 7, 7)] })
  const shown = presenter.present(a, b, 0.5)
  assert.equal(shown.players[0]!.x, far)
  assert.deepEqual(
    shown.enemies.map((e) => [e.id, e.x, e.z]),
    [
      [1, 0, far],
      [3, 7, 7],
    ],
  )
  // No previous tick at all (first frame): everything stands where it is.
  const first = presenter.present(undefined, b, 0)
  assert.equal(first.players[0]!.x, far)
})

test('bullets lerp when known and leave the muzzle when fired on the shown tick', () => {
  const presenter = createPresenter()
  const a = view(1, { bullets: [bullet(1, 0, 0)] })
  const b = view(2, { bullets: [bullet(1, 0, 0.5), bullet(2, 10, 0.5, 0, 60)] })
  const start = presenter.present(a, b, 0)
  near(start.bullets[0]!.z, 0)
  // Simulated once from the muzzle at z = −0.5: alpha 0 shows it at the muzzle.
  near(start.bullets[1]!.z, 0.5 - 60 / 60)
  const mid = presenter.present(a, b, 0.5)
  near(mid.bullets[0]!.z, 0.25)
  near(mid.bullets[1]!.z, 0)
  const end = presenter.present(a, b, 1)
  near(end.bullets[1]!.z, 0.5)
  assert.equal(end.bullets[1]!.vz, 60)
})

test('non-spatial state, tick and events come from the newest tick, even ahead of the playout', () => {
  const presenter = createPresenter()
  const events: GameEvent[] = [{ kind: 'kill', x: 1, z: 1, value: 0, playerId: 1 }]
  const a = view(20, { players: [pilot(1, 0, 0)], enemies: [enemy(4, 0, 0)], bullets: [bullet(1, 0, 0)] })
  const b = view(21, { players: [pilot(1, 1, 0)], enemies: [enemy(4, 1, 0)], bullets: [bullet(1, 0, 0.5)] })
  const newest = view(23, {
    wave: 2,
    events,
    players: [pilot(1, 3, 0, 0, { hp: 40, poison: 2 })],
    enemies: [enemy(4, 3, 0, 0, 3), enemy(9, 8, 8)],
    bullets: [bullet(1, 0, 1.5), bullet(7, 5, 5)],
  })
  const shown = presenter.present(a, b, 0.5, newest)
  assert.equal(shown.tick, 23)
  assert.equal(shown.wave, 2)
  assert.equal(shown.events, events)
  assert.equal(shown.players[0]!.hp, 40)
  assert.equal(shown.players[0]!.poison, 2)
  near(shown.players[0]!.x, 0.5)
  assert.equal(shown.enemies[0]!.hp, 3)
  near(shown.enemies[0]!.x, 0.5)
  // Spawned after the shown tick: at its newest spot. Fired after it: not out of the barrel yet.
  assert.deepEqual([shown.enemies[1]!.x, shown.enemies[1]!.z], [8, 8])
  assert.deepEqual(
    shown.bullets.map((x) => x.id),
    [1],
  )
  near(shown.bullets[0]!.z, 0.25)
  assert.ok(isPresentation(shown))
  assert.ok(!isPresentation(newest))
})

test('the presentation reuses its objects and mirrors optional fields', () => {
  const presenter = createPresenter()
  const a = view(1, {
    players: [pilot(1, 0, 0, 0, { poison: 3 })],
    enemies: [enemy(1, 0, 0)],
    bullets: [bullet(1, 0, 0)],
  })
  const b = view(2, { players: [pilot(1, 1, 0)], enemies: [enemy(1, 1, 0)], bullets: [bullet(1, 0, 1)] })
  const first = presenter.present(undefined, a, 1)
  const player = first.players[0]!,
    foe = first.enemies[0]!,
    shot = first.bullets[0]!
  assert.equal(player.poison, 3)
  const second = presenter.present(a, b, 0.5)
  assert.equal(second, first)
  assert.equal(second.players[0], player)
  assert.equal(second.enemies[0], foe)
  assert.equal(second.bullets[0], shot)
  assert.ok(!('poison' in player))
  // The simulation snapshots are never written to.
  assert.equal(a.players[0]!.x, 0)
  assert.equal(b.enemies[0]!.x, 1)
  const empty = presenter.present(b, view(3), 0.5)
  assert.equal(empty.enemies.length, 0)
  assert.equal(empty.bullets.length, 0)
})

test('the id table survives growth and resets', () => {
  const index = new IdIndex()
  for (let i = 0; i < 5000; i++) index.set(i * 7 + 1, i)
  assert.equal(index.get(7 * 4321 + 1), 4321)
  assert.equal(index.get(2), -1)
  index.reset()
  assert.equal(index.get(1), -1)
  index.set(1, 9)
  assert.equal(index.get(1), 9)
})

test('the fixed step drains whole ticks, stops early and resets like resume()', () => {
  const clock = new FixedStep()
  clock.accumulate(2.5 / 60)
  assert.ok(clock.due)
  let ran = 0
  assert.equal(
    clock.drain(() => ++ran > 0),
    2,
  )
  near(clock.alpha, 0.5, 1e-9)
  clock.accumulate(3 / 60)
  // A draft stops the loop and drops the remainder.
  assert.equal(
    clock.drain(() => {
      clock.reset()
      return false
    }),
    1,
  )
  assert.equal(clock.alpha, 0)
  assert.ok(!clock.due)
})

test('the phase settles mid-tick on a 60 Hz display without changing the long-run pace', () => {
  for (const hz of [60, 144, 59.94]) {
    const clock = new FixedStep()
    let ticks = 0,
      sum = 0
    const frames = hz * 20
    for (let f = 0; f < frames; f++) {
      clock.accumulate(1 / hz)
      ticks += clock.drain(() => true)
      clock.settle()
      if (f > frames / 2) sum += clock.alpha
    }
    near(sum / (frames / 2), 0.5, 0.08)
    // 20 s of game time within a tick and a quarter of real time.
    near(ticks + clock.elapsed, 1200, 1.25)
  }
})

test('the frame timer removes timestamp noise but keeps dropped frames and gaps', () => {
  const timer = new FrameTimer()
  let seed = 1
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  const dts: number[] = []
  for (let f = 0; f < 300; f++) {
    timer.frame((f * 1000) / 60 + noise())
    if (f > 60) dts.push(timer.dt * 1000)
  }
  for (const dt of dts) near(dt, 1000 / 60, 0.3)
  timer.frame((300 * 1000) / 60 + (1000 / 60) * 1)
  near(timer.dt * 1000, (2 * 1000) / 60, 0.3)
  timer.frame(20000)
  assert.ok(timer.dt > 10)
})

test('the playout trails a steady stream by about one tick and absorbs bursts without jumping', () => {
  const playout = new Playout()
  const tick = 1000 / 60
  let newest = 0,
    previous = Number.NaN,
    worst = 0,
    behind = 0,
    frames = 0
  playout.arrive(0, 0)
  // Ticks 200…205 stall for 100 ms, then arrive together.
  const arrival = (k: number) => (k >= 200 && k <= 205 ? 205 * tick + 1 : k * tick + 1)
  for (let f = 1; f < 600; f++) {
    const now = f * tick + 8
    while (newest < 1000 && arrival(newest + 1) <= now) playout.arrive(++newest, arrival(newest))
    const position = playout.frame(now, 1 / 60, newest)
    assert.ok(position <= newest)
    if (Number.isFinite(previous) && f > 120) {
      worst = Math.max(worst, position - previous)
      // Caught up again a few seconds after the burst.
      if (f > 450) behind = Math.max(behind, newest - position)
      if (f < 190) {
        frames++
        near(position - previous, 1, 0.02)
      }
    }
    previous = position
  }
  assert.ok(frames > 50)
  // The stall raises the delay instead of making the burst visible as a jump.
  assert.ok(worst <= 1.11, 'worst step ' + worst)
  assert.ok(playout.delay <= playout.maxDelay)
  assert.ok(behind <= playout.maxDelay + 1)
})

test('the playout snaps after a long gap and starts over after a reset', () => {
  const playout = new Playout()
  const tick = 1000 / 60
  for (let k = 0; k <= 60; k++) playout.arrive(k, k * tick + 2)
  const settled = playout.frame(60 * tick + 8, 1 / 60, 60)
  near(settled, 60 - playout.delay + 0.35, 0.5)
  // A hidden tab: frames stop, ticks keep arriving, the next frame comes 2 s later with dt capped.
  for (let k = 61; k <= 180; k++) playout.arrive(k, k * tick + 2)
  const back = playout.frame(180 * tick + 8, 0.1, 180)
  near(back, 180 - playout.delay + 0.35, 0.5)
  playout.reset()
  assert.ok(Number.isNaN(playout.position))
  assert.equal(playout.frame(0, 0, 5), 5)
})

test('the ring keeps recent ticks and presentAt falls back to the newest one', () => {
  const ring = new SnapshotRing(4)
  const views = Array.from({ length: 8 }, (_, t) => view(t, { players: [pilot(1, t, 0)] }))
  for (const v of views) ring.put(v)
  assert.equal(ring.get(7), views[7])
  assert.equal(ring.get(3), undefined)
  const presenter = createPresenter()
  near(presentAt(presenter, ring, views[7]!, 5.5).players[0]!.x, 5.5)
  near(presentAt(presenter, ring, views[7]!, 7).players[0]!.x, 7)
  assert.equal(presentAt(presenter, ring, views[7]!, 1.5), views[7])
})
