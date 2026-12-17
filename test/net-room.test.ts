import assert from 'node:assert/strict'
import {test} from 'node:test'
import {neutral, standard} from '../src/game.ts'
import type {Command, Run, Simulation, View} from '../src/game.ts'
import {messages, parseServerMessage, tickMs} from '../src/net/protocol.ts'
import type {ServerMessage} from '../src/net/protocol.ts'
import {Room} from '../src/net/room.ts'
import type {Peer, Seat} from '../src/net/room.ts'

/** Records what the room sends, like a connection would deliver it. */
class FakePeer implements Peer {
  received: ServerMessage[] = []
  failure: string | undefined
  finished = false
  send(text: string) {
    const message = parseServerMessage(text)
    assert.ok(message, `room sent an invalid message: ${text}`)
    this.received.push(message)
  }
  fail(message: string) {
    this.failure = message
  }
  finish() {
    this.finished = true
  }
  of<T extends ServerMessage['_tag']>(tag: T) {
    return this.received.filter((message): message is Extract<ServerMessage, {_tag: T}> => message._tag === tag)
  }
}

function fakeSimulation(endAt = Infinity, failAt = Infinity) {
  const log: string[] = []
  const runs: Run[] = []
  const create = (run: Run): Simulation => {
    runs.push(run)
    let tick = 0
    const view = (): View => ({
      tick,
      wave: 1,
      remaining: 0,
      phase: tick >= endAt ? 'won' : 'fight',
      draftSeconds: 0,
      players: [],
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
        return view()
      },
      remove(id: number) {
        log.push(`remove ${id}`)
      },
    }
  }
  return {create, log, runs}
}

function setup(simulation = fakeSimulation(), size = 2) {
  const closed: Room[] = []
  const errors: unknown[] = []
  const room = new Room({
    code: 'ABCDEF',
    map: 'forest',
    createSimulation: simulation.create,
    seed: () => 1234,
    onClose: (closing) => closed.push(closing),
    report: (error) => errors.push(error),
  })
  const peers = Array.from({length: size}, () => new FakePeer())
  const seats = peers.map((peer, index) => room.join(`P${index}`, standard, peer) as Seat)
  return {room, peers, seats, closed, errors, simulation}
}

test('the first pilot hosts, ids are the smallest free ones and the lobby is broadcast', () => {
  const {room, peers, seats} = setup(fakeSimulation(), 3)
  assert.deepEqual(seats.map((seat) => seat.pilot.id), [1, 2, 3])
  assert.equal(room.host, 1)
  const last = peers[0]?.of('lobby').at(-1)
  assert.deepEqual(last, {_tag: 'lobby', code: 'ABCDEF', id: 1, host: 1, map: 'forest', pilots: room.pilots})
  assert.equal(peers[2]?.of('lobby').at(-1)?.id, 3)

  room.leave(seats[1] as Seat)
  const again = room.join('P3', standard, new FakePeer())
  assert.equal(typeof again !== 'string' && again.pilot.id, 2, 'reuses the freed id')
})

test('the host migrates to the longest-seated pilot', () => {
  const {room, peers, seats} = setup(fakeSimulation(), 3)
  room.leave(seats[0] as Seat)
  assert.equal(room.host, 2)
  assert.equal(peers[2]?.of('lobby').at(-1)?.host, 2)
  assert.deepEqual(room.pilots.map((pilot) => pilot.id), [2, 3])
})

test('a room holds at most four pilots and refuses late joins', () => {
  const {room, seats} = setup(fakeSimulation(), 4)
  assert.equal(room.join('late', standard, new FakePeer()), messages.full)
  room.leave(seats[3] as Seat)
  assert.ok(room.start(seats[0] as Seat, 0))
  assert.equal(room.join('late', standard, new FakePeer()), messages.started)
})

test('only the host starts, and only with at least two pilots', () => {
  const lonely = setup(fakeSimulation(), 1)
  assert.equal(lonely.room.start(lonely.seats[0] as Seat, 0), false)
  const {room, peers, seats, simulation} = setup()
  assert.equal(room.start(seats[1] as Seat, 0), false)
  assert.ok(room.start(seats[0] as Seat, 0))
  assert.equal(room.phase, 'playing')
  const run = {seed: 1234, map: 'forest', pilots: room.pilots}
  assert.deepEqual(simulation.runs, [run])
  assert.deepEqual(peers[0]?.of('start'), [{_tag: 'start', run, id: 1}])
  assert.deepEqual(peers[1]?.of('start'), [{_tag: 'start', run, id: 2}])
})

test('ticks follow the clock, with bounded catch-up', () => {
  const {room, peers, seats} = setup()
  room.start(seats[0] as Seat, 1000)
  room.advance(1000 + tickMs * 3.5)
  assert.equal(room.tick, 3)
  room.advance(1000 + tickMs * 3.9)
  assert.equal(room.tick, 3)
  room.advance(1000 + tickMs * 1000)
  assert.equal(room.tick, 11, 'catches up at most 8 ticks at once')
  room.advance(1000 + tickMs * 1001)
  assert.equal(room.tick, 12, 'then resumes real time instead of trying to catch up')
  assert.deepEqual(peers[1]?.of('frame').map((frame) => frame.tick), Array.from({length: 12}, (_, i) => i + 1))
})

test('one-tick actions are delivered exactly once even if newer input arrives in the same tick', () => {
  const {room, peers, seats} = setup()
  const [host, guest] = seats as [Seat, Seat]
  room.start(host, 0)
  room.input(host, {...neutral, dash: true, x: 1})
  room.input(host, {...neutral, x: 0.5})
  room.input(guest, {...neutral, choice: 1})
  room.input(guest, {...neutral, hack: true})
  room.advance(tickMs * 2)
  const [first, second] = peers[0]?.of('frame') ?? []
  assert.deepEqual(first?.commands, [
    {...neutral, x: 0.5, dash: true, id: 1},
    {...neutral, hack: true, choice: 1, id: 2},
  ])
  assert.deepEqual(second?.commands, [
    {...neutral, x: 0.5, id: 1},
    {...neutral, id: 2},
  ], 'continuous input persists, actions do not')
})

test('a pilot who leaves mid-game is removed on the next tick, before stepping', () => {
  const {room, peers, seats, simulation} = setup(fakeSimulation(), 3)
  room.start(seats[0] as Seat, 0)
  room.advance(tickMs)
  room.leave(seats[0] as Seat)
  assert.equal(room.host, 2, 'host migrates in game too')
  room.advance(tickMs * 3)
  assert.deepEqual(simulation.log, ['step 1 1,2,3', 'remove 1', 'step 2 2,3', 'step 3 2,3'])
  const frames = peers[1]?.of('frame').map(({tick, removed}) => ({tick, removed}))
  assert.deepEqual(frames, [
    {tick: 1, removed: []},
    {tick: 2, removed: [1]},
    {tick: 3, removed: []},
  ])
  assert.equal(peers[0]?.of('frame').length, 1, 'the leaver gets nothing more')
})

test('the room closes when everybody leaves', () => {
  const {room, seats, closed} = setup()
  room.start(seats[0] as Seat, 0)
  for (const seat of seats) room.leave(seat)
  assert.equal(room.phase, 'closed')
  assert.deepEqual(closed, [room])
})

test('a won or lost run finishes every peer after the final frame', () => {
  const {room, peers, seats, closed} = setup(fakeSimulation(3))
  room.start(seats[0] as Seat, 0)
  room.advance(tickMs * 10)
  assert.equal(room.tick, 3)
  assert.equal(room.phase, 'closed')
  assert.deepEqual(closed, [room])
  for (const peer of peers) {
    assert.equal(peer.of('frame').length, 3)
    assert.ok(peer.finished)
    assert.equal(peer.failure, undefined)
  }
})

test('a crashing simulation ends the game with an error', () => {
  const {room, peers, seats, closed, errors} = setup(fakeSimulation(Infinity, 2))
  room.start(seats[0] as Seat, 0)
  room.advance(tickMs * 5)
  assert.equal(room.phase, 'closed')
  assert.deepEqual(closed, [room])
  assert.equal(errors.length, 1)
  for (const peer of peers) assert.equal(peer.failure, messages.simulation)
})

test('expiring a lobby fails everyone without further lobby updates', () => {
  const {room, peers} = setup()
  const before = peers[0]?.received.length
  room.expire(messages.expired)
  assert.equal(peers[0]?.received.length, before)
  for (const peer of peers) assert.equal(peer.failure, messages.expired)
  assert.equal(room.phase, 'closed')
})
