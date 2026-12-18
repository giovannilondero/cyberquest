// Auxiliary weapon mounts for the live four-gun loadout: two shoulder pods and a
// dorsal mast. Slot 0 is the weapon held in the hands (see the weapon carrier in
// mech.ts); slots 1–3 ride on slewing rings bolted to the chest.
//
// Each mount is: base (static on the chest) → turret (counter-rotates the torso
// so the gun faces the aim) → kick (recoil) → weapon (one of the shared weapon
// parts, scaled down). The turret frame is aligned with the mech root, so the
// layout reads symmetric from the top-down camera even though the torso stands
// bladed in a rifle stance.
import { C, accentColor, type Config } from './rig.ts'
import { cbox, ccyl, cyl, bolts, stripe, type Kit, type V3 } from './kit.ts'

/** Constant torso yaw of the rifle stance (the chest turns this far from the aim). */
export const STANCE_YAW = -0.65

/** Number of equippable guns: slot 0 in hand plus `MOUNT_COUNT` mounts. */
export const GUN_SLOTS = 4
export const MOUNT_COUNT = GUN_SLOTS - 1

export interface MountLayout {
  /** Slewing ring position on the chest (chest space). */
  readonly base: V3
  /** Cradle position relative to the ring, in the aim-aligned turret frame. */
  readonly offset: V3
  /** Weapon scale on this mount. */
  readonly scale: number
  /** Where the weapon's grip origin sits relative to the cradle (weapon fills forward). */
  readonly seat: V3
}

/**
 * Mount layout for an armour configuration. `desired` cradle positions are given
 * relative to the chest origin in the root (aim) frame and converted into a ring
 * offset using the stance yaw, so the pods straddle the aim line symmetrically.
 */
export function mountLayout(cfg: Config): readonly MountLayout[] {
  const A = cfg.A
  const c = Math.cos(STANCE_YAW)
  const s = Math.sin(STANCE_YAW)
  const make = (base: V3, desired: V3, scale: number): MountLayout => {
    // Ring position in the aim frame: rotate the chest-space base by the stance yaw.
    const bx = base[0] * c + base[2] * s
    const bz = -base[0] * s + base[2] * c
    return {
      base,
      offset: [desired[0] - bx, desired[1] - base[1], desired[2] - bz],
      scale,
      seat: [0, 0.035, -0.3 * scale],
    }
  }
  return [
    // Shoulder pods: rings on the shoulder blades, cradles riding over the pauldrons.
    make([0.25 * A, 0.47, -0.1], [0.43 * A, 0.68, -0.08], 0.6),
    make([-0.25 * A, 0.47, -0.1], [-0.43 * A, 0.68, -0.08], 0.6),
    // Dorsal: a mast from the spine, gun carried high above and behind the head.
    make([0, 0.4, -0.19], [0, 0.93, -0.26], 0.66),
  ]
}

/** Static half of a mount: foot plate and slewing ring, in chest space at the base. */
export function mountBase(kit: Kit, cfg: Config, slot: number): void {
  const dorsal = slot === 2
  const r = dorsal ? 0.075 : 0.065
  // Foot plate leaning back onto the armour, and the ring bearing on top of it.
  kit.add(cbox(r * 2.4, 0.05, r * 2.2, { c: 0.012, top: [0.8, 0.8] }), 'paint', C.dgrey, {
    p: [0, -0.035, 0],
  })
  kit.add(ccyl(r, 0.035, 'y', 20), 'metal', C.dsteel, { p: [0, 0.0, 0] })
  bolts(
    kit,
    [
      [-r * 0.95, 0],
      [r * 0.95, 0],
    ],
    r * 0.9,
    0.007,
  )
  kit.add(cbox(r * 0.7, 0.012, 0.01, { c: 0.003 }), 'paint', accentColor(cfg), { p: [0, -0.012, r * 1.06] })
}

/** Rotating half: post, boom and cradle, in the turret frame (origin on the ring). */
export function mountArm(kit: Kit, cfg: Config, layout: MountLayout, slot: number): void {
  const dorsal = slot === 2
  const [ox, oy, oz] = layout.offset
  const post = dorsal ? 0.034 : 0.028
  const boomY = oy - 0.07
  // Turntable cap and vertical post.
  kit.add(ccyl(post * 1.9, 0.03, 'y', 16), 'paint', C.white2, { p: [0, 0.03, 0] })
  kit.add(cyl(post, boomY, 'y', 10), 'metal', C.steel, { p: [0, boomY / 2, 0] })
  if (dorsal) {
    // Guide rails either side of the mast: reads as a deliberate structure, not a stick.
    for (const sx of [-1, 1])
      kit.add(cbox(0.018, boomY * 0.8, 0.03, { c: 0.005 }), 'paint', C.dgrey, {
        p: [sx * 0.05, boomY * 0.45, -0.01],
      })
  }
  // Boom from the post top to the cradle, as a tapered box along the horizontal run.
  const run = Math.hypot(ox, oz)
  if (run > 0.02) {
    const yaw = Math.atan2(ox, oz)
    kit.add(cbox(0.05, 0.045, run + 0.05, { c: 0.012, front: [0.85, 0.85] }), 'paint', C.white, {
      p: [ox / 2, boomY, oz / 2],
      r: [0, yaw, 0],
    })
  }
  kit.add(ccyl(post * 1.3, 0.06, 'y', 12), 'metal', C.dsteel, { p: [ox, boomY + 0.02, oz] })
  // Cradle: a saddle the gun's grip sockets into, with side cheeks.
  kit.at({ p: [ox, oy - 0.02, oz] }, () => {
    kit.add(cbox(0.1, 0.04, 0.24, { c: 0.012, top: [0.9, 0.95] }), 'paint', C.white, { p: [0, 0, 0.02] })
    for (const sx of [-1, 1])
      kit.add(cbox(0.012, 0.05, 0.16, { c: 0.004 }), 'metal', C.gun, { p: [sx * 0.056, 0.02, 0.02] })
    stripe(kit, 0.03, 0.2, { p: [0, 0.021, 0.02], r: [-Math.PI / 2, 0, 0] }, accentColor(cfg))
  })
}
