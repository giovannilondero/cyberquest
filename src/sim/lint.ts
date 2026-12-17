import { Clock, HostClock, Random } from '@typeonce/ritmo'
import type { Lint } from '@typeonce/ritmo-devtools'
import { Game, fixedStep, step, saves, Root } from './index.ts'
import { Battle } from './battle.ts'
import { standard } from '../game.ts'

export function lintTarget(): Lint.Target<typeof Game.schema, typeof Root> {
  const match = new Battle({ seed: 1, map: 'rain', pilots: [{ id: 1, name: 'Test', loadout: standard }] })
  const made = Game.Runtime.make({
    saves,
    services: Game.Runtime.services(),
    resources: { Time: Clock.start(step), Rng: Random.seed(1), Match: match },
    debug: { hostClock: HostClock.test() },
  })
  if (!made.ok) throw new Error(JSON.stringify(made.error))
  return {
    runtime: made.value,
    hostEvents: [Game.schema.events.Commands, Game.schema.events.Leave],
    schedules: { fixedStep },
  }
}
