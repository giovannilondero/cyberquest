// A co-op room: lobby membership, host migration and the authoritative
// lockstep loop. It knows nothing about sockets or timers: the hub feeds it
// peers, inputs and the current time, which keeps it easy to test.
//
// A finished game returns the room to its lobby. Every seat is then "not
// ready" and gets no lobby updates (it is looking at the results) until it asks
// for a rematch; the host can start again once every remaining seat is ready.
import { getMission } from '../campaign.ts'
import { neutral } from '../game.ts'
import type { Biome, Command, Controls, Loadout, Pilot, Run, Simulation } from '../game.ts'
import { checksum } from './checksum.ts'
import {
  checksumInterval,
  encode,
  maxPilots,
  mergeControls,
  missionCount,
  messages,
  minPilots,
  settle,
  tickMs,
} from './protocol.ts'
import type { ServerMessage, LobbyPilot } from './protocol.ts'

/** The connection behind a seat, as seen by the room. */
export interface Peer {
  /** Delivers an encoded server message. */
  send(text: string): void
  /** Shows `message` to the player and disconnects them. */
  fail(message: string): void
}

export interface Seat {
  readonly pilot: Pilot
  readonly peer: Peer
  /** Latest continuous input plus the one-tick actions not yet consumed. */
  controls: Controls
  /** Only pilots still looking at results are excluded from lobby updates. */
  state: LobbyPilot['state']
}

export interface RoomOptions {
  code: string
  /** The map of a classic room: a campaign room always plays its mission's own map. */
  map: Biome
  /** Campaign mission (an integer in 1..`missionCount`), chosen by whoever opens the room; absent in classic mode. */
  mission?: number | undefined
  createSimulation: (run: Run) => Simulation
  seed: () => number
  /** Called exactly once, when the room shuts down for any reason. */
  onClose: (room: Room) => void
  /** Called when a run is won or lost and the room goes back to its lobby. */
  onEnd?: (room: Room) => void
  report?: (error: unknown) => void
  /** Most ticks simulated in one `advance` call: beyond that the room falls behind real time instead of freezing. */
  maxCatchUp?: number
}

export type Phase = 'lobby' | 'playing' | 'closed'

const over = (phase: string) => phase === 'won' || phase === 'lost'

export class Room {
  readonly code: string
  #mission: number | undefined
  get mission() {
    return this.#mission
  }
  get map(): Biome {
    return this.#mission === undefined ? this.#options.map : getMission(this.#mission).map
  }
  #phase: Phase = 'lobby'
  #seats: Seat[] = []
  #host = 0
  #options: RoomOptions
  #simulation: Simulation | undefined
  #tick = 0
  #epoch = 0
  #loading: Set<Seat> | undefined
  #removed: number[] = []

  constructor(options: RoomOptions) {
    this.code = options.code
    const { mission } = options
    if (mission !== undefined && !(Number.isInteger(mission) && mission >= 1 && mission <= missionCount))
      throw new RangeError(`Invalid mission ${mission}`)
    this.#mission = mission
    this.#options = options
  }

  get phase(): Phase {
    return this.#phase
  }
  get host(): number {
    return this.#host
  }
  get tick(): number {
    return this.#tick
  }
  get pilots(): Pilot[] {
    return this.#seats.map((seat) => seat.pilot)
  }
  /** How many seated pilots are ready for the next run. */
  get ready(): number {
    return this.#seats.filter((seat) => seat.state === 'ready').length
  }

  /** Seats a new pilot, or returns the reason why it cannot join. */
  join(name: string, loadout: Loadout, peer: Peer): Seat | string {
    if (this.#phase !== 'lobby') return messages.started
    if (this.#seats.length >= maxPilots) return messages.full
    const taken = new Set(this.#seats.map((seat) => seat.pilot.id))
    let id = 1
    while (taken.has(id)) id++
    const seat: Seat = {
      pilot: { id, name, loadout: structuredClone(loadout) },
      peer,
      controls: neutral,
      state: 'ready',
    }
    if (this.#seats.length === 0) this.#host = id
    this.#seats.push(seat)
    this.#broadcastLobby()
    return seat
  }

  /** Removes a pilot; in game the removal reaches every simulation on the next tick. */
  leave(seat: Seat): void {
    const index = this.#seats.indexOf(seat)
    if (this.#phase === 'closed' || index < 0) return
    this.#seats.splice(index, 1)
    this.#loading?.delete(seat)
    const [next] = this.#seats
    if (next === undefined) return this.#close()
    // After a game, prefer a pilot who asked for the rematch over one still looking at the results.
    if (this.#host === seat.pilot.id)
      this.#host = (this.#seats.find((each) => each.state !== 'results') ?? next).pilot.id
    if (this.#phase === 'playing') this.#removed.push(seat.pilot.id)
    else this.#broadcastLobby()
  }

  /** After a finished game: puts `seat` back in the lobby; returns whether it changed anything. */
  rematch(seat: Seat): boolean {
    if (this.#phase !== 'lobby' || seat.state !== 'results' || !this.#seats.includes(seat)) return false
    seat.state = 'ready'
    this.#broadcastLobby()
    return true
  }

  edit(seat: Seat): boolean {
    if (this.#phase !== 'lobby' || seat.state !== 'ready' || !this.#seats.includes(seat)) return false
    seat.state = 'editing'
    this.#broadcastLobby()
    return true
  }

  equip(seat: Seat, loadout?: Loadout): boolean {
    if (this.#phase !== 'lobby' || seat.state !== 'editing' || !this.#seats.includes(seat)) return false
    if (loadout) seat.pilot.loadout = structuredClone(loadout)
    seat.state = 'ready'
    this.#broadcastLobby()
    return true
  }

  /** Starts the run if `seat` is the host and enough pilots are in, all ready; returns whether it did. */
  start(seat: Seat, now: number, loadTimeoutMs = 0): boolean {
    if (
      this.#phase !== 'lobby' ||
      seat.pilot.id !== this.#host ||
      !this.#seats.includes(seat) ||
      this.#seats.length < minPilots
    )
      return false
    if (this.#seats.some((each) => each.state !== 'ready')) return false
    const run: Run = { seed: this.#options.seed(), map: this.map, pilots: this.pilots }
    if (this.mission !== undefined) run.mission = this.mission
    try {
      this.#simulation = this.#options.createSimulation(structuredClone(run))
    } catch (error) {
      this.#options.report?.(error)
      this.expire(messages.simulation)
      return false
    }
    this.#phase = 'playing'
    this.#loading = loadTimeoutMs > 0 ? new Set(this.#seats) : undefined
    this.#epoch = now + loadTimeoutMs
    this.#tick = 0
    this.#removed = []
    for (const each of this.#seats) {
      each.controls = neutral
      each.peer.send(encode({ _tag: 'start', run, id: each.pilot.id }))
    }
    return true
  }

  /** A duplicate acknowledgement or one from a departed pilot has no effect. */
  loaded(seat: Seat) {
    this.#loading?.delete(seat)
  }

  /** Records an input; one-tick actions accumulate until the next tick consumes them. */
  input(seat: Seat, controls: Controls): void {
    if (this.#phase === 'playing' && this.#seats.includes(seat))
      seat.controls = mergeControls(seat.controls, controls)
  }

  /** Simulates every tick due by `now` (milliseconds, same clock as `start`). */
  advance(now: number): void {
    if (this.#phase !== 'playing') return
    if (this.#loading) {
      if (this.#loading.size && now < this.#epoch) return
      // Count combat time from here. Never replay a backlog of loading ticks.
      this.#loading = undefined
      this.#epoch = now
    }
    const maxCatchUp = this.#options.maxCatchUp ?? 8
    let due = Math.floor((now - this.#epoch) / tickMs) - this.#tick
    if (due > maxCatchUp) {
      // Too far behind (e.g. a stalled event loop): give up the lost time.
      this.#epoch += (due - maxCatchUp) * tickMs
      due = maxCatchUp
    }
    for (; due > 0 && this.#phase === 'playing'; due--) this.#step()
  }

  /** Disconnects everyone with `message` and shuts the room down. */
  expire(message: string): void {
    const seats = this.#seats
    this.#close()
    for (const seat of seats) seat.peer.fail(message)
  }

  #step(): void {
    const simulation = this.#simulation
    if (simulation === undefined) return
    const removed = this.#removed
    this.#removed = []
    // `gear` is optional in `Controls`: always relay it as a boolean so every frame has one canonical shape.
    const commands: Command[] = this.#seats.map((seat) => ({
      ...seat.controls,
      gear: seat.controls.gear === true,
      id: seat.pilot.id,
    }))
    for (const seat of this.#seats) seat.controls = settle(seat.controls)
    const tick = this.#tick + 1
    let phase: string
    let hash: number | undefined
    try {
      for (const id of removed) simulation.remove(id)
      const view = simulation.step(commands)
      phase = view.phase
      if (tick % checksumInterval === 0) hash = checksum(view)
    } catch (error) {
      this.#options.report?.(error)
      return this.expire(messages.simulation)
    }
    this.#tick = tick
    this.#broadcast({ _tag: 'frame', tick, commands, removed, ...(hash === undefined ? {} : { hash }) })
    if (over(phase)) {
      // The final frame still describes the old mission. Only the next lobby
      // and its start message use the successor and its canonical biome.
      if (phase === 'won' && this.#mission !== undefined && this.#mission < missionCount) this.#mission++
      this.#end()
    }
  }

  /** Back to the lobby after a won or lost run: nobody is ready until they ask for a rematch. */
  #end(): void {
    this.#phase = 'lobby'
    this.#simulation = undefined
    this.#tick = 0
    this.#removed = []
    for (const seat of this.#seats) {
      seat.controls = neutral
      seat.state = 'results'
    }
    this.#options.onEnd?.(this)
    this.#broadcast({ _tag: 'end' })
  }

  /** Lobby state is UI-only and never becomes part of a run or its checksum. */
  #broadcastLobby(): void {
    const pilots = this.#seats.map(({ pilot, state }) => ({ ...pilot, state }))
    const ready = this.ready
    for (const seat of this.#seats.slice()) {
      if (seat.state === 'results') continue
      const lobby = { code: this.code, id: seat.pilot.id, host: this.#host, map: this.map, pilots, ready }
      const mission = this.mission === undefined ? {} : { mission: this.mission }
      seat.peer.send(encode({ _tag: 'lobby', ...lobby, ...mission }))
    }
  }

  #broadcast(message: ServerMessage): void {
    const text = encode(message)
    // A copy: a peer that cannot keep up may leave while we iterate.
    for (const seat of this.#seats.slice()) seat.peer.send(text)
  }

  #close(): void {
    if (this.#phase === 'closed') return
    this.#phase = 'closed'
    this.#loading = undefined
    this.#seats = []
    this.#removed = []
    this.#simulation = undefined
    this.#options.onClose(this)
  }
}
