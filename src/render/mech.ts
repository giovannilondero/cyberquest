// Player cyborg: an articulated, procedurally modelled hard-surface mech.
//
// Draw calls: every moving group carries one mesh per material it uses
// (geometry merged per group+material); hydraulics, wheels and track links are
// instanced; geometry is cached per configuration and materials/textures are
// shared by every instance (ref-counted, released by `dispose`).
import * as THREE from 'three'
import * as body from './mech/body.ts'
import { solveTwoBone, twoBoneResult } from './mech/ik.ts'
import { Kit, SLOTS, type Part, type Slot } from './mech/kit.ts'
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
import { WEAPONS, WEAPON_BUILDERS, flashColor, flashGeometry } from './mech/weapons.ts'

export type MechLegs = Legs
export type MechArmor = Armor

export interface Mech {
  readonly root: THREE.Group
  /** Muzzle of the weapon currently in hand (child of the weapon rig). */
  readonly muzzle: THREE.Object3D
  /**
   * @param time seconds (monotonic)
   * @param speed normalised locomotion speed 0..1
   * @param recoil normalised recoil impulse 0..1 (decayed by the caller)
   * @param weapon 0 rifle, 1 shotgun, 2 railgun, 3 plasma
   */
  update(time: number, speed: number, recoil: number, weapon: number): void
  dispose(): void
}

/** Top walking speed (m/s) that `speed = 1` maps to, for foot planting. */
const VMAX = 2.2
const SWAP_TIME = 0.6
const PI = Math.PI
const TAU = PI * 2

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

function buildBlueprint(cfg: Config): Blueprint {
  const parts = new Map<string, Part>()
  let seed = 1
  const add = (name: string, fn: (kit: Kit) => void): void => {
    parts.set(name, part(seed++, fn))
  }
  add('pelvis', (k) => {
    body.pelvis(k, cfg)
    if (cfg.legs === 'tracks') trackPelvisAdapter(k)
    if (cfg.legs === 'spider') spiderHub(k, cfg)
  })
  add('chest', (k) => {
    body.chest(k, cfg)
    // The abdomen rides with the chest: one group fewer to draw.
    k.at({ p: [-RIG.chest[0], -RIG.chest[1], -RIG.chest[2]] }, () => body.waist(k, cfg))
  })
  add('head', (k) => body.head(k, cfg))
  for (const [s, side] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    add(`pauldron${s}`, (k) => body.pauldron(k, cfg, side))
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
  WEAPON_BUILDERS.forEach((build, i) => add(`weapon${i}`, (k) => build(k, cfg)))
  const flashes = WEAPONS.map((spec) => flashGeometry(flashColor(cfg, spec), spec.flashSize))
  return { parts, flashes }
}

function acquireBlueprint(cfg: Config): Blueprint {
  const key = `${cfg.legs}|${cfg.armor}|${cfg.accent}`
  let entry = blueprints.get(key)
  if (!entry) {
    entry = { bp: buildBlueprint(cfg), refs: 0 }
    blueprints.set(key, entry)
  }
  entry.refs++
  return entry.bp
}

function releaseBlueprint(cfg: Config): void {
  const key = `${cfg.legs}|${cfg.armor}|${cfg.accent}`
  const entry = blueprints.get(key)
  if (!entry) return
  entry.refs--
  if (entry.refs > 0) return
  blueprints.delete(key)
  for (const p of entry.bp.parts.values()) for (const g of p.values()) g.dispose()
  for (const g of entry.bp.flashes) g.dispose()
}

// ───────────────────────────── helpers ─────────────────────────────

function getPart(bp: Blueprint, name: string): Part {
  const p = bp.parts.get(name)
  if (!p) throw new Error(`mech: missing part ${name}`)
  return p
}

function attach(group: THREE.Object3D, p: Part, mats: MechMaterials): void {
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

function instanced(
  p: Part,
  slot: Slot,
  mats: MechMaterials,
  count: number,
  name: string,
): THREE.InstancedMesh {
  const geo = p.get(slot)
  if (!geo) throw new Error(`mech: ${name} has no ${slot}`)
  const m = new THREE.InstancedMesh(geo, mats.slots[slot], count)
  m.name = name
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  m.frustumCulled = false
  m.castShadow = true
  m.receiveShadow = true
  return m
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}
const fract = (x: number): number => x - Math.floor(x)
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

export function createMech(legs: Legs = 'biped', armor: Armor = 'medium', accent = 0xff561c): Mech {
  const cfg = config(legs, armor, accent)
  const mats = acquireMaterials()
  const bp = acquireBlueprint(cfg)

  const root = new THREE.Group()
  root.name = 'mech'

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
    arms.push({ side, pad, upper, fore, hand, shoulder: new THREE.Vector3(...sh) })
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

  // ── Locomotion ──
  interface Leg {
    readonly side: 1 | -1
    readonly upper: THREE.Group
    readonly lower: THREE.Group
    readonly foot?: THREE.Group
    readonly coxa?: THREE.Group
    readonly hip: THREE.Vector3
    readonly neutral: THREE.Vector3
    readonly phase: number
  }
  const legGroups: Leg[] = []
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
      legGroups.push({
        side,
        upper: thighG,
        lower: shinG,
        foot: footG,
        hip,
        neutral: new THREE.Vector3(0.23 * side, RIG.ankle, side === 1 ? 0.09 : -0.07),
        phase: side === 1 ? 0 : 0.5,
      })
      P(pelvis, [0.25 * side, -0.07, 0.03], shinG, [0.085 * side, -0.09, 0.0])
      P(shinG, [0, -0.1, -0.11], footG, [0, -0.02, -0.12], 0.8)
    }
  } else if (legs === 'spider') {
    const order: ReadonlyArray<readonly [number, number, number]> = [
      [1, 1, 0],
      [-1, 1, 0.5],
      [1, -1, 0.5],
      [-1, -1, 0],
    ]
    for (const [sx, sz, phase] of order) {
      const side = sx === 1 ? 1 : -1
      const c = node('coxa', pelvis, [RIG.coxa[0] * sx, RIG.coxa[1], RIG.coxa[2] * sz])
      const f = node('femur', c, [0, 0, 0.1])
      const t = node('tibia', f, [0, -RIG.femur, 0])
      attach(c, getPart(bp, 'coxa'), mats)
      attach(f, getPart(bp, 'femur'), mats)
      attach(t, getPart(bp, 'tibia'), mats)
      legGroups.push({
        side,
        upper: f,
        lower: t,
        coxa: c,
        hip: new THREE.Vector3(0, 0, 0.1),
        neutral: new THREE.Vector3(0.64 * sx, 0, 0.58 * sz),
        phase,
      })
      P(c, [0, 0.07, 0.03], f, [0, -0.22, 0.07])
      P(f, [0, -0.12, -0.08], t, [0, -0.14, -0.05], 0.9)
    }
  } else {
    const base = node('base', root)
    attach(base, getPart(bp, 'base'), mats)
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) P(base, [0.12 * sx, 0.5, 0.1 * sz], pelvis, [0.1 * sx, -0.08, 0.06 * sz], 1.2)
    }
  }
  // Upper body hydraulics
  for (const arm of arms) {
    const s = arm.side
    P(arm.upper, [0.0, -0.08, 0.075], arm.fore, [0, -0.08, 0.07], 0.9)
    P(chest, [0.2 * s, 0.43, -0.07], arm.pad, [0.06 * s, 0.03, -0.07], 0.8)
  }
  for (const s of [1, -1]) P(chest, [0.075 * s, 0.47, -0.05], head, [0.065 * s, 0.1, -0.06], 0.6)

  // Instanced hydraulics
  const pistonBodies = instanced(getPart(bp, 'pistonBody'), 'metal', mats, pistons.length, 'mech/pistonBody')
  const pistonRods = instanced(getPart(bp, 'pistonRod'), 'metal', mats, pistons.length, 'mech/pistonRod')
  root.add(pistonBodies, pistonRods)

  // Tracks: wheels + links
  let wheels: THREE.InstancedMesh | undefined
  let links: THREE.InstancedMesh | undefined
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
    wheels = instanced(getPart(bp, 'wheel'), 'metal', mats, wheelSpec.length, 'mech/wheels')
    links = instanced(getPart(bp, 'link'), 'metal', mats, linkCount * 2, 'mech/links')
    root.add(wheels, links)
  }

  // Scarf
  const scarf = new Scarf(mats.scarf, clothColor(cfg), [
    { center: new THREE.Vector3(0, 0.25, -0.3), radius: 0.27 },
    { center: new THREE.Vector3(0, 0.2, 0), radius: 0.3 },
    { center: new THREE.Vector3(0, -0.25, -0.05), radius: 0.24 },
  ])
  root.add(scarf.mesh)

  // ── State ──
  const ik = twoBoneResult()
  let last = Number.NaN
  let gait = 0
  let walk = 0
  let travel = 0
  let shown = -1
  let target = -1
  let swapT = 1
  let lastRecoil = 0
  let flashRoll = 0
  const footTarget = new THREE.Vector3()
  const pole = new THREE.Vector3()
  const pelvisInv = new THREE.Matrix4()
  const tmpM = new THREE.Matrix4()
  const wrist = new THREE.Vector3()
  const handQ = new THREE.Quaternion()
  const basis = new THREE.Matrix4()
  const gx = new THREE.Vector3()
  const gy = new THREE.Vector3()
  const gz = new THREE.Vector3()
  const grip = new THREE.Vector3()
  const footQ = new THREE.Quaternion()
  const chestRel = new THREE.Matrix4()

  const showWeapon = (i: number): void => {
    shown = i
    weapons.forEach((w, k) => (w.visible = k === i))
    const spec = WEAPONS[i]
    if (spec) muzzle.position.set(...spec.muzzle)
  }

  const poseArm = (arm: Arm, spec: (typeof WEAPONS)[number]): void => {
    const g = arm.side === 1 ? spec.left : spec.right
    // Weapon → chest
    tmpM.copy(carrier.matrix).multiply(kick.matrix)
    _q1.setFromRotationMatrix(tmpM)
    gx.set(...g.x)
    gy.set(...g.y)
    gz.crossVectors(gx, gy)
    basis.makeBasis(gx, gy, gz)
    handQ.setFromRotationMatrix(basis).premultiply(_q1)
    grip.set(...g.pos).applyMatrix4(tmpM)
    // Wrist = grip − R·handGrip
    wrist.set(...RIG.handGrip).applyQuaternion(handQ)
    wrist.subVectors(grip, wrist)
    if (arm.side === 1) pole.set(0.9, -0.7, -0.35)
    else pole.set(-0.8, -0.8, -0.5)
    solveTwoBone(arm.shoulder, wrist, RIG.upperArm, RIG.forearm, pole, 1, ik)
    arm.upper.quaternion.copy(ik.upper)
    arm.fore.quaternion.copy(ik.lower)
    arm.hand.quaternion.copy(ik.lowerWorld).invert().multiply(handQ)
    arm.pad.quaternion.identity().slerp(ik.upper, 0.22)
  }

  const update = (time: number, speed: number, recoil: number, weapon: number): void => {
    const dt = Number.isNaN(last) ? 0 : Math.min(Math.max(time - last, 0), 0.1)
    last = time
    const spd = Math.min(Math.max(speed, 0), 1)
    const rc = Math.min(Math.max(recoil, 0), 1)
    walk = dt === 0 ? spd : damp(walk, spd, 5, dt)
    const w = walk
    const idle = 1 - w
    const v = VMAX * w
    travel += v * dt

    // Weapon switching
    const wi = Math.min(WEAPONS.length - 1, Math.max(0, Math.round(weapon)))
    if (shown < 0) {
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
    const stance = 0.62
    const freq = legs === 'spider' ? 1.1 + 1.0 * w : 0.9 + 1.0 * w
    gait = fract(gait + dt * freq)
    const stride = (v * stance) / freq

    // ── Body ──
    const breath = Math.sin(time * TAU * 0.27)
    const shift = Math.sin(time * TAU * 0.11)
    let bob = 0
    let sway = 0
    let hipYaw = 0
    let hipRoll = 0
    if (legs === 'biped') {
      bob = 0.022 * w * Math.cos(TAU * 2 * (gait - 0.31)) - 0.045 * w
      sway = 0.032 * w * Math.cos(TAU * (gait - 0.31)) + 0.018 * idle * shift
      hipYaw = -0.11 * w * Math.cos(TAU * gait)
      hipRoll = -0.04 * w * Math.cos(TAU * (gait - 0.31)) + 0.02 * idle * shift
      bob += -0.012 * idle * Math.abs(shift)
    } else if (legs === 'spider') {
      bob = 0.012 * w * Math.cos(TAU * 2 * gait) - 0.02 * w
      sway = 0.01 * idle * shift
      hipYaw = 0.04 * w * Math.sin(TAU * gait)
    } else {
      bob = 0.003 * w * Math.sin(time * 47) + 0.002 * idle * breath
      hipRoll = 0.01 * w * Math.sin(time * 3.1)
    }
    pelvis.position.set(sway, RIG.pelvisY + bob + 0.004 * breath, 0)
    pelvis.rotation.set(0.02 * w, hipYaw, hipRoll)

    const stanceYaw = -0.3
    const lookYaw = wobble(time * 0.21, 1.3) * 0.3 * idle
    const lookPitch = wobble(time * 0.17, 4.1) * 0.08 * idle
    waist.rotation.set(0.1 * w + 0.012 * breath, stanceYaw - hipYaw * 0.6, -hipRoll * 0.6)
    const lean = -0.045 * rc * spec.recoil
    chest.rotation.set(0.03 * w + 0.018 * breath + lean, -hipYaw * 0.5 + lookYaw * 0.25, -hipRoll * 0.3)
    chest.position.set(RIG.chest[0], RIG.chest[1] + 0.006 * breath, RIG.chest[2])

    // Head: stabilised, looking around while idle, tracking the aim when moving.
    const chestYaw = stanceYaw - hipYaw * 1.1 + hipYaw + lookYaw * 0.25
    head.rotation.set(
      -0.1 * w - 0.02 * breath + lookPitch,
      -chestYaw * 0.8 + lookYaw,
      -hipRoll * 0.4 + 0.04 * wobble(time * 0.13, 7),
    )

    // Weapon carrier: counter the torso so the weapon tracks forward.
    const aimSway = 0.012 * idle * wobble(time * 0.5, 2.2)
    const runDip = w * 0.05
    carrier.position.set(
      -0.1 - 0.03 * w,
      0.06 - runDip - 0.22 * swap + 0.012 * breath,
      0.36 - 0.1 * swap - 0.03 * w,
    )
    const torsoPitch = 0.15 * w + 0.03 * breath
    carrier.rotation.set(
      -0.07 * idle - 0.06 * w - torsoPitch * 0.85 + 0.75 * swap + aimSway,
      -chestYaw * 0.92 + 0.02 * wobble(time * 0.4, 9) - 0.3 * swap,
      -0.05 - 0.6 * swap + 0.05 * w * Math.sin(TAU * gait),
    )
    if (rc > lastRecoil + 0.2) flashRoll = Math.random() * TAU
    lastRecoil = rc
    const kickZ = -0.075 * rc * spec.recoil
    kick.position.set(0, 0.012 * rc * spec.recoil, kickZ)
    kick.rotation.set(-0.13 * rc * spec.recoil, 0.015 * rc, 0)
    flashes.forEach((f, i) => {
      const on = i === shown && rc > 0.35 && swapT >= 1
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
      let dz: number
      let lift: number
      let pitch = 0
      if (ph < stance) {
        dz = stride * (0.5 - ph / stance)
        lift = 0
        pitch = 0.4 * w * smooth((ph - stance * 0.7) / (stance * 0.3))
      } else {
        const s = (ph - stance) / (1 - stance)
        dz = stride * (-0.5 + smooth(s))
        lift = (legs === 'spider' ? 0.14 : 0.13) * Math.min(1, w * 3) * Math.pow(Math.sin(PI * s), 0.8)
        pitch =
          w * (0.4 * (1 - smooth(s * 1.6)) - 0.3 * Math.sin(PI * Math.min(1, s * 1.15)) * smooth(s * 2 - 0.6))
      }
      footTarget.set(leg.neutral.x, leg.neutral.y + lift, leg.neutral.z + dz)
      if (legs === 'biped') {
        footTarget.y += pitch > 0 ? pitch * 0.2 : -pitch * 0.13
        footTarget.applyMatrix4(pelvisInv)
        pole.set(0.12 * leg.side, 0, 1)
        solveTwoBone(leg.hip, footTarget, RIG.thigh, RIG.shin, pole, -1, ik)
        leg.upper.quaternion.copy(ik.upper)
        leg.lower.quaternion.copy(ik.lower)
        if (leg.foot) {
          // Foot flat on the ground (plus roll-off pitch and a slight splay).
          footQ.setFromEuler(_e.set(pitch, (0.05 + 0.09 * idle) * leg.side, 0, 'YXZ'))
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

    // ── Arms (IK onto the weapon grips) ──
    carrier.updateMatrix()
    kick.updateMatrix()
    for (const arm of arms) poseArm(arm, spec)

    // ── Instanced mechanics ──
    root.updateMatrixWorld(true)
    _m1.copy(root.matrixWorld).invert()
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
      pistonBodies.setMatrixAt(i, _m2)
      _q2.setFromUnitVectors(_up, _v3.copy(_dir).negate())
      _s.set(p.r, len * 0.6, p.r)
      _m2.compose(_v2, _q2, _s)
      pistonRods.setMatrixAt(i, _m2)
    }
    pistonBodies.instanceMatrix.needsUpdate = true
    pistonRods.instanceMatrix.needsUpdate = true

    if (wheels && links) {
      wheelSpec.forEach((ws, i) => {
        _q1.setFromAxisAngle(_v1.set(1, 0, 0), travel / ws.r)
        _s.set(0.2, ws.r, ws.r)
        _m2.compose(_v2.set(ws.x, ws.y, ws.z), _q1, _s)
        wheels?.setMatrixAt(i, _m2)
      })
      wheels.instanceMatrix.needsUpdate = true
      const L = RIG.trackLen
      const R = RIG.trackR
      const cy = R + 0.02
      for (let side = 0; side < 2; side++) {
        const x = side === 0 ? RIG.trackX : -RIG.trackX
        for (let i = 0; i < linkCount; i++) {
          const s = fract(i / linkCount + travel / perimeter) * perimeter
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
          links.setMatrixAt(side * linkCount + i, _m2)
        }
      }
      links.instanceMatrix.needsUpdate = true
    }

    // ── Scarf ──
    relMatrix(chest, root, chestRel)
    scarf.update(dt, time, chestRel, v)

    // ── Glow: slow breathing pulse with rare flicker (shared material) ──
    const flicker = fract(Math.sin(Math.floor(time * 24) * 91.7) * 4371.3) > 0.985 ? 0.55 : 1
    mats.glow.color.setScalar((0.86 + 0.14 * Math.sin(time * 2.2)) * flicker)
  }

  let disposed = false
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    root.removeFromParent()
    pistonBodies.dispose()
    pistonRods.dispose()
    wheels?.dispose()
    links?.dispose()
    scarf.dispose()
    releaseBlueprint(cfg)
    releaseMaterials()
  }

  // Settle into the rest pose so the model is valid before the first frame.
  update(0, 0, 0, 0)
  last = Number.NaN
  shown = -1

  return { root, muzzle, update, dispose }
}

export type { Armor, Legs }
