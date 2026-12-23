import { getMission } from '../../src/campaign.ts'
import type { View } from '../../src/game.ts'
import { createSimulation } from '../../src/sim/index.ts'
import { botLoadout, expeditionBot } from '../../test/expedition-bot.ts'

/** A contiguous run of fight ticks: `views[i].tick === views[0].tick + i`. */
export interface Trace {
  name: string
  label: string
  views: View[]
  /** Camera framing used for the pixel scale (src/render/framing.ts). */
  boss: boolean
}

/**
 * Plays a mission with the campaign autopilot and keeps `length` consecutive fight ticks
 * starting at the first tick where `from` holds. Deterministic: same seed, same snapshots.
 */
export function record(
  name: string,
  label: string,
  mission: number,
  seed: number,
  pilots: number,
  length: number,
  from: (view: View) => boolean,
): Trace {
  const m = getMission(mission)
  const seats = Array.from({ length: pilots }, (_, i) => ({
    id: i + 1,
    name: 'Bot ' + (i + 1),
    loadout: botLoadout,
  }))
  const sim = createSimulation({ mission, seed, map: m.map, pilots: seats })
  const bots = seats.map(() => expeditionBot(m))
  let view = sim.view()
  const views: View[] = []
  let started = false
  while (views.length < length && view.phase !== 'won' && view.phase !== 'lost' && view.tick < 60 * 60 * 30) {
    view = sim.step(seats.map((s, i) => bots[i]!(view, s.id)))
    if (!started && view.phase === 'fight' && from(view)) started = true
    if (!started) continue
    // A draft interrupts motion: restart the window rather than splice across it.
    if (view.phase !== 'fight') views.length = 0
    else views.push(view)
  }
  if (views.length < length) throw new Error(`${name}: only ${views.length} fight ticks recorded`)
  return { name, label, views, boss: views.some((v) => v.enemies.some((e) => e.kind === 'boss')) }
}

export function traces(): Trace[] {
  return [
    record('m1-explore', 'mission 1 seed 7, exploration', 1, 7, 1, 1200, (v) => v.tick >= 600),
    // The guardian falls about 800 ticks after it appears, with up to ~200 bullets in flight.
    record('m1-boss', 'mission 1 seed 7, boss fight', 1, 7, 1, 780, (v) =>
      v.enemies.some((e) => e.kind === 'boss'),
    ),
    record('m30-squad', 'mission 30 seed 7, 4 pilots', 30, 7, 4, 1200, (v) => v.tick >= 1800),
  ]
}
