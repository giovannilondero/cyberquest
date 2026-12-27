// Frames that arrive while the game is still loading its mission: the client
// holds them, then applies and verifies them exactly like live ones. A scripted
// socket decides the order of events; the match is a recorded squad run.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { standard, type Simulation, type View } from '../src/game.ts'
import { connect } from '../src/net/client.ts'
import { checksumInterval, encode, messages, type ServerMessage } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'
import { readManifest, readTape } from './tape.ts'

const folder = join(import.meta.dirname, 'tapes')
const tape = readTape(
  folder,
  readManifest(folder).find(({ name }) => name === 'squad-12.tape')!,
)

/** The tape's tick as the server sends it; `wrong` alters its checksum. */
function frame(tick: number, wrong = false): ServerMessage {
  const { commands, leaves, checksum } = tape.ticks[tick - 1]!
  return {
    _tag: 'frame',
    tick,
    commands: commands.map((command) => ({ ...command, gear: command.gear === true })),
    removed: leaves,
    ...(tick % checksumInterval === 0 ? { hash: wrong ? (checksum ^ 1) >>> 0 : checksum } : {}),
  }
}

class ScriptedSocket {
  static readonly OPEN = 1
  static last: ScriptedSocket
  readyState = 1
  sent: string[] = []
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  onclose?: () => void
  constructor() {
    ScriptedSocket.last = this
  }
  send(text: string) {
    this.sent.push(text)
  }
  close() {
    this.readyState = 3
  }
  say(message: ServerMessage) {
    this.onmessage?.({ data: encode(message) })
  }
  /** Sends the frames `from`..`to`, the one at tick `wrong` with a bad checksum. */
  play(from: number, to: number, wrong?: number) {
    for (let tick = from; tick <= to; tick++) this.say(frame(tick, tick === wrong))
  }
  drop() {
    this.readyState = 3
    this.onclose?.()
  }
}

const original = globalThis.WebSocket
beforeEach(() => {
  globalThis.WebSocket = ScriptedSocket as unknown as typeof WebSocket
})
afterEach(() => {
  globalThis.WebSocket = original
})

/** A page whose session exists only after `load()`, on a connection that has just received `start`. */
function page(onFrame?: (view: View) => void) {
  const errors: string[] = []
  /** Ticks applied by each run. */
  const runs: number[][] = []
  const loads: (() => Promise<void>)[] = []
  const connection = connect(
    { code: '', map: 'rain', name: 'Neo', loadout: standard },
    {
      lobby: () => {},
      start: (run) => {
        const applied: number[] = []
        runs.push(applied)
        simulation = undefined
        return new Promise<void>((resolve) => {
          loads.push(async () => {
            simulation = createSimulation(run)
            resolve()
            await new Promise((done) => setImmediate(done))
          })
        })
      },
      frame: (commands, removed) => {
        if (!simulation) return
        for (const id of removed) simulation.remove(id)
        const view = simulation.step(commands)
        runs.at(-1)!.push(view.tick)
        onFrame?.(view)
        return view
      },
      error: (message) => errors.push(message),
    },
    { url: 'ws://scripted' },
  )
  let simulation: Simulation | undefined
  const socket = ScriptedSocket.last
  const start = () => {
    const pilots = tape.run.pilots.map((pilot) => ({ ...pilot, state: 'ready' as const }))
    socket.say({ _tag: 'lobby', code: 'ABCDEF', id: 1, host: 1, map: tape.run.map, pilots, ready: 4 })
    socket.say({ _tag: 'start', run: tape.run, id: 1 })
  }
  socket.onopen?.()
  start()
  return { connection, socket, errors, runs, start, load: (run = 0) => loads[run]!() }
}

const ticks = (count: number) => Array.from({ length: count }, (_, i) => i + 1)

test('a wrong checksum on a held frame is a desync and nothing after it is applied', async () => {
  const { socket, errors, runs, load } = page()
  socket.play(1, 75, 30)
  assert.deepEqual(errors, [])
  await load()
  assert.deepEqual(errors, [messages.desync])
  assert.deepEqual(runs, [ticks(30)])
  assert.equal(socket.readyState, 3)
  socket.play(76, 90)
  assert.deepEqual(runs, [ticks(30)])
  assert.equal(errors.length, 1)
})

test('a valid backlog is applied once and in order, then live frames are still checked', async () => {
  const { socket, errors, runs, load } = page()
  socket.play(1, 75)
  assert.deepEqual(runs, [[]], 'nothing is applied before the game is ready')
  await load()
  assert.deepEqual(runs, [ticks(75)])
  socket.play(76, 119)
  assert.deepEqual(errors, [])
  socket.play(120, 121, 120)
  assert.deepEqual(errors, [messages.desync])
  assert.deepEqual(runs, [ticks(120)])
})

test('a frame arriving while the backlog is applied waits for its turn', async () => {
  const { socket, errors, runs, load } = page((view) => {
    if (view.tick === 10) socket.play(41, 60)
  })
  socket.play(1, 40)
  await load()
  assert.deepEqual(runs, [ticks(60)])
  assert.deepEqual(errors, [])
})

test('a gap between held frames is a desync', async () => {
  const { socket, errors, runs, load } = page()
  socket.play(1, 10)
  socket.play(12, 20)
  await load()
  assert.deepEqual(errors, [messages.desync])
  assert.deepEqual(runs, [ticks(10)])
})

test('leaving while frames are held, or while they are applied, stops every callback', async () => {
  const away = page()
  away.socket.play(1, 40, 30)
  away.connection.close()
  await away.load()
  assert.deepEqual([away.runs, away.errors], [[[]], []])

  const midway = page((view) => {
    if (view.tick === 30) midway.connection.close()
  })
  midway.socket.play(1, 40, 30)
  await midway.load()
  assert.deepEqual([midway.runs, midway.errors], [[ticks(30)], []])
})

test('a connection lost or refused while loading is reported at once and drops the held frames', async () => {
  const lost = page()
  lost.socket.play(1, 40)
  lost.socket.drop()
  assert.deepEqual(lost.errors, [messages.lost])
  await lost.load()
  assert.deepEqual([lost.runs, lost.errors], [[[]], [messages.lost]])

  const refused = page()
  refused.socket.play(1, 40)
  refused.socket.say({ _tag: 'error', message: messages.simulation })
  refused.socket.drop()
  assert.deepEqual(refused.errors, [messages.simulation])
  await refused.load()
  assert.deepEqual([refused.runs, refused.errors], [[[]], [messages.simulation]])
})

test('a game that ends while loading still shows its last frames, then allows a rematch', async () => {
  const { connection, socket, errors, runs, start, load } = page()
  socket.play(1, 40)
  socket.say({ _tag: 'end' })
  await load()
  assert.deepEqual([runs, errors], [[ticks(40)], []])

  connection.rematch()
  assert.equal(socket.sent.at(-1), encode({ _tag: 'rematch' }))
  start()
  socket.play(1, 35)
  assert.deepEqual(runs, [ticks(40), []])
  await load(1)
  assert.deepEqual([runs, errors], [[ticks(40), ticks(35)], []])
})

test('a game that ends while loading is verified too', async () => {
  const { socket, errors, runs, load } = page()
  socket.play(1, 40, 30)
  socket.say({ _tag: 'end' })
  await load()
  assert.deepEqual([runs, errors], [[ticks(30)], [messages.desync]])
})

test('a room gone after the end of a held game is reported only to a rematch', async () => {
  const { connection, socket, errors, runs, load } = page()
  socket.play(1, 40)
  socket.say({ _tag: 'end' })
  socket.say({ _tag: 'error', message: messages.expired })
  socket.drop()
  assert.deepEqual(errors, [])
  await load()
  assert.deepEqual([runs, errors], [[ticks(40)], []])
  connection.rematch()
  assert.deepEqual(errors, [messages.expired])
})
