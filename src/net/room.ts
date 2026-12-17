// A co-op room: lobby membership, host migration and the authoritative
// lockstep loop. It knows nothing about sockets or timers: the hub feeds it
// peers, inputs and the current time, which keeps it easy to test.
import {neutral} from '../game.ts'
import type {Biome, Command, Controls, Loadout, Pilot, Run, Simulation} from '../game.ts'
import {encode, maxPilots, mergeControls, messages, minPilots, settle, tickMs} from './protocol.ts'
import type {ServerMessage} from './protocol.ts'

/** The connection behind a seat, as seen by the room. */
export interface Peer {
  /** Delivers an encoded server message. */
  send(text: string): void
  /** Shows `message` to the player and disconnects them. */
  fail(message: string): void
  /** Disconnects the player after a finished game. */
  finish(): void
}

export interface Seat {
  readonly pilot: Pilot
  readonly peer: Peer
  /** Latest continuous input plus the one-tick actions not yet consumed. */
  controls: Controls
}

export interface RoomOptions {
  code: string
  map: Biome
  createSimulation: (run: Run) => Simulation
  seed: () => number
  /** Called exactly once, when the room shuts down for any reason. */
  onClose: (room: Room) => void
  report?: (error: unknown) => void
  /** Most ticks simulated in one `advance` call: beyond that the room falls behind real time instead of freezing. */
  maxCatchUp?: number
}

export type Phase = 'lobby' | 'playing' | 'closed'

const over = (phase: string) => phase === 'won' || phase === 'lost'

export class Room {
  readonly code: string
  readonly map: Biome
  #phase: Phase = 'lobby'
  #seats: Seat[] = []
  #host = 0
  #options: RoomOptions
  #simulation: Simulation | undefined
  #tick = 0
  #epoch = 0
  #removed: number[] = []

  constructor(options: RoomOptions) {
    this.code = options.code
    this.map = options.map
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

  /** Seats a new pilot, or returns the reason why it cannot join. */
  join(name: string, loadout: Loadout, peer: Peer): Seat | string {
    if (this.#phase !== 'lobby') return messages.started
    if (this.#seats.length >= maxPilots) return messages.full
    const taken = new Set(this.#seats.map((seat) => seat.pilot.id))
    let id = 1
    while (taken.has(id)) id++
    const seat: Seat = {pilot: {id, name, loadout: {...loadout}}, peer, controls: neutral}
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
    const [next] = this.#seats
    if (next === undefined) return this.#close()
    if (this.#host === seat.pilot.id) this.#host = next.pilot.id
    if (this.#phase === 'playing') this.#removed.push(seat.pilot.id)
    else this.#broadcastLobby()
  }

  /** Starts the run if `seat` is the host and enough pilots are in; returns whether it did. */
  start(seat: Seat, now: number): boolean {
    if (this.#phase !== 'lobby' || seat.pilot.id !== this.#host || this.#seats.length < minPilots) return false
    const run: Run = {seed: this.#options.seed(), map: this.map, pilots: this.pilots}
    try {
      this.#simulation = this.#options.createSimulation(structuredClone(run))
    } catch (error) {
      this.#options.report?.(error)
      this.expire(messages.simulation)
      return false
    }
    this.#phase = 'playing'
    this.#epoch = now
    for (const each of this.#seats) {
      each.controls = neutral
      each.peer.send(encode({_tag: 'start', run, id: each.pilot.id}))
    }
    return true
  }

  /** Records an input; one-tick actions accumulate until the next tick consumes them. */
  input(seat: Seat, controls: Controls): void {
    if (this.#phase === 'playing' && this.#seats.includes(seat)) seat.controls = mergeControls(seat.controls, controls)
  }

  /** Simulates every tick due by `now` (milliseconds, same clock as `start`). */
  advance(now: number): void {
    if (this.#phase !== 'playing') return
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
    const commands: Command[] = this.#seats.map((seat) => ({...seat.controls, id: seat.pilot.id}))
    for (const seat of this.#seats) seat.controls = settle(seat.controls)
    let phase: string
    try {
      for (const id of removed) simulation.remove(id)
      phase = simulation.step(commands).phase
    } catch (error) {
      this.#options.report?.(error)
      return this.expire(messages.simulation)
    }
    this.#tick++
    this.#broadcast({_tag: 'frame', tick: this.#tick, commands, removed})
    if (!over(phase)) return
    const seats = this.#seats
    this.#close()
    for (const seat of seats) seat.peer.finish()
  }

  #broadcastLobby(): void {
    const pilots = this.pilots
    for (const seat of this.#seats.slice()) {
      const lobby = {code: this.code, id: seat.pilot.id, host: this.#host, map: this.map, pilots}
      seat.peer.send(encode({_tag: 'lobby', ...lobby}))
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
    this.#seats = []
    this.#removed = []
    this.#simulation = undefined
    this.#options.onClose(this)
  }
}
