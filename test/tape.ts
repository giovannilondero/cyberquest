// Reader and replayer of the recorded simulation runs in test/tapes. A tape
// holds a Run, every command and departure, and the checksum of the view after
// each tick. index.txt, next to the tapes, says exactly what each one contains.
//
// CQTAPE01 is little-endian without padding. It was written by the oracle tools
// of the rebuild from this game, so nothing here can record a tape.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inspect } from 'node:util'
import {
  armors,
  chips,
  classes,
  legs,
  maps,
  type Command,
  type Loadout,
  type Pilot,
  type Run,
  type Simulation,
  type View,
} from '../src/game.ts'
import { checksum } from '../src/net/checksum.ts'

/** How many tapes the repository keeps. Change it only together with the set. */
export const TAPE_COUNT = 11
const MAGIC = 'CQTAPE01'
const TRAILER = 0x4550_4154 // "TAPE"
const MAX_PILOTS = 4
const SANITY_EVERY = 600
const ABSENT = 0xff
const phases = ['fight', 'draft', 'won', 'lost'] as const satisfies readonly View['phase'][]

type Sanity = Pick<View, 'tick' | 'phase' | 'wave' | 'remaining'> & {
  players: { id: number; hp: number; kills: number }[]
}
export interface TapeTick {
  leaves: number[]
  commands: Command[]
  checksum: number
  /** Generator state. Only the digest uses it: the public simulation does not show it. */
  rng: number
  /** Present every 600 ticks and at the last one. */
  sanity?: Sanity
}
export interface Tape {
  run: Run
  /** Checksum and generator state before the first step. */
  checksum: number
  rng: number
  ticks: TapeTick[]
}

/** Checks the structure only. `readTape` also proves that it is the tape the manifest means. */
export function decode(data: Buffer): Tape {
  let at = 0
  const take = (size: number) => {
    if (at + size > data.length) throw new Error(`truncated: the data ends at byte ${data.length}`)
    at += size
    return at - size
  }
  const u8 = () => data.readUInt8(take(1))
  const i8 = () => data.readInt8(take(1))
  const u32 = () => data.readUInt32LE(take(4))
  const f64 = () => data.readDoubleLE(take(8))
  const text = (size: number, encoding: 'latin1' | 'utf8') => {
    const start = take(size)
    return data.toString(encoding, start, at)
  }
  const valid = (ok: boolean) => {
    if (!ok) throw new Error(`a value out of range before byte ${at}`)
  }
  const pick = <T>(list: readonly T[]): T => {
    const index = u8()
    valid(index < list.length)
    return list[index]!
  }

  if (!data.length) throw new Error('empty file')
  if (text(8, 'latin1') !== MAGIC) throw new Error(`not a ${MAGIC} tape`)
  const count = u32()
  if (!count) throw new Error('no ticks')
  const seed = u32()
  const mission = u8()
  const map = pick(maps)
  const pilotCount = u8()
  valid(pilotCount > 0 && pilotCount <= MAX_PILOTS && u8() === 0)
  const start = { checksum: u32(), rng: u32() }
  const pilots: Pilot[] = []
  for (let i = 0; i < pilotCount; i++) {
    const id = u32()
    const loadout: Loadout = { role: pick(classes), armor: pick(armors), legs: pick(legs) }
    const chip = u8()
    if (chip !== ABSENT) {
      valid(chip < chips.length)
      loadout.chip = chips[chip]!
    }
    const gun = u8()
    if (gun !== ABSENT) loadout.guns = [gun]
    pilots.push({ id, name: text(u8(), 'utf8'), loadout })
  }

  // Movement and aim are written only when they change.
  const held = pilots.map(({ id }) => ({ id, x: 0, z: 0, yaw: 0 }))
  const ticks: TapeTick[] = []
  for (let n = 1; n <= count; n++) {
    const head = u8()
    const commandCount = head & 15
    valid(!(head & 0xc0) && commandCount <= MAX_PILOTS)
    const leaves = Array.from({ length: head & 0x10 ? u8() : 0 }, u32)
    const commands: Command[] = []
    for (let i = 0; i < commandCount; i++) {
      const lead = u8()
      const flags = u8()
      const last = held[lead & 15]
      if (!last || lead & 0x80 || flags & 0xc0 || (flags & 0x18) === 8)
        throw new Error(`a value out of range before byte ${at}`)
      if (commands.some(({ id }) => id === last.id)) throw new Error(`two commands of one pilot at tick ${n}`)
      const weapon = i8()
      const choice = i8()
      const swap = flags & 0x20 ? i8() : undefined
      if (lead & 0x10) last.x = f64()
      if (lead & 0x20) last.z = f64()
      if (lead & 0x40) last.yaw = f64()
      commands.push({
        ...last,
        fire: !!(flags & 1),
        weapon,
        dash: !!(flags & 2),
        hack: !!(flags & 4),
        choice,
        ...(flags & 0x10 ? { gear: !!(flags & 8) } : {}),
        ...(swap === undefined ? {} : { swap }),
      })
    }
    const tick: TapeTick = { leaves, commands, checksum: u32(), rng: u32() }
    const due = n % SANITY_EVERY === 0 || n === count
    if (!!(head & 0x20) !== due)
      throw new Error(`sanity values ${due ? 'missing' : 'out of place'} at tick ${n}`)
    if (due) {
      const phase = pick(phases)
      const wave = u8()
      const at = u32()
      const remaining = u32()
      const players = Array.from({ length: u8() }, () => ({ id: u32(), hp: f64(), kills: u32() }))
      tick.sanity = { tick: at, phase, wave, remaining, players }
    }
    ticks.push(tick)
  }
  if (u32() !== TRAILER) throw new Error('damaged: no trailer after the last tick')
  if (at !== data.length) throw new Error(`${data.length - at} bytes after the trailer`)
  return { run: { ...(mission ? { mission } : {}), seed, map, pilots }, ...start, ticks }
}

/** 64-bit FNV-1a over the decoded inputs and recorded values, one word at a time. */
export function digest({ run, ticks, ...start }: Tape): string {
  const scratch = new DataView(new ArrayBuffer(8))
  let hash = 0xcbf2_9ce4_8422_2325n
  const mix = (bits: bigint) => {
    hash = BigInt.asUintN(64, (hash ^ bits) * 0x100_0000_01b3n)
  }
  // Negative integers are hashed in two's complement.
  const words = (...values: number[]) => {
    for (const value of values) mix(BigInt.asUintN(64, BigInt(value)))
  }
  const f64 = (value: number) => {
    scratch.setFloat64(0, value)
    mix(scratch.getBigUint64(0))
  }

  words(ticks.length, run.seed, run.mission ?? 0, maps.indexOf(run.map), run.pilots.length)
  words(start.checksum, start.rng)
  for (const { id, name, loadout } of run.pilots) {
    words(id, classes.indexOf(loadout.role), armors.indexOf(loadout.armor), legs.indexOf(loadout.legs))
    words(loadout.chip === undefined ? ABSENT : chips.indexOf(loadout.chip), loadout.guns?.[0] ?? ABSENT)
    const bytes = Buffer.from(name, 'utf8')
    words(bytes.length, ...bytes)
  }
  for (const { leaves, commands, checksum, rng, sanity } of ticks) {
    words(leaves.length, ...leaves, commands.length)
    for (const c of commands) {
      words(c.id)
      f64(c.x)
      f64(c.z)
      f64(c.yaw)
      const gear = c.gear === undefined ? 0 : c.gear ? 24 : 16
      words(c.weapon, c.choice, c.swap ?? -1)
      words((c.fire ? 1 : 0) | (c.dash ? 2 : 0) | (c.hack ? 4 : 0) | gear)
    }
    words(checksum, rng)
    if (!sanity) continue
    words(phases.indexOf(sanity.phase), sanity.wave, sanity.tick, sanity.remaining, sanity.players.length)
    for (const { id, hp, kills } of sanity.players) {
      words(id)
      f64(hp)
      words(kills)
    }
  }
  return hash.toString(16).padStart(16, '0')
}

const fields = [
  'ticks',
  'outcome',
  'checksum',
  'digest',
  'bytes',
  'mission',
  'map',
  'seed',
  'pilots',
] as const
/** One line of index.txt, with the values as written there. */
export type Entry = Record<'name' | (typeof fields)[number], string>

export function readManifest(folder: string): Entry[] {
  const path = join(folder, 'index.txt')
  const entries = readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const [kind, name, ...values] = line.split(' ')
      if (kind !== 'tape' || !name?.endsWith('.tape') || values.length !== fields.length)
        throw new Error(`${path}: cannot read the line "${line}"`)
      return { name, ...Object.fromEntries(fields.map((field, i) => [field, values[i]])) } as Entry
    })
  if (new Set(entries.map(({ name }) => name)).size !== entries.length)
    throw new Error(`${path}: a tape is listed twice`)
  return entries
}

/** Throws unless the folder holds the listed tapes, all of them and nothing else. */
export function checkFolder(folder: string): void {
  const listed = readManifest(folder).map(({ name }) => name)
  const present = readdirSync(folder).filter((name) => name !== 'index.txt')
  const missing = listed.filter((name) => !present.includes(name))
  const extra = present.filter((name) => !listed.includes(name))
  if (missing.length) throw new Error(`missing from ${folder}: ${missing.join(', ')}`)
  if (extra.length) throw new Error(`not listed in index.txt: ${extra.join(', ')}`)
  if (listed.length !== TAPE_COUNT) throw new Error(`${listed.length} tapes instead of ${TAPE_COUNT}`)
}

/** Reads one tape and throws unless it is exactly the one its manifest line describes. */
export function readTape(folder: string, entry: Entry): Tape {
  const data = readFileSync(join(folder, entry.name))
  let tape: Tape
  try {
    tape = decode(data)
  } catch (error) {
    const sizes = `${data.length} bytes, index.txt says ${entry.bytes}`
    throw new Error(`${entry.name}: ${(error as Error).message} (${sizes})`, { cause: error })
  }
  const last = tape.ticks.at(-1)!
  const { mission = 0, map, seed, pilots } = tape.run
  const found: Entry = {
    name: entry.name,
    ticks: String(tape.ticks.length),
    outcome: last.sanity!.phase,
    checksum: String(last.checksum),
    digest: digest(tape),
    bytes: String(data.length),
    mission: String(mission),
    map,
    seed: String(seed),
    pilots: String(pilots.length),
  }
  const wrong = fields.filter((field) => found[field] !== entry[field])
  if (wrong.length) {
    const list = wrong.map((field) => `${field} ${found[field]}, index.txt says ${entry[field]}`)
    throw new Error(`${entry.name}: not the listed tape: ${list.join('; ')}`)
  }
  return tape
}

const show = (value: unknown) => inspect(value, { depth: null, breakLength: Infinity, compact: true })

function insane(view: View, want: Sanity): string[] {
  const wrong = (['tick', 'phase', 'wave', 'remaining'] as const)
    .filter((key) => view[key] !== want[key])
    .map((key) => `${key} ${view[key]}, recorded ${want[key]}`)
  const players = view.players.map(({ id, hp, kills }) => ({ id, hp, kills }))
  const same =
    players.length === want.players.length &&
    players.every((p, i) => {
      const q = want.players[i]!
      return p.id === q.id && Object.is(p.hp, q.hp) && p.kills === q.kills
    })
  return same ? wrong : [...wrong, `players ${show(players)}, recorded ${show(want.players)}`]
}

/**
 * Plays the tape and compares every view with the recorded one. Throws at the
 * first tick that differs, otherwise returns what was played.
 */
export function replay(name: string, tape: Tape, createSimulation: (run: Run) => Simulation) {
  const total = tape.ticks.length
  const compare = (view: View, want: { checksum: number; sanity?: Sanity }) => {
    const got = checksum(view)
    return [
      ...(got === want.checksum ? [] : [`checksum ${got}, recorded ${want.checksum}`]),
      ...(want.sanity ? insane(view, want.sanity) : []),
    ]
  }
  const simulation = createSimulation(tape.run)
  let view = simulation.view()
  const initial = compare(view, tape)
  if (initial.length)
    throw new Error(`${name}: tick 0 of ${total}, before the first step, differs: ${initial.join('; ')}`)
  let played = 0
  for (const tick of tape.ticks) {
    const inputs = () => `\n  leaves: ${show(tick.leaves)}\n  commands: ${show(tick.commands)}`
    played++
    try {
      for (const id of tick.leaves) simulation.remove(id)
      view = simulation.step(tick.commands)
    } catch (error) {
      throw new Error(`${name}: tick ${played} of ${total} threw: ${String(error)}${inputs()}`, {
        cause: error,
      })
    }
    const wrong = compare(view, tick)
    if (wrong.length)
      throw new Error(
        `${name}: tick ${played} of ${total} is the first to differ: ${wrong.join('; ')}${inputs()}`,
      )
  }
  return { ticks: played, outcome: view.phase, checksum: checksum(view) }
}
