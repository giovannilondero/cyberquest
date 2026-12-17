import { TILE, type Gate, type Mission, type Point } from '../mission.ts'

/** Hit points of a breakable gate when a mission starts. */
export const GATE_HP = 140
/** Half thickness of a gate across its short dimension. */
const GATE_HALF = 0.5
const HALF = TILE / 2
/** Tiles of the downhill flow path considered when picking a visible waypoint. */
const LOOKAHEAD = 8
/** Flow fields kept per terrain before the oldest is evicted. */
const CACHE = 48
/** Binary search refinements when a sub-step is cut short by an obstacle. */
const REFINE = 6

const SOLID = 1
// 4-neighbour order is fixed so ties resolve identically on every peer.
const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

const col = (x: number): number => Math.floor(x / TILE + 0.5)

/** True when a circle overlaps the open box (touching does not count). */
const overlaps = (
  x: number,
  z: number,
  r: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): boolean => {
  const ex = minX > x ? minX - x : x > maxX ? x - maxX : 0
  const ez = minZ > z ? minZ - z : z > maxZ ? z - maxZ : 0
  if (r > 0) return ex * ex + ez * ez < r * r
  return minX < x && x < maxX && minZ < z && z < maxZ
}

/** Liang–Barsky: does the segment a→b pass through the interior of the box? */
const crosses = (
  ax: number,
  az: number,
  bx: number,
  bz: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): boolean => {
  if (!(minX < maxX && minZ < maxZ)) return false
  let t0 = 0
  let t1 = 1
  const dx = bx - ax
  const dz = bz - az
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q > 0
    const t = q / p
    if (p < 0) {
      if (t > t1) return false
      if (t > t0) t0 = t
    } else {
      if (t < t0) return false
      if (t < t1) t1 = t
    }
    return true
  }
  return clip(-dx, ax - minX) && clip(dx, maxX - ax) && clip(-dz, az - minZ) && clip(dz, maxZ - az) && t0 < t1
}

/** Squared distance from point p to segment a→b. */
const segDist2 = (ax: number, az: number, bx: number, bz: number, px: number, pz: number): number => {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const ex = ax + dx * t - px
  const ez = az + dz * t - pz
  return ex * ex + ez * ez
}

/** Exact swept circle (capsule) vs box test: box ⊕ disc = two slabs plus four corner discs. */
const sweepHits = (
  ax: number,
  az: number,
  bx: number,
  bz: number,
  r: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): boolean => {
  if (overlaps(ax, az, r, minX, minZ, maxX, maxZ) || overlaps(bx, bz, r, minX, minZ, maxX, maxZ)) return true
  if (crosses(ax, az, bx, bz, minX - r, minZ, maxX + r, maxZ)) return true
  if (crosses(ax, az, bx, bz, minX, minZ - r, maxX, maxZ + r)) return true
  if (r <= 0) return false
  const r2 = r * r
  return (
    segDist2(ax, az, bx, bz, minX, minZ) < r2 ||
    segDist2(ax, az, bx, bz, maxX, minZ) < r2 ||
    segDist2(ax, az, bx, bz, minX, maxZ) < r2 ||
    segDist2(ax, az, bx, bz, maxX, maxZ) < r2
  )
}

/**
 * Tile collision and path guidance for a mission grid. Tile (col,row) is centred at
 * (col*TILE, row*TILE); '#' and anything outside the grid is solid. Gates block while
 * hp > 0; callers set hp to 0 to open them and the terrain notices on its next query.
 */
export class Terrain {
  readonly gates: Gate[] = []
  readonly cols: number
  readonly rows: number
  private readonly solid: Uint8Array
  /** Gate index + 1 per tile, 0 when the tile has no gate. */
  private readonly gateIndex: Int32Array
  private readonly live: Uint8Array
  private readonly fields = new Map<string, Int32Array>()
  private readonly queue: Int32Array

  constructor(mission: Mission) {
    const grid = mission.grid
    this.rows = grid.length
    let cols = 0
    for (const line of grid) if (line.length > cols) cols = line.length
    this.cols = cols
    const n = cols * this.rows
    this.solid = new Uint8Array(n).fill(SOLID)
    this.gateIndex = new Int32Array(n)
    this.queue = new Int32Array(n)
    for (let r = 0; r < this.rows; r++) {
      const line = grid[r] ?? ''
      for (let c = 0; c < line.length; c++) if (line[c] !== '#') this.solid[r * cols + c] = 0
    }
    for (let r = 0; r < this.rows; r++) {
      const line = grid[r] ?? ''
      for (let c = 0; c < line.length; c++) {
        if (line[c] !== 'G') continue
        // A gate spans the corridor: walls left/right mean the corridor runs along Z,
        // so the gate's long side lies along X.
        const sideWalls = this.wall(c - 1, r) || this.wall(c + 1, r)
        const endWalls = this.wall(c, r - 1) || this.wall(c, r + 1)
        this.gates.push({
          x: c * TILE,
          z: r * TILE,
          alongX: sideWalls || !endWalls,
          hp: GATE_HP,
          maxHp: GATE_HP,
        })
        this.gateIndex[r * cols + c] = this.gates.length
      }
    }
    this.live = new Uint8Array(this.gates.length).fill(1)
  }

  /** Slide a body by (dx,dz) without letting a circle of `radius` enter walls or live gates. */
  move(body: Point, dx: number, dz: number, radius: number): void {
    this.depenetrate(body, radius)
    const len = Math.sqrt(dx * dx + dz * dz)
    if (!(len > 0)) return
    // Sub-steps no longer than the radius (and at most 1/4 of a gate's thickness when tiny)
    // so a fast body can never skip across a thin obstacle.
    const step = radius > 0.25 ? (radius < HALF ? radius : HALF) : 0.25
    let n = Math.ceil(len / step)
    if (n > 256) n = 256
    const sx = dx / n
    const sz = dz / n
    for (let i = 0; i < n; i++) {
      body.x += this.advance(body.x, body.z, sx, radius, true)
      body.z += this.advance(body.x, body.z, sz, radius, false)
    }
  }

  /** True when a circle at (x,z) overlaps a wall or a live gate. */
  blocked(x: number, z: number, radius: number): boolean {
    const r = radius > 0 ? radius : 0
    const c0 = col(x - r)
    const c1 = col(x + r)
    const r0 = col(z - r)
    const r1 = col(z + r)
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        if (this.wall(c, row)) {
          const cx = c * TILE
          const cz = row * TILE
          if (overlaps(x, z, r, cx - HALF, cz - HALF, cx + HALF, cz + HALF)) return true
          continue
        }
        const g = this.liveGate(c, row)
        if (g && this.overlapsGate(x, z, r, g)) return true
      }
    }
    return false
  }

  /** The first live gate (grid order) overlapped by a circle at (x,z). */
  gateAt(x: number, z: number, radius: number): Gate | undefined {
    const r = radius > 0 ? radius : 0
    let best: Gate | undefined
    let bestIndex = 0
    for (let row = col(z - r); row <= col(z + r); row++) {
      for (let c = col(x - r); c <= col(x + r); c++) {
        const idx = this.gateIndexAt(c, row)
        const g = idx > 0 ? this.gates[idx - 1] : undefined
        if (g && g.hp > 0 && this.overlapsGate(x, z, r, g) && (!best || idx < bestIndex)) {
          best = g
          bestIndex = idx
        }
      }
    }
    return best
  }

  /** True when a circle of `radius` can travel in a straight line from `from` to `to`. */
  clear(from: Point, to: Point, radius: number, targetGate?: Gate): boolean {
    const r = radius > 0 ? radius : 0
    const dx = to.x - from.x
    const dz = to.z - from.z
    const len = Math.sqrt(dx * dx + dz * dz)
    // Walk the segment in chunks of at most one tile and test the tiles around each chunk.
    let n = Math.ceil(len / TILE)
    if (n < 1) n = 1
    let ax = from.x
    let az = from.z
    for (let i = 1; i <= n; i++) {
      const bx = i === n ? to.x : from.x + (dx * i) / n
      const bz = i === n ? to.z : from.z + (dz * i) / n
      const c0 = col((ax < bx ? ax : bx) - r)
      const c1 = col((ax > bx ? ax : bx) + r)
      const r0 = col((az < bz ? az : bz) - r)
      const r1 = col((az > bz ? az : bz) + r)
      for (let row = r0; row <= r1; row++) {
        for (let c = c0; c <= c1; c++) {
          const cx = c * TILE
          const cz = row * TILE
          if (this.wall(c, row)) {
            if (sweepHits(ax, az, bx, bz, r, cx - HALF, cz - HALF, cx + HALF, cz + HALF)) return false
            continue
          }
          const g = this.liveGate(c, row)
          if (g && g !== targetGate) {
            const hx = g.alongX ? HALF : GATE_HALF
            const hz = g.alongX ? GATE_HALF : HALF
            if (sweepHits(ax, az, bx, bz, r, g.x - hx, g.z - hz, g.x + hx, g.z + hz)) return false
          }
        }
      }
      ax = bx
      az = bz
    }
    return true
  }

  /**
   * Where to head next to reach `to`: `to` itself when the straight path is clear, otherwise
   * the furthest visible tile centre along the grid flow field, or undefined when unreachable.
   */
  waypoint(from: Point, to: Point, radius: number): Point | undefined {
    if (this.clear(from, to, radius)) return { x: to.x, z: to.z }
    const field = this.field(col(to.x), col(to.z), radius)
    if (!field) return undefined
    const cols = this.cols
    let start = this.tileOf(col(from.x), col(from.z))
    if (start < 0 || field[start]! < 0) {
      // The body straddles a tile edge or hugs a wall: start from the best neighbour it can see.
      start = -1
      const fc = col(from.x)
      const fr = col(from.z)
      let best = -1
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const t = this.tileOf(fc + dc, fr + dr)
          if (t < 0) continue
          const d = field[t]!
          if (d < 0 || (best >= 0 && d >= best)) continue
          if (!this.clear(from, this.centre(t), radius)) continue
          best = d
          start = t
        }
      }
      if (start < 0) return undefined
    }
    // Follow the flow field downhill and aim at the furthest tile centre still in view.
    const home = this.centre(start)
    let pick: Point | undefined = this.clear(from, home, radius) ? home : undefined
    let first: Point | undefined
    let cur = start
    for (let k = 0; k < LOOKAHEAD && field[cur]! > 0; k++) {
      const d = field[cur]!
      const c = cur % cols
      const r = (cur - c) / cols
      let next = -1
      for (const [oc, orow] of NEIGHBOURS) {
        const t = this.tileOf(c + oc, r + orow)
        if (t >= 0 && field[t] === d - 1) {
          next = t
          break
        }
      }
      if (next < 0) break
      cur = next
      const p = this.centre(cur)
      first ??= p
      if (this.clear(from, p, radius)) pick = p
    }
    // Sitting on the start centre with nothing further in view: step to the next tile anyway.
    if (pick === home || !pick) {
      const ex = from.x - home.x
      const ez = from.z - home.z
      if (first && (!pick || ex * ex + ez * ez < 0.01)) return first
      return home
    }
    return pick
  }

  // ---- internals ----

  private wall(c: number, r: number): boolean {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return true
    return this.solid[r * this.cols + c] === SOLID
  }

  private tileOf(c: number, r: number): number {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1
    return r * this.cols + c
  }

  private centre(t: number): Point {
    const c = t % this.cols
    return { x: c * TILE, z: ((t - c) / this.cols) * TILE }
  }

  private gateIndexAt(c: number, r: number): number {
    const t = this.tileOf(c, r)
    return t < 0 ? 0 : this.gateIndex[t]!
  }

  private liveGate(c: number, r: number): Gate | undefined {
    const idx = this.gateIndexAt(c, r)
    const g = idx > 0 ? this.gates[idx - 1] : undefined
    return g && g.hp > 0 ? g : undefined
  }

  private overlapsGate(x: number, z: number, r: number, g: Gate): boolean {
    const hx = g.alongX ? HALF : GATE_HALF
    const hz = g.alongX ? GATE_HALF : HALF
    return overlaps(x, z, r, g.x - hx, g.z - hz, g.x + hx, g.z + hz)
  }

  /** Largest part of `delta` along one axis that keeps the circle free. */
  private advance(x: number, z: number, delta: number, r: number, alongX: boolean): number {
    if (delta === 0) return 0
    const free = (d: number): boolean => !(alongX ? this.blocked(x + d, z, r) : this.blocked(x, z + d, r))
    if (free(delta)) return delta
    let lo = 0
    let hi = 1
    for (let i = 0; i < REFINE; i++) {
      const mid = (lo + hi) / 2
      if (free(delta * mid)) lo = mid
      else hi = mid
    }
    return delta * lo
  }

  /** Push a body that already overlaps something back into free space. */
  private depenetrate(body: Point, radius: number): void {
    const r = radius > 0 ? radius : 0
    for (let iter = 0; iter < 4 && this.blocked(body.x, body.z, r); iter++) {
      const c0 = col(body.x - r)
      const c1 = col(body.x + r)
      const r0 = col(body.z - r)
      const r1 = col(body.z + r)
      for (let row = r0; row <= r1; row++) {
        for (let c = c0; c <= c1; c++) {
          let hx = HALF
          let hz = HALF
          let cx = c * TILE
          let cz = row * TILE
          if (!this.wall(c, row)) {
            const g = this.liveGate(c, row)
            if (!g) continue
            hx = g.alongX ? HALF : GATE_HALF
            hz = g.alongX ? GATE_HALF : HALF
            cx = g.x
            cz = g.z
          }
          this.pushOut(body, r, cx - hx, cz - hz, cx + hx, cz + hz)
        }
      }
    }
  }

  private pushOut(body: Point, r: number, minX: number, minZ: number, maxX: number, maxZ: number): void {
    if (!overlaps(body.x, body.z, r, minX, minZ, maxX, maxZ)) return
    const px = body.x < minX ? minX : body.x > maxX ? maxX : body.x
    const pz = body.z < minZ ? minZ : body.z > maxZ ? maxZ : body.z
    const ex = body.x - px
    const ez = body.z - pz
    const d2 = ex * ex + ez * ez
    const skin = 1e-6
    if (d2 > 0) {
      const d = Math.sqrt(d2)
      const k = (r - d + skin) / d
      body.x += ex * k
      body.z += ez * k
      return
    }
    // Centre inside the box: leave through the nearest face.
    const left = body.x - minX
    const right = maxX - body.x
    const down = body.z - minZ
    const up = maxZ - body.z
    const m = Math.min(left, right, down, up)
    if (m === left) body.x = minX - r - skin
    else if (m === right) body.x = maxX + r + skin
    else if (m === down) body.z = minZ - r - skin
    else body.z = maxZ + r + skin
  }

  /** Signature of open gates; any change since the last query drops every cached field. */
  private syncGates(): void {
    let changed = false
    for (let i = 0; i < this.gates.length; i++) {
      const alive = this.gates[i]!.hp > 0 ? 1 : 0
      if (alive !== this.live[i]) {
        this.live[i] = alive
        changed = true
      }
    }
    if (changed) this.fields.clear()
  }

  /** BFS distance field (in tiles, -1 unreachable) toward a goal tile, cached per goal and radius. */
  private field(gc: number, gr: number, radius: number): Int32Array | undefined {
    this.syncGates()
    const goal = this.tileOf(gc, gr)
    if (goal < 0) return undefined
    const key = `${goal}:${radius}`
    const cached = this.fields.get(key)
    if (cached) {
      // Refresh recency so hot goals survive eviction.
      this.fields.delete(key)
      this.fields.set(key, cached)
      return cached
    }
    const cols = this.cols
    const dist = new Int32Array(cols * this.rows).fill(-1)
    const q = this.queue
    let head = 0
    let tail = 0
    const open = (t: number): boolean => {
      const c = t % cols
      return !this.blocked(c * TILE, ((t - c) / cols) * TILE, radius)
    }
    if (this.solid[goal] !== SOLID) {
      // The goal tile seeds the field even when it holds a live gate, so attackers can reach it.
      dist[goal] = 0
      q[tail++] = goal
    } else {
      // Target embedded in a wall: seed the open tiles touching it.
      for (const [oc, orow] of NEIGHBOURS) {
        const t = this.tileOf(gc + oc, gr + orow)
        if (t >= 0 && open(t)) {
          dist[t] = 0
          q[tail++] = t
        }
      }
    }
    while (head < tail) {
      const t = q[head++]!
      const c = t % cols
      const r = (t - c) / cols
      const d = dist[t]! + 1
      for (const [oc, orow] of NEIGHBOURS) {
        const n = this.tileOf(c + oc, r + orow)
        if (n < 0 || dist[n] !== -1 || !open(n)) continue
        dist[n] = d
        q[tail++] = n
      }
    }
    if (tail === 0) return undefined
    if (this.fields.size >= CACHE) {
      const oldest = this.fields.keys().next().value
      if (oldest !== undefined) this.fields.delete(oldest)
    }
    this.fields.set(key, dist)
    return dist
  }
}
