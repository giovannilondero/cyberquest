import assert from 'node:assert/strict'
import { test } from 'node:test'
import { neutral, standard } from '../src/game.ts'
import type { Command, Run, Simulation, View } from '../src/game.ts'
import { checksum } from '../src/net/checksum.ts'
import { checksumInterval, messages, parseServerMessage, tickMs } from '../src/net/protocol.ts'
import type { ServerMessage } from '../src/net/protocol.ts'
import { Room } from '../src/net/room.ts'
import { getMission } from '../src/campaign.ts'
import type { Peer, Seat } from '../src/net/room.ts'

/** Neutral controls as the server relays them: `gear` is always a boolean. */
const idle = { ...neutral, gear: false }

/** Records what the room sends, like a connection would deliver it. */
class FakePeer implements Peer {
  received: ServerMessage[] = []
  failure: string | undefined
  send(text: string) {
    const message = parseServerMessage(text)
    assert.ok(message, `room sent an invalid message: ${text}`)
    this.received.push(message)
  }
  fail(message: string) {
    this.failure = message
  }
  of<T extends ServerMessage['_tag']>(tag: T) {
    return this.received.filter(
      (message): message is Extract<ServerMessage, { _tag: T }> => message._tag === tag,
    )
  }
}

function fakeSimulation(endAt = Infinity, failAt = Infinity) {
  const log: string[] = []
  const runs: Run[] = []
  const views: View[] = []
  const create = (run: Run): Simulation => {
    runs.push(run)
    let tick = 0
    const view = (): View => ({
      tick,
      wave: 1,
      remaining: 0,
      phase: tick >= endAt ? 'won' : 'fight',
      draftSeconds: 0,
      players: run.pilots.map((pilot) => ({
        ...pilot,
        x: tick / 7,
        z: -tick / 3,
        yaw: 0,
        radius: 1,
        hp: 100 - tick / 10,
        maxHp: 100,
        flash: 0,
        speed: 1,
        recoil: 0,
        weapon: 0,
        dash: 0,
        breach: 0,
        revive: 0,
        dodging: false,
        kills: 0,
        upgrades: [],
        options: [],
      })),
      enemies: [],
      bullets: [],
      events: [],
    })
    return {
      view,
      step(commands: readonly Command[]) {
        if (tick + 1 >= failAt) throw new Error('boom')
        tick++
        log.push(`step ${tick} ${commands.map((command) => command.id).join(',')}`)
        const result = view()
        views.push(result)
        return result
      },
      remove(id: number) {
        log.push(`remove ${id}`)
      },
    }
  }
  return { create, log, runs, views }
}

function setup(simulation = fakeSimulation(), size = 2) {
  const closed: Room[] = []
  const ended: Room[] = []
  const errors: unknown[] = []
  let seed = 1234
  const room = new Room({
    code: 'ABCDEF',
    map: 'forest',
    createSimulation: simulation.create,
    seed: () => seed++,
    onClose: (closing) => closed.push(closing),
    onEnd: (ending) => ended.push(ending),
    report: (error) => errors.push(error),
  })
  const peers = Array.from({ length: size }, () => new FakePeer())
  const seats = peers.map((peer, index) => room.join(`P${index}`, standard, peer) as Seat)
  return { room, peers, seats, closed, ended, errors, simulation }
}

test('the first pilot hosts, ids are the smallest free ones and the lobby is broadcast', () => {
  const { room, peers, seats } = setup(fakeSimulation(), 3)
  assert.deepEqual(
    seats.map((seat) => seat.pilot.id),
    [1, 2, 3],
  )
  assert.equal(room.host, 1)
  const last = peers[0]?.of('lobby').at(-1)
  assert.deepEqual(last, {
    _tag: 'lobby',
    code: 'ABCDEF',
    id: 1,
    host: 1,
    map: 'forest',
    pilots: room.pilots.map((p) => ({ ...p, state: 'ready' })),
    ready: 3,
  })
  assert.equal(peers[2]?.of('lobby').at(-1)?.id, 3)

  room.leave(seats[1] as Seat)
  const again = room.join('P3', standard, new FakePeer())
  assert.equal(typeof again !== 'string' && again.pilot.id, 2, 'reuses the freed id')
})

test('the host migrates to the longest-seated pilot', () => {
  const { room, peers, seats } = setup(fakeSimulation(), 3)
  room.leave(seats[0] as Seat)
  assert.equal(room.host, 2)
  assert.equal(peers[2]?.of('lobby').at(-1)?.host, 2)
  assert.deepEqual(
    room.pilots.map((pilot) => pilot.id),
    [2, 3],
  )
})

test('a room holds at most four pilots and refuses late joins', () => {
  const { room, seats } = setup(fakeSimulation(), 4)
  assert.equal(room.join('late', standard, new FakePeer()), messages.full)
  room.leave(seats[3] as Seat)
  assert.ok(room.start(seats[0] as Seat, 0))
  assert.equal(room.join('late', standard, new FakePeer()), messages.started)
})

test('only the host starts, and only with at least two pilots', () => {
  const lonely = setup(fakeSimulation(), 1)
  assert.equal(lonely.room.start(lonely.seats[0] as Seat, 0), false)
  const { room, peers, seats, simulation } = setup()
  assert.equal(room.start(seats[1] as Seat, 0), false)
  assert.ok(room.start(seats[0] as Seat, 0))
  assert.equal(room.phase, 'playing')
  const run = { seed: 1234, map: 'forest', pilots: room.pilots }
  assert.deepEqual(simulation.runs, [run])
  assert.deepEqual(peers[0]?.of('start'), [{ _tag: 'start', run, id: 1 }])
  assert.deepEqual(peers[1]?.of('start'), [{ _tag: 'start', run, id: 2 }])
})

test('ticks follow the clock, with bounded catch-up', () => {
  const { room, peers, seats } = setup()
  room.start(seats[0] as Seat, 1000)
  room.advance(1000 + tickMs * 3.5)
  assert.equal(room.tick, 3)
  room.advance(1000 + tickMs * 3.9)
  assert.equal(room.tick, 3)
  room.advance(1000 + tickMs * 1000)
  assert.equal(room.tick, 11, 'catches up at most 8 ticks at once')
  room.advance(1000 + tickMs * 1001)
  assert.equal(room.tick, 12, 'then resumes real time instead of trying to catch up')
  assert.deepEqual(
    peers[1]?.of('frame').map((frame) => frame.tick),
    Array.from({ length: 12 }, (_, i) => i + 1),
  )
})

test('one-tick actions are delivered exactly once even if newer input arrives in the same tick', () => {
  const { room, peers, seats } = setup()
  const [host, guest] = seats as [Seat, Seat]
  room.start(host, 0)
  room.input(host, { ...neutral, dash: true, x: 1 })
  room.input(host, { ...neutral, x: 0.5 })
  room.input(guest, { ...neutral, choice: 1 })
  room.input(guest, { ...neutral, hack: true })
  room.advance(tickMs * 2)
  const [first, second] = peers[0]?.of('frame') ?? []
  assert.deepEqual(first?.commands, [
    { ...idle, x: 0.5, dash: true, id: 1 },
    { ...idle, hack: true, choice: 1, id: 2 },
  ])
  assert.deepEqual(
    second?.commands,
    [
      { ...idle, x: 0.5, id: 1 },
      { ...idle, id: 2 },
    ],
    'continuous input persists, actions do not',
  )
})

test('a pilot who leaves mid-game is removed on the next tick, before stepping', () => {
  const { room, peers, seats, simulation } = setup(fakeSimulation(), 3)
  room.start(seats[0] as Seat, 0)
  room.advance(tickMs)
  room.leave(seats[0] as Seat)
  assert.equal(room.host, 2, 'host migrates in game too')
  room.advance(tickMs * 3)
  assert.deepEqual(simulation.log, ['step 1 1,2,3', 'remove 1', 'step 2 2,3', 'step 3 2,3'])
  const frames = peers[1]?.of('frame').map(({ tick, removed }) => ({ tick, removed }))
  assert.deepEqual(frames, [
    { tick: 1, removed: [] },
    { tick: 2, removed: [1] },
    { tick: 3, removed: [] },
  ])
  assert.equal(peers[0]?.of('frame').length, 1, 'the leaver gets nothing more')
})

test('the room closes when everybody leaves', () => {
  const { room, seats, closed } = setup()
  room.start(seats[0] as Seat, 0)
  for (const seat of seats) room.leave(seat)
  assert.equal(room.phase, 'closed')
  assert.deepEqual(closed, [room])
})

test('frames carry a checksum of the server view every 30 ticks', () => {
  const { room, peers, seats, simulation } = setup()
  room.start(seats[0] as Seat, 0)
  for (let tick = 1; tick <= checksumInterval * 2 + 1; tick++) room.advance(tickMs * (tick + 0.5))
  const frames = peers[1]?.of('frame') ?? []
  assert.equal(frames.length, checksumInterval * 2 + 1)
  const hashed = frames.filter((frame) => frame.hash !== undefined)
  assert.deepEqual(
    hashed.map((frame) => frame.tick),
    [checksumInterval, checksumInterval * 2],
  )
  for (const frame of hashed) assert.equal(frame.hash, checksum(simulation.views[frame.tick - 1]))
  assert.notEqual(hashed[0]?.hash, hashed[1]?.hash)
})

test('a won or lost run sends the final frame, then returns the room to its lobby', () => {
  const { room, peers, seats, closed, ended } = setup(fakeSimulation(3))
  room.start(seats[0] as Seat, 0)
  const lobbies = peers.map((peer) => peer.of('lobby').length)
  room.advance(tickMs * 10)
  assert.equal(room.phase, 'lobby')
  assert.equal(room.tick, 0)
  assert.equal(room.ready, 0)
  assert.deepEqual(closed, [])
  assert.deepEqual(ended, [room])
  peers.forEach((peer, index) => {
    assert.deepEqual(
      peer.received.slice(-2).map((message) => message._tag),
      ['frame', 'end'],
    )
    assert.equal(peer.of('frame').length, 3)
    assert.equal(peer.of('lobby').length, lobbies[index], 'results stay on screen: no lobby yet')
    assert.equal(peer.failure, undefined)
  })
  room.advance(tickMs * 100)
  assert.equal(peers[0]?.of('frame').length, 3, 'no more frames')
})

test('a rematch needs every remaining pilot; only those who asked see the lobby', () => {
  const { room, peers, seats, simulation } = setup(fakeSimulation(3), 3)
  const [host, guest, idle] = seats as [Seat, Seat, Seat]
  room.start(host, 0)
  room.advance(tickMs * 3)
  const before = peers.map((peer) => peer.of('lobby').length)

  assert.ok(room.rematch(guest))
  assert.equal(room.rematch(guest), false, 'asking twice changes nothing')
  assert.deepEqual(
    peers.map((peer, index) => peer.of('lobby').length - (before[index] ?? 0)),
    [0, 1, 0],
  )
  assert.deepEqual(peers[1]?.of('lobby').at(-1), {
    _tag: 'lobby',
    code: 'ABCDEF',
    id: 2,
    host: 1,
    map: 'forest',
    pilots: room.pilots.map((p) => ({ ...p, state: p.id === 2 ? 'ready' : 'results' })),
    ready: 1,
  })
  assert.ok(room.rematch(host))
  assert.equal(peers[1]?.of('lobby').at(-1)?.ready, 2)
  assert.equal(room.start(host, 1000), false, 'the third pilot has not asked yet')
  assert.equal(peers[2]?.of('lobby').length, before[2])

  // A pilot joining meanwhile is ready at once, and the room is not full of strangers for the idle one.
  const late = new FakePeer()
  const newcomer = room.join('late', standard, late) as Seat
  assert.equal(late.of('lobby').at(-1)?.ready, 3)
  room.leave(newcomer)

  room.leave(idle)
  assert.equal(peers[0]?.of('lobby').at(-1)?.pilots.length, 2)
  assert.ok(room.start(host, 1000))
  assert.equal(simulation.runs.length, 2)
  assert.equal(simulation.runs[1]?.seed, 1235, 'a fresh seed')
  assert.deepEqual(peers[0]?.of('start').at(-1), { _tag: 'start', run: simulation.runs[1], id: 1 })
  room.advance(1000 + tickMs * 2.5)
  assert.deepEqual(
    peers[1]
      ?.of('frame')
      .slice(-2)
      .map((frame) => frame.tick),
    [1, 2],
    'ticks count from 1 again',
  )
})

test('after a game the host migrates to a pilot who asked for the rematch', () => {
  const { room, peers, seats } = setup(fakeSimulation(1), 3)
  const [host, guest, ready] = seats as [Seat, Seat, Seat]
  room.start(host, 0)
  room.advance(tickMs)
  room.rematch(ready)
  room.leave(host)
  assert.equal(room.host, 3, 'not pilot 2, still looking at the results')
  assert.equal(peers[2]?.of('lobby').at(-1)?.host, 3)
  room.rematch(guest)
  assert.equal(room.start(guest, 0), false)
  assert.ok(room.start(ready, 0))
})

test('expiring a finished room tells everyone why', () => {
  const { room, peers, seats } = setup(fakeSimulation(1))
  room.start(seats[0] as Seat, 0)
  room.advance(tickMs)
  room.rematch(seats[0] as Seat)
  room.expire(messages.expired)
  assert.equal(room.phase, 'closed')
  for (const peer of peers) assert.equal(peer.failure, messages.expired)
})

test('a crashing simulation ends the game with an error', () => {
  const { room, peers, seats, closed, errors } = setup(fakeSimulation(Infinity, 2))
  room.start(seats[0] as Seat, 0)
  room.advance(tickMs * 5)
  assert.equal(room.phase, 'closed')
  assert.deepEqual(closed, [room])
  assert.equal(errors.length, 1)
  for (const peer of peers) assert.equal(peer.failure, messages.simulation)
})

test('expiring a lobby fails everyone without further lobby updates', () => {
  const { room, peers } = setup()
  const before = peers[0]?.received.length
  room.expire(messages.expired)
  assert.equal(peers[0]?.received.length, before)
  for (const peer of peers) assert.equal(peer.failure, messages.expired)
  assert.equal(room.phase, 'closed')
})

test('first frame waits for every renderer and does not catch up time spent loading', () => {
  const { room, seats } = setup()
  room.start(seats[0]!, 100, 30_000)
  room.loaded(seats[0]!)
  room.loaded(seats[0]!)
  room.advance(25100)
  assert.equal(room.tick, 0)
  room.loaded(seats[1]!)
  room.advance(25150)
  assert.equal(room.tick, 0)
  room.advance(25150 + tickMs + 1)
  assert.equal(room.tick, 1)
})

test('leaving during loading releases the remaining pilots and removes the seat at tick one', () => {
  const { room, seats, peers } = setup()
  room.start(seats[0]!, 100, 30_000)
  room.loaded(seats[1]!)
  room.leave(seats[0]!)
  room.advance(200)
  room.advance(200 + tickMs + 1)
  assert.deepEqual(peers[1]!.of('frame')[0]?.removed, [seats[0]!.pilot.id])
})

test('a stalled renderer cannot block combat indefinitely', () => {
  const { room, seats } = setup()
  room.start(seats[0]!, 0, 30_000)
  room.advance(29999)
  assert.equal(room.tick, 0)
  room.advance(30000)
  room.advance(30000 + tickMs + 1)
  assert.equal(room.tick, 1)
})

function campaignRoom(mission: number | undefined, map: Run['map'] = 'rain', simulation = fakeSimulation()) {
  return new Room({
    code: 'ABCDEF',
    map,
    mission,
    createSimulation: simulation.create,
    seed: () => 9,
    onClose: () => {},
  })
}

test('a campaign room plays the canonical map of its mission, whatever the request said', () => {
  for (const mission of [1, 7, 30]) {
    const { map } = getMission(mission)
    for (const requested of ['rain', 'lava', 'forest', 'abyss'] as const) {
      const room = campaignRoom(mission, requested)
      assert.equal(room.mission, mission)
      assert.equal(room.map, map)
    }
  }
  const classic = campaignRoom(undefined, 'lava')
  assert.equal(classic.mission, undefined)
  assert.equal(classic.map, 'lava')
  for (const invalid of [0, 31, -1, 1.5, Number.NaN])
    assert.throws(() => campaignRoom(invalid), RangeError, String(invalid))
})

test('four pilots share the mission in the lobby, the run and every frame, gear included', () => {
  const simulation = fakeSimulation()
  const room = campaignRoom(12, 'rain', simulation)
  const { map } = getMission(12)
  const peers = Array.from({ length: 4 }, () => new FakePeer())
  const guns = [[4, 5, 6, 7], undefined, [0, 7, 1, 6], [3, 2, 1, 0]]
  const seats = peers.map(
    (peer, index) =>
      room.join(`P${index}`, guns[index] ? { ...standard, guns: guns[index] } : standard, peer) as Seat,
  )
  for (const [index, peer] of peers.entries()) {
    const lobby = peer.of('lobby').at(-1)
    assert.equal(lobby?.mission, 12)
    assert.equal(lobby?.map, map)
    assert.equal(lobby?.pilots.length, 4)
    assert.equal(lobby?.id, index + 1)
  }
  guns[0]![0] = 0
  assert.deepEqual(room.pilots[0]?.loadout.guns, [4, 5, 6, 7], 'the room keeps its own copy of the guns')
  assert.equal('guns' in (room.pilots[1]?.loadout ?? {}), false, 'an omitted set stays omitted')

  assert.ok(room.start(seats[0]!, 0))
  const run = { seed: 9, map, pilots: room.pilots, mission: 12 }
  assert.deepEqual(simulation.runs, [run])
  for (const [index, peer] of peers.entries())
    assert.deepEqual(peer.of('start'), [{ _tag: 'start', run, id: index + 1 }])

  room.input(seats[1]!, { ...neutral, gear: true })
  room.input(seats[1]!, { ...neutral, x: 1 })
  room.input(seats[3]!, { ...neutral, gear: true, hack: true })
  room.advance(tickMs * 3)
  const frames = peers.map((peer) => peer.of('frame'))
  for (const each of frames) assert.deepEqual(each, frames[0])
  const [first, second] = frames[0]!
  assert.deepEqual(first?.commands, [
    { ...idle, id: 1 },
    { ...idle, x: 1, gear: true, id: 2 },
    { ...idle, id: 3 },
    { ...idle, gear: true, hack: true, id: 4 },
  ])
  assert.deepEqual(
    second?.commands.map((command) => command.gear),
    [false, false, false, false],
    'gear fires exactly once',
  )

  room.input(seats[0]!, { ...neutral, weapon: 2, swap: 0 })
  room.input(seats[0]!, { ...neutral, weapon: 1 })
  room.advance(tickMs * 5)
  const [third, fourth] = peers[0]!.of('frame').slice(-2)
  assert.deepEqual(third?.commands[0], { ...idle, weapon: 2, swap: 0, id: 1 }, 'the swap keeps its slot')
  assert.deepEqual(fourth?.commands[0], { ...idle, weapon: 2, id: 1 }, 'the swap fires exactly once')
})

test('a classic room sends neither a mission in the lobby nor in the run', () => {
  const simulation = fakeSimulation()
  const room = campaignRoom(undefined, 'forest', simulation)
  const peers = [new FakePeer(), new FakePeer()]
  const seats = peers.map((peer) => room.join('P', standard, peer) as Seat)
  assert.equal('mission' in (peers[0]?.of('lobby').at(-1) ?? {}), false)
  room.start(seats[0]!, 0)
  assert.equal('mission' in (simulation.runs[0] ?? {}), false)
})

test('victory advances the same co-op room to the next mission, stopping at thirty', () => {
  for (const id of [1, 29, 30]) {
    const sim = fakeSimulation(1)
    const room = campaignRoom(id, 'rain', sim)
    const peers = [new FakePeer(), new FakePeer()]
    const seats = peers.map((peer, i) => room.join('Pilot' + i, standard, peer) as Seat)
    assert.ok(room.start(seats[0]!, 0))
    room.advance(20)
    const next = getMission(Math.min(30, id + 1))
    assert.equal(sim.runs[0]?.mission, id)
    assert.equal(room.mission, next.id)
    for (const seat of seats) assert.ok(room.rematch(seat))
    for (const peer of peers) {
      const lobby = peer.of('lobby').at(-1)
      assert.equal(lobby?.mission, next.id)
      assert.equal(lobby?.map, next.map)
      assert.equal(lobby?.code, 'ABCDEF')
    }
    const kit = { ...standard, guns: [7, 4, 0, 2] }
    assert.ok(room.edit(seats[1]!))
    assert.ok(!room.start(seats[0]!, 25))
    assert.ok(room.equip(seats[1]!, kit))
    assert.ok(room.start(seats[0]!, 30))
    assert.deepEqual(sim.runs[1]?.pilots[1]?.loadout, kit)
    assert.deepEqual(sim.runs[0]?.pilots[1]?.loadout, standard)
    assert.equal(sim.runs[1]?.mission, next.id)
    assert.equal(sim.runs[1]?.map, next.map)
  }
})

test('room serializes simultaneous edit and start and keeps drafts out of active runs', () => {
  const { room, seats, peers } = setup(fakeSimulation(1))
  const [host, guest] = seats as [Seat, Seat]
  const kit = { ...standard, guns: [7, 1, 2, 3] }
  assert.ok(!room.equip(guest, kit))
  assert.ok(room.edit(guest))
  assert.ok(!room.edit(guest))
  assert.ok(!room.rematch(guest))
  assert.ok(!room.start(host, 0))
  assert.ok(room.equip(guest, kit))
  kit.guns[0] = 6
  assert.ok(room.start(host, 0))
  assert.ok(!room.edit(guest))
  assert.ok(!room.equip(guest, standard))
  const pilot = peers[0]!.of('start')[0]!.run.pilots[1]!
  assert.equal(pilot.loadout.guns?.[0], 7)
  assert.ok(!('state' in pilot))
  room.advance(tickMs)
  assert.ok(!room.edit(guest))
  assert.ok(!room.equip(guest, standard))
  room.leave(guest)
  assert.ok(!room.edit(guest))
})
