import { TILE, type Point } from './mission.ts'

const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]
export const tile = (v: number) => Math.floor(v / TILE + 0.5)
/**
 * Breadth-first tile distances to `goal` over `grid`. Gates count as floor: pilots can
 * shoot them open on arrival. -1 means unreachable.
 */
export function distanceField(grid: readonly string[], goal: Point): number[][] {
  const field = grid.map((row) => [...row].map(() => -1))
  const open = (c: number, r: number) => (grid[r]?.[c] ?? '#') !== '#' && field[r]![c] === -1
  const gc = tile(goal.x),
    gr = tile(goal.z)
  if (!open(gc, gr)) return field
  field[gr]![gc] = 0
  const queue: [number, number][] = [[gc, gr]]
  for (let i = 0; i < queue.length; i++) {
    const [c, r] = queue[i]!
    for (const [dc, dr] of STEPS) {
      if (!open(c + dc, r + dr)) continue
      field[r + dr]![c + dc] = field[r]![c]! + 1
      queue.push([c + dc, r + dr])
    }
  }
  return field
}

/** Tile centres from `from` down the field toward its goal, at most `limit` steps. */
export function route(field: number[][], from: Point, limit = 8): Point[] {
  let c = tile(from.x),
    r = tile(from.z)
  const path: Point[] = []
  for (let k = 0; k < limit; k++) {
    const d = field[r]?.[c] ?? -1
    if (d <= 0) break
    const next = STEPS.find(([dc, dr]) => field[r + dr]?.[c + dc] === d - 1)
    if (!next) break
    c += next[0]
    r += next[1]
    path.push({ x: c * TILE, z: r * TILE })
  }
  return path
}
