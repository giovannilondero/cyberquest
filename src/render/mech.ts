import { plate, type Models } from './baku.ts'
// Player cyborg: an articulated, procedurally modelled hard-surface mech.
//
// Draw calls: every moving group, hydraulic, wheel and track link is a bone of
// one skinned mesh per material (see mech/skin.ts), so a whole cyborg is about
// five draws plus one shadow-only proxy. Geometry is cached per configuration
// and materials/textures are shared by every instance (ref-counted, released by
// `dispose`).
import * as THREE from 'three'
import { finish, type Job } from './slice.ts'
import * as body from './mech/body.ts'
import { solveTwoBone, twoBoneResult } from './mech/ik.ts'
import { Kit, decal, SLOTS, type Part } from './mech/kit.ts'
import {
  coxa,
  femur,
  pistonBody,
  pistonRod,
  spiderHub,
  tibia,
  trackBase,
  trackLink,
  trackPelvisAdapter,
  wheel,
} from './mech/legs.ts'
import { acquireMaterials, releaseMaterials, type MechMaterials } from './mech/materials.ts'
import { RIG, clothColor, config, type Armor, type Config, type Legs } from './mech/rig.ts'
import { Scarf } from './mech/scarf.ts'
import { MechSkin, type SkinBone } from './mech/skin.ts'
import { WEAPONS, WEAPON_BUILDERS, flashColor, flashGeometry } from './mech/weapons.ts'
import { GUN_SLOTS, STANCE_YAW, mountArm, mountBase, mountLayout } from './mech/mounts.ts'

export type MechLegs = Legs
export type MechArmor = Armor

/** Where the pilot actually is, so the feet can plant on the ground. */
export interface MechMotion {
  /** World position of the mech root (the same values given to `root.position`). */
  readonly x: number
  readonly z: number
  /** Aim yaw: radians from +Z towards +X (the same value given to `root.rotation.y`). */
  readonly yaw: number
  /** True during a thruster dash. */
  readonly dodging: boolean
}

export interface Mech {
  readonly root: THREE.Group
  /** Muzzle of the weapon currently in hand (child of the weapon rig). */
  readonly muzzle: THREE.Object3D
  /**
   * Muzzle of every gun slot once `equip` is used: 0 in hand (same object as
   * `muzzle`), 1–2 shoulder pods, 3 dorsal mount.
   */
  readonly muzzles: readonly THREE.Object3D[]
  /**
   * Latch a shot between two rendered frames. `gun` is the weapon ID fired;
   * omitted, the weapon in hand fires. With a four-gun loadout every slot holding
   * that ID recoils and flashes on its own (duplicates take turns).
   */
  fire(gun?: number): void
  /**
   * Live four-gun mode: slot 0 is held in the hands, 1–2 ride shoulder pods and
   * 3 a dorsal mount. Call every frame before `update` (cheap when unchanged) and
   * pass `guns[0]` as update's `weapon`. Entries past the array, or negative,
   * leave that mount empty and folded away.
   */
  equip(guns: readonly number[]): void
  /** Muzzle of the slot that last fired (or holds) `gun`; the hand muzzle otherwise. */
  muzzleOf(gun: number): THREE.Object3D
  /** A standalone model of weapon `gun` (one mesh per material), for galleries. */
  weaponModel(gun: number): THREE.Group
  /**
   * @param time seconds (monotonic)
   * @param speed normalised locomotion speed 0..1
   * @param recoil normalised recoil impulse 0..1 (decayed by the caller)
   * @param weapon weapon ID in WEAPONS (0–7)
   * @param motion real world position and aim; when given, locomotion is driven by the
   *   measured velocity (any direction relative to the aim) and `speed` is ignored
   */
  update(time: number, speed: number, recoil: number, weapon: number, motion?: MechMotion): void
  dispose(): void
}

/** Walking speed (m/s) that `speed = 1` maps to when no motion is given. */
const VMAX = 3
const SWAP_TIME = 0.6
const PI = Math.PI
const TAU = PI * 2

interface GaitSpec {
  /** Cycle frequency (Hz) at rest and its growth per m/s. */
  readonly freq: number
  readonly freqPerMs: number
  /** Share of the cycle a foot spends on the ground, walking and running. */
  readonly dutyWalk: number
  readonly dutyRun: number
  /** Swing height (m). */
  readonly lift: number
  /** Furthest a foot may land from its rest spot (m). */
  readonly reach: number
  /** Drift (m) that makes an idle foot step back into place. */
  readonly settle: number
  /** Lower-body turn rate (rad/s) and largest torso twist (rad). */
  readonly turn: number
  readonly twist: number
  /** Lean per m/s (rad). */
  readonly lean: number
  /** Speed (m/s) at which the body animation reaches full stride. */
  readonly vRef: number
}

const GAIT: Readonly<Record<Legs, GaitSpec>> = {
  biped: {
    freq: 1.2,
    freqPerMs: 0.2,
    dutyWalk: 0.62,
    dutyRun: 0.34,
    lift: 0.13,
    reach: 0.5,
    settle: 0.13,
    turn: 5,
    twist: 1,
    lean: 0.022,
    vRef: 4,
  },
  // Tripod gait: duty just above one half keeps three feet down at all times.
  spider: {
    freq: 1.4,
    freqPerMs: 0.3,
    dutyWalk: 0.6,
    dutyRun: 0.56,
    lift: 0.17,
    reach: 0.72,
    settle: 0.17,
    turn: 3.5,
    twist: 0.6,
    lean: 0.01,
    vRef: 5,
  },
  tracks: {
    freq: 0,
    freqPerMs: 0,
    dutyWalk: 1,
    dutyRun: 1,
    lift: 0,
    reach: 0,
    settle: 1,
    turn: 2.6,
    twist: 0,
    lean: 0,
    vRef: 4,
  },
}

// ───────────────────────────── blueprint cache ─────────────────────────────

interface Blueprint {
  readonly parts: ReadonlyMap<string, Part>
  readonly flashes: readonly THREE.BufferGeometry[]
}

const blueprints = new Map<string, { bp: Blueprint; refs: number }>()

function part(seed: number, fn: (kit: Kit) => void): Part {
  const kit = new Kit(seed)
  fn(kit)
  return kit.build()
}

function buildBlueprint(cfg: Config, models?: Models): Blueprint {
  return finish(blueprintJob(cfg, models))
}

/** Builds the blueprint one part per step, in the same order and with the same seeds. */
function* blueprintJob(cfg: Config, models?: Models): Job<Blueprint> {
  const parts = new Map<string, Part>()
  const todo: [string, (kit: Kit) => void][] = []
  const add = (name: string, fn: (kit: Kit) => void): void => {
    todo.push([name, fn])
  }
  add('pelvis', (k) => {
    body.pelvis(k, cfg)
    if (cfg.legs === 'tracks') trackPelvisAdapter(k)
    if (cfg.legs === 'spider') spiderHub(k, cfg)
  })
  add('chest', (k) => {
    const chest = models?.get('chest')
    if (chest) {
      k.at({ s: [cfg.A, 1, cfg.A] }, () => plate(k, cfg, chest))
      body.collar(k, cfg)
    } else body.chest(k, cfg)
    // The abdomen rides with the chest: one group fewer to draw.
    k.at({ p: [-RIG.chest[0], -RIG.chest[1], -RIG.chest[2]] }, () => body.waist(k, cfg))
  })
  const head = models?.get('head'),
    shoulder = models?.get('pauldron')
  add('head', (k) => (head ? plate(k, cfg, head) : body.head(k, cfg)))
  for (const [s, side] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    add(`pauldron${s}`, (k) =>
      shoulder
        ? k.at({ s: [side * cfg.A, cfg.A, cfg.A] }, () => {
            plate(k, cfg, shoulder)
            decal(
              k,
              'number',
              0.097,
              0.097,
              { p: [0.311, -0.028, 0.034], r: [0, Math.PI / 2, 0.063] },
              0x14191c,
            )
          })
        : body.pauldron(k, cfg, side),
    )
    add(`upperArm${s}`, (k) => body.upperArm(k, cfg, side))
    add(`forearm${s}`, (k) => body.forearm(k, cfg, side))
    add(`hand${s}`, (k) => body.hand(k, cfg, side))
    if (cfg.legs === 'biped') {
      add(`thigh${s}`, (k) => body.thigh(k, cfg, side))
      add(`shin${s}`, (k) => body.shin(k, cfg, side))
      add(`foot${s}`, (k) => body.foot(k, cfg, side))
    }
  }
  if (cfg.legs === 'tracks') {
    add('base', (k) => trackBase(k, cfg))
    add('wheel', (k) => wheel(k))
    add('link', (k) => trackLink(k))
  }
  if (cfg.legs === 'spider') {
    add('coxa', (k) => coxa(k, cfg))
    add('femur', (k) => femur(k, cfg))
    add('tibia', (k) => tibia(k, cfg))
  }
  add('pistonBody', (k) => pistonBody(k))
  add('pistonRod', (k) => pistonRod(k))
  WEAPON_BUILDERS.forEach((build, i) => {
    const name = 'weapon' + i
    const weapon = models?.get(name)
    add(name, (k) => (weapon ? plate(k, cfg, weapon) : build(k, cfg)))
  })
  const layout = mountLayout(cfg)
  layout.forEach((l, i) => {
    add(`mountBase${i}`, (k) => mountBase(k, cfg, i))
    add(`mountArm${i}`, (k) => mountArm(k, cfg, l, i))
  })
  let seed = 1
  for (const [name, fn] of todo) {
    yield
    parts.set(name, part(seed++, fn))
  }
  yield
  const flashes = WEAPONS.map((spec) => flashGeometry(flashColor(cfg, spec), spec.flashSize))
  return { parts, flashes }
}

const caches = new WeakMap<Models, typeof blueprints>()
function cache(models?: Models) {
  if (!models) return blueprints
  let entries = caches.get(models)
  if (!entries) {
    entries = new Map()
    caches.set(models, entries)
  }
  return entries
}
function acquireBlueprint(cfg: Config, models?: Models): Blueprint {
  const key = `${cfg.legs}|${cfg.armor}|${cfg.accent}`
  let entry = cache(models).get(key)
  if (!entry) {
    entry = { bp: buildBlueprint(cfg, models), refs: 0 }
    cache(models).set(key, entry)
  }
  entry.refs++
  return entry.bp
}

/**
 * Builds and caches the blueprint `createMech` will need, in time slices. A
 * blueprint no mech takes stays cached (at most one per legs/armor/accent).
 */
export function* prepareMech(legs: Legs, armor: Armor, accent: number, models?: Models): Job<void> {
  const cfg = config(legs, armor, accent)
  const key = `${cfg.legs}|${cfg.armor}|${cfg.accent}`
  if (cache(models).has(key)) return
  const bp = yield* blueprintJob(cfg, models)
  if (!cache(models).has(key)) cache(models).set(key, { bp, refs: 0 })
}

function releaseBlueprint(cfg: Config, models?: Models): void {
  const key = `${cfg.legs}|${cfg.armor}|${cfg.accent}`
  const entry = cache(models).get(key)
  if (!entry) return
  entry.refs--
  if (entry.refs > 0) return
  cache(models).delete(key)
  for (const p of entry.bp.parts.values()) for (const g of p.values()) g.dispose()
  for (const g of entry.bp.flashes) g.dispose()
}

// ───────────────────────────── helpers ─────────────────────────────

function getPart(bp: Blueprint, name: string): Part {
  const p = bp.parts.get(name)
  if (!p) throw new Error(`mech: missing part ${name}`)
  return p
}

/** Conventional meshes of a part, one per material slot (galleries only: the rig is skinned). */
function meshes(group: THREE.Object3D, p: Part, mats: MechMaterials): void {
  for (const slot of SLOTS) {
    const geo = p.get(slot)
    if (!geo) continue
    const mesh = new THREE.Mesh(geo, mats.slots[slot])
    mesh.name = `${group.name}/${slot}`
    const opaque = slot === 'paint' || slot === 'metal' || slot === 'cloth'
    mesh.castShadow = opaque
    mesh.receiveShadow = slot !== 'glow'
    group.add(mesh)
  }
}

/** Only the metal of a part (hydraulics, wheels and track links). */
const metalOnly = (p: Part): Part => {
  const metal = p.get('metal')
  if (!metal) throw new Error('mech: part without metal')
  return new Map([['metal', metal]])
}

function node(
  name: string,
  parent: THREE.Object3D,
  pos: readonly [number, number, number] = [0, 0, 0],
): THREE.Group {
  const g = new THREE.Group()
  g.name = name
  g.position.set(pos[0], pos[1], pos[2])
  parent.add(g)
  return g
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}
const fract = (x: number): number => x - Math.floor(x)
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x))
const clamp01 = (x: number): number => clamp(x, 0, 1)
/** Angle wrapped to [-π, π]. */
const wrap = (a: number): number => a - TAU * Math.round(a / TAU)
const damp = (from: number, to: number, rate: number, dt: number): number =>
  from + (to - from) * (1 - Math.exp(-rate * dt))

/** Cheap smooth 1D noise in [-1, 1]. */
function wobble(t: number, seed: number): number {
  return (
    Math.sin(t + seed) * 0.5 + Math.sin(t * 2.3 + seed * 1.7) * 0.3 + Math.sin(t * 4.1 + seed * 2.9) * 0.2
  )
}

interface Piston {
  readonly a: THREE.Object3D
  readonly pa: THREE.Vector3
  readonly b: THREE.Object3D
  readonly pb: THREE.Vector3
  /** Radial scale. */
  readonly r: number
}

const _v1 = new THREE.Vector3()
const _v2 = new THREE.Vector3()
const _v3 = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _q1 = new THREE.Quaternion()
const _q2 = new THREE.Quaternion()
const _m1 = new THREE.Matrix4()
const _m2 = new THREE.Matrix4()
const _m3 = new THREE.Matrix4()
const _s = new THREE.Vector3()
const _e = new THREE.Euler()

/** Matrix of `obj` relative to `root` (both must have up-to-date local matrices). */
function relMatrix(obj: THREE.Object3D, root: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
  out.copy(obj.matrix)
  let p = obj.parent
  while (p && p !== root) {
    out.premultiply(p.matrix)
    p = p.parent
  }
  return out
}

// ───────────────────────────── factory ─────────────────────────────

export function createMech(
  legs: Legs = 'biped',
  armor: Armor = 'medium',
  accent = 0xff561c,
  models?: Models,
): Mech {
  const cfg = config(legs, armor, accent)
  const mats = acquireMaterials()
  const bp = acquireBlueprint(cfg, models)

  const root = new THREE.Group()
  root.name = 'mech'
  // `update` brings every matrix of the rig up to date and changes no transform after
  // that, so the renderer's pass over the scene skips the rig once (unless a parent
  // moved, which forces it).
  let fresh = false
  root.updateMatrixWorld = (force?: boolean) => {
    const skip = fresh && !force
    fresh = false
    if (!skip) THREE.Object3D.prototype.updateMatrixWorld.call(root, force)
  }
  const bones: SkinBone[] = []
  const attach = (group: THREE.Object3D, p: Part, _mats?: MechMaterials): number =>
    bones.push({ group, part: p }) - 1

  // ── Skeleton ──
  const pelvis = node('pelvis', root, [0, RIG.pelvisY, 0])
  const waist = node('waist', pelvis, RIG.waist)
  const chest = node('chest', waist, RIG.chest)
  const head = node('head', chest, RIG.neck)
  attach(pelvis, getPart(bp, 'pelvis'), mats)
  attach(chest, getPart(bp, 'chest'), mats)
  attach(head, getPart(bp, 'head'), mats)

  interface Arm {
    readonly side: 1 | -1
    readonly pad: THREE.Group
    readonly upper: THREE.Group
    readonly fore: THREE.Group
    readonly hand: THREE.Group
    readonly shoulder: THREE.Vector3
    readonly wrist: THREE.Vector3
    readonly handQ: THREE.Quaternion
  }
  const arms: Arm[] = []
  for (const [s, side] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    const sh: [number, number, number] = [RIG.shoulder[0] * side, RIG.shoulder[1], RIG.shoulder[2]]
    const pad = node(`pauldron${s}`, chest, sh)
    const upper = node(`upperArm${s}`, chest, sh)
    const fore = node(`forearm${s}`, upper, [0, -RIG.upperArm, 0])
    const hand = node(`hand${s}`, fore, [0, -RIG.forearm, 0])
    attach(pad, getPart(bp, `pauldron${s}`), mats)
    attach(upper, getPart(bp, `upperArm${s}`), mats)
    attach(fore, getPart(bp, `forearm${s}`), mats)
    attach(hand, getPart(bp, `hand${s}`), mats)
    arms.push({
      side,
      pad,
      upper,
      fore,
      hand,
      wrist: new THREE.Vector3(),
      handQ: new THREE.Quaternion(),
      shoulder: new THREE.Vector3(...sh),
    })
  }

  // Weapon rig: carrier (stance + swap) → kick (recoil) → weapons.
  const carrier = node('weaponCarrier', chest)
  const kick = node('weaponKick', carrier)
  const weapons = WEAPONS.map((_, i) => {
    const g = node(`weapon${i}`, kick)
    attach(g, getPart(bp, `weapon${i}`), mats)
    g.visible = false
    return g
  })
  const flashes = WEAPONS.map((spec, i) => {
    const geo = bp.flashes[i]
    if (!geo) throw new Error('mech: missing flash')
    const m = new THREE.Mesh(geo, mats.flash)
    m.name = `flash${i}`
    m.position.set(...spec.muzzle)
    m.visible = false
    m.renderOrder = 10
    weapons[i]?.add(m)
    return m
  })
  const muzzle = node('muzzle', kick)

  // ── Auxiliary mounts (four-gun loadout) ──
  interface MountGun {
    readonly group: THREE.Group
    readonly flash: THREE.Mesh
  }
  interface Mount {
    readonly base: THREE.Group
    readonly turret: THREE.Group
    readonly kick: THREE.Group
    readonly muzzle: THREE.Group
    readonly scale: number
    readonly seat: readonly [number, number, number]
    readonly guns: Map<number, MountGun>
    gun: number
    /** 0 folded away … 1 deployed. */
    deploy: number
    pending: number
    kickS: number
    kickV: number
    roll: number
    flashUntil: number
  }
  const mounts: Mount[] = mountLayout(cfg).map((l, i) => {
    const b = node(`mount${i + 1}`, chest, l.base)
    attach(b, getPart(bp, `mountBase${i}`), mats)
    const turret = node(`mountTurret${i + 1}`, b)
    attach(turret, getPart(bp, `mountArm${i}`), mats)
    const k = node(`mountKick${i + 1}`, turret, l.offset)
    const m = node(`muzzle${i + 1}`, k)
    b.visible = false
    return {
      base: b,
      turret,
      kick: k,
      muzzle: m,
      scale: l.scale,
      seat: l.seat,
      guns: new Map(),
      gun: -1,
      deploy: 0,
      pending: 0,
      kickS: 0,
      kickV: 0,
      roll: 0,
      flashUntil: 0,
    }
  })
  // A bone per (mount, gun), reserved up front so every cyborg of a blueprint
  // numbers its bones the same way and shares the merged geometry.
  const mountBones = mounts.map(() =>
    WEAPONS.map((_, gun) => bones.push({ part: getPart(bp, `weapon${gun}`) }) - 1),
  )
  const muzzles: THREE.Object3D[] = [muzzle, ...mounts.map((m) => m.muzzle)]
  /** Weapon meshes for a mount, built once per (mount, gun) and then only toggled. */
  const mountGun = (m: Mount, gun: number): MountGun => {
    let entry = m.guns.get(gun)
    if (entry) return entry
    const group = node(`${m.kick.name}/weapon${gun}`, m.kick, m.seat)
    group.scale.setScalar(m.scale)
    const bone = bones[mountBones[mounts.indexOf(m)]?.[gun] ?? -1]
    if (bone) bone.group = group
    const geo = bp.flashes[gun]
    if (!geo) throw new Error('mech: missing flash')
    const flash = new THREE.Mesh(geo, mats.flash)
    flash.name = `${group.name}/flash`
    flash.position.set(...(WEAPONS[gun]?.muzzle ?? [0, 0, 1]))
    flash.visible = false
    flash.renderOrder = 10
    group.add(flash)
    entry = { group, flash }
    m.guns.set(gun, entry)
    return entry
  }
  let equipped: number[] | null = null
  let lastWeapon = 0
  let turn = 0
  /** Slot that last fired each gun ID. */
  const firedFrom = new Map<number, number>()
  const validGun = (g: number | undefined): number =>
    g !== undefined && Number.isInteger(g) && g >= 0 && g < WEAPONS.length ? g : -1
  const equip = (guns: readonly number[]): void => {
    if (equipped && equipped.length === guns.length && equipped.every((g, i) => g === guns[i])) return
    equipped = guns.slice(0, GUN_SLOTS)
    mounts.forEach((m, i) => {
      const gun = validGun(guns[i + 1])
      if (gun === m.gun) return
      if (m.gun >= 0) {
        const old = m.guns.get(m.gun)
        if (old) old.group.visible = old.flash.visible = false
      }
      m.gun = gun
      m.kickS = m.kickV = 0
      m.pending = 0
      if (gun < 0) return
      mountGun(m, gun).group.visible = true
      // A freshly fitted gun swings up from its folded pose.
      m.deploy = Math.min(m.deploy, 0.35)
      const spec = WEAPONS[gun]
      if (spec)
        m.muzzle.position.set(
          m.seat[0] + spec.muzzle[0] * m.scale,
          m.seat[1] + spec.muzzle[1] * m.scale,
          m.seat[2] + spec.muzzle[2] * m.scale,
        )
    })
  }
  const fire = (gun?: number): void => {
    if (!equipped) {
      pendingShot = gun ?? lastWeapon
      return
    }
    const id = gun ?? equipped[0] ?? lastWeapon
    const slots: number[] = []
    for (let i = 0; i < equipped.length && i < GUN_SLOTS; i++) {
      if (i === 0 ? equipped[0] === id : mounts[i - 1]?.gun === id) slots.push(i)
    }
    if (slots.length === 0) {
      // Not equipped anywhere (stale loadout): show it on the hand weapon.
      pendingShot = id
      return
    }
    const slot = slots[turn++ % slots.length] ?? 0
    firedFrom.set(id, slot)
    if (slot === 0) pendingShot = id
    else {
      const m = mounts[slot - 1]
      if (m) m.pending++
    }
  }
  const muzzleOf = (gun: number): THREE.Object3D => {
    const last = firedFrom.get(gun)
    if (last !== undefined && (last === 0 || mounts[last - 1]?.gun === gun)) return muzzles[last] ?? muzzle
    const i = mounts.findIndex((m) => m.gun === gun)
    return i >= 0 && !(equipped && equipped[0] === gun) ? (muzzles[i + 1] ?? muzzle) : muzzle
  }

  // ── Locomotion ──
  interface Leg {
    readonly side: 1 | -1
    readonly upper: THREE.Group
    readonly lower: THREE.Group
    readonly foot?: THREE.Group
    readonly coxa?: THREE.Group
    readonly hip: THREE.Vector3
    /** Rest foot position in the lower-body frame (ankle for bipeds, claw tip for spiders). */
    readonly neutral: THREE.Vector3
    /** Offset in the gait cycle (0..1): legs sharing an offset swing together. */
    readonly phase: number
    // Planting state, in world space (x/z; y is the ground).
    readonly plant: THREE.Vector3
    /** Lift-off spot relative to `home`: swings are animated relative to the body. */
    readonly lift: THREE.Vector3
    readonly target: THREE.Vector3
    readonly world: THREE.Vector3
    /** Where the foot belongs right now (world). */
    readonly home: THREE.Vector3
    /** How far out of place the planted foot is (1 = step needed). */
    error: number
    plantYaw: number
    liftYaw: number
    targetYaw: number
    yaw: number
    swinging: boolean
    skipped: boolean
  }
  const legGroups: Leg[] = []
  const makeLeg = (
    init: Pick<Leg, 'side' | 'upper' | 'lower' | 'foot' | 'coxa' | 'hip' | 'neutral' | 'phase'>,
  ): Leg => ({
    ...init,
    plant: new THREE.Vector3(),
    lift: new THREE.Vector3(),
    target: new THREE.Vector3(),
    world: new THREE.Vector3(),
    home: new THREE.Vector3(),
    error: 0,
    plantYaw: 0,
    liftYaw: 0,
    targetYaw: 0,
    yaw: 0,
    swinging: false,
    skipped: false,
  })
  const pistons: Piston[] = []
  const P = (
    a: THREE.Object3D,
    pa: readonly [number, number, number],
    b: THREE.Object3D,
    pb: readonly [number, number, number],
    r = 1,
  ): void => {
    const va = new THREE.Vector3(...pa)
    const vb = new THREE.Vector3(...pb)
    pistons.push({ a, pa: va, b, pb: vb, r })
  }

  let base: THREE.Group | undefined
  let collar: THREE.Group | undefined
  if (legs === 'biped') {
    for (const [s, side] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const hip = new THREE.Vector3(RIG.hip[0] * side, RIG.hip[1], RIG.hip[2])
      const thighG = node(`thigh${s}`, pelvis, [hip.x, hip.y, hip.z])
      const shinG = node(`shin${s}`, thighG, [0, -RIG.thigh, 0])
      const footG = node(`foot${s}`, shinG, [0, -RIG.shin, 0])
      attach(thighG, getPart(bp, `thigh${s}`), mats)
      attach(shinG, getPart(bp, `shin${s}`), mats)
      attach(footG, getPart(bp, `foot${s}`), mats)
      legGroups.push(
        makeLeg({
          side,
          upper: thighG,
          lower: shinG,
          foot: footG,
          hip,
          neutral: new THREE.Vector3(0.21 * side, RIG.ankle, side === 1 ? 0.04 : -0.02),
          phase: side === 1 ? 0 : 0.5,
        }),
      )
      P(pelvis, [0.25 * side, -0.07, 0.03], shinG, [0.085 * side, -0.09, 0.0])
      P(shinG, [0, -0.1, -0.11], footG, [0, -0.02, -0.12], 0.8)
    }
  } else if (legs === 'spider') {
    // Alternating tripod: front and rear of one side swing with the middle of the other.
    const feet: ReadonlyArray<readonly [number, number]> = [
      [0.6, 0.64],
      [0.9, 0.02],
      [0.6, -0.6],
    ]
    for (const sx of [1, -1] as const) {
      RIG.spiderMounts.forEach((mount, i) => {
        const c = node('coxa', pelvis, [mount[0] * sx, mount[1], mount[2]])
        const f = node('femur', c, [0, 0, 0.1])
        const t = node('tibia', f, [0, -RIG.femur, 0])
        attach(c, getPart(bp, 'coxa'), mats)
        attach(f, getPart(bp, 'femur'), mats)
        attach(t, getPart(bp, 'tibia'), mats)
        const foot = feet[i] ?? [0.8, 0]
        const group = (i % 2 === 0) === (sx === 1) ? 0 : 0.5
        legGroups.push(
          makeLeg({
            side: sx,
            upper: f,
            lower: t,
            coxa: c,
            hip: new THREE.Vector3(0, 0, 0.1),
            neutral: new THREE.Vector3(foot[0] * sx, 0, foot[1]),
            // A small ripple inside each tripod reads as muscle rather than a stamp.
            phase: group + (i - 1) * 0.008 * sx,
          }),
        )
        P(c, [0, 0.07, 0.03], f, [0, -0.22, 0.07])
        P(f, [0, -0.12, -0.08], t, [0, -0.14, -0.05], 0.9)
      })
    }
  } else {
    base = node('base', root)
    attach(base, getPart(bp, 'base'), mats)
    // Piston anchors on the turret follow the hull, not the aim.
    collar = node('collar', pelvis)
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) P(base, [0.12 * sx, 0.5, 0.1 * sz], collar, [0.1 * sx, -0.08, 0.06 * sz], 1.2)
    }
  }
  // Upper body hydraulics
  for (const arm of arms) {
    const s = arm.side
    P(arm.upper, [0.0, -0.08, 0.075], arm.fore, [0, -0.08, 0.07], 0.9)
    P(chest, [0.2 * s, 0.43, -0.07], arm.pad, [0.06 * s, 0.03, -0.07], 0.8)
  }
  for (const s of [1, -1]) P(chest, [0.075 * s, 0.47, -0.05], head, [0.065 * s, 0.1, -0.06], 0.6)

  // Hydraulics: a bone each for the body and the rod of every piston.
  const pistonBody = metalOnly(getPart(bp, 'pistonBody'))
  const pistonRod = metalOnly(getPart(bp, 'pistonRod'))
  const pistonBones = bones.length
  for (let i = 0; i < pistons.length; i++) bones.push({ part: pistonBody, shown: true })
  for (let i = 0; i < pistons.length; i++) bones.push({ part: pistonRod, shown: true })

  // Tracks: a bone per wheel and per link, in hull space.
  let wheelBones = -1
  let linkBones = -1
  const wheelSpec: Array<{ x: number; y: number; z: number; r: number }> = []
  const perimeter = 2 * RIG.trackLen + TAU * RIG.trackR
  const linkCount = Math.round(perimeter / 0.075)
  if (legs === 'tracks') {
    const cy = RIG.trackR + 0.02
    for (const sx of [1, -1]) {
      const x = RIG.trackX * sx
      wheelSpec.push({ x, y: cy, z: -RIG.trackLen / 2, r: RIG.trackR - 0.03 })
      wheelSpec.push({ x, y: cy, z: RIG.trackLen / 2, r: RIG.trackR - 0.035 })
      for (let i = 0; i < 4; i++) wheelSpec.push({ x, y: 0.105, z: -0.2 + i * 0.133, r: 0.075 })
    }
    const wheel = metalOnly(getPart(bp, 'wheel'))
    const link = metalOnly(getPart(bp, 'link'))
    const hull = base as THREE.Group
    wheelBones = bones.length
    for (let i = 0; i < wheelSpec.length; i++) bones.push({ part: wheel, group: hull })
    linkBones = bones.length
    for (let i = 0; i < linkCount * 2; i++) bones.push({ part: link, group: hull })
  }
  const skin = new MechSkin(root, bones, mats.slots, bp, 2.4)

  // Scarf
  const scarf = new Scarf(mats.scarf, clothColor(cfg), [
    { center: new THREE.Vector3(0, 0.25, -0.3), radius: 0.27 },
    { center: new THREE.Vector3(0, 0.2, 0), radius: 0.3 },
    { center: new THREE.Vector3(0, -0.25, -0.05), radius: 0.24 },
  ])
  root.add(scarf.mesh)

  // ── State ──
  const G = GAIT[legs]
  const ik = twoBoneResult()
  let last = Number.NaN
  let gait = 0
  let walk = 0
  let run = 0
  let air = 0
  let shown = -1
  let target = -1
  let swapT = 1
  let pendingShot = -1
  // Recoil spring: heavier guns travel further, return slower and settle with a
  // softer overshoot; light guns snap back. Alternating roll keeps bursts lively.
  let kickS = 0
  let kickV = 0
  let kickRoll = 0
  let rollSign = 1
  let flashGun = -1
  let flashUntil = 0
  let flashRoll = 0
  // Motion, in world space. Positions arrive per simulation tick, which can be
  // slower than the frame rate: the velocity is measured between distinct samples.
  let placed = false
  let posX = 0
  let posZ = 0
  let sampleX = 0
  let sampleZ = 0
  let sampleT = 0
  let rawVx = 0
  let rawVz = 0
  let velX = 0
  let velZ = 0
  let accX = 0
  let accZ = 0
  let virtualZ = 0
  /** World heading of the legs / hull; the torso twists from it to the aim. */
  let lowerYaw = 0
  let realign = false
  // Lean spring: rotation vector (x, z) in the lower-body frame.
  let leanX = 0
  let leanZ = 0
  let leanVX = 0
  let leanVZ = 0
  /** Belt travel of the left (+X) and right tracks. */
  const travel = [0, 0]
  const footTarget = new THREE.Vector3()
  const pole = new THREE.Vector3()
  const pelvisInv = new THREE.Matrix4()
  const tmpM = new THREE.Matrix4()
  const pull = new THREE.Vector3()
  const basis = new THREE.Matrix4()
  const gx = new THREE.Vector3()
  const gy = new THREE.Vector3()
  const gz = new THREE.Vector3()
  const grip = new THREE.Vector3()
  const footQ = new THREE.Quaternion()
  const chestRel = new THREE.Matrix4()
  const leanQ = new THREE.Quaternion()
  const relQ = new THREE.Quaternion()
  const chestQ = new THREE.Quaternion()
  const counterQ = new THREE.Quaternion()
  const identity = new THREE.Quaternion()
  const leanAxis = new THREE.Vector3()

  const showWeapon = (i: number): void => {
    shown = i
    weapons.forEach((w, k) => (w.visible = k === i))
    const spec = WEAPONS[i]
    if (spec) muzzle.position.set(...spec.muzzle)
  }

  const locateWrist = (arm: Arm, spec: (typeof WEAPONS)[number]): void => {
    const g = arm.side === 1 ? spec.left : spec.right
    const { wrist, handQ } = arm
    gx.set(...g.x)
    gy.set(...g.y)
    gz.crossVectors(gx, gy)
    basis.makeBasis(gx, gy, gz)
    handQ.setFromRotationMatrix(basis).premultiply(_q1)
    grip.set(...g.pos).applyMatrix4(tmpM)
    // Wrist = grip − R·handGrip
    wrist.set(...RIG.handGrip).applyQuaternion(handQ)
    wrist.subVectors(grip, wrist)
  }

  const poseArm = (arm: Arm): void => {
    const { wrist, handQ } = arm
    if (arm.side === 1) pole.set(0.9, -0.7, -0.35)
    else pole.set(-0.8, -0.8, -0.5)
    solveTwoBone(arm.shoulder, wrist, RIG.upperArm, RIG.forearm, pole, 1, ik)
    arm.upper.quaternion.copy(ik.upper)
    arm.fore.quaternion.copy(ik.lower)
    arm.hand.quaternion.copy(ik.lowerWorld).invert().multiply(handQ)
    arm.pad.quaternion.identity().slerp(ik.upper, 0.22)
  }

  /** Counter `fraction` of the lean on a child of the chest, keeping it aimed. */
  const counterLean = (q: THREE.Quaternion, fraction: number): void => {
    counterQ.copy(leanQ).invert()
    counterQ.copy(identity).slerp(counterQ, fraction)
    _q1.copy(chestQ).invert().multiply(counterQ).multiply(chestQ)
    q.premultiply(_q1)
  }

  const update = (time: number, speed: number, recoil: number, weapon: number, motion?: MechMotion): void => {
    fresh = false
    const dt = Number.isNaN(last) ? 0 : Math.min(Math.max(time - last, 0), 0.1)
    last = time
    const rc = Math.min(Math.max(recoil, 0), 1)

    // ── Motion ──
    let mx = 0
    let mz: number
    let aim = 0
    const tracked =
      !!motion && Number.isFinite(motion.x) && Number.isFinite(motion.z) && Number.isFinite(motion.yaw)
    if (motion && tracked) {
      mx = motion.x
      mz = motion.z
      aim = motion.yaw
    } else {
      virtualZ += Math.min(Math.max(speed, 0), 1) * VMAX * dt
      mz = virtualZ
    }
    const dodging = tracked && !!motion?.dodging
    let snap = false
    if (!placed || Math.hypot(mx - posX, mz - posZ) > 3.5) {
      // First frame or a respawn: stand at the new spot.
      placed = true
      snap = true
      sampleX = mx
      sampleZ = mz
      sampleT = time
      rawVx = rawVz = velX = velZ = accX = accZ = 0
      lowerYaw = aim
      realign = false
    } else if (mx !== sampleX || mz !== sampleZ) {
      const span = time - sampleT
      if (span > 0.3) rawVx = rawVz = 0
      else {
        const k = 1 / Math.max(span, 1 / 240)
        rawVx = (mx - sampleX) * k
        rawVz = (mz - sampleZ) * k
      }
      sampleX = mx
      sampleZ = mz
      sampleT = time
    } else if (time - sampleT > 0.12) rawVx = rawVz = 0
    posX = mx
    posZ = mz
    const pvx = velX
    const pvz = velZ
    const vRate = dodging ? 30 : 12
    velX = damp(velX, rawVx, vRate, dt)
    velZ = damp(velZ, rawVz, vRate, dt)
    if (dt > 0) {
      accX = damp(accX, (velX - pvx) / dt, 10, dt)
      accZ = damp(accZ, (velZ - pvz) / dt, 10, dt)
    }
    const sp = Math.hypot(velX, velZ)
    const cosA = Math.cos(aim)
    const sinA = Math.sin(aim)
    // Root-local velocity and acceleration (the root faces the aim).
    const lvx = velX * cosA - velZ * sinA
    const lvz = velX * sinA + velZ * cosA
    const lax = accX * cosA - accZ * sinA
    const laz = accX * sinA + accZ * cosA
    const walkGoal = clamp01(sp / G.vRef)
    const runGoal = clamp01((sp - 2.5) / 4)
    walk = dt === 0 ? walkGoal : damp(walk, walkGoal, 5, dt)
    run = dt === 0 ? runGoal : damp(run, runGoal, 4, dt)
    air = dt === 0 ? (dodging ? 1 : 0) : damp(air, dodging ? 1 : 0, dodging ? 25 : 6, dt)
    const w = walk
    const idle = 1 - w

    // ── Lower-body heading ──
    const prevLower = lowerYaw
    if (legs === 'tracks') {
      if (sp > 0.5) {
        // Tanks steer the hull along the motion and reverse rather than turn around.
        let goal = wrap(Math.atan2(velX, velZ) - lowerYaw)
        if (goal > PI / 2) goal -= PI
        else if (goal < -PI / 2) goal += PI
        lowerYaw += clamp(goal * Math.min(1, 6 * dt), -G.turn * dt, G.turn * dt)
      }
    } else {
      let rel = wrap(lowerYaw - aim)
      let goal = rel
      if (legs === 'spider') goal = 0
      else if (sp > 0.6 && !dodging) {
        // Hips turn into the motion; walking backwards beats twisting past 90°.
        const fwd = wrap(Math.atan2(velX, velZ) - aim)
        const back = wrap(fwd - PI)
        const cost = (c: number): number => Math.abs(c) + 0.6 * Math.abs(wrap(c - rel))
        goal = clamp(cost(fwd) <= cost(back) ? fwd : back, -0.85, 0.85) * smooth(sp / 2.5)
        realign = false
      } else {
        if (Math.abs(rel) > 0.75) realign = true
        if (realign) {
          goal = 0
          if (Math.abs(rel) < 0.05) realign = false
        }
      }
      rel += clamp((goal - rel) * Math.min(1, 8 * dt), -G.turn * dt, G.turn * dt)
      lowerYaw = aim + clamp(rel, -G.twist, G.twist)
    }
    lowerYaw = wrap(lowerYaw)
    const turnRate = dt > 0 ? wrap(lowerYaw - prevLower) / dt : 0
    const rel = wrap(lowerYaw - aim)
    const cosL = Math.cos(lowerYaw)
    const sinL = Math.sin(lowerYaw)
    /** Signed share of the motion along the lower-body heading. */
    const along = sp > 0.3 ? (velX * sinL + velZ * cosL) / sp : 1

    // Weapon switching
    const wi = Math.min(WEAPONS.length - 1, Math.max(0, Math.round(weapon)))
    lastWeapon = wi
    // Shooting is immediate in the simulation. Never fire through the old
    // barrel while the lower/raise animation is still catching up.
    const fired = wi === pendingShot
    if (fired) {
      swapT = 1
      flashGun = wi
      flashUntil = time + 0.045
      flashRoll = Math.random() * TAU
      const mass = WEAPONS[wi]?.recoil ?? 1
      kickV += 5 + 4.5 * mass
      rollSign = -rollSign
      kickRoll = rollSign * (0.25 + 0.5 * Math.random())
    }
    pendingShot = -1
    if (shown < 0 || fired) {
      target = wi
      showWeapon(wi)
    } else if (wi !== target) {
      target = wi
      // Start a lower→swap→raise cycle, or turn the current one around.
      if (swapT >= 1) swapT = 0
      else if (shown === target ? swapT < 0.5 : swapT > 0.5) swapT = 1 - swapT
    }
    if (swapT < 1) {
      swapT = Math.min(1, swapT + dt / SWAP_TIME)
      if (swapT >= 0.5 && shown !== target) showWeapon(target)
    }
    const swap = Math.sin(PI * swapT)
    const spec = WEAPONS[shown] ?? WEAPONS[0]
    if (!spec) return

    // ── Gait clock ──
    // Feet stay planted in world space; the clock only runs while the body
    // travels, turns, or a foot is left out of place.
    const duty = G.dutyWalk + (G.dutyRun - G.dutyWalk) * run
    const freq = G.freq + G.freqPerMs * Math.min(sp, 10)
    const tStance = duty / freq
    const tSwing = (1 - duty) / freq
    const moving = sp > 0.25
    const splay = legs === 'biped' ? 0.05 + 0.09 * idle : 0
    let need = moving || realign
    for (const leg of legGroups) {
      const n = leg.neutral
      leg.home.set(posX + n.x * cosL + n.z * sinL, 0, posZ - n.x * sinL + n.z * cosL)
      const yawHome = lowerYaw + splay * leg.side
      if (snap) {
        leg.plant.copy(leg.home)
        leg.world.copy(leg.home)
        leg.plantYaw = leg.yaw = yawHome
        leg.swinging = leg.skipped = false
      }
      leg.error = Math.max(
        leg.plant.distanceTo(leg.home) / G.settle,
        legs === 'biped' ? Math.abs(wrap(leg.plantYaw - yawHome)) / 0.45 : 0,
      )
      if (leg.error > 1) need = true
    }
    if (legs !== 'tracks' && air < 0.5 && (need || legGroups.some((l) => l.swinging)))
      gait = fract(gait + dt * freq)

    // ── Body ──
    const breath = Math.sin(time * TAU * 0.27)
    const shift = Math.sin(time * TAU * 0.11)
    const mid = gait - duty * 0.5
    let bob = 0
    let sway = 0
    let hipYaw = 0
    let hipRoll = 0
    let leanGain = 0
    if (legs === 'biped') {
      // Vaulting over the stance leg while walking, compressing into it while running.
      bob = (0.022 * (1 - run) - 0.03 * run) * w * Math.cos(TAU * 2 * mid) - 0.045 * w - 0.07 * run
      sway = 0.032 * w * (1 - run) * Math.cos(TAU * mid) + 0.018 * idle * shift
      hipYaw = -0.11 * w * along * Math.cos(TAU * gait)
      hipRoll = -0.04 * w * Math.cos(TAU * mid) + 0.02 * idle * shift
      bob += -0.012 * idle * Math.abs(shift) - 0.11 * air
      leanGain = 1
    } else if (legs === 'spider') {
      bob = 0.014 * w * Math.cos(TAU * 2 * gait) - 0.03 * w - 0.08 * air
      sway = 0.01 * idle * shift
      hipYaw = 0.03 * w * Math.sin(TAU * gait)
      hipRoll = 0.022 * w * Math.sin(TAU * gait)
      leanGain = 0.55
    } else {
      bob = 0.003 * w * Math.sin(time * 47) + 0.002 * idle * breath
      hipRoll = 0.006 * w * Math.sin(time * 3.1)
    }

    // Lean spring: into the velocity and the acceleration, with a little overshoot.
    let goalX: number
    let goalZ: number
    if (legs === 'tracks') {
      // Suspension: the hull squats under acceleration and rolls out of turns.
      const aFwd = accX * sinL + accZ * cosL
      const vFwd = velX * sinL + velZ * cosL
      goalX = clamp(-0.006 * aFwd, -0.09, 0.09)
      goalZ = clamp(0.012 * turnRate * vFwd, -0.06, 0.06)
    } else {
      // Rotation vector (x, z) leaning towards the local direction (dx, dz) is (dz, −dx).
      const lx = Math.cos(rel) * lvx - Math.sin(rel) * lvz
      const lz = Math.sin(rel) * lvx + Math.cos(rel) * lvz
      const ax = Math.cos(rel) * lax - Math.sin(rel) * laz
      const az = Math.sin(rel) * lax + Math.cos(rel) * laz
      goalX = leanGain * (G.lean * lz + 0.008 * az)
      goalZ = -leanGain * (G.lean * lx + 0.008 * ax)
      const cap = dodging ? 0.4 : 0.24
      const m = Math.hypot(goalX, goalZ)
      if (m > cap) {
        goalX *= cap / m
        goalZ *= cap / m
      }
    }
    if (dt === 0) {
      leanX = goalX
      leanZ = goalZ
      leanVX = leanVZ = 0
    } else {
      for (let left = dt; left > 1e-6; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120)
        leanVX += ((goalX - leanX) * 90 - leanVX * 12) * h
        leanVZ += ((goalZ - leanZ) * 90 - leanVZ * 12) * h
        leanX += leanVX * h
        leanZ += leanVZ * h
      }
    }
    // leanQ: the lean in the root frame (about the lower-body heading).
    const leanAngle = Math.hypot(leanX, leanZ)
    if (leanAngle > 1e-6)
      leanQ.setFromAxisAngle(leanAxis.set(leanX / leanAngle, 0, leanZ / leanAngle), leanAngle)
    else leanQ.identity()
    relQ.setFromAxisAngle(_up, rel)
    leanQ.premultiply(relQ).multiply(_q1.copy(relQ).invert())

    if (base) {
      base.quaternion.copy(leanQ).multiply(relQ)
      base.position.set(0, bob * 0.5, 0)
    }
    // The pelvis rides the hips: sway across the heading, pivoting about the ground.
    _v1.set(sway * Math.cos(rel), RIG.pelvisY + bob + 0.004 * breath, -sway * Math.sin(rel))
    if (legs === 'tracks') _v1.applyQuaternion(leanQ)
    else _v1.lerp(_v2.copy(_v1).applyQuaternion(leanQ), 0.4)
    pelvis.position.copy(_v1)
    pelvis.quaternion
      .copy(leanQ)
      .multiply(relQ)
      .multiply(_q2.setFromEuler(_e.set(0.02 * w, hipYaw, hipRoll)))
    if (collar) collar.quaternion.copy(pelvis.quaternion).invert().multiply(leanQ).multiply(relQ)

    // Angle the chest so long stocks rest beside the armour as the gun faces forward.
    const stanceYaw = STANCE_YAW
    const lookYaw = wobble(time * 0.21, 1.3) * 0.3 * idle
    const lookPitch = wobble(time * 0.17, 4.1) * 0.08 * idle
    // The waist undoes the hip heading so the torso stays on the aim.
    waist.quaternion
      .setFromAxisAngle(_up, -rel)
      .multiply(_q2.setFromEuler(_e.set(0.1 * w + 0.012 * breath, stanceYaw - hipYaw * 0.6, -hipRoll * 0.6)))
    const lean = -0.045 * rc * spec.recoil
    chest.rotation.set(0.03 * w + 0.018 * breath + lean, -hipYaw * 0.5 + lookYaw * 0.25, -hipRoll * 0.3)
    chest.position.set(RIG.chest[0], RIG.chest[1] + 0.006 * breath, RIG.chest[2])
    chestQ.copy(pelvis.quaternion).multiply(waist.quaternion).multiply(chest.quaternion)

    // Head: stabilised, looking around while idle, tracking the aim when moving.
    const chestYaw = stanceYaw - hipYaw * 1.1 + hipYaw + lookYaw * 0.25
    head.rotation.set(
      -0.1 * w - 0.02 * breath + lookPitch,
      -chestYaw * 0.8 + lookYaw,
      -hipRoll * 0.4 + 0.04 * wobble(time * 0.13, 7),
    )
    counterLean(head.quaternion, 0.6)

    // Weapon carrier: counter the torso so the weapon tracks forward.
    const aimSway = 0.012 * idle * wobble(time * 0.5, 2.2)
    const runDip = w * 0.05
    carrier.position.set(
      -0.2 * cfg.A - 0.02 * w,
      0.06 - runDip - 0.105 * swap + 0.012 * breath,
      0.38 - 0.05 * swap - 0.02 * w,
    )
    const torsoPitch = 0.15 * w + 0.03 * breath
    carrier.rotation.set(
      -0.07 * idle - 0.06 * w - torsoPitch * 0.85 + 0.5 * swap + aimSway,
      -chestYaw + 0.02 * wobble(time * 0.4, 9) - 0.08 * swap,
      -0.05 - 0.6 * swap + 0.05 * w * Math.sin(TAU * gait),
    )
    counterLean(carrier.quaternion, 0.85)
    {
      const mass = Math.max(spec.recoil, 0.3)
      const wn = 46 / Math.sqrt(mass)
      const zeta = 0.42 + 0.12 * Math.min(mass, 2)
      let left = dt
      while (left > 1e-6) {
        const h = Math.min(left, 1 / 240)
        kickV += (-wn * wn * kickS - 2 * zeta * wn * kickV) * h
        kickS = Math.min(Math.max(kickS + kickV * h, -0.35), 1.25)
        left -= h
      }
      kickRoll *= Math.exp(-dt * 9)
      if (!Number.isFinite(kickS) || !Number.isFinite(kickV)) kickS = kickV = 0
    }
    const ks = kickS * 0.6 + rc * 0.4
    const kickZ = -0.075 * ks * spec.recoil
    kick.position.set(0, 0.012 * ks * spec.recoil, kickZ)
    kick.rotation.set(-0.13 * ks * spec.recoil, 0.015 * ks, 0.05 * kickRoll * Math.max(kickS, 0))
    flashes.forEach((f, i) => {
      const on = i === shown && i === flashGun && time < flashUntil && swapT >= 1
      f.visible = on
      if (on) {
        const s = 0.5 + 0.7 * rc
        f.scale.set(s, s, s * (0.8 + 0.4 * rc))
        f.rotation.set(0, 0, flashRoll)
      }
    })

    // ── Legs ──
    pelvis.updateMatrix()
    pelvisInv.copy(pelvis.matrix).invert()
    for (const leg of legGroups) {
      const ph = fract(gait + leg.phase)
      const inSwing = ph >= duty
      if (leg.swinging && !inSwing) {
        // Touch down where the foot is.
        leg.plant.copy(leg.world)
        leg.plantYaw = leg.yaw
        leg.swinging = false
      }
      if (!inSwing) leg.skipped = false
      else if (!leg.swinging && !leg.skipped) {
        // Idle steps only for feet that are out of place.
        if (moving || leg.error > 0.3) {
          leg.swinging = true
          leg.lift.subVectors(leg.plant, leg.home)
          leg.liftYaw = leg.plantYaw
        } else leg.skipped = true
      }
      let height = 0
      let s = 0
      const n = leg.neutral
      if (leg.swinging) {
        s = clamp01((ph - duty) / (1 - duty))
        // Land where the hip will be halfway through the next stance.
        const lead = (1 - s) * tSwing + 0.5 * tStance
        const hy = lowerYaw + clamp(turnRate * lead, -0.6, 0.6)
        const ch = Math.cos(hy)
        const sh = Math.sin(hy)
        let tx = posX + velX * lead + n.x * ch + n.z * sh - leg.home.x
        let tz = posZ + velZ * lead - n.x * sh + n.z * ch - leg.home.z
        const reach = Math.hypot(tx, tz)
        if (reach > G.reach) {
          tx *= G.reach / reach
          tz *= G.reach / reach
        }
        leg.target.set(leg.home.x + tx, 0, leg.home.z + tz)
        leg.targetYaw = hy + splay * leg.side
        // Interpolate relative to the hip so a fast body does not leave the foot behind.
        const e = smooth(s)
        leg.world.set(
          leg.home.x + leg.lift.x + (tx - leg.lift.x) * e,
          0,
          leg.home.z + leg.lift.z + (tz - leg.lift.z) * e,
        )
        leg.yaw = leg.liftYaw + wrap(leg.targetYaw - leg.liftYaw) * e
        const span = Math.hypot(tx - leg.lift.x, tz - leg.lift.z)
        height = G.lift * clamp(0.3 + span / 0.6, 0.3, 1) * Math.pow(Math.sin(PI * s), 0.8)
      } else {
        leg.world.copy(leg.plant)
        leg.yaw = leg.plantYaw
      }
      const dx = leg.world.x - posX
      const dz = leg.world.z - posZ
      footTarget.set(dx * cosA - dz * sinA, n.y + height, dx * sinA + dz * cosA)
      if (air > 0.01) {
        // Thrusters: the legs tuck under the body and trail the dash.
        const tuck = legs === 'spider' ? 0.8 : 1
        const cr = Math.cos(rel)
        const sr = Math.sin(rel)
        _v1.set(
          (n.x * cr + n.z * sr) * tuck - clamp(lvx * 0.012, -0.3, 0.3),
          n.y + (legs === 'spider' ? 0.16 : 0.08),
          (-n.x * sr + n.z * cr) * tuck - clamp(lvz * 0.012, -0.3, 0.3),
        )
        footTarget.lerp(_v1, air)
        // Keep the plant under the airborne foot so the landing is seamless.
        leg.plant.set(
          posX + footTarget.x * cosA + footTarget.z * sinA,
          0,
          posZ - footTarget.x * sinA + footTarget.z * cosA,
        )
        leg.world.copy(leg.plant)
        leg.plantYaw = leg.yaw
        leg.swinging = leg.skipped = false
      }
      if (legs === 'biped') {
        // Heel-to-toe roll along the direction of travel.
        let pitch: number
        if (leg.swinging)
          pitch =
            w *
            (0.4 * (1 - smooth(s * 1.6)) - 0.3 * Math.sin(PI * Math.min(1, s * 1.15)) * smooth(s * 2 - 0.6))
        else pitch = moving ? 0.4 * w * smooth((ph / duty - 0.7) / 0.3) : 0
        const footYaw = wrap(leg.yaw - aim)
        const roll = sp > 0.3 ? (lvx * Math.sin(footYaw) + lvz * Math.cos(footYaw)) / sp : 0
        pitch *= roll * (1 - air)
        footTarget.y += Math.abs(pitch) * (pitch > 0 ? 0.2 : 0.13)
        footTarget.applyMatrix4(pelvisInv)
        pole.set(0.12 * leg.side, 0, 1)
        solveTwoBone(leg.hip, footTarget, RIG.thigh, RIG.shin, pole, -1, ik)
        leg.upper.quaternion.copy(ik.upper)
        leg.lower.quaternion.copy(ik.lower)
        if (leg.foot) {
          // Foot flat on the ground (plus roll-off pitch), turned as it was planted.
          footQ.setFromEuler(_e.set(pitch, footYaw, 0, 'YXZ'))
          _q2.copy(pelvis.quaternion).multiply(ik.lowerWorld).invert()
          leg.foot.quaternion.copy(_q2).multiply(footQ)
        }
      } else if (leg.coxa) {
        footTarget.applyMatrix4(pelvisInv)
        const c = leg.coxa
        const yaw = Math.atan2(footTarget.x - c.position.x, footTarget.z - c.position.z)
        c.rotation.set(0, yaw, 0)
        c.updateMatrix()
        tmpM.copy(c.matrix).invert()
        footTarget.applyMatrix4(tmpM)
        pole.set(0, 1, 0.35)
        solveTwoBone(leg.hip, footTarget, RIG.femur, RIG.tibia, pole, 1, ik)
        leg.upper.quaternion.copy(ik.upper)
        leg.lower.quaternion.copy(ik.lower)
      }
    }

    // Track belts: each side runs at the hull speed plus its share of the turn.
    if (legs === 'tracks') {
      const vFwd = velX * sinL + velZ * cosL
      travel[0] = (travel[0] ?? 0) + (vFwd - turnRate * RIG.trackX) * dt
      travel[1] = (travel[1] ?? 0) + (vFwd + turnRate * RIG.trackX) * dt
    }
    const v = clamp(lvz, 0, 3.5) + 0.3 * Math.min(Math.abs(lvx), 3)

    // ── Arms (IK onto the weapon grips) ──
    carrier.updateMatrix()
    kick.updateMatrix()
    tmpM.copy(carrier.matrix).multiply(kick.matrix)
    _q1.setFromRotationMatrix(tmpM)
    for (const arm of arms) locateWrist(arm, spec)
    // Keep the gun rigid. If a wrist is beyond reach during a swap or dash,
    // pull the entire weapon and both grip targets in before solving either arm.
    const reach = RIG.upperArm + RIG.forearm - 0.012
    for (const arm of arms) {
      pull.subVectors(arm.shoulder, arm.wrist)
      const length = pull.length()
      if (length <= reach) continue
      pull.multiplyScalar((length - reach) / length)
      carrier.position.add(pull)
      for (const other of arms) other.wrist.add(pull)
    }
    for (const arm of arms) poseArm(arm)

    // ── Mounts: turrets cancel the torso twist and keep most of the lean out ──
    if (mounts.some((m) => m.gun >= 0 || m.base.visible)) {
      _q2.copy(identity).slerp(leanQ, 0.3)
      for (let i = 0; i < mounts.length; i++) {
        const m = mounts[i]
        if (!m) continue
        const on = m.gun >= 0
        m.deploy = dt === 0 ? (on ? 1 : 0) : damp(m.deploy, on ? 1 : 0, on ? 7 : 10, dt)
        m.base.visible = m.deploy > 0.02
        if (!m.base.visible) continue
        const fold = 1 - smooth(m.deploy)
        const spec = WEAPONS[m.gun]
        const mass = Math.max(spec?.recoil ?? 1, 0.3)
        if (m.pending > 0 && on) {
          m.pending = 0
          m.kickV += 9 + 5 * mass
          m.flashUntil = time + 0.045
          m.roll = Math.random() * TAU
        }
        // Stiffer than the arms: a mount is braced on the chassis.
        const wn = 58 / Math.sqrt(mass)
        const zeta = 0.5 + 0.1 * Math.min(mass, 2)
        for (let left = dt; left > 1e-6; left -= 1 / 240) {
          const h = Math.min(left, 1 / 240)
          m.kickV += (-wn * wn * m.kickS - 2 * zeta * wn * m.kickV) * h
          m.kickS = clamp(m.kickS + m.kickV * h, -0.35, 1.25)
        }
        if (!Number.isFinite(m.kickS) || !Number.isFinite(m.kickV)) m.kickS = m.kickV = 0
        // Turret: root-aligned aim with a little lean, idle drift and fold-down.
        const drift = 0.01 * idle * wobble(time * 0.45, 3 + i * 2.1)
        _q1.setFromEuler(_e.set(-0.02 * idle + drift + 0.9 * fold, drift * 0.7, 0))
        m.turret.quaternion.copy(chestQ).invert().multiply(_q2).multiply(_q1)
        const ks = m.kickS
        const sz = m.scale
        m.kick.rotation.set(-0.12 * ks * mass, 0, 0)
        const g = m.guns.get(m.gun)
        if (g) {
          g.group.position.set(m.seat[0], m.seat[1] + 0.01 * ks * sz, m.seat[2] - 0.14 * ks * mass * sz)
          const lit = on && time < m.flashUntil && m.deploy > 0.9
          g.flash.visible = lit
          if (lit) {
            g.flash.scale.set(0.8, 0.8, 0.9)
            g.flash.rotation.set(0, 0, m.roll)
          }
        }
      }
    }

    // ── Bones ──
    root.updateMatrixWorld(true)
    _m1.copy(root.matrixWorld).invert()
    skin.sync()
    for (let b = 0; b < pistonBones; b++) {
      const group = bones[b]?.group
      if (group && skin.shows(b)) skin.set(b, _m2.multiplyMatrices(_m1, group.matrixWorld))
    }
    for (let i = 0; i < pistons.length; i++) {
      const p = pistons[i]
      if (!p) continue
      _v1.copy(p.pa).applyMatrix4(p.a.matrixWorld).applyMatrix4(_m1)
      _v2.copy(p.pb).applyMatrix4(p.b.matrixWorld).applyMatrix4(_m1)
      _dir.subVectors(_v2, _v1)
      const len = _dir.length()
      _dir.divideScalar(len || 1)
      _q1.setFromUnitVectors(_up, _dir)
      _s.set(p.r, len * 0.62, p.r)
      _m2.compose(_v1, _q1, _s)
      skin.set(pistonBones + i, _m2)
      _q2.setFromUnitVectors(_up, _v3.copy(_dir).negate())
      _s.set(p.r, len * 0.6, p.r)
      _m2.compose(_v2, _q2, _s)
      skin.set(pistonBones + pistons.length + i, _m2)
    }

    if (base && wheelBones >= 0) {
      // Hull space to root space.
      _m3.multiplyMatrices(_m1, base.matrixWorld)
      wheelSpec.forEach((ws, i) => {
        _q1.setFromAxisAngle(_v1.set(1, 0, 0), (travel[ws.x > 0 ? 0 : 1] ?? 0) / ws.r)
        _s.set(0.2, ws.r, ws.r)
        _m2.compose(_v2.set(ws.x, ws.y, ws.z), _q1, _s)
        skin.set(wheelBones + i, _m2.premultiply(_m3))
      })
      const L = RIG.trackLen
      const R = RIG.trackR
      const cy = R + 0.02
      for (let side = 0; side < 2; side++) {
        const x = side === 0 ? RIG.trackX : -RIG.trackX
        for (let i = 0; i < linkCount; i++) {
          const s = fract(i / linkCount + (travel[side] ?? 0) / perimeter) * perimeter
          let y: number
          let z: number
          let ang: number
          if (s < L) {
            z = L / 2 - s
            y = cy - R
            ang = PI
          } else if (s < L + PI * R) {
            const a = (s - L) / R
            z = -L / 2 - R * Math.sin(a)
            y = cy - R * Math.cos(a)
            ang = Math.atan2(-Math.sin(a), -Math.cos(a))
          } else if (s < 2 * L + PI * R) {
            z = -L / 2 + (s - L - PI * R)
            y = cy + R
            ang = 0
          } else {
            const a = (s - 2 * L - PI * R) / R
            z = L / 2 + R * Math.sin(a)
            y = cy + R * Math.cos(a)
            ang = Math.atan2(Math.sin(a), Math.cos(a))
          }
          _q1.setFromAxisAngle(_v1.set(1, 0, 0), ang)
          _m2.compose(_v2.set(x, y, z), _q1, _s.set(1, 1, 1))
          skin.set(linkBones + side * linkCount + i, _m2.premultiply(_m3))
        }
      }
    }

    // ── Scarf ──
    relMatrix(chest, root, chestRel)
    scarf.update(dt, time, chestRel, v)

    // ── Glow: slow breathing pulse with rare flicker (shared material) ──
    const flicker = fract(Math.sin(Math.floor(time * 24) * 91.7) * 4371.3) > 0.985 ? 0.55 : 1
    mats.glow.color.setScalar((0.86 + 0.14 * Math.sin(time * 2.2)) * flicker)
    fresh = true
  }

  let disposed = false
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    root.removeFromParent()
    skin.dispose()
    scarf.dispose()
    releaseBlueprint(cfg, models)
    releaseMaterials()
  }

  // Settle into the rest pose so the model is valid before the first frame.
  update(0, 0, 0, 0)
  last = Number.NaN
  shown = -1
  placed = false
  virtualZ = 0

  return {
    root,
    muzzle,
    muzzles,
    fire,
    equip,
    muzzleOf,
    weaponModel(gun: number) {
      const group = new THREE.Group()
      group.name = `weapon${gun}`
      meshes(group, getPart(bp, `weapon${gun}`), mats)
      return group
    },
    update,
    dispose,
  }
}

export type { Armor, Legs }
