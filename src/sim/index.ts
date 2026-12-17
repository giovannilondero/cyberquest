import { Clock, Descriptor, Random, Schema, Snapshot } from '@typeonce/ritmo'
import type { Command, Run, Simulation, View } from '../game.ts'
import { Battle } from './battle.ts'

/**
 * The Ritmo world: a 60 Hz clock, the seeded generator, the match, and the
 * two host intents (per-tick commands, pilots leaving). Server and clients
 * build it from the same `Run` and step it with the same commands.
 */
export const step = Clock.hz(60)
export const saves = Snapshot.migrations('3e9c45eed9758638')
const Time = Clock.resource('Sim/Time', step)
const Rng = Descriptor.ConstructedResource(Random.codec)('Sim/Rng')
// The match lives in one transient resource: rebuilt from the Run, never saved.
const Match = Descriptor.TransientResource<Battle>()('Sim/Match')
const Commands = Descriptor.Event<{ readonly list: readonly Command[] }>()('Sim/Commands')
const Leave = Descriptor.Event<{ readonly id: number }>()('Sim/Leave')

export const Root = Schema.defineRoot('Sim')
const schema = Schema.fragment({ resources: { Time, Rng, Match }, events: { Commands, Leave } })
type SchemaOf = typeof schema
export interface SimSchema extends SchemaOf {}
const named: SimSchema = schema
export const Game = Schema.bind(named, Root)

const AdvanceTime = Clock.system(Game, { name: 'Sim/AdvanceTime', resource: Time, hold: [] })

const Intake = Game.System(
  'Sim/Intake',
  {
    resources: { match: Game.System.writeResource(Match), time: Game.System.readResource(Time) },
    events: { commands: Game.System.readEvent(Commands), leave: Game.System.readEvent(Leave) },
  },
  ({ resources, events }) => {
    const match = resources.match.get()
    match.begin(resources.time.get().step)
    for (const { id } of events.leave.all()) match.leave(id)
    // Arrival order is the transport's; the pilot id is the simulation's.
    const list = events.commands.all().flatMap((batch) => batch.list)
    for (const command of [...list].sort((a, b) => a.id - b.id)) match.command(command)
  },
)

const Pilots = Game.System(
  'Sim/Pilots',
  {
    resources: { match: Game.System.writeResource(Match), rng: Game.System.writeResource(Rng) },
  },
  ({ resources }) => {
    resources.match.get().pilots(Random.draw(resources.rng))
  },
)

const Director = Game.System(
  'Sim/Director',
  {
    resources: { match: Game.System.writeResource(Match), rng: Game.System.writeResource(Rng) },
  },
  ({ resources }) => {
    resources.match.get().director(Random.draw(resources.rng))
  },
)

const Enemies = Game.System(
  'Sim/Enemies',
  {
    resources: { match: Game.System.writeResource(Match), rng: Game.System.writeResource(Rng) },
  },
  ({ resources }) => {
    resources.match.get().enemiesTick(Random.draw(resources.rng))
  },
)

const Bullets = Game.System(
  'Sim/Bullets',
  {
    resources: { match: Game.System.writeResource(Match) },
  },
  ({ resources }) => {
    resources.match.get().bulletsTick()
  },
)

const Outcome = Game.System(
  'Sim/Outcome',
  {
    resources: { match: Game.System.writeResource(Match), rng: Game.System.writeResource(Rng) },
  },
  ({ resources }) => {
    resources.match.get().outcome(Random.draw(resources.rng))
  },
)

export const fixedStep = Game.Schedule(AdvanceTime, Intake, Pilots, Director, Enemies, Bullets, Outcome)

export const createSimulation = (run: Run): Simulation => {
  const battle = new Battle(run)
  const made = Game.Runtime.make({
    saves,
    services: Game.Runtime.services(),
    resources: { Time: Clock.start(step), Rng: Random.seed(run.seed), Match: battle },
  })
  if (!made.ok) throw new Error('Cyberquest simulation failed to start')
  const runtime = made.value
  let last: View = battle.view()
  return {
    view: () => last,
    step: (commands) => {
      runtime.send(Commands, { list: commands.map((c) => ({ ...c })) })
      const ticked = runtime.tick(fixedStep)
      if (!ticked.ok) throw new Error('Cyberquest simulation tick failed')
      last = battle.view()
      return last
    },
    remove: (id) => runtime.send(Leave, { id }),
  }
}
