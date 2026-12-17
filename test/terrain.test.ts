import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TILE, type Mission, type Point } from '../src/mission.ts'
import { GATE_HP, Terrain } from '../src/sim/terrain.ts'

const mission = (grid: string[]): Mission => ({
  id: 0,
  name: 'Synthetic',
  brief: '',
  map: 'rain',
  element: 'storm',
  grid,
})
const at = (c: number, r: number): Point => ({ x: c * TILE, z: r * TILE })
const dist = (a: Point, b: Point): number => Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2)

// Two rooms joined by a one-tile corridor; a gate sits in the corridor.
const ROOMS = [
  '#########', //
  '#...#...#',
  '#.S.G.B.#',
  '#...#...#',
  '#########',
]
// A U-shaped detour: the straight line from S to B crosses the middle wall.
const DETOUR = [
  '#######', //
  '#S#...#',
  '#.#.#.#',
  '#.#.#.#',
  '#...#B#',
  '#######',
]

test('parses gates at tile centres with full health and corridor orientation', () => {
  const t = new Terrain(mission(ROOMS))
  assert.equal(t.gates.length, 1)
  const g = t.gates[0]!
  assert.deepEqual({ x: g.x, z: g.z, hp: g.hp, maxHp: g.maxHp }, { ...at(4, 2), hp: GATE_HP, maxHp: 140 })
  // Walls above and below the gate: the corridor runs along X, so the gate spans Z.
  assert.equal(g.alongX, false)
  const v = new Terrain(mission(['###', '#.#', '#G#', '#.#', '###']))
  assert.equal(v.gates[0]!.alongX, true)
})

test('walls, out-of-bounds and live gates block; destroyed gates do not', () => {
  const t = new Terrain(mission(ROOMS))
  assert.equal(t.blocked(at(0, 0).x, at(0, 0).z, 0), true)
  assert.equal(t.blocked(-100, -100, 1), true)
  assert.equal(t.blocked(at(2, 2).x, at(2, 2).z, 2), false)
  // Touching a wall face is allowed, overlapping is not.
  assert.equal(t.blocked(TILE / 2 + 2, at(2, 2).z, 2), false)
  assert.equal(t.blocked(TILE / 2 + 1.9, at(2, 2).z, 2), true)
  const g = at(4, 2)
  assert.equal(t.blocked(g.x, g.z, 0.5), true)
  assert.equal(t.gateAt(g.x - 1, g.z, 0.75), t.gates[0])
  assert.equal(t.gateAt(g.x - 2, g.z, 0.75), undefined)
  t.gates[0]!.hp = 0
  assert.equal(t.blocked(g.x, g.z, 0.5), false)
  assert.equal(t.gateAt(g.x, g.z, 0.5), undefined)
  assert.equal(t.gates.length, 1)
})

test('move slides along walls without penetrating, even at high speed', () => {
  const t = new Terrain(mission(ROOMS))
  const body = at(2, 2)
  t.move(body, -50, 0, 1.5)
  assert.equal(t.blocked(body.x, body.z, 1.5), false)
  assert.ok(Math.abs(body.x - (TILE / 2 + 1.5)) < 0.1, `x=${body.x}`)
  // Diagonal into the wall keeps the parallel component.
  const slide = at(2, 2)
  slide.x = TILE / 2 + 1.5 + 0.01
  t.move(slide, -3, 4, 1.5)
  assert.ok(slide.z > at(2, 2).z + 3.9, `z=${slide.z}`)
  assert.equal(t.blocked(slide.x, slide.z, 1.5), false)
  // A huge dash cannot tunnel through a thin gate.
  const dash = at(3, 2)
  t.move(dash, 400, 0, 0.3)
  assert.ok(dash.x < at(4, 2).x - 0.5, `x=${dash.x}`)
  t.gates[0]!.hp = 0
  t.move(dash, 2 * TILE, 0, 0.3)
  assert.ok(dash.x > at(5, 2).x - 0.01, `x=${dash.x}`)
})

test('move pushes an overlapping body back into free space', () => {
  const t = new Terrain(mission(ROOMS))
  const body = { x: TILE / 2 + 0.5, z: at(2, 2).z }
  t.move(body, 0, 0, 1.5)
  assert.equal(t.blocked(body.x, body.z, 1.5), false)
})

test('clear accounts for radius, corners and gates', () => {
  const t = new Terrain(mission(ROOMS))
  assert.equal(t.clear(at(1, 1), at(3, 3), 1), true)
  assert.equal(t.clear(at(2, 2), at(6, 2), 0.5), false)
  t.gates[0]!.hp = 0
  assert.equal(t.clear(at(2, 2), at(6, 2), 0.5), true)
  // Passing near the corridor mouth: a fat body clips the wall corner, a thin one does not.
  assert.equal(t.clear(at(3, 1), at(5, 2), 0.2), false)
  assert.equal(t.clear(at(3, 2), at(5, 2), 3.9), true)
  assert.equal(t.clear(at(3, 2), at(5, 2), 4.1), false)
})

test('waypoint returns the target when visible and steers around walls otherwise', () => {
  const t = new Terrain(mission(DETOUR))
  const s = at(1, 1)
  const b = at(5, 4)
  const near = at(1, 2)
  assert.deepEqual(t.waypoint(s, near, 1), near)
  const body = { ...s }
  const r = 1.5
  let steps = 0
  while (dist(body, b) > 0.5 && steps < 2000) {
    const w = t.waypoint(body, b, r)
    assert.ok(w, `lost at ${body.x},${body.z}`)
    assert.ok(t.clear(body, w, r), 'waypoint must be in view')
    const d = dist(body, w)
    const k = d > 0.8 ? 0.8 / d : 1
    t.move(body, (w.x - body.x) * k, (w.z - body.z) * k, r)
    assert.equal(t.blocked(body.x, body.z, r), false)
    steps++
  }
  assert.ok(dist(body, b) <= 0.5, `stuck at ${body.x},${body.z} after ${steps}`)
})

test('waypoint is undefined behind a live gate and opens once the gate is destroyed', () => {
  const t = new Terrain(mission(ROOMS))
  const s = at(2, 1)
  const b = at(6, 3)
  assert.equal(t.waypoint(s, b, 1), undefined)
  t.gates[0]!.hp = 0
  const w = t.waypoint(s, b, 1)
  assert.ok(w)
  assert.ok(t.clear(s, w, 1))
  assert.ok(w.x > s.x)
  // Bodies too wide for the corridor cannot get through at all.
  assert.equal(t.waypoint(s, b, 4.5), undefined)
  // Targets on the gate itself remain reachable for attackers.
  const live = new Terrain(mission(ROOMS))
  assert.ok(live.waypoint(at(2, 1), live.gates[0]!, 1))
})

test('waypoints are deterministic across instances and repeated (cached) queries', () => {
  const grid = [
    '############',
    '#S...#.....#',
    '#.##.#.###.#',
    '#.#..G...#.#',
    '#.#.####.#.#',
    '#...#....#B#',
    '############',
  ]
  const a = new Terrain(mission(grid))
  const b = new Terrain(mission(grid))
  const goal = at(10, 5)
  const probes: Point[] = []
  for (let r = 1; r < 6; r++)
    for (let c = 1; c < 11; c++) probes.push({ x: c * TILE + 0.37, z: r * TILE - 0.21 })
  const run = (t: Terrain) => probes.map((p) => t.waypoint(p, goal, 1.2))
  const first = run(a)
  assert.deepEqual(run(a), first)
  assert.deepEqual(run(b), first)
  a.gates[0]!.hp = 0
  b.gates[0]!.hp = 0
  assert.deepEqual(run(a), run(b))
})
