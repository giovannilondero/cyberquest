// Weapon pickups: the real gun model floating and turning over a lilac holo pad.
// Gun meshes reuse the mech kit (or imported GLB parts) and the shared mech materials;
// the pad is two additive vertex-coloured meshes whose geometry every drop shares.
import * as THREE from 'three'
import { plate, type Models } from './baku.ts'
import { Kit, SLOTS, type Part } from './mech/kit.ts'
import { acquireMaterials, releaseMaterials, type MechMaterials } from './mech/materials.ts'
import { config } from './mech/rig.ts'
import { WEAPON_BUILDERS } from './mech/weapons.ts'

import type { WeaponDrop } from '../game.ts'

export interface WeaponLoot {
  update(drops: readonly WeaponDrop[], time: number): void
  dispose(): void
}

/** Up to four players, four drops each; extra drops are simply not drawn. */
export const LOOT_CAP = 16
const TAU = Math.PI * 2
const LILAC = new THREE.Color(0xb48cff)
const VIOLET = new THREE.Color(0x7a3cff)
const GUN_SCALE = 1.3
const HOVER = 0.95
/** Weapon space puts the grip at the origin; the bore midpoint sits this far along +Z. */
const GUN_CENTRE = 0.3
const SPAWN = 0.35
const LOOT_CFG = config('biped', 'medium', 0xb48cff)

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

/** Concatenates non-indexed geometries keeping only position and colour. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = []
  const col: number[] = []
  for (const p of parts) {
    const g = p.index ? p.toNonIndexed() : p
    const a = g.getAttribute('position')
    const c = g.getAttribute('color')
    for (let i = 0; i < a.count; i++) {
      pos.push(a.getX(i), a.getY(i), a.getZ(i))
      col.push(c.getX(i), c.getY(i), c.getZ(i))
    }
    if (g !== p) g.dispose()
    p.dispose()
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  out.computeBoundingSphere()
  return out
}

function paint(g: THREE.BufferGeometry, fn: (p: THREE.Vector3) => THREE.Color): THREE.BufferGeometry {
  const a = g.getAttribute('position')
  const col = new Float32Array(a.count * 3)
  const v = new THREE.Vector3()
  for (let i = 0; i < a.count; i++) {
    const c = fn(v.fromBufferAttribute(a, i))
    col[i * 3] = c.r
    col[i * 3 + 1] = c.g
    col[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}

/** Static part: radial-gradient disc plus a soft light column that fades upward. */
function padGeometry(): THREE.BufferGeometry {
  const c = new THREE.Color()
  const disc = new THREE.CircleGeometry(0.8, 32, 0, TAU).rotateX(-Math.PI / 2).translate(0, 0.03, 0)
  paint(disc, (p) => {
    const r = Math.hypot(p.x, p.z) / 0.8
    return c.copy(VIOLET).multiplyScalar(0.12 + 0.55 * r * r * r)
  })
  const beam = new THREE.CylinderGeometry(0.62, 0.78, 1.5, 28, 1, true).translate(0, 0.78, 0)
  paint(beam, (p) => c.copy(LILAC).multiplyScalar(p.y < 0.5 ? 0.42 : 0))
  return merge([disc, beam])
}

/** Spinning part: a bright outer ring and a dashed inner ring. */
function ringGeometry(): THREE.BufferGeometry {
  const c = new THREE.Color()
  const outer = new THREE.RingGeometry(0.74, 0.82, 48, 1).rotateX(-Math.PI / 2).translate(0, 0.05, 0)
  paint(outer, () => c.copy(LILAC).multiplyScalar(1.6))
  const inner = new THREE.RingGeometry(0.5, 0.56, 48, 1).rotateX(-Math.PI / 2).translate(0, 0.05, 0)
  paint(inner, (p) => {
    const a = Math.atan2(p.z, p.x)
    return c.copy(LILAC).multiplyScalar(Math.cos(a * 6) > 0.1 ? 1.2 : 0)
  })
  // Four ticks pointing in, like a targeting reticle.
  const ticks: THREE.BufferGeometry[] = []
  for (let i = 0; i < 4; i++) {
    const t = new THREE.PlaneGeometry(0.05, 0.16)
      .rotateX(-Math.PI / 2)
      .translate(0, 0.05, -0.66)
      .rotateY((i * Math.PI) / 2 + Math.PI / 4)
    ticks.push(paint(t, () => c.copy(LILAC).multiplyScalar(1.4)))
  }
  return merge([outer, inner, ...ticks])
}

interface Slot {
  readonly root: THREE.Group
  readonly ring: THREE.Mesh
  readonly gun: THREE.Group
  id: number
  kind: number
  born: number
  phase: number
}

export function createWeaponLoot(scene: THREE.Scene, models: Models | undefined): WeaponLoot {
  const root = new THREE.Group()
  root.name = 'weaponLoot'
  scene.add(root)

  const holo = new THREE.MeshBasicMaterial({
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: true,
  })
  let pad: THREE.BufferGeometry | undefined
  let ring: THREE.BufferGeometry | undefined
  let mats: MechMaterials | undefined
  // Copies of the mech materials for these plain meshes: the mechs draw the originals
  // skinned, and a material drawn both ways switches program every frame. The copies
  // share the originals' colour objects, so the animated glow stays in step.
  let gunMats: MechMaterials['slots'] | undefined
  const copyMaterials = (m: MechMaterials) => {
    const copies = { ...m.slots }
    for (const slot of SLOTS) {
      const source = m.slots[slot] as THREE.MeshBasicMaterial
      const copy = source.clone()
      if (source.color) copy.color = source.color
      copies[slot] = copy
    }
    return copies
  }
  const guns = new Map<number, Part>()
  const slots: Slot[] = []
  const live = new Map<number, Slot>()
  const free: Slot[] = []
  const seen = new Set<number>()
  let disposed = false

  const gunPart = (gun: number): Part | undefined => {
    let part = guns.get(gun)
    if (part) return part
    const build = WEAPON_BUILDERS[gun]
    if (!build) return undefined
    const kit = new Kit(101 + gun)
    const plates = models?.get('weapon' + gun)
    if (plates) plate(kit, LOOT_CFG, plates)
    else build(kit, LOOT_CFG)
    part = kit.build()
    guns.set(gun, part)
    return part
  }

  const setGun = (s: Slot, gun: number) => {
    if (s.kind === gun) return
    s.kind = gun
    s.gun.clear()
    const part = gunPart(gun)
    if (!part || !gunMats) return
    for (const slot of SLOTS) {
      const geo = part.get(slot)
      if (!geo) continue
      const mesh = new THREE.Mesh(geo, gunMats[slot])
      mesh.name = `weaponLoot:gun/${slot}`
      mesh.castShadow = slot === 'paint' || slot === 'metal'
      s.gun.add(mesh)
    }
  }

  // Hidden meshes with every material a drop will use, built up front so that
  // `renderer.compile` links their programs before play instead of at the first drop.
  const primer = new THREE.Group()
  primer.name = 'weaponLoot:primer'
  primer.visible = false
  scene.add(primer)
  mats = acquireMaterials()
  gunMats = copyMaterials(mats)
  pad = padGeometry()
  ring = ringGeometry()
  primer.add(new THREE.Mesh(pad, holo))
  for (const slot of SLOTS)
    for (let gun = 0; gun < WEAPON_BUILDERS.length; gun++) {
      const geo = gunPart(gun)?.get(slot)
      if (!geo) continue
      const mesh = new THREE.Mesh(geo, gunMats[slot])
      mesh.castShadow = slot === 'paint' || slot === 'metal'
      primer.add(mesh)
      break
    }

  const acquire = (): Slot | undefined => {
    const reuse = free.pop()
    if (reuse) return reuse
    if (slots.length >= LOOT_CAP) return undefined
    mats ??= acquireMaterials()
    gunMats ??= copyMaterials(mats)
    pad ??= padGeometry()
    ring ??= ringGeometry()
    const group = new THREE.Group()
    group.name = 'weaponLoot:drop'
    const base = new THREE.Mesh(pad, holo)
    base.name = 'weaponLoot:pad'
    base.renderOrder = 3
    const spin = new THREE.Mesh(ring, holo)
    spin.name = 'weaponLoot:ring'
    spin.renderOrder = 3
    const gun = new THREE.Group()
    gun.name = 'weaponLoot:gun'
    gun.scale.setScalar(GUN_SCALE)
    group.add(base, spin, gun)
    const s: Slot = { root: group, ring: spin, gun, id: -1, kind: -1, born: 0, phase: 0 }
    slots.push(s)
    return s
  }

  const update = (drops: readonly WeaponDrop[], time: number) => {
    if (disposed) return
    // Free vanished drops first so their slots serve this frame's new ones.
    seen.clear()
    for (const d of drops) seen.add(d.id)
    for (const [id, s] of live) {
      if (seen.has(id)) continue
      live.delete(id)
      root.remove(s.root)
      s.id = -1
      free.push(s)
    }
    seen.clear()
    for (const d of drops) {
      if (seen.has(d.id)) continue
      let s = live.get(d.id)
      if (!s) {
        if (live.size >= LOOT_CAP) continue
        s = acquire()
        if (!s) continue
        s.id = d.id
        s.born = time
        s.phase = ((d.id * 0.618034) % 1) * TAU
        live.set(d.id, s)
        root.add(s.root)
      }
      seen.add(d.id)
      setGun(s, Math.max(0, Math.min(WEAPON_BUILDERS.length - 1, Math.round(d.gun))))
      const t = time + s.phase
      const grow = smooth((time - s.born) / SPAWN)
      s.root.position.set(d.x, 0, d.z)
      s.root.scale.setScalar(0.4 + 0.6 * grow)
      s.ring.rotation.y = -time * 1.1
      s.ring.scale.setScalar(1 + 0.04 * Math.sin(t * 3))
      const yaw = t * 1.4
      // Rotate about the gun's middle, not its grip.
      s.gun.rotation.set(0.12, yaw, 0.18 * Math.sin(t * 1.3))
      s.gun.position.set(
        -Math.sin(yaw) * GUN_CENTRE * GUN_SCALE,
        HOVER + 0.1 * Math.sin(t * 2.2),
        -Math.cos(yaw) * GUN_CENTRE * GUN_SCALE,
      )
    }
  }

  const dispose = () => {
    if (disposed) return
    disposed = true
    scene.remove(root, primer)
    primer.clear()
    root.clear()
    for (const s of slots) s.gun.clear()
    live.clear()
    free.length = 0
    slots.length = 0
    for (const part of guns.values()) for (const g of part.values()) g.dispose()
    guns.clear()
    pad?.dispose()
    ring?.dispose()
    holo.dispose()
    for (const m of Object.values(gunMats ?? {})) m.dispose()
    gunMats = undefined
    if (mats) releaseMaterials()
    mats = undefined
  }

  return { update, dispose }
}
