import { TILE, type Mission } from '../../mission.ts'
import { finish, type Job } from '../slice.ts'

/**
 * Rasterised analysis of a mission grid. Every sample knows its signed distance to the
 * walkable/solid boundary (metres, positive inside solid) and its clearance towards the
 * north (−z, away from the camera) so tall geometry never hides a walkable tile.
 */
export interface Field {
  readonly cols: number
  readonly rows: number
  /** world rectangle covered by the raster, including the outer margin */
  readonly x0: number
  readonly z0: number
  readonly x1: number
  readonly z1: number
  readonly res: number
  readonly nx: number
  readonly nz: number
  /** signed distance in metres (+ inside solid) */
  readonly sd: Float32Array
  /** distance in metres to the nearest walkable sample to the north (0 on floor) */
  readonly north: Float32Array
  solidCell(col: number, row: number): boolean
  sdAt(x: number, z: number): number
  northAt(x: number, z: number): number
}

export const MARGIN = 30

export function analyse(mission: Mission, res = 0.5): Field {
  return finish(analyseJob(mission, res))
}

/** `analyse` as a resumable job (see slice.ts): it pauses between passes. */
export function* analyseJob(mission: Mission, res = 0.5): Job<Field> {
  const grid = mission.grid
  const rows = grid.length
  const cols = Math.max(1, ...grid.map((r) => r.length))
  const half = TILE / 2
  const x0 = -half - MARGIN
  const z0 = -half - MARGIN
  const x1 = (cols - 1) * TILE + half + MARGIN
  const z1 = (rows - 1) * TILE + half + MARGIN
  const nx = Math.round((x1 - x0) / res) + 1
  const nz = Math.round((z1 - z0) / res) + 1
  const solidCell = (c: number, r: number): boolean => {
    if (r < 0 || r >= rows || c < 0 || c >= cols) return true
    const ch = grid[r]?.[c]
    return ch === undefined || ch === '#'
  }
  const n = nx * nz
  const solid = new Uint8Array(n)
  for (let j = 0; j < nz; j++) {
    if (j % 16 === 0) yield
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * res
      const z = z0 + j * res
      solid[j * nx + i] = solidCell(Math.round(x / TILE), Math.round(z / TILE)) ? 1 : 0
    }
  }
  yield
  // Two-pass chamfer distance transforms (to floor for solid samples, to solid for floor samples).
  const INF = 1e9
  const toFloor = new Float32Array(n)
  const toSolid = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    toFloor[k] = solid[k] ? INF : 0
    toSolid[k] = solid[k] ? 0 : INF
  }
  const a = res
  const d = res * Math.SQRT2
  for (const f of [toFloor, toSolid]) {
    yield
    for (let j = 0; j < nz; j++) {
      if (j % 16 === 0) yield
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        let v = f[k]!
        if (i > 0) v = Math.min(v, f[k - 1]! + a)
        if (j > 0) {
          v = Math.min(v, f[k - nx]! + a)
          if (i > 0) v = Math.min(v, f[k - nx - 1]! + d)
          if (i < nx - 1) v = Math.min(v, f[k - nx + 1]! + d)
        }
        f[k] = v
      }
    }
    yield
    for (let j = nz - 1; j >= 0; j--) {
      if (j % 16 === 0) yield
      for (let i = nx - 1; i >= 0; i--) {
        const k = j * nx + i
        let v = f[k]!
        if (i < nx - 1) v = Math.min(v, f[k + 1]! + a)
        if (j < nz - 1) {
          v = Math.min(v, f[k + nx]! + a)
          if (i < nx - 1) v = Math.min(v, f[k + nx + 1]! + d)
          if (i > 0) v = Math.min(v, f[k + nx - 1]! + d)
        }
        f[k] = v
      }
    }
  }
  yield
  const sd = new Float32Array(n)
  for (let k = 0; k < n; k++)
    sd[k] = solid[k] ? Math.min(toFloor[k]!, 200) - res / 2 : -(Math.min(toSolid[k]!, 200) - res / 2)
  // North clearance: running distance since the last walkable sample, then widened by ±1 m.
  const raw = new Float32Array(n)
  for (let i = 0; i < nx; i++) {
    if (i % 16 === 0) yield
    let run = 200
    for (let j = 0; j < nz; j++) {
      const k = j * nx + i
      run = solid[k] ? run + res : 0
      raw[k] = run
    }
  }
  yield
  const north = new Float32Array(n)
  const w = Math.max(1, Math.round(1 / res))
  for (let j = 0; j < nz; j++) {
    if (j % 16 === 0) yield
    for (let i = 0; i < nx; i++) {
      let m = 200
      for (let o = -w; o <= w; o++) {
        const ii = Math.min(nx - 1, Math.max(0, i + o))
        m = Math.min(m, raw[j * nx + ii]!)
      }
      north[j * nx + i] = m
    }
  }
  const bilinear = (arr: Float32Array, x: number, z: number): number => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / res))
    const fz = Math.min(nz - 1.001, Math.max(0, (z - z0) / res))
    const i = Math.floor(fx)
    const j = Math.floor(fz)
    const tx = fx - i
    const tz = fz - j
    const k = j * nx + i
    const v0 = arr[k]! + (arr[k + 1]! - arr[k]!) * tx
    const v1 = arr[k + nx]! + (arr[k + nx + 1]! - arr[k + nx]!) * tx
    return v0 + (v1 - v0) * tz
  }
  return {
    cols,
    rows,
    x0,
    z0,
    x1,
    z1,
    res,
    nx,
    nz,
    sd,
    north,
    solidCell,
    sdAt: (x, z) => bilinear(sd, x, z),
    northAt: (x, z) => bilinear(north, x, z),
  }
}
