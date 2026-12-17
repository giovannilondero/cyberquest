import { createSimulation } from '../src/sim/index.ts'
import { checksum } from '../src/net/checksum.ts'
import type { Command, Run } from '../src/game.ts'

// This module is compiled for the browser independently of the test runner.
// Neither the input log nor a simulation debug API ships with the game.
export function replay(run: Run, log: Command[], interval: number) {
  const sim = createSimulation(run)
  const hashes: number[] = []
  for (const command of log) {
    const view = sim.step([command])
    if (view.tick % interval === 0 || view.tick === log.length) hashes.push(checksum(view))
  }
  return hashes
}
