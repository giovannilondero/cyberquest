import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getMission, missions } from '../src/campaign.ts'
import { maps } from '../src/game.ts'
import { missionSelection } from '../src/ui/selection.ts'

test('Arena previews the first incomplete mission or the last one after completing the campaign', () => {
  for (const map of maps) {
    for (const [completed, expected] of [
      [[1, 3], 2],
      [missions.map((m) => m.id), missions.at(-1)!.id],
    ] as const) {
      const profile = Object.freeze({ mission: 0, map, completed: [...completed] })
      const selection = missionSelection(profile)
      assert.equal(selection.arena, true)
      assert.equal(selection.sector, map)
      assert.equal(selection.mission, expected)
    }
  }
})

test('opening a campaign mission preserves even an older profile with a different stored sector', () => {
  const profile = Object.freeze({ mission: 2, map: 'abyss', completed: [2] })
  const selection = missionSelection(profile)
  assert.equal(selection.arena, false)
  assert.equal(selection.mission, 2)
  assert.equal(selection.sector, 'abyss')
})

test('applying a tab stores its choice and leaves the other choice available in this visit', () => {
  const profile = { mission: 0, map: 'forest' as const, completed: [1] }
  const selection = missionSelection(profile)
  selection.arena = false
  selection.apply()
  assert.deepEqual(profile, { mission: 2, map: getMission(2).map, completed: [1] })
  selection.mission = 5
  selection.apply()
  assert.equal(profile.map, getMission(5).map)
  selection.arena = true
  selection.apply()
  assert.deepEqual(profile, { mission: 0, map: 'forest', completed: [1] })
  selection.sector = 'lava'
  selection.apply()
  assert.deepEqual(profile, { mission: 0, map: 'lava', completed: [1] })
  selection.arena = false
  selection.apply()
  assert.deepEqual(profile, { mission: 5, map: getMission(5).map, completed: [1] })
})
