// The co-op hub: accepts WebSocket upgrades on `/coop`, matches connections
// to rooms and drives every running room at 60 Hz. Every resource is bounded:
// connections, rooms, message size and rate, send buffers and room lifetime.
import { randomInt } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import type { RawData } from 'ws'
import type { Run, Simulation } from '../game.ts'
import {
  codeAlphabet,
  codeLength,
  encode,
  messages,
  normalizeControls,
  parseClientMessage,
  parseCode,
  parseName,
  path,
  version,
} from './protocol.ts'
import type { JoinMessage } from './protocol.ts'
import { Room } from './room.ts'
import type { Peer, Seat } from './room.ts'

export interface CoopOptions {
  createSimulation: (run: Run) => Simulation
  /** Maximum wait for all WebGL clients to draw their first frame. */
  loadTimeoutMs?: number
  maxRooms?: number
  maxConnections?: number
  maxConnectionsPerAddress?: number
  /** Unknown room codes an address may try per minute, against code guessing. */
  maxFailedJoins?: number
  /** Sustained client messages per second (bursts of one second are allowed). */
  maxMessageRate?: number
  maxMessageBytes?: number
  /** A client whose unsent data exceeds this cannot keep up with the game. */
  maxBufferedBytes?: number
  joinTimeoutMs?: number
  lobbyTimeoutMs?: number
  gameTimeoutMs?: number
  heartbeatMs?: number
  /** Monotonic clock in milliseconds. */
  now?: () => number
  /** Uniform random integer in [0, max): must be unpredictable, it makes room codes. */
  random?: (max: number) => number
  report?: (error: unknown) => void
}

export interface CoopStats {
  rooms: number
  connections: number
}

export interface Coop {
  /** Takes over upgrades for the co-op path and returns true; returns false and leaves any other request alone. */
  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean
  stats(): CoopStats
  /** Disconnects everyone and stops all timers. */
  close(): Promise<void>
}

interface Client {
  readonly socket: WebSocket
  readonly address: string
  room: Room | undefined
  seat: Seat | undefined
  done: boolean
  alive: boolean
  tokens: number
  refilled: number
  joinTimer: ReturnType<typeof setTimeout> | undefined
}

const loopMs = 4
const closeGraceMs = 2000

export function createCoop(options: CoopOptions): Coop {
  const limits = {
    maxRooms: options.maxRooms ?? 500,
    maxConnections: options.maxConnections ?? 2000,
    maxConnectionsPerAddress: options.maxConnectionsPerAddress ?? 16,
    maxFailedJoins: options.maxFailedJoins ?? 30,
    maxMessageRate: options.maxMessageRate ?? 120,
    maxBufferedBytes: options.maxBufferedBytes ?? 1 << 20,
    joinTimeoutMs: options.joinTimeoutMs ?? 10_000,
    lobbyTimeoutMs: options.lobbyTimeoutMs ?? 30 * 60_000,
    gameTimeoutMs: options.gameTimeoutMs ?? 3 * 60 * 60_000,
    heartbeatMs: options.heartbeatMs ?? 5_000,
  }
  const now = options.now ?? (() => performance.now())
  const random = options.random ?? ((max: number) => randomInt(max))
  const report = options.report ?? ((error: unknown) => console.error('[coop]', error))

  const server = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    perMessageDeflate: false,
    maxPayload: options.maxMessageBytes ?? 4096,
  })
  const clients = new Set<Client>()
  const perAddress = new Map<string, number>()
  const failedJoins = new Map<string, { count: number; since: number }>()
  const rooms = new Map<string, Room>()
  /** When each room opened its lobby, started its game or finished it, for the timeouts. */
  const opened = new Map<Room, number>()
  let loop: ReturnType<typeof setInterval> | undefined
  let closing = false

  const heartbeat = setInterval(sweep, limits.heartbeatMs)
  heartbeat.unref()

  // ------------------------------------------------------------ connections

  function handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (pathname(request.url) !== path) return false
    const address = request.socket.remoteAddress ?? 'unknown'
    if (
      closing ||
      clients.size >= limits.maxConnections ||
      (perAddress.get(address) ?? 0) >= limits.maxConnectionsPerAddress
    ) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      return true
    }
    server.handleUpgrade(request, socket, head, (ws) => accept(ws, address))
    return true
  }

  function accept(socket: WebSocket, address: string): void {
    const client: Client = {
      socket,
      address,
      room: undefined,
      seat: undefined,
      done: false,
      alive: true,
      tokens: limits.maxMessageRate,
      refilled: now(),
      joinTimer: undefined,
    }
    clients.add(client)
    perAddress.set(address, (perAddress.get(address) ?? 0) + 1)
    client.joinTimer = setTimeout(() => fail(client, messages.timeout), limits.joinTimeoutMs)
    socket.on('message', (data, binary) => receive(client, data, binary))
    socket.on('pong', () => (client.alive = true))
    socket.on('error', () => socket.terminate())
    socket.on('close', () => forget(client))
  }

  function forget(client: Client): void {
    if (!clients.delete(client)) return
    const count = (perAddress.get(client.address) ?? 1) - 1
    if (count > 0) perAddress.set(client.address, count)
    else perAddress.delete(client.address)
    detach(client)
  }

  /** Leaves the room (if any) and ignores everything the client sends from now on. */
  function detach(client: Client): void {
    client.done = true
    clearTimeout(client.joinTimer)
    const { room, seat } = client
    client.room = undefined
    client.seat = undefined
    if (room && seat) room.leave(seat)
  }

  function fail(client: Client, message: string): void {
    if (client.done) return
    detach(client)
    send(client, encode({ _tag: 'error', message }))
    hangUp(client, 4000)
  }

  function hangUp(client: Client, code: number): void {
    client.socket.close(code)
    setTimeout(() => client.socket.terminate(), closeGraceMs).unref()
  }

  function send(client: Client, text: string): void {
    const { socket } = client
    if (socket.readyState !== WebSocket.OPEN) return
    if (socket.bufferedAmount > limits.maxBufferedBytes) {
      // Its backlog only grows: drop it rather than buffering without bound.
      detach(client)
      socket.terminate()
      return
    }
    socket.send(text)
  }

  function peer(client: Client): Peer {
    return {
      send: (text) => send(client, text),
      fail: (message) => fail(client, message),
    }
  }

  // ------------------------------------------------------------ messages

  function receive(client: Client, data: RawData, binary: boolean): void {
    if (client.done) return
    if (!withinRate(client)) return fail(client, messages.flood)
    const message = binary ? undefined : parseClientMessage(text(data))
    if (message === undefined) return fail(client, messages.invalid)
    const { room, seat } = client
    if (message._tag === 'join') return room ? fail(client, messages.invalid) : join(client, message)
    if (!room || !seat) return fail(client, messages.invalid)
    if (message._tag === 'start') {
      // Ignored when not allowed: the lobby may have changed while the request was in flight.
      if (room.start(seat, now(), options.loadTimeoutMs)) {
        opened.set(room, now())
        startLoop()
      }
    } else if (message._tag === 'loaded') room.loaded(seat)
    else if (message._tag === 'rematch') room.rematch(seat)
    else if (message._tag === 'edit') room.edit(seat)
    else if (message._tag === 'equip') room.equip(seat, message.loadout)
    else room.input(seat, normalizeControls(message.controls))
  }

  /** Token bucket: refills `maxMessageRate` tokens per second, holds at most one second's worth. */
  function withinRate(client: Client): boolean {
    const time = now()
    const rate = limits.maxMessageRate
    client.tokens = Math.min(rate, client.tokens + ((time - client.refilled) / 1000) * rate)
    client.refilled = time
    if (client.tokens < 1) return false
    client.tokens--
    return true
  }

  function join(client: Client, message: JoinMessage): void {
    clearTimeout(client.joinTimer)
    if (message.version !== version) return fail(client, messages.version)
    const name = parseName(message.name)
    if (name === undefined) return fail(client, messages.name)
    const code = parseCode(message.code)
    if (code === undefined) return fail(client, messages.code)
    let room: Room | undefined
    if (code === '') {
      room = open(message.map, message.mission)
      if (!room) return fail(client, messages.busy)
    } else {
      if (tooManyFailures(client.address)) return fail(client, messages.attempts)
      room = rooms.get(code)
      if (!room) {
        recordFailure(client.address)
        return fail(client, messages.notFound)
      }
    }
    // Set before joining: the lobby broadcast inside `join` may already drop a slow client.
    client.room = room
    const seat = room.join(name, message.loadout, peer(client))
    if (typeof seat === 'string') return fail(client, seat)
    if (client.done) room.leave(seat)
    else client.seat = seat
  }

  function tooManyFailures(address: string): boolean {
    const entry = failedJoins.get(address)
    return entry !== undefined && now() - entry.since < 60_000 && entry.count >= limits.maxFailedJoins
  }

  function recordFailure(address: string): void {
    const time = now()
    const entry = failedJoins.get(address)
    if (entry && time - entry.since < 60_000) entry.count++
    else if (failedJoins.size < 10_000) failedJoins.set(address, { count: 1, since: time })
  }

  // ------------------------------------------------------------ rooms

  function open(map: JoinMessage['map'], mission: number | undefined): Room | undefined {
    if (rooms.size >= limits.maxRooms) return undefined
    const code = uniqueCode()
    if (code === undefined) return undefined
    const room = new Room({
      code,
      map,
      mission,
      createSimulation: options.createSimulation,
      seed: () => random(0x1_0000_0000),
      onClose: (closed) => {
        rooms.delete(closed.code)
        opened.delete(closed)
      },
      // The lobby lifetime starts again: pilots who never ask for a rematch leave when it runs out.
      onEnd: (ended) => void opened.set(ended, now()),
      report,
    })
    rooms.set(code, room)
    opened.set(room, now())
    return room
  }

  function uniqueCode(): string | undefined {
    for (let attempt = 0; attempt < 32; attempt++) {
      let code = ''
      for (let i = 0; i < codeLength; i++) code += codeAlphabet[random(codeAlphabet.length)]
      if (!rooms.has(code)) return code
    }
    return undefined
  }

  function startLoop(): void {
    loop ??= setInterval(advance, loopMs)
  }

  function advance(): void {
    let playing = false
    // Rooms that finish during `advance` delete themselves, which Map iteration tolerates.
    for (const room of rooms.values()) {
      room.advance(now())
      playing ||= room.phase === 'playing'
    }
    if (!playing) {
      clearInterval(loop)
      loop = undefined
    }
  }

  /** Periodic cleanup: dead connections, stale rooms, old join failures. */
  function sweep(): void {
    for (const client of clients) {
      if (!client.alive) {
        client.socket.terminate()
        continue
      }
      client.alive = false
      if (client.socket.readyState === WebSocket.OPEN) client.socket.ping()
    }
    const time = now()
    for (const [room, since] of opened) {
      const limit = room.phase === 'lobby' ? limits.lobbyTimeoutMs : limits.gameTimeoutMs
      if (time - since > limit) room.expire(messages.expired)
    }
    for (const [address, entry] of failedJoins) if (time - entry.since >= 60_000) failedJoins.delete(address)
  }

  // ------------------------------------------------------------ lifecycle

  async function close(): Promise<void> {
    if (closing) return
    closing = true
    clearInterval(heartbeat)
    clearInterval(loop)
    loop = undefined
    const closed = [...clients].map(
      (client) =>
        new Promise<void>((resolve) => {
          if (client.socket.readyState === WebSocket.CLOSED) return resolve()
          client.socket.once('close', () => resolve())
        }),
    )
    for (const room of rooms.values()) room.expire(messages.shutdown)
    for (const client of clients) fail(client, messages.shutdown)
    await Promise.all(closed)
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  return { handleUpgrade, stats: () => ({ rooms: rooms.size, connections: clients.size }), close }
}

function pathname(url: string | undefined): string | undefined {
  try {
    return new URL(url ?? '/', 'http://localhost').pathname
  } catch {
    return undefined
  }
}

function text(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8')
  return (Buffer.isBuffer(data) ? data : Buffer.from(data)).toString('utf8')
}
