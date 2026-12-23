import * as T from 'three'
import type { Drop, Expedition, Gate, Objective, ObjectiveKind, Point } from '../mission.ts'
import { Bars, Decals, RING, screenMaterial, setMat } from './objects/kit.ts'
import {
  beaconModel,
  creditsModel,
  extinguisherModel,
  gateFrameModel,
  gateHeaderModel,
  gatePanelModel,
  generatorModel,
  hackModel,
  medkitModel,
  reactorModel,
  sentryKitModel,
  turretModel,
  welderModel,
} from './objects/models.ts'

/** Mission interactables: gates, objectives, pickups, deployed turrets and the boss beacon. */
export interface Objects {
  /** `visible(x, z, radius)` skips gates that can neither show nor shade the screen. */
  update(
    expedition: Expedition | undefined,
    time: number,
    pilot?: Point,
    ending?: boolean,
    visible?: (x: number, z: number, radius: number) => boolean,
  ): void
  dispose(): void
}

type DropKind = Drop['kind']

/** Signature colours, also suitable for matching HUD labels. */
export const OBJECT_COLORS = {
  hack: 0x33dfff,
  defend: 0xffae1c,
  destroy: 0xff3b2f,
  complete: 0x46ff7e,
  credits: 0xffc83a,
  medkit: 0xff3d5a,
  turret: 0x33dfff,
  welder: 0xff8a1c,
  extinguisher: 0xc8f2ff,
  gate: 0xffb020,
  beacon: 0xff2bd6,
} as const

const ZONE: Record<ObjectiveKind, number> = { hack: 3, defend: 5, destroy: 1.65 }
const DROP_KINDS: readonly DropKind[] = ['credits', 'medkit', 'turret', 'welder', 'extinguisher']
const DROP_CAP = 64
const GATE_CAP = 24
const COLLAPSE = 1.15
const TAU = Math.PI * 2

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}
const easeOutBack = (t: number) => {
  const c = 1.9
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2)
}
const angleTo = (from: number, to: number) => {
  let d = (to - from) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return d
}

// Gate strip offsets, hoisted so drawing a gate allocates nothing.
const FACES = [-0.33, 0.33] as const
const SLOTS_X = [-3.76, 3.76] as const
const PYLONS_X = [-4.15, 4.15] as const

export function createObjects(scene: T.Scene, high: boolean): Objects {
  const root = new T.Group()
  root.name = 'mission-objects'
  scene.add(root)

  const geometries = new Set<T.BufferGeometry>()
  const materials = new Set<T.Material>()
  const keep = <G extends T.BufferGeometry>(g: G) => (geometries.add(g), g)
  const own = <M extends T.Material>(m: M) => (materials.add(m), m)

  // One body material per mesh kind (plain, instanced, instanced with per-instance tint):
  // a material shared between kinds makes three.js look up its program again every frame.
  const body = () => own(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42 }))
  const bodyMat = body()
  const dropBodyMat = body()
  const gateBodyMat = body()
  const glowMat = own(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
  const tintGlow = () => own(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
  const additive = (color: number, opacity: number) =>
    own(
      new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: T.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: T.DoubleSide,
        // additive and depth-free: one pass draws both sides as two would
        forceSinglePass: true,
      }),
    )
  const shadow = (m: T.Mesh) => {
    m.castShadow = high
    m.receiveShadow = high
    return m
  }

  const decals = new Decals(root, 256)
  const bars = new Bars(root, 256)
  materials.add(decals.mesh.material as T.Material).add(bars.mesh.material as T.Material)
  geometries.add(decals.mesh.geometry).add(bars.mesh.geometry)

  const tmpM = new T.Matrix4()
  const tmpL = new T.Matrix4()
  const tmpC = new T.Color()
  const scratch = new T.Matrix4()
  const mat = (...a: Parameters<typeof setMat> extends [T.Matrix4, ...infer R] ? R : never) =>
    setMat(scratch, ...a)
  const tmpC2 = new T.Color()
  const vP = new T.Vector3()
  const vS = new T.Vector3()
  const qR = new T.Quaternion()
  const eR = new T.Euler()
  const white = new T.Color(1, 1, 1)
  const color = (hex: number) => new T.Color(hex)
  const C = Object.fromEntries(Object.entries(OBJECT_COLORS).map(([k, v]) => [k, color(v)])) as Record<
    keyof typeof OBJECT_COLORS,
    T.Color
  >

  const instanced = (geo: T.BufferGeometry, material: T.Material, cap: number, tint = false) => {
    const m = new T.InstancedMesh(keep(geo), material, cap)
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    m.frustumCulled = false
    m.count = 0
    if (tint) {
      for (let i = 0; i < cap; i++) m.setColorAt(i, white)
      m.instanceColor?.setUsage(T.DynamicDrawUsage)
    }
    shadow(m)
    root.add(m)
    return m
  }

  /* ------------------------------------------------------------- pickups */
  const dropModels = {
    credits: creditsModel(),
    medkit: medkitModel(),
    turret: sentryKitModel(),
    welder: welderModel(),
    extinguisher: extinguisherModel(),
  }
  const dropMeshes = Object.fromEntries(
    DROP_KINDS.map((k) => {
      const body = instanced(dropModels[k].body, dropBodyMat, DROP_CAP)
      const glow = instanced(dropModels[k].glow, glowMat, DROP_CAP)
      glow.castShadow = false
      return [k, { body, glow, n: 0 }]
    }),
  ) as Record<DropKind, { body: T.InstancedMesh; glow: T.InstancedMesh; n: number }>
  const dropBorn = new Map<number, number>()
  const seen = new Set<number>()

  /* --------------------------------------------------------------- gates */
  const gateFrames = instanced(gateFrameModel(), gateBodyMat, GATE_CAP, true)
  const gatePanels = instanced(gatePanelModel(), gateBodyMat, GATE_CAP * 4, true)
  const gateHeaders = instanced(gateHeaderModel(), gateBodyMat, GATE_CAP, true)
  const gateMeshes = [gateFrames, gatePanels, gateHeaders]
  interface GateState {
    hp: number
    hit: number
    dead: number
    used: boolean
  }
  const gateState = new Map<string, GateState>()
  const dead = new T.Color(0.32, 0.3, 0.3)

  /** Damage and collapse clocks of a gate, kept even while it is off screen. */
  function trackGate(g: Gate, time: number) {
    const key = `${g.x}:${g.z}`
    let s = gateState.get(key)
    if (!s) {
      s = { hp: g.hp, hit: -99, dead: g.hp <= 0 ? -99 : Infinity, used: true }
      gateState.set(key, s)
    }
    s.used = true
    if (g.hp < s.hp) s.hit = time
    if (g.hp <= 0 && s.dead === Infinity) s.dead = time
    if (g.hp > 0) s.dead = Infinity
    s.hp = g.hp
    return s
  }

  /** `i` is the gate's index (seeds its wobble), `slot` its instance. */
  function drawGate(g: Gate, s: GateState, i: number, slot: number, time: number) {
    const frac = g.maxHp > 0 ? clamp01(g.hp / g.maxHp) : 0
    const fall = s.dead === Infinity ? 0 : clamp01((time - s.dead) / COLLAPSE)
    const shake = Math.max(0, 1 - (time - s.hit) / 0.3) * 0.06
    const dmg = 1 - frac
    const base = tmpM.compose(
      vP.set(g.x, 0, g.z),
      qR.setFromEuler(eR.set(0, g.alongX ? 0 : Math.PI / 2, 0)),
      vS.set(1, 1, 1),
    )
    const tint = fall > 0 ? tmpC.copy(white).lerp(dead, fall) : white

    tmpL.copy(base)
    if (fall > 0) tmpL.multiply(mat(0, -0.12 * fall, 0, 0, 0, 0, 1, 1 - 0.04 * fall, 1))
    gateFrames.setMatrixAt(slot, tmpL)
    gateFrames.setColorAt(slot, tint)

    for (let p = 0; p < 4; p++) {
      const seed = hash(i * 7 + p + g.x * 0.13 + g.z * 0.71)
      const dir = p % 2 ? 1 : -1
      const px = -2.94 + p * 1.96
      const jitter = Math.sin(time * 70 + p * 2) * shake
      let local: T.Matrix4
      if (fall <= 0) {
        // Dented and loosened as damage accumulates.
        local = mat(
          px + jitter,
          0,
          (seed - 0.5) * 0.12 * dmg,
          dir * dmg * 0.07 * seed,
          0,
          (seed - 0.5) * 0.05 * dmg,
        )
      } else {
        const delay = seed * 0.25
        const t = clamp01((fall * COLLAPSE - delay) / (COLLAPSE - 0.25))
        const k = t * t
        const ang = dir * (Math.PI / 2 - 0.08 * seed) * k
        local = mat(
          px + dir * 0.25 * k + (seed - 0.5) * 0.4 * k,
          Math.abs(Math.sin(ang)) * 0.25 + Math.sin(t * Math.PI) * 0.1,
          dir * 0.25 * k,
          ang,
          (seed - 0.5) * 0.5 * k,
          (seed - 0.5) * 0.25 * k,
        )
      }
      gatePanels.setMatrixAt(slot * 4 + p, tmpL.copy(base).multiply(local))
      gatePanels.setColorAt(slot * 4 + p, tint)
    }

    const hk = fall * fall
    tmpL
      .copy(base)
      .multiply(mat(Math.sin(time * 60) * shake, 3.15 - 2.85 * hk, 0.4 * hk, 0.35 * hk, 0, 0.12 * hk))
    gateHeaders.setMatrixAt(slot, tmpL)
    gateHeaders.setColorAt(slot, tint)

    if (fall > 0) return
    // hp strip on both faces of the header and light slots on the pylons
    const hot = tmpC2.copy(C.gate).lerp(C.destroy, clamp01((0.55 - frac) * 2.2))
    const flick = frac < 0.3 ? 0.55 + 0.45 * Math.sign(Math.sin(time * 23 + i)) : 1
    hot.multiplyScalar(2.4 * flick)
    const len = 7.4 * frac
    for (const z of FACES) {
      bars.push(
        tmpL.copy(base).multiply(mat(0, 3.05, z, 0, 0, 0, 7.4, 0.13, 0.03)),
        tmpC.setRGB(0.08, 0.05, 0.03),
      )
      if (len > 0.01)
        bars.push(
          tmpL.copy(base).multiply(mat(-3.7 + len / 2, 3.05, z * 1.01, 0, 0, 0, len, 0.11, 0.035)),
          hot,
        )
      for (const x of SLOTS_X)
        bars.push(tmpL.copy(base).multiply(mat(x, 1.8, z * 1.0, 0, 0, 0, 0.07, 2.6, 0.05)), hot)
      for (const x of PYLONS_X)
        bars.push(tmpL.copy(base).multiply(mat(x, 3.2, z * 2.02, 0, 0, 0, 0.4, 0.08, 0.03)), hot)
    }
    // pylon warning beacons pulse on top
    const pulse = 0.5 + 0.5 * Math.sin(time * 5 + i)
    for (const x of PYLONS_X)
      bars.push(
        tmpL.copy(base).multiply(mat(x, 4.2, 0.3, 0, time * 3, 0, 0.16, 0.12, 0.16)),
        tmpC.copy(hot).multiplyScalar(0.6 + pulse),
      )
  }

  /* ---------------------------------------------------------- objectives */
  interface ObjView {
    kind: ObjectiveKind
    group: T.Group
    done: number
    update(o: Objective, time: number, dt: number, tint: T.Color, done: number): void
    dispose(): void
  }
  const hackGeo = hackModel()
  const genGeo = generatorModel()
  const reactGeo = reactorModel()
  for (const g of [hackGeo, genGeo, reactGeo]) for (const v of Object.values(g)) keep(v as T.BufferGeometry)

  function buildObjective(kind: ObjectiveKind): ObjView {
    const group = new T.Group()
    group.name = `objective:${kind}`
    root.add(group)
    const local = new Set<T.Material>()
    const mine = <M extends T.Material>(m: M) => (local.add(m), m)
    const glow = mine(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
    const add = (geo: T.BufferGeometry, m: T.Material, parent: T.Object3D = group) => {
      const mesh = new T.Mesh(geo, m)
      if (m === bodyMat) shadow(mesh)
      parent.add(mesh)
      return mesh
    }
    const view: ObjView = {
      kind,
      group,
      done: 0,
      update: () => {},
      dispose() {
        root.remove(group)
        for (const m of local) m.dispose()
      },
    }
    if (kind === 'hack') {
      group.scale.setScalar(1.2)
      add(hackGeo.body, bodyMat)
      add(hackGeo.glow, glow)
      const screen = mine(screenMaterial(C.hack))
      add(hackGeo.screen, screen)
      const holo = add(hackGeo.holo, glow)
      const uplink = mine(
        new T.MeshBasicMaterial({
          transparent: true,
          blending: T.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
          side: T.DoubleSide,
          // additive and depth-free: one pass draws both sides as two would
          forceSinglePass: true,
        }),
      )
      const beam = add(keep(new T.CylinderGeometry(0.05, 0.22, 1, 8, 1, true).translate(0, 0.5, 0)), uplink)
      beam.position.set(0, 2.95, 0)
      view.update = (o, time, _dt, tint, done) => {
        glow.color.copy(tint)
        screen.uniforms.uColor!.value.copy(tint)
        screen.uniforms.uTime!.value = time
        screen.uniforms.uProg!.value = o.progress
        holo.position.set(0, 2.9 + Math.sin(time * 2) * 0.08, 0)
        holo.rotation.set(0.3 * Math.sin(time), time * (1.2 + o.progress * 4), 0)
        const s = 1 + o.progress * 0.25 + (done > 0 ? 0.15 * Math.sin(time * 4) : 0)
        holo.scale.setScalar(s * T.MathUtils.smoothstep(group.scale.y, 0.35, 1))
        uplink.color.copy(tint)
        uplink.opacity = o.progress > 0 && done < 1 ? 0.24 + 0.09 * Math.sin(time * 9) : 0
        beam.scale.set(1, 2.5 + 2 * o.progress, 1)
        beam.visible = uplink.opacity > 0.01 && group.scale.y > 1
      }
    } else if (kind === 'defend') {
      add(genGeo.body, bodyMat)
      add(genGeo.glow, glow)
      const core = add(genGeo.core, glow)
      const rings = [add(genGeo.ring, glow), add(genGeo.ring, glow)]
      view.update = (o, time, _dt, tint, done) => {
        glow.color.copy(tint)
        const hum = 0.85 + 0.15 * Math.sin(time * (6 + o.progress * 10))
        core.scale.set(hum, 1, hum)
        const speed = 0.8 + o.progress * 3.5
        rings.forEach((r, j) => {
          const ph = time * speed + j * Math.PI
          r.position.set(0, 1.65 + Math.sin(ph) * 0.85, 0)
          r.rotation.set(Math.sin(ph * 0.5) * 0.12, ph * (j ? -1 : 1), 0)
          r.scale.setScalar(1 - 0.12 * Math.abs(Math.sin(ph)) + done * 0.05)
        })
      }
    } else {
      add(reactGeo.body, bodyMat)
      add(reactGeo.glow, glow)
      const cage = new T.Group()
      group.add(cage)
      add(reactGeo.cage, bodyMat, cage)
      add(reactGeo.cageGlow, glow, cage)
      const core = add(reactGeo.core, glow)
      core.position.y = 1.75
      const bands = [add(reactGeo.band, glow), add(reactGeo.band, glow)]
      view.update = (o, time, _dt, tint, done) => {
        const p = o.progress
        // Unstable flicker grows with damage; once destroyed the husk goes dark and green.
        const flicker = done > 0.5 ? 0.35 : 1 + p * 0.6 * (hash(Math.floor(time * 24)) - 0.5)
        glow.color.copy(tint).multiplyScalar(flicker)
        const shake = done > 0.5 ? 0 : p * 0.05
        group.position.x += Math.sin(time * 53) * shake
        group.position.z += Math.cos(time * 47) * shake
        core.visible = done < 0.99
        const pulse = 1 + 0.08 * Math.sin(time * (5 + p * 14)) + p * 0.12
        core.scale.setScalar(pulse * (1 - done))
        core.rotation.set(time * 0.6, time * 0.9, 0)
        bands.forEach((b, j) => {
          b.visible = done < 0.99
          b.position.y = 1.75
          b.rotation.set(
            j ? time * 1.7 : Math.PI / 2 + Math.sin(time) * 0.3,
            j ? 0.5 : time * 2.1,
            j ? Math.PI / 2 : 0,
          )
          b.scale.setScalar(1 - done)
        })
        cage.rotation.set(0.2 * done, 0, -0.14 * done)
        cage.position.set(0.15 * done, -0.7 * done, 0)
      }
    }
    return view
  }
  const objViews: ObjView[] = []

  /* ------------------------------------------------------------- turrets */
  const tg = turretModel()
  for (const v of Object.values(tg)) keep(v)
  const turretGlow = tintGlow()
  turretGlow.color.copy(C.turret)
  const laserMat = additive(OBJECT_COLORS.turret, 0.45)
  const laserGeo = keep(new T.BoxGeometry(0.025, 0.025, 1).translate(0, 0, 0.5))
  interface TurretView {
    root: T.Group
    head: T.Group
    barrels: T.Mesh
    laser: T.Mesh
    born: number
    yaw: number
    used: boolean
  }
  const turretViews = new Map<number, TurretView>()
  function buildTurret(time: number, yaw: number): TurretView {
    const g = new T.Group()
    g.add(shadow(new T.Mesh(tg.base, bodyMat)), new T.Mesh(tg.baseGlow, turretGlow))
    const head = new T.Group()
    head.add(shadow(new T.Mesh(tg.head, bodyMat)), new T.Mesh(tg.headGlow, turretGlow))
    const barrels = shadow(new T.Mesh(tg.barrels, bodyMat))
    barrels.position.set(0, 0, 0.32)
    const laser = new T.Mesh(laserGeo, laserMat)
    laser.position.set(0, 0.1, 0.31)
    head.add(barrels, laser)
    g.add(head)
    root.add(g)
    return { root: g, head, barrels, laser, born: time, yaw, used: true }
  }

  /* -------------------------------------------------------------- beacon */
  const bg = beaconModel()
  for (const v of Object.values(bg)) keep(v)
  const beacon = new T.Group()
  beacon.name = 'boss-beacon'
  const beaconGlow = tintGlow()
  beaconGlow.color.copy(C.beacon)
  const beamMat = own(
    new T.MeshBasicMaterial({
      color: OBJECT_COLORS.beacon,
      vertexColors: true,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: T.DoubleSide,
      // additive and depth-free: one pass draws both sides as two would
      forceSinglePass: true,
    }),
  )
  beacon.add(shadow(new T.Mesh(bg.body, bodyMat)), new T.Mesh(bg.glow, beaconGlow))
  const crystal = new T.Mesh(bg.crystal, beaconGlow)
  const halos = [new T.Mesh(bg.halo, beaconGlow), new T.Mesh(bg.halo, beaconGlow)]
  const beam = new T.Mesh(bg.beam, beamMat)
  const beamCore = new T.Mesh(bg.beam, beamMat)
  beamCore.scale.set(0.35, 1, 0.35)
  beacon.add(crystal, ...halos, beam, beamCore)
  beacon.visible = false
  root.add(beacon)
  let beaconFade = 0

  /* -------------------------------------------------------------- update */
  const danger = new T.Color(0xff7022)
  const lightning = new T.Color(0xffcd39)
  let last = -1
  let disposed = false

  function update(
    ex: Expedition | undefined,
    time: number,
    pilot?: Point,
    ending = false,
    visible?: (x: number, z: number, radius: number) => boolean,
  ) {
    if (disposed) return
    const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, time - last))
    last = time
    decals.uTime.value = time
    decals.begin()
    bars.begin()

    for (const zone of ending ? [] : (ex?.hazards ?? [])) {
      const storm = zone.kind === 'storm'
      decals.push(
        zone.x,
        zone.z,
        zone.radius,
        zone.progress,
        storm ? RING.storm : RING.fire,
        storm ? lightning : danger,
        1.4,
      )
    }
    // pickups
    for (const k of DROP_KINDS) dropMeshes[k].n = 0
    seen.clear()
    for (const d of ending ? [] : (ex?.drops ?? [])) {
      const set = dropMeshes[d.kind]
      if (!set || set.n >= DROP_CAP) continue
      seen.add(d.id)
      let born = dropBorn.get(d.id)
      if (born === undefined) dropBorn.set(d.id, (born = time))
      const pop = easeOutBack(clamp01((time - born) / 0.4))
      const ph = d.id * 1.7
      const s =
        pop * (d.kind === 'credits' ? 0.9 + Math.min(0.35, Math.log10(1 + Math.max(0, d.value)) * 0.12) : 1)
      tmpM.compose(
        vP.set(d.x, 0.78 + Math.sin(time * 2.6 + ph) * 0.1, d.z),
        qR.setFromEuler(eR.set(0, time * (d.kind === 'credits' ? 2.4 : 1.4) + ph, 0)),
        vS.setScalar(Math.max(0.001, s * (d.kind === 'credits' ? 1.07 : 1.2))),
      )
      set.body.setMatrixAt(set.n, tmpM)
      set.glow.setMatrixAt(set.n, tmpM)
      set.n++
      decals.push(
        d.x,
        d.z,
        (d.kind === 'credits' ? 0.68 : 0.85) * Math.min(1, pop),
        0,
        RING.halo,
        C[d.kind],
        d.kind === 'credits' ? 1 : 1.2,
        d.id * 0.37,
      )
    }
    for (const k of DROP_KINDS) {
      const set = dropMeshes[k]
      set.body.count = set.glow.count = set.n
      // Empty batches skip their draws in both passes.
      set.body.visible = set.glow.visible = set.n > 0
      set.body.instanceMatrix.needsUpdate = set.glow.instanceMatrix.needsUpdate = true
    }
    for (const id of dropBorn.keys()) if (!seen.has(id)) dropBorn.delete(id)

    // gates
    for (const s of gateState.values()) s.used = false
    const gates = ex?.gates ?? []
    let gn = 0
    for (let i = 0; i < gates.length && gn < GATE_CAP; i++) {
      const gate = gates[i]!
      const s = trackGate(gate, time)
      // Off screen: the clocks run, nothing is drawn.
      if (!visible || visible(gate.x, gate.z, 5)) drawGate(gate, s, i, gn++, time)
    }
    for (const [k, s] of gateState) if (!s.used) gateState.delete(k)
    gateFrames.count = gateHeaders.count = gn
    gatePanels.count = gn * 4
    for (const m of gateMeshes) {
      m.visible = gn > 0
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }

    // objectives
    const objs = ex?.objectives ?? []
    for (let i = 0; i < objs.length; i++) {
      const o = objs[i]!
      let v = objViews[i]
      if (v && v.kind !== o.kind) {
        v.dispose()
        v = undefined
      }
      if (!v) {
        v = buildObjective(o.kind)
        v.done = o.progress >= 1 ? 1 : 0
        objViews[i] = v
      }
      v.done += ((o.progress >= 1 ? 1 : 0) - v.done) * Math.min(1, dt * 3)
      if (Math.abs(v.done - Math.round(v.done)) < 0.002) v.done = Math.round(v.done)
      const tint = tmpC.copy(C[o.kind]).lerp(C.complete, v.done)
      v.group.visible = true
      v.group.position.set(o.x, 0, o.z)
      // Retract tall equipment while the local pilot crosses the platform.
      const distance = pilot ? Math.hypot(pilot.x - o.x, pilot.z - o.z + 0.65) : Infinity
      const clear = T.MathUtils.smoothstep(distance, 1.05, 2.7)
      // Keep the entire footprint visible even when the top has folded down.
      v.group.scale.y = v.group.scale.x * (0.17 + 0.83 * clear)
      v.update(o, time, dt, tint, v.done)
      const flash = v.done > 0 && v.done < 1 ? 1 + 1.5 * Math.sin(v.done * Math.PI) : 1
      decals.push(
        o.x,
        o.z,
        ZONE[o.kind],
        clamp01(o.progress),
        RING.zone,
        tint,
        (0.9 - v.done * 0.68) * flash,
        i,
      )
    }
    for (let i = objs.length; i < objViews.length; i++) objViews[i]!.dispose()
    objViews.length = objs.length

    // deployed turrets
    for (const t of turretViews.values()) t.used = false
    for (const t of ex?.turrets ?? []) {
      let v = turretViews.get(t.id)
      if (!v) turretViews.set(t.id, (v = buildTurret(time, t.yaw)))
      v.used = true
      v.yaw += angleTo(v.yaw, t.yaw) * Math.min(1, dt * 14)
      const k = clamp01((time - v.born) / 0.75)
      const up = easeOutBack(k)
      v.root.position.set(t.x, 0, t.z)
      v.root.scale.set(1, Math.max(0.05, Math.min(1.1, up)), 1)
      v.head.position.set(0, 0.25 + 0.75 * up, 0)
      v.head.rotation.set(0, v.yaw, 0)
      v.barrels.rotation.z += dt * (k < 1 ? 2 : 9)
      v.barrels.scale.set(1, 1, Math.max(0.05, up))
      const life = clamp01(t.life)
      v.laser.visible = k >= 1 && (life > 0.25 || Math.sin(time * 20) > 0)
      v.laser.scale.set(1, 1, 4.5 + Math.sin(time * 9 + t.id) * 0.4)
      const lc = tmpC2.copy(C.turret).lerp(C.destroy, clamp01((0.35 - life) * 3))
      decals.push(t.x, t.z, 0.85, life, RING.life, lc, 1.4, t.id)
    }
    turretGlow.color.copy(C.turret).multiplyScalar(0.85 + 0.15 * Math.sin(time * 6))
    laserMat.opacity = 0.3 + 0.2 * Math.sin(time * 31)
    for (const [id, v] of turretViews)
      if (!v.used) {
        root.remove(v.root)
        turretViews.delete(id)
      }

    // boss summon beacon
    const hunt = ex?.stage === 'hunt'
    beaconFade = clamp01(beaconFade + (hunt ? dt * 1.5 : -dt * 2.5))
    if (hunt && dt === 0) beaconFade = 1
    beacon.visible = beaconFade > 0.001 && !!ex
    if (beacon.visible && ex) {
      const f = beaconFade
      beacon.position.set(ex.boss.x, -0.6 * (1 - f), ex.boss.z)
      crystal.position.y = 3.75 + Math.sin(time * 2.2) * 0.15
      crystal.rotation.set(0, time * 1.6, 0)
      halos.forEach((h, j) => {
        h.position.y = 3.75 + Math.sin(time * 1.3 + j * 2) * 0.35
        h.rotation.set(
          Math.sin(time * 0.9 + j) * 0.35,
          time * (j ? -1.2 : 0.9),
          Math.cos(time * 0.7 + j) * 0.3,
        )
        h.scale.setScalar(f * (1 + j * 0.25))
      })
      beaconGlow.color.copy(C.beacon).multiplyScalar(f * (0.8 + 0.3 * Math.sin(time * 4)))
      beamMat.opacity = f * (0.38 + 0.12 * Math.sin(time * 7))
      beam.scale.set(1 + 0.1 * Math.sin(time * 3), f, 1 + 0.1 * Math.sin(time * 3))
      beamCore.scale.set(0.35, f, 0.35)
      decals.push(ex.boss.x, ex.boss.z, 3.2, 1, RING.sigil, C.beacon, 1.4 * f)
    }

    decals.end()
    bars.end()
  }

  // One hidden view of each kind, kept for the whole mission, so the renderer links
  // their programs before play rather than when the first one appears.
  const primers = (['hack', 'defend', 'destroy'] as const).map((kind) => buildObjective(kind))
  const turretPrimer = buildTurret(0, 0).root
  for (const v of primers) {
    v.group.name = 'objective:primer'
    v.group.visible = false
  }
  turretPrimer.visible = false

  return {
    update,
    dispose() {
      if (disposed) return
      disposed = true
      for (const v of primers) v.dispose()
      for (const v of objViews) v.dispose()
      objViews.length = 0
      turretViews.clear()
      gateState.clear()
      dropBorn.clear()
      scene.remove(root)
      root.traverse((o) => {
        if (o instanceof T.InstancedMesh) o.dispose()
      })
      for (const g of geometries) g.dispose()
      for (const m of materials) m.dispose()
      geometries.clear()
      materials.clear()
    },
  }
}
