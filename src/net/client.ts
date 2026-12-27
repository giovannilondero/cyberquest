// Browser side of online co-op. The server relays ordered inputs; for every
// `frame` callback the game must apply `removed` (simulation.remove) and then
// step its own simulation with `commands`, exactly like the server does.
// Returning the resulting view lets the client compare it with the server's
// checksum and report a desynchronized game.
import { isChip } from '../chips.ts'
import type { Biome, Command, Controls, Loadout, Run, View } from '../game.ts'
import { checksum } from './checksum.ts'
import {
  encode,
  gunCount,
  gunSlots,
  hasActions,
  mergeControls,
  messages,
  minPilots,
  missionCount,
  normalizeControls,
  parseServerMessage,
  path,
  tickMs,
  version,
} from './protocol.ts'
import type { ClientMessage, LobbyPilot, ServerMessage } from './protocol.ts'

export interface Lobby {
  code: string
  /** Your own pilot id. */
  id: number
  host: number
  pilots: LobbyPilot[]
  map: Biome
  /** The room's campaign mission (decided by its host, like the map); absent in classic mode. */
  mission?: number
  /** How many of `pilots` are ready: the host can start only when all are (after a game, once everyone asked for a rematch). */
  ready: number
}

export interface Request {
  /** Empty to create a new room, otherwise the code of the room to join. */
  code: string
  /** The room's map: only used when creating it, and replaced by the mission's own map in a campaign. */
  map: Biome
  /** Campaign mission 1..30 for a new room (omit for classic mode); ignored when joining by code. */
  mission?: number
  name: string
  loadout: Loadout
}

/**
 * Called synchronously as messages arrive, never after `close()`. After a
 * finished game nothing more is called unless you ask for a `rematch()`.
 */
export interface Callbacks {
  lobby: (lobby: Lobby) => void
  /**
   * Build the simulation of `run`. If that takes time, return a promise: the messages that
   * follow are held until it resolves, then handled in order exactly like live ones.
   */
  start: (run: Run, id: number) => void | Promise<void>
  /**
   * Apply `simulation.remove(id)` for every removed id, then `simulation.step(commands)`.
   * Return the view `step` produced to have it checked against the server (`messages.desync` on mismatch).
   */
  frame: (commands: Command[], removed: number[]) => View | void
  /** The connection is over: `message` is in Italian, ready to show. */
  error: (message: string) => void
}

export interface Connection {
  /** Asks the server to start the run: only the host can, with at least two pilots in the lobby. */
  start(): void
  /** Wait for the editing state in the lobby before opening the editor. */
  edit(): void
  /** Pass the confirmed kit, or omit it to discard changes. */
  equip(loadout?: Loadout): void
  /** The first WebGL frame of this mission has been rendered. */
  loaded(): void
  /**
   * Sends the local input; call it freely (e.g. every animation frame): it is coalesced and one-tick actions are kept.
   *
   * With `lost`, the player can no longer steer (the page is hidden or unfocused): `controls` are
   * neutral and go out before this returns, without waiting for the send gap or a timer, even if
   * they repeat the last input. Queued movement, fire, dash, tool and Breccia are dropped; a queued
   * draft choice or weapon swap was confirmed in a menu, so it leaves with them.
   */
  send(controls: Controls, lost?: boolean): void
  /**
   * After a finished game: asks to play again in the same room. The lobby
   * callbacks resume; the host can start once every remaining pilot asked too.
   * If the room is gone meanwhile, `error` reports why. Ignored at any other time.
   */
  rematch(): void
  /** Leaves without any further callback. */
  close(): void
}

export interface Options {
  /** WebSocket endpoint, by default `/coop` on the page's own host. */
  url?: string
}

/** `ended`: a game finished and the results are on screen; `rematch`: waiting for the lobby again. */
type State = 'connecting' | 'lobby' | 'playing' | 'ended' | 'rematch' | 'done'

/** Minimum gap between two input messages: a little faster than the tick rate, so no tick waits for input. */
const sendGapMs = tickMs * 0.75

export function connect(request: Request, callbacks: Callbacks, options: Options = {}): Connection {
  let state: State = 'connecting'
  let opened = false
  /** Our own copy of what `start()` checks: the game may mutate the objects it receives. */
  let seat = { id: 0, host: -1, pilots: 0, ready: 0 }
  /** Why the room went away while the results were on screen: reported if the player asks for a rematch. */
  let gone: string | undefined
  let tick = 0
  let pending: Controls | undefined
  let sent: Controls | undefined
  /** Our pilot id in the current run. */
  let pilot = 0
  let sentAt = -Infinity
  let timer: ReturnType<typeof setTimeout> | undefined
  let socket: WebSocket | undefined
  /** What arrived while the game is loading its run (see `Callbacks.start`), in order. */
  let held: (() => void)[] | undefined
  /** The held messages include the end of the game: whatever follows must not overtake it. */
  let heldEnd = false

  function finish(): void {
    state = 'done'
    clearTimeout(timer)
    pending = undefined
    held = undefined
    if (socket && socket.readyState <= WebSocket.OPEN) socket.close(1000)
  }

  function fail(message: string): void {
    if (state === 'done') return
    const ended = state === 'ended'
    finish()
    // Nobody is waiting for this room any more: keep the reason for a later `rematch()`.
    if (ended) gone = message
    else callbacks.error(message)
  }

  function post(message: ClientMessage): void {
    if (socket?.readyState === WebSocket.OPEN) socket.send(encode(message))
  }

  /** The room is gone: known at once, unless the game being loaded was already over by then. */
  function lose(message: string): void {
    if (held && heldEnd) held.push(() => fail(message))
    else fail(message)
  }

  function receive(data: unknown): void {
    if (state === 'done') return
    const message = typeof data === 'string' ? parseServerMessage(data) : undefined
    if (message === undefined) return lose(messages.response)
    if (message._tag === 'error') return lose(message.message)
    if (!held) return handle(message)
    held.push(() => handle(message))
    if (message._tag === 'end') heldEnd = true
  }

  function hold(loading: Promise<void>): void {
    const queue: (() => void)[] = []
    held = queue
    heldEnd = false
    void loading.then(() => {
      try {
        // Closing the connection, also from one of these calls, drops the rest. What arrives meanwhile queues up.
        for (let next; held === queue && (next = queue.shift());) next()
      } finally {
        if (held === queue) held = undefined
      }
    })
  }

  function handle(message: Exclude<ServerMessage, { _tag: 'error' }>): void {
    switch (message._tag) {
      case 'lobby': {
        if (state !== 'connecting' && state !== 'lobby' && state !== 'rematch') return fail(messages.response)
        state = 'lobby'
        const { code, id, host, pilots, map, ready, mission } = message
        seat = { id, host, pilots: pilots.length, ready }
        return callbacks.lobby({
          code,
          id,
          host,
          pilots,
          map,
          ready,
          ...(mission === undefined ? {} : { mission }),
        })
      }
      case 'start': {
        if (state !== 'lobby') return fail(messages.response)
        state = 'playing'
        tick = 0
        sent = undefined
        pilot = message.id
        const loading = callbacks.start(message.run, message.id)
        // The callback may have closed the connection.
        if (loading instanceof Promise && state === 'playing') hold(loading)
        return
      }
      case 'frame': {
        if (state !== 'playing') return fail(messages.response)
        if (message.tick !== tick + 1) return fail(messages.desync)
        tick = message.tick
        // The server keeps a swap's slot over inputs merged into the same tick, so what it holds
        // may differ from `sent`: never skip the next input, which restores the selected slot.
        if (message.commands.some((command) => command.id === pilot && command.swap !== undefined))
          sent = undefined
        const view = callbacks.frame(message.commands, message.removed)
        // The callback may have closed the connection.
        if (state !== 'playing' || message.hash === undefined || view === undefined) return
        if (checksum(view) !== message.hash) fail(messages.desync)
        return
      }
      case 'end':
        if (state !== 'playing') return finish()
        state = 'ended'
        clearTimeout(timer)
        timer = undefined
        pending = undefined
        return
    }
  }

  function flush(): void {
    timer = undefined
    if (pending === undefined || state !== 'playing') return
    const wait = sentAt + sendGapMs - performance.now()
    if (wait > 0) {
      timer = setTimeout(flush, wait)
      return
    }
    // The server keeps the last input, so repeating an identical one is pointless.
    if (!hasActions(pending) && sent !== undefined && same(pending, sent)) {
      pending = undefined
      return
    }
    write(pending)
  }

  function write(controls: Controls): void {
    post({ _tag: 'input', controls })
    sent = controls
    sentAt = performance.now()
    pending = undefined
  }

  try {
    socket = new WebSocket(options.url ?? defaultUrl())
  } catch {
    queueMicrotask(() => fail(messages.unreachable))
  }
  if (socket) {
    const { code, map, name, loadout } = request
    // Invalid input is dropped here rather than having the server refuse the whole request.
    const mission = validMission(request.mission) ? { mission: request.mission } : {}
    const join: ClientMessage = {
      _tag: 'join',
      version,
      code,
      map,
      name,
      loadout: sanitizeLoadout(loadout),
      ...mission,
    }
    socket.onopen = () => {
      opened = true
      post(join)
    }
    socket.onmessage = (event) => receive(event.data)
    socket.onclose = () => lose(opened ? messages.lost : messages.unreachable)
  }

  return {
    start() {
      if (state === 'lobby' && seat.host === seat.id && seat.pilots >= minPilots && seat.ready >= seat.pilots)
        post({ _tag: 'start' })
    },
    edit() {
      if (state === 'lobby') post({ _tag: 'edit' })
    },
    equip(loadout) {
      if (state === 'lobby')
        post(loadout ? { _tag: 'equip', loadout: sanitizeLoadout(loadout) } : { _tag: 'equip' })
    },
    loaded() {
      if (state === 'playing' && tick === 0) post({ _tag: 'loaded' })
    },
    rematch() {
      if (state === 'ended') {
        state = 'rematch'
        post({ _tag: 'rematch' })
      } else if (state === 'done' && gone !== undefined) {
        const message = gone
        gone = undefined
        callbacks.error(message)
      }
    },
    send(controls, lost) {
      if (state !== 'playing') return
      const clean = sanitize(controls)
      if (lost) {
        clearTimeout(timer)
        timer = undefined
        return write(
          pending ? mergeControls({ ...pending, dash: false, gear: false, hack: false }, clean) : clean,
        )
      }
      pending = pending === undefined ? clean : mergeControls(pending, clean)
      if (timer === undefined) flush()
    },
    close() {
      gone = undefined
      if (state !== 'done') finish()
    },
  }
}

function defaultUrl(): string {
  const url = new URL(path, location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const finite = (value: number) => (Number.isFinite(value) ? value : 0)

/** Brings any input within what the server accepts, which would otherwise drop the connection. */
function sanitize(controls: Controls): Controls {
  const yaw = finite(controls.yaw)
  const choice = Math.trunc(finite(controls.choice))
  const swap = controls.swap
  const clean: Controls = {
    x: clamp(finite(controls.x), -1, 1),
    z: clamp(finite(controls.z), -1, 1),
    yaw: Math.abs(yaw) > 1e6 ? yaw % (2 * Math.PI) : yaw,
    fire: Boolean(controls.fire),
    weapon: clamp(Math.trunc(finite(controls.weapon)), 0, gunSlots - 1),
    dash: Boolean(controls.dash),
    gear: Boolean(controls.gear),
    hack: Boolean(controls.hack),
    choice: choice >= 0 && choice <= 2 ? choice : -1,
  }
  if (typeof swap === 'number' && Number.isInteger(swap) && swap >= 0 && swap < gunCount) clean.swap = swap
  return normalizeControls(clean)
}

function same(a: Controls, b: Controls): boolean {
  return (
    a.x === b.x &&
    a.z === b.z &&
    a.yaw === b.yaw &&
    a.fire === b.fire &&
    a.weapon === b.weapon &&
    a.dash === b.dash &&
    Boolean(a.gear) === Boolean(b.gear) &&
    a.hack === b.hack &&
    a.choice === b.choice &&
    a.swap === b.swap
  )
}

const validMission = (mission: number | undefined): mission is number =>
  Number.isInteger(mission) && mission! >= 1 && mission! <= missionCount

/** Keeps the starter only when it is a single valid gun: otherwise the server would refuse the join. */
function sanitizeLoadout(loadout: Loadout): Loadout {
  const { role, armor, legs, guns, chip } = loadout
  const valid =
    Array.isArray(guns) &&
    guns.length === 1 &&
    guns.every((gun) => Number.isInteger(gun) && gun >= 0 && gun < gunCount)
  const base: Loadout = valid ? { role, armor, legs, guns: [...guns] } : { role, armor, legs }
  if (isChip(chip) && chip !== 'none') base.chip = chip
  return base
}
