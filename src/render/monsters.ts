// Biomechanical alien monsters for the top-down arena.
//
// Every kind is a procedural rig of a few rigid parts (carapace, limbs,
// jaws, tendrils). Each part is one InstancedMesh shared by all creatures of
// that kind, so the whole horde costs ~30 draw calls regardless of count.
// Poses (IK legs, gaits, charge-up, recoil, spawn/death dissolve) are
// computed on the CPU per frame and streamed as instance matrices; surface
// detail, glowing weak spots and hit flashes are done in the shader.

import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Vector3,
  type Scene,
} from 'three'
import { bossRig } from './monsters/bosses.ts'
import { bruteRig } from './monsters/brute.ts'
import { crawlerRig } from './monsters/crawler.ts'
import { GroundFx } from './monsters/ground.ts'
import {
  PALETTES,
  createMonsterMaterial,
  type KindId,
  type MapId,
  type MonsterMaterial,
} from './monsters/material.ts'
import { at, clamp01, scratchFor, type PoseCtx, type Rig } from './monsters/rig.ts'
import { spitterRig } from './monsters/spitter.ts'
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

export interface Monsters {
  update(enemies: readonly EnemyView[], time: number): void
  dispose(): void
}

const KINDS: readonly MonsterKind[] = ['crawler', 'spitter', 'brute', 'wisp', 'boss']
const SPAWN_TIME = 0.4
const DEATH_TIME = 0.5
const MOB_CAP = 110
const BOSS_CAP = 4

// ------------------------------------------------------------------ batch ---

class Batch {
  readonly meshes: InstancedMesh[] = []
  private readonly fx: InstancedBufferAttribute[] = []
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
    for (const part of rig.parts) {
      const total = cap * part.count
      const fx = new InstancedBufferAttribute(new Float32Array(total * 4), 4).setUsage(DynamicDrawUsage)
      part.geometry.setAttribute('instFx', fx)
      const mesh = new InstancedMesh(part.geometry, mat.material, total)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.frustumCulled = false
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.count = 0
      mesh.name = `monster-${name}`
      scene.add(mesh)
      this.meshes.push(mesh)
      this.fx.push(fx)
    }
  }

  begin(): void {
    this.n = 0
  }

  add(ctx: PoseCtx, root: Matrix4, flash: number, charge: number, seed: number, dissolve: number): void {
    if (this.n >= this.cap) return
    this.rig.pose(ctx, this.scratch)
    const parts = this.rig.parts
    for (let p = 0; p < parts.length; p++) {
      const count = at(parts, p).count
      const mesh = at(this.meshes, p)
      const fx = at(this.fx, p)
      const locals = at(this.scratch, p)
      const arr = mesh.instanceMatrix.array
      for (let i = 0; i < count; i++) {
        const idx = this.n * count + i
        this.world.multiplyMatrices(root, at(locals, i)).toArray(arr, idx * 16)
        fx.setXYZW(idx, flash, charge, seed, dissolve)
      }
    }
    this.n++
  }

  end(time: number): void {
    this.mat.time.value = time
    const parts = this.rig.parts
    for (let p = 0; p < parts.length; p++) {
      const mesh = at(this.meshes, p)
      mesh.count = this.n * at(parts, p).count
      mesh.instanceMatrix.needsUpdate = true
      at(this.fx, p).needsUpdate = true
    }
  }

  dispose(scene: Scene): void {
    for (const m of this.meshes) {
      scene.remove(m)
      m.dispose()
    }
    for (const p of this.rig.parts) p.geometry.dispose()
    this.mat.material.dispose()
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

export function createMonsters(scene: Scene, map: MonsterMap): Monsters {
  const rigs: Record<MonsterKind, () => Rig> = {
    crawler: crawlerRig,
    spitter: spitterRig,
    brute: bruteRig,
    wisp: wispRig,
    boss: () => bossRig(map),
  }
  const batches = new Map<MonsterKind, Batch>()
  const glow = new Map<MonsterKind, Color>()
  for (const kind of KINDS) {
    const rig = rigs[kind]()
    const mat = createMonsterMaterial(map, kind, rig.detail)
    batches.set(kind, new Batch(scene, rig, mat, kind === 'boss' ? BOSS_CAP : MOB_CAP, kind))
    glow.set(kind, new Color(PALETTES[map].glow[kind]))
  }
  const ground = new GroundFx(scene, MOB_CAP * 4 + BOSS_CAP)
  const tracks = new Map<number, Track>()
  const root = new Matrix4()
  const scaleV = new Vector3()
  const hovers = map === 'abyss'
  const ctx: PoseCtx = {
    t: 0,
    dt: 0,
    seed: 0,
    gait: 0,
    move: 0,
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
      } else {
        tr.vx += (dx / dt - tr.vx) * k
        tr.vz += (dz / dt - tr.vz) * k
      }
      tr.turn += (wrapAngle(e.yaw - tr.yaw) / dt - tr.turn) * k
      if (tr.charge > 0.35 && e.charge < tr.charge - 0.2) tr.recoil = 1
      tr.recoil *= Math.exp(-dt * 5)
    }
    tr.x = e.x
    tr.z = e.z
    tr.yaw = e.yaw
    tr.radius = e.radius
    tr.flash = e.flash
    tr.charge = e.charge
    tr.stamp = frame
  }

  function update(enemies: readonly EnemyView[], time: number): void {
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
      } else if (time - tr.died > DEATH_TIME) {
        tracks.delete(id)
      }
    }

    for (const b of batches.values()) b.begin()
    ground.begin(time)

    for (const tr of tracks.values()) {
      const batch = batches.get(tr.kind)
      if (!batch) continue
      const rig = batch.rig
      const sc = tr.radius / rig.nominalRadius
      const dying = tr.died >= 0
      const death = dying ? clamp01((time - tr.died) / DEATH_TIME) : 0
      const spawn = clamp01((time - tr.born) / SPAWN_TIME)

      // local-space locomotion
      const cy = Math.cos(tr.yaw)
      const sy = Math.sin(tr.yaw)
      const speed = Math.hypot(tr.vx, tr.vz) / sc
      if (!dying && dt > 0) tr.gait += (dt * speed) / rig.strideLen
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
      ctx.turn = dying ? 0 : tr.turn
      ctx.charge = dying ? 0 : clamp01(tr.charge)
      ctx.flash = tr.flash
      ctx.recoil = tr.recoil
      ctx.death = death

      const shrink = (1 - 0.25 * death) * (0.6 + 0.4 * spawn)
      root.makeRotationY(tr.yaw)
      root.scale(scaleV.setScalar(sc * shrink))
      root.setPosition(tr.x, 0, tr.z)

      const flash = Math.max(clamp01(tr.flash), dying ? 1 - death * 1.6 : 0)
      const dissolve = dying ? 0.05 + death * 0.95 : (1 - spawn) * 0.95
      batch.add(ctx, root, flash, ctx.charge, tr.seed, dissolve)

      const hover = tr.kind === 'wisp' || (tr.kind === 'boss' && hovers)
      const vis = (1 - death) * spawn
      ground.shadowAt(tr.x, tr.z, tr.radius * (hover ? 1.0 : 1.35), vis * (hover ? 0.55 : 0.9))
      const g = glow.get(tr.kind)
      if (g && !dying) ground.telegraph(tr.x, tr.z, tr.radius * 1.35, ctx.charge, g)
    }

    for (const b of batches.values()) b.end(time)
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
