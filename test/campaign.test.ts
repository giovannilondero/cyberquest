import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maps } from '../src/game.ts'
import { elements, getMission, missions } from '../src/campaign.ts'
import type { Element, Mission } from '../src/mission.ts'

const ALLOWED = new Set('#.SBHDXG+WTF$!')
const LOOT = new Set('$+WTF')
const OBJECTIVES = new Set('HDX')
type Cell = [row: number, col: number]

const at = (m: Mission, r: number, c: number) => m.grid[r]?.[c] ?? '#'
const open = (m: Mission, r: number, c: number) => at(m, r, c) !== '#'
const cells = (m: Mission, ch: string): Cell[] => {
  const out: Cell[] = []
  m.grid.forEach((row, r) => [...row].forEach((v, c) => v === ch && out.push([r, c])))
  return out
}
const steps: readonly Cell[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]
/** Breadth first distances from the spawn; gates optionally treated as solid. */
function flood(m: Mission, gatesSolid: boolean) {
  const dist = m.grid.map((row) => [...row].map(() => -1))
  const [s] = cells(m, 'S')
  if (!s) return dist
  const queue: Cell[] = [s]
  dist[s[0]]![s[1]] = 0
  for (let i = 0; i < queue.length; i++) {
    const [r, c] = queue[i]!
    for (const [dr, dc] of steps) {
      const nr = r + dr
      const nc = c + dc
      const v = at(m, nr, nc)
      if (v === '#' || (gatesSolid && v === 'G') || dist[nr]![nc] !== -1) continue
      dist[nr]![nc] = dist[r]![c]! + 1
      queue.push([nr, nc])
    }
  }
  return dist
}
const clearing = (m: Mission, [r, c]: Cell, radius: number) => {
  for (let dr = -radius; dr <= radius; dr++)
    for (let dc = -radius; dc <= radius; dc++) {
      const v = at(m, r + dr, c + dc)
      if (v === '#' || v === 'G') return false
    }
  return true
}

test('the campaign has thirty missions numbered one through thirty', () => {
  assert.equal(missions.length, 30)
  missions.forEach((m, i) => {
    assert.equal(m.id, i + 1)
    assert.equal(getMission(i + 1), m)
  })
  assert.throws(() => getMission(0))
  assert.throws(() => getMission(31))
})

test('names, briefs and layouts are distinct', () => {
  assert.equal(new Set(missions.map((m) => m.name)).size, 30)
  assert.equal(new Set(missions.map((m) => m.brief)).size, 30)
  assert.equal(new Set(missions.map((m) => m.grid.join('\n'))).size, 30)
  for (const m of missions) {
    assert.ok(m.name.length >= 6, m.name)
    assert.ok(m.brief.length >= 60 && m.brief.length <= 400, `${m.id} brief length`)
  }
})

test('each element appears twice, biomes are mixed and mission one is a rain storm', () => {
  const count = new Map<Element, number>()
  for (const m of missions) count.set(m.element, (count.get(m.element) ?? 0) + 1)
  assert.equal(count.size, 15)
  for (const [el, n] of count) assert.equal(n, 2, el)
  assert.deepEqual(Object.keys(elements).sort(), [...count.keys()].sort())
  for (const { name, color, effect } of Object.values(elements)) {
    assert.match(color, /^#[0-9a-f]{6}$/)
    assert.ok(name.length > 0 && effect.length > 20)
  }
  assert.equal(new Set(Object.values(elements).map((e) => e.color)).size, 15)
  for (const biome of maps) {
    const n = missions.filter((m) => m.map === biome).length
    assert.ok(n >= 6 && n <= 9, `${biome}: ${n}`)
  }
  for (let i = 2; i < 30; i++) {
    const [a, b, c] = [missions[i - 2]!, missions[i - 1]!, missions[i]!]
    assert.ok(!(a.map === b.map && b.map === c.map), `three ${c.map} in a row at ${c.id}`)
  }
  assert.equal(missions[0]!.map, 'rain')
  assert.equal(missions[0]!.element, 'storm')
})

for (const m of missions) {
  test(`mission ${m.id} ${m.name} is a sound, closed, connected map`, () => {
    const h = m.grid.length
    const w = m.grid[0]!.length
    assert.ok(w >= 14 && w <= 26 && h >= 14 && h <= 26, `size ${w}x${h}`)
    for (const [r, row] of m.grid.entries()) {
      assert.equal(row.length, w, `row ${r} width`)
      for (const ch of row) assert.ok(ALLOWED.has(ch), `char ${ch} in row ${r}`)
      assert.equal(row[0], '#', `left wall row ${r}`)
      assert.equal(row[w - 1], '#', `right wall row ${r}`)
    }
    assert.match(m.grid[0]!, /^#+$/)
    assert.match(m.grid[h - 1]!, /^#+$/)

    const spawn = cells(m, 'S')
    const boss = cells(m, 'B')
    assert.equal(spawn.length, 1, 'one spawn')
    assert.equal(boss.length, 1, 'one boss')
    assert.ok(clearing(m, spawn[0]!, 1), 'spawn needs a 3x3 clearing')
    assert.ok(clearing(m, boss[0]!, 2), 'boss needs a 5x5 clearing')

    const goals = m.grid
      .join('')
      .split('')
      .filter((c) => OBJECTIVES.has(c))
    assert.ok(goals.length >= 2 && goals.length <= 4, `objectives ${goals.length}`)
    const patrols = cells(m, '!')
    assert.ok(patrols.length >= 3 && patrols.length <= 9, `patrols ${patrols.length}`)
    for (const [r, c] of patrols)
      for (const [dr, dc] of steps) assert.notEqual(at(m, r + dr, c + dc), '!', 'patrols are scattered')
    const loot = m.grid
      .join('')
      .split('')
      .filter((c) => LOOT.has(c))
    assert.ok(loot.length >= 3, 'loot caches')
    assert.ok(loot.includes('$'), 'credits')

    // every floor and goal reachable from the spawn once gates are broken
    const dist = flood(m, false)
    m.grid.forEach((row, r) =>
      [...row].forEach((v, c) => v !== '#' && assert.ok(dist[r]![c]! >= 0, `unreachable ${v} at ${r},${c}`)),
    )
    const [br, bc] = boss[0]!
    assert.ok(dist[br]![bc]! >= 12, 'the boss is not next to the spawn')

    // gates sit centred in a one cell throat between two walls
    const gates = cells(m, 'G')
    assert.ok(gates.length >= 1 && gates.length <= 4, `gates ${gates.length}`)
    for (const [r, c] of gates) {
      const alongX = at(m, r, c - 1) === '#' && at(m, r, c + 1) === '#'
      const alongZ = at(m, r - 1, c) === '#' && at(m, r + 1, c) === '#'
      assert.ok(alongX !== alongZ, `gate ${r},${c} throat`)
      const [a, b]: Cell[] = alongX
        ? [
            [r - 1, c],
            [r + 1, c],
          ]
        : [
            [r, c - 1],
            [r, c + 1],
          ]
      for (const [rr, cc] of [a!, b!]) {
        const v = at(m, rr, cc)
        assert.ok(v !== '#' && v !== 'G', `gate ${r},${c} needs floor on both sides`)
      }
    }
    // some targets lie behind gates
    const sealed = flood(m, true)
    const targets = [...cells(m, 'H'), ...cells(m, 'D'), ...cells(m, 'X'), ...boss]
    assert.ok(
      targets.some(([r, c]) => sealed[r]![c] === -1),
      'at least one target requires breaking a gate',
    )

    // objectives have room to work in and stay out of the boss arena
    for (const [r, c] of [...cells(m, 'H'), ...cells(m, 'D')])
      assert.ok(clearing(m, [r, c], 1), `room at ${r},${c}`)
    for (const [r, c] of targets.slice(0, -1))
      assert.ok(Math.max(Math.abs(r - br), Math.abs(c - bc)) > 2, `objective ${r},${c} in boss arena`)

    // no long featureless one-wide corridors
    for (let r = 1; r < h - 1; r++) {
      let run = 0
      for (let c = 1; c < w - 1; c++) {
        run = open(m, r, c) && !open(m, r - 1, c) && !open(m, r + 1, c) ? run + 1 : 0
        assert.ok(run <= 5, `long corridor row ${r}`)
      }
    }
    for (let c = 1; c < w - 1; c++) {
      let run = 0
      for (let r = 1; r < h - 1; r++) {
        run = open(m, r, c) && !open(m, r, c - 1) && !open(m, r, c + 1) ? run + 1 : 0
        assert.ok(run <= 5, `long corridor col ${c}`)
      }
    }
    // interior walls give cover
    let cover = 0
    for (let r = 1; r < h - 1; r++)
      for (let c = 1; c < w - 1; c++)
        if (!open(m, r, c) && steps.some(([dr, dc]) => open(m, r + dr, c + dc))) cover++
    assert.ok(cover >= 8, 'cover')
  })
}

test('the campaign escalates', () => {
  const stat = (m: Mission) => ({
    area: m.grid.length * m.grid[0]!.length,
    goals: m.grid
      .join('')
      .split('')
      .filter((c) => OBJECTIVES.has(c)).length,
    patrols: cells(m, '!').length,
  })
  const avg = (from: number, to: number, key: 'area' | 'goals' | 'patrols') =>
    missions.slice(from, to).reduce((s, m) => s + stat(m)[key], 0) / (to - from)
  for (const key of ['area', 'goals', 'patrols'] as const) {
    assert.ok(avg(0, 10, key) < avg(10, 20, key), `${key} grows in act two`)
    assert.ok(avg(10, 20, key) < avg(20, 30, key), `${key} grows in act three`)
  }
  assert.equal(stat(missions[0]!).goals, 2)
  assert.equal(stat(missions[29]!).goals, 4)
  const kinds = new Set(missions.flatMap((m) => m.grid.join('').split('')))
  for (const ch of 'HDX$+WTF') assert.ok(kinds.has(ch), ch)
})
