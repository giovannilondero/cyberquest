import { mobNames, type Models } from './baku.ts'
// Biomechanical alien monsters for the top-down arena.
//
// Every kind is a procedural rig of a few rigid parts (carapace, limbs,
// jaws, tendrils). All parts of a kind are merged into one InstancedMesh with
// one instance per creature; each part copy reads its matrix from a small float
// texture, so every kind costs one draw (and one shadow draw) regardless of count.
// Poses (IK legs, gaits, charge-up, recoil, spawn/death dissolve) are
// computed on the CPU per frame and streamed as instance matrices; surface
// detail, glowing weak spots and hit flashes are done in the shader.

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DynamicDrawUsage,
  FloatType,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  NearestFilter,
  RGBAFormat,
  Vector3,
  type Scene,
} from 'three'
import { guardian } from '../sim/guardians.ts'
import { forgeRig, eclipseRig } from './monsters/special.ts'
import { bossRig } from './monsters/bosses.ts'
import { bruteRig } from './monsters/brute.ts'
import { crawlerRig } from './monsters/crawler.ts'
import { mortarRig } from './monsters/mortar.ts'
import { GroundFx } from './monsters/ground.ts'
import {
  PALETTES,
  BONE_ROW,
  createMonsterMaterial,
  type KindId,
  type MapId,
  type MonsterMaterial,
} from './monsters/material.ts'
import { reaperRig } from './monsters/reaper.ts'
import { at, clamp01, scratchFor, type PoseCtx, type Rig } from './monsters/rig.ts'
import { sniperRig } from './monsters/sniper.ts'
import { spitterRig } from './monsters/spitter.ts'
import { swarmRig } from './monsters/swarm.ts'
import { wispRig } from './monsters/wisp.ts'

export type MonsterKind = KindId
export type MonsterMap = MapId

export interface EnemyView {
  id: number
  kind: MonsterKind
  x: number
  z: number
  /** radians around +Y, 0 faces +Z */
  yaw: number
  /** hit radius in world units */
  radius: number
  /** hit flash 0..1 */
  flash: number
  /** attack charge-up 0..1 */
  charge: number
}

type GroundPositions = readonly { x: number; z: number }[]

export interface Monsters {
  /**
   * `visible(x, z, radius)` limits posing and drawing to creatures that can show on
   * screen or cast a shadow into it; the rest only keep their gait clocks running.
   */
  update(
    enemies: readonly EnemyView[],
    time: number,
    pilots?: GroundPositions,
    visible?: (x: number, z: number, radius: number) => boolean,
  ): void
  dispose(): void
}

export const mobRigs = {
  crawler: crawlerRig,
  spitter: spitterRig,
  brute: bruteRig,
  wisp: wispRig,
  reaper: reaperRig,
  sniper: sniperRig,
  mortar: mortarRig,
  swarm: swarmRig,
} satisfies Record<Exclude<MonsterKind, 'boss'>, (models?: Models) => Rig>
const KINDS: readonly MonsterKind[] = [...mobNames, 'boss']
/** Kinds that fly: soft, small shadows and a stronger lean into turns. */
const FLIERS: ReadonlySet<MonsterKind> = new Set(['wisp', 'swarm'])
const SPAWN_TIME = 0.4
// The boss breaks apart on the final pulse of the reactor.
const deathDuration = (kind: MonsterKind) => (kind === 'boss' ? 1.65 : 0.5)
const MOB_CAP = 110
const BOSS_CAP = 4
/**
 * Floating origin: instance matrices are float32 on the GPU, so creatures
 * far from the world origin (campaign maps) would jitter. Meshes are placed
 * at a coarse anchor near the horde and instances are written relative to
 * it; three.js composes anchor and camera in float64 on the CPU.
 */
const ANCHOR_GRID = 64

// ------------------------------------------------------------------ batch ---

/**
 * Every part of `rig` in one geometry. Copy `c` of part `p` is bone
 * `sum(count of parts before p) + c`; `aBone` holds (bone, casts a shadow).
 */
function mergeRig(rig: Rig): { geometry: BufferGeometry; bones: number } {
  let vertices = 0
  let indices = 0
  let bones = 0
  for (const part of rig.parts) {
    const n = part.geometry.getAttribute('position').count
    vertices += n * part.count
    indices += (part.geometry.index?.count ?? n) * part.count
    bones += part.count
  }
  const position = new Float32Array(vertices * 3)
  const normal = new Float32Array(vertices * 3)
  const tag = new Float32Array(vertices * 3)
  const bone = new Float32Array(vertices * 2)
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices)
  let v = 0
  let i = 0
  let b = 0
  for (const part of rig.parts) {
    const g = part.geometry
    const P = g.getAttribute('position')
    const N = g.getAttribute('normal')
    const A = g.getAttribute('aPart')
    const I = g.index
    const n = P.count
    const casts = part.shadow !== false ? 1 : 0
    for (let c = 0; c < part.count; c++, b++) {
      for (let k = 0; k < n; k++) {
        const o = (v + k) * 3
        position[o] = P.getX(k)
        position[o + 1] = P.getY(k)
        position[o + 2] = P.getZ(k)
        if (N) {
          normal[o] = N.getX(k)
          normal[o + 1] = N.getY(k)
          normal[o + 2] = N.getZ(k)
        }
        if (A) {
          tag[o] = A.getX(k)
          tag[o + 1] = A.getY(k)
          tag[o + 2] = A.getZ(k)
        }
        bone[(v + k) * 2] = b
        bone[(v + k) * 2 + 1] = casts
      }
      if (I) for (let k = 0; k < I.count; k++) index[i++] = v + I.getX(k)
      else for (let k = 0; k < n; k++) index[i++] = v + k
      v += n
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setAttribute('normal', new BufferAttribute(normal, 3))
  geometry.setAttribute('aPart', new BufferAttribute(tag, 3))
  geometry.setAttribute('aBone', new BufferAttribute(bone, 2))
  geometry.setIndex(new BufferAttribute(index, 1))
  return { geometry, bones }
}

class Batch {
  readonly mesh: InstancedMesh
  private readonly fx: InstancedBufferAttribute
  /** Four RGBA texels (a column-major matrix) per part copy, creature after creature. */
  private readonly bones: DataTexture
  private readonly matrices: Float32Array
  private readonly stride: number
  private readonly scratch: Matrix4[][]
  private readonly world = new Matrix4()
  private n = 0
  readonly rig: Rig
  readonly mat: MonsterMaterial
  readonly cap: number

  constructor(scene: Scene, rig: Rig, mat: MonsterMaterial, cap: number, name: string) {
    this.rig = rig
    this.mat = mat
    this.cap = cap
    this.scratch = scratchFor(rig)
    const { geometry, bones } = mergeRig(rig)
    this.stride = bones * 16
    const rows = Math.ceil((bones * 4 * cap) / BONE_ROW)
    this.matrices = new Float32Array(BONE_ROW * 4 * rows)
    this.bones = new DataTexture(this.matrices, BONE_ROW, rows, RGBAFormat, FloatType)
    this.bones.magFilter = this.bones.minFilter = NearestFilter
    this.bones.generateMipmaps = false
    this.bones.needsUpdate = true
    mat.bones.value = this.bones
    mat.stride.value = bones * 4
    this.fx = new InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(DynamicDrawUsage)
    geometry.setAttribute('instFx', this.fx)
    const mesh = new InstancedMesh(geometry, mat.material, cap)
    mesh.customDepthMaterial = mat.depth
    mesh.frustumCulled = false
    mesh.castShadow = rig.parts.some((part) => part.shadow !== false)
    mesh.receiveShadow = true
    mesh.count = 0
    mesh.visible = false
    mesh.name = `monster-${name}`
    scene.add(mesh)
    this.mesh = mesh
  }

  begin(): void {
    this.n = 0
  }

  add(ctx: PoseCtx, root: Matrix4, flash: number, charge: number, seed: number, dissolve: number): void {
    if (this.n >= this.cap) return
    this.rig.pose(ctx, this.scratch)
    const parts = this.rig.parts
    let offset = this.n * this.stride
    for (let p = 0; p < parts.length; p++) {
      const count = at(parts, p).count
      const locals = at(this.scratch, p)
      for (let i = 0; i < count; i++) {
        this.world.multiplyMatrices(root, at(locals, i)).toArray(this.matrices, offset)
        offset += 16
      }
    }
    this.fx.setXYZW(this.n, flash, charge, seed, dissolve)
    this.n++
  }

  end(time: number, ax: number, az: number): void {
    this.mat.time.value = time
    const mesh = this.mesh
    mesh.count = this.n
    // empty batches skip their draw and shadow passes, and their uploads
    mesh.visible = this.n > 0
    mesh.position.set(ax, 0, az)
    if (this.n === 0) return
    // upload only the rows in use
    const row = BONE_ROW * 4
    this.bones.clearUpdateRanges()
    for (let start = 0; start < this.n * this.stride; start += row) this.bones.addUpdateRange(start, row)
    this.bones.needsUpdate = true
    this.fx.clearUpdateRanges()
    this.fx.addUpdateRange(0, this.n * 4)
    this.fx.needsUpdate = true
  }

  dispose(scene: Scene): void {
    scene.remove(this.mesh)
    this.mesh.dispose()
    this.mesh.geometry.dispose()
    for (const p of this.rig.parts) p.geometry.dispose()
    this.bones.dispose()
    this.mat.material.dispose()
    this.mat.depth.dispose()
  }
}

// ----------------------------------------------------------------- tracks ---

interface Track {
  id: number
  kind: MonsterKind
  seed: number
  x: number
  z: number
  yaw: number
  radius: number
  flash: number
  charge: number
  vx: number
  vz: number
  /** smoothed world acceleration */
  ax: number
  az: number
  /** displayed charge, eased so telegraphs never pop */
  shown: number
  /** hit flinch impulse, decays to 0 */
  hit: number
  turn: number
  gait: number
  recoil: number
  born: number
  /** -1 while alive, else time of disappearance */
  died: number
  stamp: number
}

function seedOf(id: number): number {
  let h = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

function wrapAngle(a: number): number {
  return a - Math.round(a / (Math.PI * 2)) * Math.PI * 2
}

// ----------------------------------------------------------------- facade ---

function rigFor(kind: MonsterKind, map: MonsterMap, models?: Models, mission?: number): Rig {
  const special = guardian(mission)
  return kind === 'boss'
    ? special === 'forge'
      ? forgeRig()
      : special === 'eclipse'
        ? eclipseRig()
        : bossRig(map, models)
    : mobRigs[kind](models)
}

/** Builds the rigs `createMonsters` needs one per step, so a caller can spread the work over time. */
export function* monsterRigs(
  map: MonsterMap,
  models?: Models,
  mission?: number,
): Generator<void, Map<MonsterKind, Rig>, undefined> {
  const rigs = new Map<MonsterKind, Rig>()
  for (const kind of KINDS) {
    yield
    rigs.set(kind, rigFor(kind, map, models, mission))
  }
  return rigs
}

export function createMonsters(
  scene: Scene,
  map: MonsterMap,
  models?: Models,
  mission?: number,
  rigs?: ReadonlyMap<MonsterKind, Rig>,
): Monsters {
  const special = guardian(mission)
  const batches = new Map<MonsterKind, Batch>()
  const glow = new Map<MonsterKind, Color>()
  for (const kind of KINDS) {
    const rig = rigs?.get(kind) ?? rigFor(kind, map, models, mission)
    const mat = createMonsterMaterial(map, kind, rig.detail)
    batches.set(kind, new Batch(scene, rig, mat, kind === 'boss' ? BOSS_CAP : MOB_CAP, kind))
    glow.set(kind, new Color(PALETTES[map].glow[kind]))
  }
  const ground = new GroundFx(scene, MOB_CAP * 4 + BOSS_CAP)
  const tracks = new Map<number, Track>()
  const root = new Matrix4()
  const tilt = new Matrix4()
  const scaleV = new Vector3()
  let anchorX = 0
  let anchorZ = 0
  const hovers = special ? special === 'eclipse' : map === 'abyss'
  const ctx: PoseCtx = {
    t: 0,
    dt: 0,
    seed: 0,
    gait: 0,
    move: 0,
    speed: 0,
    dirX: 0,
    dirZ: 1,
    turn: 0,
    charge: 0,
    flash: 0,
    recoil: 0,
    death: 0,
  }
  let last = Number.NaN
  let frame = 0
  let disposed = false

  function ingest(e: EnemyView, time: number, dt: number): void {
    let tr = tracks.get(e.id)
    if (!tr || tr.kind !== e.kind) {
      tr = {
        id: e.id,
        kind: e.kind,
        seed: seedOf(e.id),
        x: e.x,
        z: e.z,
        yaw: e.yaw,
        radius: e.radius,
        flash: 0,
        charge: 0,
        vx: 0,
        vz: 0,
        ax: 0,
        az: 0,
        shown: 0,
        hit: 0,
        turn: 0,
        gait: seedOf(e.id + 7),
        recoil: 0,
        born: time,
        died: -1,
        stamp: frame,
      }
      tracks.set(e.id, tr)
    }
    if (tr.died >= 0) {
      tr.died = -1
      tr.born = time - SPAWN_TIME * 0.5
    }
    if (dt > 0) {
      const dx = e.x - tr.x
      const dz = e.z - tr.z
      const k = 1 - Math.exp(-dt * 10)
      if (dx * dx + dz * dz > 16) {
        tr.vx = 0
        tr.vz = 0
        tr.ax = 0
        tr.az = 0
      } else {
        const pvx = tr.vx
        const pvz = tr.vz
        tr.vx += (dx / dt - tr.vx) * k
        tr.vz += (dz / dt - tr.vz) * k
        const ka = 1 - Math.exp(-dt * 6)
        tr.ax += ((tr.vx - pvx) / dt - tr.ax) * ka
        tr.az += ((tr.vz - pvz) / dt - tr.az) * ka
      }
      tr.turn += (wrapAngle(e.yaw - tr.yaw) / dt - tr.turn) * k
      if (tr.charge > 0.35 && e.charge < tr.charge - 0.2) {
        tr.recoil = 1
        tr.shown = clamp01(e.charge)
      }
      tr.recoil *= Math.exp(-dt * 5)
      if (e.flash > tr.flash + 0.25) tr.hit = Math.min(1, tr.hit + e.flash)
      tr.hit *= Math.exp(-dt * 7)
      // rise fast, fall a little slower; a released shot is caught by recoil
      tr.shown += (clamp01(e.charge) - tr.shown) * (1 - Math.exp(-dt * (e.charge > tr.shown ? 22 : 12)))
    } else if (tr.stamp === frame) {
      tr.shown = clamp01(e.charge)
    }
    tr.x = e.x
    tr.z = e.z
    tr.yaw = e.yaw
    tr.radius = e.radius
    tr.flash = e.flash
    tr.charge = e.charge
    tr.stamp = frame
  }

  function update(
    enemies: readonly EnemyView[],
    time: number,
    pilots?: GroundPositions,
    visible?: (x: number, z: number, radius: number) => boolean,
  ): void {
    if (disposed) return
    if (Number.isNaN(last)) last = time
    if (time < last) {
      // clock went backwards (restart / rewind): shift remembered times
      const shift = time - last
      for (const tr of tracks.values()) {
        tr.born += shift
        if (tr.died >= 0) tr.died += shift
      }
      last = time
    }
    const dt = Math.min(0.1, time - last)
    last = time
    frame++

    for (const e of enemies) ingest(e, time, dt)
    for (const [id, tr] of tracks) {
      if (tr.stamp === frame) continue
      if (tr.died < 0) {
        tr.died = time
        tr.stamp = frame
      } else if (time - tr.died > deathDuration(tr.kind)) {
        tracks.delete(id)
      }
    }

    // re-anchor only when the horde drifts far, so the origin rarely moves
    if (tracks.size > 0) {
      let sx = 0
      let sz = 0
      for (const tr of tracks.values()) {
        sx += tr.x
        sz += tr.z
      }
      sx /= tracks.size
      sz /= tracks.size
      if (Math.abs(sx - anchorX) > ANCHOR_GRID * 2 || Math.abs(sz - anchorZ) > ANCHOR_GRID * 2) {
        anchorX = Math.round(sx / ANCHOR_GRID) * ANCHOR_GRID
        anchorZ = Math.round(sz / ANCHOR_GRID) * ANCHOR_GRID
      }
    }

    for (const b of batches.values()) b.begin()
    ground.begin(time, anchorX, anchorZ)

    for (const tr of tracks.values()) {
      const batch = batches.get(tr.kind)
      if (!batch) continue
      const rig = batch.rig
      const sc = tr.radius / rig.nominalRadius
      const dying = tr.died >= 0
      const death = dying ? clamp01((time - tr.died) / deathDuration(tr.kind)) : 0
      const spawn = clamp01((time - tr.born) / SPAWN_TIME)

      // local-space locomotion
      const cy = Math.cos(tr.yaw)
      const sy = Math.sin(tr.yaw)
      const speed = Math.hypot(tr.vx, tr.vz) / sc
      if (!dying && dt > 0) tr.gait += (dt * speed) / rig.strideLen
      // Off screen: no pose, no instance, no ground decal (telegraphs reach 1.8 radii).
      if (visible && !visible(tr.x, tr.z, tr.radius * 2.5)) continue
      if (speed > 1e-3) {
        // inverse yaw rotation of world velocity
        ctx.dirX = (tr.vx * cy - tr.vz * sy) / (speed * sc)
        ctx.dirZ = (tr.vx * sy + tr.vz * cy) / (speed * sc)
      }
      const moveT = dying ? 0 : clamp01((speed - 0.05) / 0.6)

      ctx.t = time
      ctx.dt = dt
      ctx.seed = tr.seed
      ctx.gait = tr.gait
      ctx.move = moveT * moveT * (3 - 2 * moveT)
      ctx.speed = dying ? 0 : speed
      ctx.turn = dying ? 0 : tr.turn
      ctx.charge = dying ? 0 : clamp01(tr.shown)
      ctx.flash = tr.flash
      ctx.recoil = tr.recoil
      ctx.death = death

      const shrink = (1 - 0.25 * death) * (0.6 + 0.4 * spawn)
      // whole-body weight shift: lean into acceleration, bank into turns
      // (centripetal = yaw rate × speed) and flinch back from hits
      const flier = FLIERS.has(tr.kind)
      const big = tr.kind === 'boss' ? 0.35 : 1
      const accF = (tr.ax * sy + tr.az * cy) / sc
      const lim = flier ? 0.3 : 0.09 * big
      const lean = dying ? 0 : Math.max(-lim, Math.min(lim, accF * (flier ? 0.03 : 0.012) * big))
      const bank = dying ? 0 : Math.max(-lim, Math.min(lim, -tr.turn * speed * (flier ? 0.05 : 0.012) * big))
      const hit = dying ? 0 : tr.hit * big
      root.makeRotationY(tr.yaw)
      root.scale(scaleV.setScalar(sc * shrink))
      tilt.makeRotationX(lean - hit * 0.12)
      root.multiply(tilt)
      tilt.makeRotationZ(bank)
      root.multiply(tilt)
      tilt.makeTranslation(0, 0, -hit * 0.07)
      root.multiply(tilt)
      root.setPosition(tr.x - anchorX, 0, tr.z - anchorZ)

      const flash = Math.max(clamp01(tr.flash), dying ? 1 - death * 1.6 : 0)
      const erosion = tr.kind === 'boss' ? death ** 3 : death
      const dissolve = dying ? 0.05 + erosion * 0.95 : (1 - spawn) * 0.95
      batch.add(ctx, root, flash, ctx.charge, tr.seed, dissolve)

      const hover = flier || (tr.kind === 'boss' && hovers)
      const vis = (1 - death) * spawn
      ground.shadowAt(tr.x, tr.z, tr.radius * (hover ? 1.0 : 1.35), vis * (hover ? 0.55 : 0.9))
      const g = glow.get(tr.kind)
      if (g && !dying)
        ground.telegraph(tr.x, tr.z, tr.radius * (tr.kind === 'swarm' ? 1.8 : 1.35), ctx.charge, g)
    }

    for (const b of batches.values()) b.end(time, anchorX, anchorZ)
    if (pilots) for (const pilot of pilots) ground.shadowAt(pilot.x, pilot.z, 1.55, 1.3)
    ground.end()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    for (const b of batches.values()) b.dispose(scene)
    batches.clear()
    ground.dispose()
    tracks.clear()
  }

  return { update, dispose }
}
