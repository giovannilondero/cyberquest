// Wire protocol shared by the co-op server and the browser client.
//
// The server does not send snapshots: it relays the ordered inputs of every
// tick and each peer steps its own copy of the deterministic simulation. For
// every `frame` a peer must call `simulation.remove(id)` for each `removed` id
// and then `simulation.step(commands)`, exactly like the server does. Every
// `checksumInterval` ticks a frame also carries the `checksum` of the view the
// server reached, so peers can detect a desynchronized game.
//
// A finished game sends `end` but keeps the room: each peer that sends
// `rematch` gets the lobby again, and the host can start a new run once every
// remaining pilot is ready.
import { Option, Schema } from 'effect'
import { armors, chips, classes, legs, maps, MOUNT_COUNT } from '../game.ts'
import type { Controls } from '../game.ts'

/** Bumped whenever the wire format or the lockstep contract changes. */
export const version = 11
export const path = '/coop'
export const tickRate = 60
export const tickMs = 1000 / tickRate
export const maxPilots = 4
export const minPilots = 2
export const maxName = 16
/** Unambiguous alphabet (no 0/O, 1/I/L): 32^6 ≈ 10^9 codes. */
export const codeAlphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const codeLength = 6
/** Ticks between two frames that carry a view checksum (twice per second). */
export const checksumInterval = 30
/** Campaign missions are numbered 1..`missionCount`; a run without one is the classic mode. */
export const missionCount = 30
/**
 * Weapon ids are 0..`gunCount - 1`. A loadout brings exactly one starter gun;
 * the in-match rack still has `gunSlots` slots, filled from pickups.
 */
export const gunCount = 8
export const gunSlots = MOUNT_COUNT

export const messages = {
  invalid: 'Richiesta non valida',
  version: 'Versione del gioco non aggiornata: ricarica la pagina',
  code: 'Codice stanza non valido',
  name: 'Nome pilota non valido',
  notFound: 'Stanza non trovata',
  started: 'La partita è già iniziata',
  full: 'La stanza è piena',
  busy: 'Il server è pieno, riprova più tardi',
  attempts: 'Troppi tentativi, riprova più tardi',
  flood: 'Troppi messaggi inviati',
  timeout: 'Tempo scaduto',
  expired: 'Stanza chiusa per inattività',
  slow: 'Connessione troppo lenta',
  simulation: 'Errore della simulazione',
  shutdown: 'Il server si sta spegnendo',
  unreachable: 'Impossibile connettersi al server',
  lost: 'Connessione persa',
  response: 'Risposta del server non valida',
  desync: 'Partita desincronizzata',
} as const

// ---------------------------------------------------------------- schemas

const between = (minimum: number, maximum: number) => Schema.isBetween({ minimum, maximum })
const Id = Schema.Int.check(between(0, 1_000_000))
const Axis = Schema.Finite.check(between(-1, 1))
const Text = (max: number) => Schema.String.check(Schema.isMaxLength(max))
const List = <S extends Schema.Top>(item: S, max: number) =>
  Schema.mutable(Schema.Array(item)).check(Schema.isMaxLength(max))

/** A weapon id: an integer in 0..`gunCount - 1`. */
export const GunSchema = Schema.Int.check(between(0, gunCount - 1))

const ControlsFields = {
  x: Axis,
  z: Axis,
  yaw: Schema.Finite.check(between(-1e6, 1e6)),
  fire: Schema.Boolean,
  weapon: Schema.Int.check(between(0, gunSlots - 1)),
  dash: Schema.Boolean,
  /** Optional on the wire (older inputs had none); the server always relays it as a boolean. */
  gear: Schema.optionalKey(Schema.Boolean),
  hack: Schema.Boolean,
  choice: Schema.Int.check(between(-1, 2)),
  /** One-tick: the gun id (0..`gunCount - 1`) to install in slot `weapon`. Absent means no swap. */
  swap: Schema.optionalKey(GunSchema),
}
/** A campaign mission id: an integer in 1..`missionCount`. */
export const MissionSchema = Schema.Int.check(between(1, missionCount))
/** The starter gun: exactly one weapon id. Absent on the wire means `[0]`. */
export const GunsSchema = Schema.mutable(Schema.Array(GunSchema)).check(Schema.isBetweenLength(1, 1))
const LoadoutSchema = Schema.Struct({
  guns: Schema.optionalKey(GunsSchema),
  role: Schema.Literals(classes),
  armor: Schema.Literals(armors),
  legs: Schema.Literals(legs),
  /** Pilot chip id; unlocks are checked by each client against its own profile. */
  chip: Schema.optionalKey(Schema.Literals(chips)),
})
const BiomeSchema = Schema.Literals(maps)
const PilotSchema = Schema.Struct({ id: Id, name: Text(maxName), loadout: LoadoutSchema })
const LobbyPilotSchema = Schema.Struct({
  ...PilotSchema.fields,
  state: Schema.Literals(['ready', 'editing', 'results']),
})
export type LobbyPilot = typeof LobbyPilotSchema.Type
const CommandSchema = Schema.Struct({ ...ControlsFields, id: Id })
const RunSchema = Schema.Struct({
  mission: Schema.optionalKey(MissionSchema),
  seed: Schema.Int.check(between(0, 0xffff_ffff)),
  map: BiomeSchema,
  pilots: List(PilotSchema, maxPilots),
})

const ClientMessage = Schema.Union([
  Schema.TaggedStruct('join', {
    version: Schema.Int,
    // Raw user input: normalized and validated by the server (see `parseCode`/`parseName`).
    code: Text(32),
    name: Text(64),
    map: BiomeSchema,
    /** Only used when creating a room: the campaign mission, which also decides the map. */
    mission: Schema.optionalKey(MissionSchema),
    loadout: LoadoutSchema,
  }),
  Schema.TaggedStruct('start', {}),
  Schema.TaggedStruct('rematch', {}),
  Schema.TaggedStruct('edit', {}),
  // No loadout means the pilot discarded the draft.
  Schema.TaggedStruct('equip', { loadout: Schema.optionalKey(LoadoutSchema) }),
  Schema.TaggedStruct('loaded', {}),
  Schema.TaggedStruct('input', { controls: Schema.Struct(ControlsFields) }),
])

const ServerMessage = Schema.Union([
  Schema.TaggedStruct('lobby', {
    code: Text(codeLength),
    id: Id,
    host: Id,
    map: BiomeSchema,
    /** The room's campaign mission, absent in classic mode. */
    mission: Schema.optionalKey(MissionSchema),
    pilots: List(LobbyPilotSchema, maxPilots),
    /** How many of `pilots` are ready to play: the host can start only when all are. */
    ready: Schema.Int.check(between(0, maxPilots)),
  }),
  Schema.TaggedStruct('start', { run: RunSchema, id: Id }),
  Schema.TaggedStruct('frame', {
    tick: Schema.Int,
    commands: List(CommandSchema, maxPilots),
    removed: List(Id, maxPilots),
    /** `checksum` of the view after this tick, on every `checksumInterval`-th tick. */
    hash: Schema.optionalKey(Schema.Int.check(between(0, 0xffff_ffff))),
  }),
  Schema.TaggedStruct('error', { message: Text(200) }),
  Schema.TaggedStruct('end', {}),
])

export type ClientMessage = typeof ClientMessage.Type
export type ServerMessage = typeof ServerMessage.Type
export type JoinMessage = Extract<ClientMessage, { _tag: 'join' }>

const decodeClient = Schema.decodeUnknownOption(Schema.fromJsonString(ClientMessage))
const decodeServer = Schema.decodeUnknownOption(Schema.fromJsonString(ServerMessage))

/** Parses a client frame; `undefined` when it is not valid JSON of the expected shape. */
export const parseClientMessage = (text: string): ClientMessage | undefined =>
  Option.getOrUndefined(decodeClient(text))

/** Parses a server frame; `undefined` when it is not valid JSON of the expected shape. */
export const parseServerMessage = (text: string): ServerMessage | undefined =>
  Option.getOrUndefined(decodeServer(text))

export const encode = (message: ClientMessage | ServerMessage): string => JSON.stringify(message)

// ---------------------------------------------------------------- helpers

/** Uppercases and strips separators; `''` means "create a room", `undefined` is malformed. */
export function parseCode(raw: string): string | undefined {
  const code = raw.toUpperCase().replace(/[\s-]/g, '')
  if (code === '') return ''
  if (code.length !== codeLength) return undefined
  for (const char of code) if (!codeAlphabet.includes(char)) return undefined
  return code
}

/** Removes control characters and redundant spaces; `undefined` when nothing printable is left. */
export function parseName(raw: string): string | undefined {
  const name = raw
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  const short = Array.from(name).slice(0, maxName).join('').trim()
  return short === '' ? undefined : short
}

/** -0 does not survive JSON (`JSON.stringify(-0) === '0'`), so it must never reach a simulation. */
const zero = (value: number) => (value === 0 ? 0 : value)

/** Copies only the known fields, normalizing values that would not round-trip through JSON. */
export const normalizeControls = (controls: Controls): Controls => {
  const normal: Controls = {
    x: zero(controls.x),
    z: zero(controls.z),
    yaw: zero(controls.yaw),
    fire: controls.fire,
    weapon: controls.weapon,
    dash: controls.dash,
    gear: controls.gear === true,
    hack: controls.hack,
    choice: controls.choice,
  }
  // `swap` stays absent when there is none, so inputs without it keep their old shape.
  if (controls.swap !== undefined) normal.swap = controls.swap
  return normal
}

/**
 * Combines two consecutive inputs: the newer one wins for continuous fields,
 * while one-tick actions (dash, gear, hack, draft choice, swap) accumulate so that none is
 * lost when several inputs fall inside the same tick. A pending swap also keeps the slot
 * it targets (`weapon`) until a newer swap replaces it.
 */
export const mergeControls = (older: Controls, newer: Controls): Controls => {
  const merged: Controls = {
    ...newer,
    dash: older.dash || newer.dash,
    gear: older.gear === true || newer.gear === true,
    hack: older.hack || newer.hack,
    choice: newer.choice >= 0 ? newer.choice : older.choice,
  }
  if (newer.swap === undefined && older.swap !== undefined) {
    merged.swap = older.swap
    merged.weapon = older.weapon
  }
  return merged
}

/** The same controls with every one-tick action cleared. */
export const settle = (controls: Controls): Controls => {
  const { swap: _swap, ...rest } = controls
  return { ...rest, dash: false, gear: false, hack: false, choice: -1 }
}

export const hasActions = (controls: Controls): boolean =>
  controls.dash ||
  controls.gear === true ||
  controls.hack ||
  controls.choice >= 0 ||
  controls.swap !== undefined
