// Leaving the page: the client writes one neutral input at once, whatever its
// send gap and its timers are doing, and nothing queued before may follow it.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test, type TestContext } from 'node:test'
import { neutral, standard, type Controls, type Run } from '../src/game.ts'
import { connect } from '../src/net/client.ts'
import { encode, parseClientMessage, type ServerMessage } from '../src/net/protocol.ts'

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
}

const original = globalThis.WebSocket
beforeEach(() => {
  globalThis.WebSocket = ScriptedSocket as unknown as typeof WebSocket
})
afterEach(() => {
  globalThis.WebSocket = original
})

const pilots = [1, 2].map((id) => ({ id, name: 'Neo', loadout: standard }))
const run: Run = { map: 'rain', seed: 1, pilots }
const idle: Controls = { ...neutral, gear: false }

/** A match in play whose timers run only when the test says so. */
function match(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const connection = connect(
    { code: '', map: 'rain', name: 'Neo', loadout: standard },
    { lobby: () => {}, start: () => {}, frame: () => {}, error: assert.fail },
    { url: 'ws://scripted' },
  )
  const socket = ScriptedSocket.last
  socket.onopen?.()
  const start = () => {
    const seats = pilots.map((pilot) => ({ ...pilot, state: 'ready' as const }))
    socket.say({ _tag: 'lobby', code: 'ABCDEF', id: 1, host: 1, map: 'rain', pilots: seats, ready: 2 })
    socket.say({ _tag: 'start', run, id: 1 })
  }
  start()
  return {
    connection,
    socket,
    start,
    pass(ms: number) {
      now += ms
      t.mock.timers.tick(ms)
    },
    inputs: () =>
      socket.sent.flatMap((text) => {
        const message = parseClientMessage(text)
        return message?._tag === 'input' ? [message.controls] : []
      }),
  }
}

test('the neutral state goes out at once inside the send gap and queued movement never follows', (t) => {
  const { connection, inputs, pass } = match(t)
  connection.send({ ...neutral, x: 1, fire: true })
  connection.send({ ...neutral, x: 0.5, fire: true, dash: true, hack: true, gear: true })
  assert.equal(inputs().length, 1, 'the second input waits for the gap')
  connection.send(neutral, true)
  assert.deepEqual(inputs().slice(1), [idle])
  pass(1000)
  assert.equal(inputs().length, 2)
})

test('a queued draft choice and weapon swap leave with the neutral state', (t) => {
  const { connection, inputs, pass } = match(t)
  connection.send({ ...neutral, x: 1 })
  connection.send({ ...neutral, x: 1, choice: 2 })
  connection.send(neutral, true)
  assert.deepEqual(inputs().slice(1), [{ ...idle, choice: 2 }])
  pass(100)
  connection.send({ ...neutral, x: 1 })
  connection.send({ ...neutral, weapon: 2, swap: 5 })
  connection.send({ ...neutral, x: 1, weapon: 1, dash: true })
  connection.send({ ...neutral, weapon: 1 }, true)
  assert.deepEqual(inputs().slice(3), [{ ...idle, weapon: 2, swap: 5 }])
  pass(1000)
  assert.equal(inputs().length, 4)
})

test('the neutral state is written even when the last input was already neutral', (t) => {
  const { connection, inputs, pass } = match(t)
  connection.send(neutral)
  pass(100)
  connection.send(neutral, true)
  assert.deepEqual(inputs(), [idle, idle])
})

test('unchanged controls are still sent once, and the return sends the held movement again', (t) => {
  const { connection, inputs, pass } = match(t)
  for (let i = 0; i < 10; i++) {
    connection.send({ ...neutral, x: 1 })
    pass(16)
  }
  assert.equal(inputs().length, 1)
  connection.send(neutral, true)
  // The gap still applies after it.
  connection.send({ ...neutral, x: 1 })
  assert.equal(inputs().length, 2)
  pass(16)
  assert.deepEqual(inputs().slice(1), [idle, { ...idle, x: 1 }])
  for (let i = 0; i < 10; i++) {
    connection.send({ ...neutral, x: 1 })
    pass(16)
  }
  assert.equal(inputs().length, 3)
})

test('nothing is written outside a match, and a rematch starts clean', (t) => {
  const { connection, socket, inputs, start, pass } = match(t)
  connection.send({ ...neutral, x: 1 })
  connection.send({ ...neutral, x: 0.5 })
  socket.say({ _tag: 'end' })
  connection.send(neutral, true)
  pass(1000)
  assert.equal(inputs().length, 1)
  connection.rematch()
  start()
  connection.send(neutral, true)
  assert.deepEqual(inputs().slice(1), [idle])
  connection.close()
  connection.send(neutral, true)
  assert.equal(inputs().length, 2)
})
