import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getMission, missions } from '../src/campaign.ts'
import { standard } from '../src/game.ts'
import { Battle } from '../src/sim/battle.ts'
import type { Point } from '../src/mission.ts'
import { tile } from '../src/route.ts'
import { navigation } from '../src/ui/navigation.ts'

function start(id = 1, seed = 42) {
  const m = getMission(id)
  const view = new Battle({
    mission: id,
    map: m.map,
    seed,
    pilots: [{ id: 1, name: 'P', loadout: standard }],
  }).view()
  return { m, p: view.players[0]!, e: view.expedition!, nav: navigation(m) }
}

test('a pin overrides the nearest goal for one pilot, counts live gates and clears with the objective', () => {
  const { e, p, nav, m } = start()
  const teammate = navigation(m)
  const auto = nav.current(e, p)!
  assert.equal(auto.target.letter, 'H')
  assert.equal(auto.metres, 72)
  nav.select('goal0')
  const manual = nav.current(e, p)!
  assert.equal(manual.target.letter, 'X')
  assert.equal(manual.metres, 104)
  assert.equal(manual.gates, 1)
  assert.equal(teammate.current(e, p)!.target.letter, 'H')
  e.gates[0]!.hp = 0
  assert.equal(nav.current(e, p)!.gates, 0)
  e.objectives[0]!.progress = 1
  assert.equal(nav.current(e, p)!.target.letter, 'H')
  assert.equal(nav.pinned, undefined)
})

test('an active event takes precedence in automatic mode, an expired one releases its pin', () => {
  const { e, p, nav } = start()
  e.incident!.state = 'active'
  assert.equal(nav.current(e, p)!.target.id, 'event')
  nav.select('goal1')
  assert.equal(nav.current(e, p)!.target.letter, 'H')
  nav.select('event')
  e.incident!.state = 'lost'
  assert.equal(nav.current(e, p)!.target.letter, 'H')
  assert.equal(nav.pinned, undefined)
  for (const o of e.objectives) o.progress = 1
  e.stage = 'hunt'
  assert.equal(nav.current(e, p)!.target.id, 'boss')
  e.stage = 'boss'
  assert.equal(nav.current(e, p), undefined)
})

test('vault locations stay private until found or triangulated, then stay visible until looted', () => {
  const { m, p, e, nav } = start()
  const find = (pilot: typeof p) => nav.options(e, pilot).some((t) => t.id === 'vault')
  assert.equal(find(p), false)
  const vault = e.props!.find((prop) => prop.kind === 'vault')!
  assert.equal(find({ ...p, x: vault.x, z: vault.z }), true)
  assert.equal(find(p), true)
  assert.equal(
    navigation(m)
      .options(e, { ...p, echoes: 3 })
      .some((t) => t.id === 'vault'),
    true,
  )
  nav.select('vault')
  assert.equal(nav.current(e, p)!.target.id, 'vault')
  vault.hp = 0
  assert.equal(nav.current(e, p)!.target.id, 'goal1')
  assert.equal(nav.pinned, undefined)
})

test('each mission can route to its objectives and hidden detours without crossing solid tiles', () => {
  for (const mission of missions)
    for (let seed = 1; seed <= 10; seed++) {
      const { m, e, p, nav } = start(mission.id, seed)
      const all = nav.options(e, { ...p, echoes: 3 })
      assert.equal(all.length, e.objectives.length + 2)
      for (const target of all) {
        let from: Point = p
        for (const pt of nav.plot(target, p, e).points) {
          assert.notEqual(m.grid[tile(pt.z)]?.[tile(pt.x)], '#')
          assert.equal(Math.abs(tile(pt.z) - tile(from.z)) + Math.abs(tile(pt.x) - tile(from.x)), 1)
          from = pt
        }
      }
    }
})
