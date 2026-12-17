import assert from 'node:assert/strict'
import { test } from 'node:test'
import { missions } from '../src/campaign.ts'
import { TILE } from '../src/mission.ts'
import { distanceField, route } from '../src/route.ts'
import { playMission } from './expedition-bot.ts'

const grid = [
  '#######', //
  '#S..#H#',
  '#.#.G.#',
  '#.....#',
  '#######',
]

test('distance field counts tiles around walls and through gates', () => {
  const field = distanceField(grid, { x: 5 * TILE, z: 1 * TILE })
  assert.equal(field[1]![5], 0)
  assert.equal(field[2]![4], 2) // the gate is walkable for planning
  assert.equal(field[1]![1], 6)
  assert.equal(field[1]![4], -1) // walls stay unreachable
})

test('route walks downhill to the goal one tile at a time', () => {
  const field = distanceField(grid, { x: 5 * TILE, z: 1 * TILE })
  const path = route(field, { x: 1 * TILE, z: 1 * TILE }, 20)
  assert.equal(path.length, 6)
  assert.deepEqual(path.at(-1), { x: 5 * TILE, z: 1 * TILE })
  for (const [i, p] of path.entries()) {
    const prev = path[i - 1] ?? { x: TILE, z: TILE }
    assert.equal(Math.abs(p.x - prev.x) + Math.abs(p.z - prev.z), TILE)
  }
})

// Full solo playthroughs with the real simulation and only player commands.
for (const mission of missions)
  test(`autopilot clears campaign mission ${mission.id}`, () => {
    const result = playMission(mission)
    assert.equal(result.phase, 'won', JSON.stringify(result))
  })
