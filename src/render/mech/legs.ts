// Tracked and spider lower bodies, plus the instanced mechanical parts
// (hydraulic pistons, road wheels, track links).
import * as THREE from 'three'
import {
  bellows,
  bolts,
  cbox,
  ccyl,
  cyl,
  decal,
  hazard,
  link,
  sphere,
  stripe,
  torus,
  tube,
  vent,
  type Kit,
} from './kit.ts'
import { C, RIG, accentColor, glowColor, type Config } from './rig.ts'

const PI = Math.PI

// ───────────────────────────── tracks ─────────────────────────────

/** Static tracked chassis, in root space. */
export function trackBase(kit: Kit, cfg: Config): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const glow = glowColor(cfg)
  const cy = RIG.trackR + 0.02
  kit.mirrorX((side) => {
    kit.at({ p: [RIG.trackX, 0, 0] }, () => {
      // Inner frame plate and wheel axles
      kit.add(cbox(0.05, 0.16, RIG.trackLen + 0.08, { c: 0.012 }), 'metal', C.frame, { p: [-0.09, cy, 0] })
      // Skirt armour over the outer face
      kit.at({ p: [0.135, cy + 0.08, 0] }, () => {
        kit.add(
          cbox(0.04 * A, 0.2, RIG.trackLen + 0.3, { c: 0.014, front: [1, 0.8], top: [1, 0.96] }),
          'paint',
          C.white,
        )
        kit.at({ p: [0.021 * A, 0, 0], r: [0, PI / 2, 0] }, () => {
          hazard(kit, 0.3, 0.035, 7, { p: [side * 0.2, -0.06, 0] }, acc)
          decal(kit, 'number', 0.11, 0.11, { p: [side * -0.22, 0.02, 0] }, C.black)
          decal(kit, 'text', 0.16, 0.08, { p: [side * 0.18, 0.04, 0] }, C.black)
          bolts(
            kit,
            [
              [-0.4, 0.07],
              [-0.2, 0.07],
              [0, 0.07],
              [0.2, 0.07],
              [0.4, 0.07],
            ],
            0,
            0.008,
          )
        })
      })
      // Fender
      kit.add(cbox(RIG.trackW + 0.06, 0.03, RIG.trackLen + 0.34, { c: 0.01 }), 'paint', C.grey, {
        p: [0.02, cy + RIG.trackR + 0.045, 0],
      })
      kit.add(cbox(RIG.trackW, 0.05, 0.08, { c: 0.012 }), 'paint', C.dgrey, {
        p: [0.0, cy + 0.12, RIG.trackLen / 2 + 0.17],
        r: [0.6, 0, 0],
      })
    })
  })
  // Hull
  kit.add(cbox(0.48, 0.22, 0.8, { c: 0.03, top: [0.9, 0.86] }), 'paint', C.white, { p: [0, 0.38, 0] })
  kit.add(cbox(0.44, 0.12, 0.2, { c: 0.02, front: [0.85, 0.7] }), 'paint', C.white2, {
    p: [0, 0.33, 0.44],
    r: [-0.4, 0, 0],
  })
  kit.mirrorX(() => {
    kit.add(cbox(0.06, 0.03, 0.01), 'glow', glow, { p: [0.15, 0.36, 0.495], r: [-0.4, 0, 0] }, { jitter: 0 })
    kit.add(cbox(0.18, 0.18, 0.06), 'metal', C.frame, { p: [0.2, 0.3, 0] })
  })
  stripe(kit, 0.04, 0.1, { p: [0, 0.34, 0.5], r: [-0.4, 0, 0] }, acc)
  vent(kit, 0.22, 0.12, 6, { p: [0, 0.5, -0.24], r: [-PI / 2, 0, 0] }, C.frame, C.dsteel)
  vent(kit, 0.2, 0.1, 5, { p: [0, 0.38, -0.401], r: [0, PI, 0] }, C.frame, C.dsteel)
  // Turret ring and lift column
  kit.add(ccyl(0.19, 0.06, 'y', 28), 'metal', C.dsteel, { p: [0, 0.52, 0.02] })
  kit.add(torus(0.19, 0.012, 'y', 28), 'metal', C.steel, { p: [0, 0.55, 0.02] })
}

/** Column rising from the chassis into the pelvis (lives in the pelvis group). */
export function trackPelvisAdapter(kit: Kit): void {
  kit.add(ccyl(0.085, 0.5), 'metal', C.chrome, { p: [0, -0.3, 0] })
  kit.add(bellows(0.11, 0.18, 5, 0.16), 'metal', C.rubber, { p: [0, -0.2, 0] })
  kit.add(ccyl(0.14, 0.08), 'metal', C.dsteel, { p: [0, -0.09, 0] })
}

/** Road wheel / sprocket for instancing (unit radius 1 → scaled per instance), axis X. */
export function wheel(kit: Kit): void {
  kit.add(ccyl(1, 0.6, 'x', 16, 0.15), 'metal', C.dsteel)
  kit.add(cyl(0.55, 0.64, 'x', 12), 'metal', C.frame)
  kit.add(cyl(0.22, 0.7, 'x', 8), 'metal', C.steel)
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2
    kit.add(cyl(0.07, 0.68, 'x', 6), 'metal', C.chrome, { p: [0, Math.cos(a) * 0.38, Math.sin(a) * 0.38] })
  }
}

/** One track link (pitch ≈ 0.075), centred, outward normal +Y, along Z. */
export function trackLink(kit: Kit): void {
  kit.add(cbox(RIG.trackW, 0.022, 0.066, { c: 0.006 }), 'metal', C.gun)
  // Grouser and guide horns: plain boxes, there are sixty of these.
  kit.add(new THREE.BoxGeometry(RIG.trackW * 0.96, 0.016, 0.02), 'metal', C.frame, { p: [0, 0.018, 0] })
  kit.mirrorX(() =>
    kit.add(new THREE.BoxGeometry(0.03, 0.03, 0.05), 'metal', C.dsteel, { p: [0.05, -0.02, 0] }),
  )
}

// ───────────────────────────── spider ─────────────────────────────

/** Hub under the pelvis carrying the four leg mounts (pelvis space). */
export function spiderHub(kit: Kit, cfg: Config): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const glow = glowColor(cfg)
  kit.add(ccyl(0.09, 0.2), 'metal', C.dsteel, { p: [0, -0.08, 0] })
  kit.add(cbox(0.42, 0.13, 0.42, { c: 0.05, top: [1.08, 1.08] }), 'metal', C.frame, { p: [0, -0.18, 0] })
  kit.add(cbox(0.46 * A, 0.07, 0.46 * A, { c: 0.06, top: [0.8, 0.8] }), 'paint', C.white, { p: [0, -0.1, 0] })
  kit.add(cbox(0.3, 0.08, 0.3, { c: 0.05 }), 'paint', C.dgrey, { p: [0, -0.26, 0] })
  kit.add(sphere(0.05, 12), 'glow', glow, { p: [0, -0.29, 0] }, { jitter: 0 })
  kit.add(torus(0.07, 0.012, 'y', 18), 'metal', C.steel, { p: [0, -0.3, 0] })
  for (const sz of [1, -1] as const) {
    kit.mirrorX(() => {
      kit.add(ccyl(0.075, 0.12, 'y', 18), 'metal', C.dsteel, {
        p: [RIG.coxa[0], RIG.coxa[1], RIG.coxa[2] * sz],
      })
    })
  }
  kit.at({ p: [0, -0.1, 0.23 * A] }, () => {
    stripe(kit, 0.18, 0.02, { p: [0, 0, 0] }, acc)
    decal(kit, 'code', 0.1, 0.05, { p: [0, -0.002, 0.002] }, C.black)
  })
}

/** Rotating hip knuckle; local +Z points outward along the leg. */
export function coxa(kit: Kit, cfg: Config): void {
  const A = cfg.A
  kit.add(ccyl(0.07, 0.1, 'y', 16), 'metal', C.steel)
  kit.add(cbox(0.12, 0.1, 0.16, { c: 0.025 }), 'paint', C.white2, { p: [0, 0.03, 0.04] })
  kit.add(ccyl(0.06, 0.14 * A, 'x', 16), 'metal', C.dsteel, { p: [0, 0, 0.1] })
}

export function femur(kit: Kit, cfg: Config): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const L = RIG.femur
  kit.add(sphere(0.06, 12), 'metal', C.dsteel)
  kit.add(ccyl(0.045, L * 0.85), 'metal', C.frame, { p: [0, -L / 2, 0] })
  kit.add(cbox(0.13 * A, L * 0.72, 0.15 * A, { c: 0.022, top: [0.85, 1.15] }), 'paint', C.white, {
    p: [0, -L * 0.48, 0.01],
  })
  kit.mirrorX(() => {
    kit.at({ p: [0.066 * A, -L * 0.48, 0.01], r: [0, PI / 2, 0] }, () => {
      stripe(kit, 0.025, L * 0.55, { p: [0, 0, 0] }, acc)
    })
  })
  kit.add(
    tube(
      [
        [0, -0.02, -0.07],
        [0, -0.25, -0.1],
        [0, -0.46, -0.06],
      ],
      0.012,
    ),
    'metal',
    C.rubber,
  )
  kit.add(ccyl(0.06, 0.15, 'x'), 'metal', C.dsteel, { p: [0, -L, 0] })
}

export function tibia(kit: Kit, cfg: Config): void {
  const A = cfg.A
  const L = RIG.tibia
  kit.add(cbox(0.12 * A, 0.14, 0.12 * A, { c: 0.025 }), 'paint', C.white2, { p: [0, -0.03, 0] })
  kit.add(ccyl(0.04, L * 0.7), 'metal', C.frame, { p: [0, -L * 0.42, 0] })
  kit.add(cbox(0.1 * A, L * 0.6, 0.1 * A, { c: 0.02, top: [1.4, 1.4] }), 'paint', C.white, {
    p: [0, -L * 0.4, 0.0],
  })
  vent(kit, 0.05, 0.12, 4, { p: [0, -L * 0.35, -0.07 * A], r: [0, PI, 0] }, C.frame, C.dsteel)
  // Shock absorber and claw foot
  kit.add(ccyl(0.032, 0.14), 'metal', C.chrome, { p: [0, -L + 0.17, 0] })
  kit.add(bellows(0.042, 0.1, 4, 0.2), 'metal', C.rubber, { p: [0, -L + 0.1, 0] })
  link(kit, [0, -L + 0.11, 0], [0, -L + 0.0, 0], (l) => cyl(0.03, l, 'y', 10, 0.012), 'metal', C.dsteel)
  kit.add(cbox(0.09, 0.03, 0.12, { c: 0.01 }), 'metal', C.rubber, { p: [0, -L + 0.015, 0.0] })
}

// ───────────────────────────── hydraulics ─────────────────────────────

/** Unit-length piston barrel along +Y (0..1), radius ~0.022. */
export function pistonBody(kit: Kit): void {
  kit.add(cyl(0.022, 0.9, 'y', 12), 'metal', C.gun, { p: [0, 0.5, 0] })
  kit.add(cyl(0.026, 0.12, 'y', 12), 'metal', C.dsteel, { p: [0, 0.94, 0] })
  kit.add(cyl(0.024, 0.08, 'y', 12), 'metal', C.dsteel, { p: [0, 0.06, 0] })
}

/** Unit-length chrome rod along +Y (0..1). */
export function pistonRod(kit: Kit): void {
  kit.add(cyl(0.011, 1, 'y', 10), 'metal', C.chrome, { p: [0, 0.5, 0] })
  kit.add(cyl(0.018, 0.06, 'y', 10), 'metal', C.steel, { p: [0, 0.03, 0] })
}
