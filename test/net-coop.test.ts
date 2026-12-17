// End-to-end tests over real sockets: browser client ⇄ hub, the production
// server and the Vite dev/preview plugin. The simulation is a fake (DI).
import assert from 'node:assert/strict'
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises'
import {createServer as createHttpServer, request as httpRequest} from 'node:http'
import type {AddressInfo} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {after, test} from 'node:test'
import {neutral, standard} from '../src/game.ts'
import type {Biome, Command, Run, Simulation, View} from '../src/game.ts'
import {connect} from '../src/net/client.ts'
import type {Lobby} from '../src/net/client.ts'
import {createCoop} from '../src/net/coop.ts'
import type {CoopOptions} from '../src/net/coop.ts'
import {messages, version} from '../src/net/protocol.ts'
import {createServer} from '../src/net/server.ts'
import {coop as coopPlugin} from '../src/net/vite.ts'

// ------------------------------------------------------------------ harness

function fakeSimulation(endAt = Infinity) {
  const log: string[] = []
  const commands: Command[][] = []
  const create = (_run: Run): Simulation => {
    let tick = 0
    const view = (): View => ({
      tick,
      wave: 1,
      remaining: 0,
      phase: tick >= endAt ? 'lost' : 'fight',
      draftSeconds: 0,
      players: [],
      enemies: [],
      bullets: [],
      events: [],
    })
    return {
      view,
      step(input) {
        tick++
        commands.push(structuredClone([...input]))
        log.push(`step ${tick} ${input.map((command) => command.id).join(',')}`)
        return view()
      },
      remove: (id) => void log.push(`remove ${id}`),
    }
  }
  return {create, log, commands}
}

type Event =
  | {kind: 'lobby'; lobby: Lobby}
  | {kind: 'start'; run: Run; id: number}
  | {kind: 'frame'; commands: Command[]; removed: number[]}
  | {kind: 'error'; message: string}

/** A client connection that records every callback. */
class Player {
  events: Event[] = []
  connection
  #wake: () => void = () => {}
  constructor(url: string, code = '', name = 'Neo', map: Biome = 'rain') {
    const record = (event: Event) => {
      this.events.push(event)
      this.#wake()
    }
    this.connection = connect(
      {code, map, name, loadout: standard},
      {
        lobby: (lobby) => record({kind: 'lobby', lobby}),
        start: (run, id) => record({kind: 'start', run, id}),
        frame: (commands, removed) => record({kind: 'frame', commands, removed}),
        error: (message) => record({kind: 'error', message}),
      },
      {url},
    )
  }
  of<K extends Event['kind']>(kind: K): Extract<Event, {kind: K}>[] {
    return this.events.filter((event): event is Extract<Event, {kind: K}> => event.kind === kind)
  }
  lobby(): Lobby | undefined {
    return this.of('lobby').at(-1)?.lobby
  }
  /** Resolves with the first truthy result of `check`, re-evaluated after every event. */
  until<T>(check: (player: Player) => T | undefined | false, ms = 3000): Promise<T> {
    return waitFor(() => check(this), ms, (wake) => (this.#wake = wake))
  }
}

async function waitFor<T>(check: () => T | undefined | false, ms = 3000, hook?: (wake: () => void) => void): Promise<T> {
  const deadline = Date.now() + ms
  for (;;) {
    const result = check()
    if (result !== undefined && result !== false) return result
    if (Date.now() > deadline) throw new Error('timed out')
    await new Promise<void>((resolve) => {
      hook?.(resolve)
      setTimeout(resolve, 10)
    })
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const cleanups: (() => Promise<void> | void)[] = []
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup()
})

async function hub(options: Partial<CoopOptions> = {}, simulation = fakeSimulation()) {
  const coop = createCoop({createSimulation: simulation.create, report: () => {}, ...options})
  const server = createHttpServer((_request, response) => response.writeHead(404).end())
  server.on('upgrade', (request, socket, head) => {
    if (!coop.handleUpgrade(request, socket, head)) socket.destroy()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const {port} = server.address() as AddressInfo
  const close = async () => {
    await coop.close()
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  cleanups.push(close)
  return {coop, simulation, url: `ws://127.0.0.1:${port}/coop`, port, close}
}

/** A host plus guests, all seated in the same lobby. */
async function lobby(url: string, guests = 1) {
  const host = new Player(url, '', 'Host', 'lava')
  const code = (await host.until((player) => player.lobby())).code
  const players = [host]
  for (let i = 0; i < guests; i++) {
    const guest = new Player(url, code.toLowerCase(), `Guest${i}`, 'abyss')
    await guest.until((player) => player.lobby())
    players.push(guest)
  }
  await host.until((player) => player.lobby()?.pilots.length === guests + 1)
  return {code, players, host}
}

/** Talks the protocol by hand, to test what a hostile or broken client can do. */
async function raw(url: string) {
  const socket = new WebSocket(url)
  const received: string[] = []
  let closed = false
  socket.onmessage = (event) => received.push(String(event.data))
  socket.onclose = () => (closed = true)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })
  const join = (code = '') =>
    socket.send(JSON.stringify({_tag: 'join', version, code, map: 'rain', name: 'Raw', loadout: standard}))
  const error = () =>
    waitFor(() => closed && (received.map((text) => JSON.parse(text)).find((message) => message._tag === 'error')?.message as string))
  return {socket, received, join, error, isClosed: () => closed}
}

// ------------------------------------------------------------------ lobby

test('players create and join rooms; the host migrates when it leaves', async () => {
  const {url, coop} = await hub()
  const {code, players} = await lobby(url, 2)
  const [host, first, second] = players as [Player, Player, Player]
  assert.match(code, /^[A-HJKMNP-Z2-9]{6}$/)
  assert.deepEqual(host.lobby(), {
    code,
    id: 1,
    host: 1,
    map: 'lava',
    pilots: [
      {id: 1, name: 'Host', loadout: standard},
      {id: 2, name: 'Guest0', loadout: standard},
      {id: 3, name: 'Guest1', loadout: standard},
    ],
  })
  assert.equal(second.lobby()?.map, 'lava', "the creator's map wins")
  assert.equal(second.lobby()?.id, 3)

  host.connection.close()
  await first.until((player) => player.lobby()?.host === 2)
  await second.until((player) => player.lobby()?.pilots.length === 2 && player.lobby()?.host === 2)
  await delay(50)
  assert.equal(host.of('error').length, 0, 'closing by hand triggers no callback')
  assert.equal(host.of('lobby').length, 3)
  assert.deepEqual(coop.stats(), {rooms: 1, connections: 2})

  first.connection.close()
  second.connection.close()
  await waitFor(() => coop.stats().rooms === 0 && coop.stats().connections === 0)
})

test('joining fails with a clear message: unknown, malformed, full or started rooms', async () => {
  const {url} = await hub()
  const unknown = new Player(url, 'ZZZZZZ')
  assert.equal(await unknown.until((player) => player.of('error')[0]?.message), messages.notFound)
  const malformed = new Player(url, 'nope')
  assert.equal(await malformed.until((player) => player.of('error')[0]?.message), messages.code)
  const nameless = new Player(url, '', '  ')
  assert.equal(await nameless.until((player) => player.of('error')[0]?.message), messages.name)

  const {code, host} = await lobby(url, 3)
  const fifth = new Player(url, code)
  assert.equal(await fifth.until((player) => player.of('error')[0]?.message), messages.full)

  host.connection.start()
  await host.until((player) => player.of('start')[0])
  const late = new Player(url, code)
  assert.equal(await late.until((player) => player.of('error')[0]?.message), messages.started)
})

test('only the host can start, and only with two pilots', async () => {
  const {url} = await hub()
  const alone = new Player(url)
  await alone.until((player) => player.lobby())
  alone.connection.start()
  const {players, host} = await lobby(url)
  const guest = players[1] as Player
  guest.connection.start()
  await delay(100)
  assert.equal(alone.of('start').length + host.of('start').length + guest.of('start').length, 0)
  host.connection.start()
  const [hostStart, guestStart] = await Promise.all([
    host.until((player) => player.of('start')[0]),
    guest.until((player) => player.of('start')[0]),
  ])
  assert.deepEqual(hostStart.run, guestStart.run)
  assert.deepEqual([hostStart.id, guestStart.id], [1, 2])
  assert.equal(hostStart.run.map, 'lava')
  assert.ok(Number.isInteger(hostStart.run.seed))
})

// ------------------------------------------------------------------ game

test('every client receives the same frames the server simulated', async () => {
  const simulation = fakeSimulation()
  const {url} = await hub({}, simulation)
  const {host, players} = await lobby(url)
  const guest = players[1] as Player
  host.connection.start()
  await guest.until((player) => player.of('start')[0])

  // A dash pressed for a single animation frame must survive the next input.
  host.connection.send({...neutral, x: 1, dash: true})
  host.connection.send({...neutral, x: 1})
  guest.connection.send({...neutral, z: -0, yaw: 1.25, choice: 2})
  await guest.until((player) => player.of('frame').length >= 30)
  host.connection.close()
  guest.connection.close()

  const frames = (player: Player) => player.of('frame').slice(0, 30)
  assert.deepEqual(frames(host), frames(guest))
  assert.deepEqual(frames(host).map((frame) => frame.commands), simulation.commands.slice(0, 30))

  const dashes = simulation.commands.flat().filter((command) => command.id === 1 && command.dash)
  assert.equal(dashes.length, 1, 'the dash happened exactly once')
  const choices = simulation.commands.flat().filter((command) => command.id === 2 && command.choice === 2)
  assert.equal(choices.length, 1)
  const last = simulation.commands[29]
  assert.deepEqual(last, [
    {...neutral, x: 1, id: 1},
    {...neutral, yaw: 1.25, id: 2},
  ])
  assert.ok(Object.is(last?.[1]?.z, 0), 'no -0 reaches the simulation')
})

test('a disconnect removes the pilot on the same tick for everyone', async () => {
  const simulation = fakeSimulation()
  const {url} = await hub({}, simulation)
  const {host, players} = await lobby(url, 2)
  const [, first, second] = players as [Player, Player, Player]
  host.connection.start()
  await second.until((player) => player.of('frame').length >= 5)
  host.connection.close()

  const removal = (player: Player) =>
    player.until((self) => {
      const index = self.of('frame').findIndex((frame) => frame.removed.length > 0)
      return index >= 0 && {tick: index + 1, removed: self.of('frame')[index]?.removed}
    })
  const [seenByFirst, seenBySecond] = await Promise.all([removal(first), removal(second)])
  assert.deepEqual(seenByFirst, seenBySecond)
  assert.deepEqual(seenByFirst.removed, [1])
  const index = simulation.log.indexOf('remove 1')
  assert.equal(simulation.log[index + 1], `step ${seenByFirst.tick} 2,3`)
  assert.equal(first.of('frame')[seenByFirst.tick - 1]?.commands.some((command) => command.id === 1), false)
  assert.equal(first.of('error').length, 0)
})

test('a finished run closes every connection without errors', async () => {
  const {url, coop} = await hub({}, fakeSimulation(20))
  const {host, players} = await lobby(url)
  host.connection.start()
  await waitFor(() => coop.stats().connections === 0)
  await delay(50)
  for (const player of players) {
    assert.equal(player.of('frame').length, 20)
    assert.equal(player.of('error').length, 0)
  }
  assert.equal(coop.stats().rooms, 0)
})

test('the last pilot standing keeps playing, an empty game is dropped', async () => {
  const {url, coop} = await hub()
  const {host, players} = await lobby(url)
  host.connection.start()
  const guest = players[1] as Player
  await guest.until((player) => player.of('frame').length > 0)
  guest.connection.close()
  const count = host.of('frame').length
  await host.until((player) => player.of('frame').length > count + 10)
  host.connection.close()
  await waitFor(() => coop.stats().rooms === 0)
})

// ------------------------------------------------------------------ hostile clients and limits

test('malformed messages and protocol violations disconnect with an error', async () => {
  const {url} = await hub()
  const garbage = await raw(url)
  garbage.socket.send('{"_tag":"join"')
  assert.equal(await garbage.error(), messages.invalid)

  const early = await raw(url)
  early.socket.send(JSON.stringify({_tag: 'input', controls: neutral}))
  assert.equal(await early.error(), messages.invalid)

  const outdated = await raw(url)
  outdated.socket.send(JSON.stringify({_tag: 'join', version: version + 1, code: '', map: 'rain', name: 'Old', loadout: standard}))
  assert.equal(await outdated.error(), messages.version)

  const binary = await raw(url)
  binary.socket.send(new Uint8Array([1, 2, 3]))
  assert.equal(await binary.error(), messages.invalid)

  const twice = await raw(url)
  twice.join()
  twice.join()
  assert.equal(await twice.error(), messages.invalid)

  const cheater = await raw(url)
  cheater.join()
  await waitFor(() => cheater.received.length > 0)
  cheater.socket.send(JSON.stringify({_tag: 'input', controls: {...neutral, x: 5}}))
  assert.equal(await cheater.error(), messages.invalid)
})

test('oversized messages, floods and idle sockets are cut off', async () => {
  const {url} = await hub({maxMessageRate: 10, joinTimeoutMs: 100})
  const big = await raw(url)
  big.socket.send('x'.repeat(10_000))
  await waitFor(() => big.isClosed())

  const flood = await raw(url)
  flood.join()
  for (let i = 0; i < 30; i++) flood.socket.send(JSON.stringify({_tag: 'input', controls: neutral}))
  assert.equal(await flood.error(), messages.flood)

  const idle = await raw(url)
  assert.equal(await idle.error(), messages.timeout)
})

test('connection, room and guessing limits hold', async () => {
  const {url} = await hub({maxConnectionsPerAddress: 2, maxRooms: 1, maxFailedJoins: 2})
  const first = new Player(url)
  await first.until((player) => player.lobby())
  const second = new Player(url)
  assert.equal(await second.until((player) => player.of('error')[0]?.message), messages.busy)
  await delay(50)
  for (const code of ['AAAAAA', 'BBBBBB']) {
    const guess = new Player(url, code)
    assert.equal(await guess.until((player) => player.of('error')[0]?.message), messages.notFound)
    await delay(50)
  }
  const right = new Player(url, first.lobby()?.code)
  assert.equal(await right.until((player) => player.of('error')[0]?.message), messages.attempts, 'even with the right code')
  await delay(50)

  const a = await raw(url)
  const b = new Player(url)
  assert.equal(await b.until((player) => player.of('error')[0]?.message), messages.unreachable)
  a.socket.close()
})

test('a stale lobby expires', async () => {
  const {url, coop} = await hub({lobbyTimeoutMs: 50, heartbeatMs: 40})
  const player = new Player(url)
  assert.equal(await player.until((self) => self.of('error')[0]?.message), messages.expired)
  assert.equal(coop.stats().rooms, 0)
})

test('shutting down tells players why', async () => {
  const {url, close} = await hub()
  const {players} = await lobby(url)
  await close()
  for (const player of players) assert.equal(player.of('error')[0]?.message, messages.shutdown)
})

test('an unreachable server is reported once', async () => {
  const {port, close} = await hub()
  await close()
  const player = new Player(`ws://127.0.0.1:${port}/coop`)
  assert.equal(await player.until((self) => self.of('error')[0]?.message), messages.unreachable)
  await delay(50)
  assert.equal(player.events.length, 1)
})

// ------------------------------------------------------------------ servers

async function distFolder() {
  const root = await mkdtemp(join(tmpdir(), 'cyberquest-net-'))
  cleanups.push(() => rm(root, {recursive: true, force: true}))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'index.html'), '<!doctype html><title>CyberQuest</title>')
  await writeFile(join(root, 'assets', 'game.js'), 'console.log(1)')
  return root
}

function get(port: number, path: string) {
  return new Promise<{status: number; headers: Record<string, string | string[] | undefined>; body: string}>(
    (resolve, reject) => {
      const request = httpRequest({host: '127.0.0.1', port, path}, (response) => {
        let body = ''
        response.setEncoding('utf8')
        response.on('data', (chunk) => (body += chunk))
        response.on('end', () => resolve({status: response.statusCode ?? 0, headers: response.headers, body}))
      })
      request.on('error', reject)
      request.end()
    },
  )
}

test('the production server serves the build and co-op on one port', async () => {
  const root = await distFolder()
  const game = createServer({root, createSimulation: fakeSimulation().create})
  cleanups.push(() => game.close())
  await new Promise<void>((resolve) => game.server.listen(0, '127.0.0.1', resolve))
  const {port} = game.server.address() as AddressInfo

  const index = await get(port, '/')
  assert.equal(index.status, 200)
  assert.match(String(index.headers['content-type']), /text\/html/)
  assert.match(index.body, /CyberQuest/)
  const asset = await get(port, '/assets/game.js')
  assert.match(String(asset.headers['content-type']), /javascript/)
  assert.match(String(asset.headers['cache-control']), /immutable/)
  assert.equal((await get(port, '/play/again')).body, index.body, 'routes fall back to index.html')
  assert.equal((await get(port, '/missing.png')).status, 404)
  assert.equal((await get(port, '/..%2f..%2fetc%2fpasswd')).status, 404)
  const dotted = await get(port, '/%2e%2e/%2e%2e/etc/passwd')
  assert.equal(dotted.body, index.body, 'dot segments resolve inside the root')

  const {host, players} = await lobby(`ws://127.0.0.1:${port}/coop`)
  host.connection.start()
  await (players[1] as Player).until((player) => player.of('frame').length > 3)
  await game.close()
  assert.equal(host.of('error')[0]?.message, messages.shutdown)
})

test('the Vite plugin hosts co-op next to HMR in dev and preview', async () => {
  const {createServer: createViteServer, preview} = await import('vite')
  const root = await distFolder()
  const plugin = coopPlugin({createSimulation: fakeSimulation().create, report: () => {}})
  const shared = {root, configFile: false as const, logLevel: 'silent' as const, plugins: [plugin]}

  const dev = await createViteServer({...shared, server: {port: 0, host: '127.0.0.1'}})
  await dev.listen()
  cleanups.push(() => dev.close())
  assert.ok(dev.httpServer)
  const devPort = (dev.httpServer.address() as AddressInfo).port
  assert.equal((await get(devPort, '/')).status, 200)
  const {host} = await lobby(`ws://127.0.0.1:${devPort}/coop`)
  const hmr = new WebSocket(`ws://127.0.0.1:${devPort}/`, 'vite-hmr')
  await new Promise((resolve, reject) => {
    hmr.onmessage = resolve
    hmr.onerror = reject
  })
  hmr.close()
  await dev.close()
  assert.equal(host.of('error')[0]?.message, messages.shutdown, 'stopping Vite stops co-op')

  const served = await preview({...shared, build: {outDir: root}, preview: {port: 0, host: '127.0.0.1'}})
  cleanups.push(() => served.close())
  const previewPort = (served.httpServer.address() as AddressInfo).port
  assert.equal((await get(previewPort, '/')).status, 200)
  const game = await lobby(`ws://127.0.0.1:${previewPort}/coop`)
  game.host.connection.start()
  await (game.players[1] as Player).until((player) => player.of('frame').length > 3)
  await served.close()
})
