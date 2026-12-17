// The eight weapons. Weapon space: origin at the pistol grip centre, +Z along
// the bore, +Y up. Each weapon exposes the two hand grips and its muzzle.
import * as THREE from 'three'
import {
  bolts,
  cbox,
  ccyl,
  cyl,
  decal,
  hazard,
  lathe,
  link,
  sphere,
  stripe,
  torus,
  tube,
  vent,
  type Kit,
  type V3,
} from './kit.ts'
import { C, accentColor, glowColor, type Config } from './rig.ts'

const PI = Math.PI

export interface Grip {
  readonly pos: V3
  /** Hand basis expressed in weapon space: X = grip bar, Y = towards wrist. */
  readonly x: V3
  readonly y: V3
}

export interface WeaponSpec {
  readonly right: Grip
  readonly left: Grip
  readonly muzzle: V3
  /** HDR flash colour. */
  readonly flash: number
  readonly flashSize: number
  readonly recoil: number
}

const TILT = 0.26
const RIGHT: Grip = {
  pos: [0, -0.005, 0],
  x: [0, -Math.cos(TILT), -Math.sin(TILT)],
  y: [0, Math.sin(TILT), -Math.cos(TILT)],
}
const left = (y: number, z: number): Grip => ({ pos: [0, y, z], x: [0, 0, 1], y: [1, 0, 0] })

export const WEAPONS: readonly WeaponSpec[] = [
  {
    right: RIGHT,
    left: left(0.04, 0.47),
    muzzle: [0, 0.1, 1.05],
    flash: 0xffb060,
    flashSize: 0.32,
    recoil: 1,
  },
  {
    right: RIGHT,
    left: left(0.045, 0.42),
    muzzle: [0, 0.115, 0.72],
    flash: 0xff9a40,
    flashSize: 0.5,
    recoil: 1.6,
  },
  {
    right: RIGHT,
    left: left(0.0, 0.34),
    muzzle: [0, 0.105, 1.0],
    flash: 0x9fd8ff,
    flashSize: 0.42,
    recoil: 1.3,
  },
  { right: RIGHT, left: left(0.01, 0.36), muzzle: [0, 0.1, 0.72], flash: 0, flashSize: 0.38, recoil: 0.8 },
  // 4 minigun: support hand on the bar slung under the barrel cluster.
  {
    right: RIGHT,
    left: left(-0.005, 0.42),
    muzzle: [0, 0.1, 1.0],
    flash: 0xffc860,
    flashSize: 0.46,
    recoil: 0.55,
  },
  // 5 cryocannon: support hand under the heat-exchanger fins.
  {
    right: RIGHT,
    left: left(0.0, 0.36),
    muzzle: [0, 0.1, 0.79],
    flash: 0x9ff0ff,
    flashSize: 0.52,
    recoil: 1.4,
  },
  // 6 tesla arc rifle: support hand under the coil.
  {
    right: RIGHT,
    left: left(0.01, 0.38),
    muzzle: [0, 0.1, 0.9],
    flash: 0xc4ccff,
    flashSize: 0.4,
    recoil: 0.9,
  },
  // 7 missile launcher: support hand on the bar under the tube pack.
  {
    right: RIGHT,
    left: left(0.01, 0.36),
    muzzle: [0, 0.15, 0.55],
    flash: 0xffa448,
    flashSize: 0.6,
    recoil: 1.8,
  },
]

/** Fixed signature hues for weapons whose identity is their element. */
const CRYO = 0x6fe0ff
const ARC = 0x9fb4ff

function pistolGrip(kit: Kit, cfg: Config): void {
  kit.at({ p: [0, -0.01, -0.01], r: [TILT, 0, 0] }, () => {
    kit.add(cbox(0.042, 0.14, 0.058, { c: 0.012, front: [0.9, 1] }), 'metal', C.gun)
    for (let i = 0; i < 4; i++)
      kit.add(cbox(0.044, 0.006, 0.05, { c: 0.002 }), 'metal', C.rubber, { p: [0, -0.045 + i * 0.025, 0] })
  })
  // Trigger guard and trigger
  link(kit, [0, -0.0, 0.035], [0, -0.03, 0.1], (l) => cbox(0.012, l, 0.01, { c: 0.003 }), 'metal', C.gun)
  kit.add(cbox(0.012, 0.035, 0.012, { c: 0.003 }), 'metal', C.steel, { p: [0, 0.02, 0.06], r: [0.3, 0, 0] })
  void cfg
}

function rail(kit: Kit, z0: number, z1: number, y: number): void {
  kit.add(cbox(0.03, 0.012, z1 - z0, { c: 0.003 }), 'metal', C.gun, { p: [0, y, (z0 + z1) / 2] })
  for (let z = z0 + 0.012; z < z1 - 0.01; z += 0.024)
    kit.add(cbox(0.036, 0.009, 0.012, { c: 0.002 }), 'metal', C.frame, { p: [0, y + 0.009, z] })
}

function rifle(kit: Kit, cfg: Config): void {
  const acc = accentColor(cfg)
  const glow = glowColor(cfg, 1.8)
  pistolGrip(kit, cfg)
  // Receiver
  kit.add(cbox(0.085, 0.12, 0.46, { c: 0.014 }), 'metal', C.gun, { p: [0, 0.1, 0.1] })
  kit.add(cbox(0.074, 0.045, 0.42, { c: 0.01, top: [0.85, 1] }), 'metal', C.frame, { p: [0, 0.182, 0.08] })
  rail(kit, -0.08, 0.68, 0.21)
  kit.mirrorX(() => {
    kit.add(cbox(0.006, 0.07, 0.2, { c: 0.002 }), 'paint', C.white2, { p: [0.044, 0.1, 0.02] })
    kit.at({ p: [0.047, 0.1, 0.02], r: [0, PI / 2, 0] }, () => {
      stripe(kit, 0.17, 0.016, { p: [0, -0.022, 0] }, acc)
      decal(kit, 'code', 0.09, 0.045, { p: [0, 0.012, 0] }, C.black)
    })
    kit.add(cbox(0.01, 0.03, 0.06, { c: 0.003 }), 'metal', C.black, { p: [0.043, 0.13, 0.25] })
    bolts(kit, [], 0)
  })
  // Ejection port + charging handle
  kit.add(cbox(0.03, 0.02, 0.05, { c: 0.004 }), 'metal', C.steel, { p: [-0.05, 0.16, -0.06] })
  // Handguard with M-LOK slots
  kit.add(cbox(0.09, 0.105, 0.36, { c: 0.012 }), 'metal', C.gun, { p: [0, 0.095, 0.5] })
  kit.mirrorX(() => {
    for (let i = 0; i < 5; i++)
      kit.add(cbox(0.006, 0.022, 0.04, { c: 0.002 }), 'metal', C.black, { p: [0.045, 0.1, 0.38 + i * 0.06] })
  })
  for (let i = 0; i < 5; i++)
    kit.add(cbox(0.03, 0.006, 0.04, { c: 0.002 }), 'metal', C.black, { p: [0, 0.043, 0.38 + i * 0.06] })
  // Barrel, gas block, muzzle brake
  kit.add(cyl(0.02, 0.36, 'z', 14), 'metal', C.dsteel, { p: [0, 0.1, 0.8] })
  kit.add(cbox(0.05, 0.05, 0.04, { c: 0.008 }), 'metal', C.frame, { p: [0, 0.11, 0.71] })
  kit.add(ccyl(0.033, 0.11, 'z', 16), 'metal', C.frame, { p: [0, 0.1, 0.99] })
  kit.mirrorX(() => {
    for (let i = 0; i < 3; i++)
      kit.add(cbox(0.006, 0.03, 0.012, { c: 0.002 }), 'metal', C.black, { p: [0.03, 0.1, 0.955 + i * 0.03] })
  })
  // Magazine with accent band
  kit.at({ p: [0, -0.04, 0.18], r: [0.16, 0, 0] }, () => {
    kit.add(cbox(0.052, 0.2, 0.095, { c: 0.01, top: [1, 1] }), 'paint', C.dgrey)
    kit.mirrorX(() => {
      kit.at({ p: [0.027, 0, 0], r: [0, PI / 2, 0] }, () => {
        stripe(kit, 0.09, 0.03, { p: [0, -0.04, 0] }, acc)
        decal(kit, 'barcode', 0.06, 0.03, { p: [0, 0.04, 0] }, C.black)
      })
    })
    kit.add(cbox(0.058, 0.02, 0.1, { c: 0.004 }), 'metal', C.frame, { p: [0, -0.1, 0] })
  })
  kit.add(cbox(0.07, 0.05, 0.12, { c: 0.01 }), 'metal', C.gun, { p: [0, 0.03, 0.18] })
  // Stock
  kit.add(cbox(0.05, 0.07, 0.24, { c: 0.012 }), 'metal', C.frame, { p: [0, 0.1, -0.24] })
  link(kit, [0, 0.05, -0.12], [0, 0.0, -0.32], (l) => cbox(0.035, l, 0.025, { c: 0.006 }), 'metal', C.frame)
  kit.add(cbox(0.06, 0.17, 0.045, { c: 0.012 }), 'metal', C.rubber, { p: [0, 0.06, -0.37] })
  kit.add(cbox(0.055, 0.04, 0.15, { c: 0.01 }), 'paint', C.white2, { p: [0, 0.155, -0.23] })
  // Optic
  kit.add(cbox(0.03, 0.03, 0.06, { c: 0.005 }), 'metal', C.frame, { p: [0, 0.23, 0.02] })
  kit.add(cbox(0.03, 0.03, 0.06, { c: 0.005 }), 'metal', C.frame, { p: [0, 0.23, 0.16] })
  kit.add(ccyl(0.03, 0.24, 'z', 16), 'metal', C.gun, { p: [0, 0.27, 0.09] })
  kit.add(ccyl(0.036, 0.05, 'z', 16), 'metal', C.frame, { p: [0, 0.27, 0.2] })
  kit.add(cyl(0.027, 0.004, 'z', 16), 'glow', glow, { p: [0, 0.27, 0.226] }, { jitter: 0 })
  kit.add(cyl(0.024, 0.004, 'z', 16), 'metal', C.lens, { p: [0, 0.27, -0.032] })
  kit.add(ccyl(0.012, 0.025, 'y', 10), 'metal', C.frame, { p: [0, 0.3, 0.09] })
}

function shotgun(kit: Kit, cfg: Config): void {
  const acc = accentColor(cfg)
  const glow = glowColor(cfg, 1.7)
  pistolGrip(kit, cfg)
  kit.add(cbox(0.1, 0.14, 0.36, { c: 0.016 }), 'metal', C.gun, { p: [0, 0.105, 0.08] })
  kit.mirrorX(() => {
    kit.add(cbox(0.01, 0.1, 0.26, { c: 0.003, front: [1, 0.9] }), 'paint', C.white, {
      p: [0.052, 0.11, 0.07],
    })
    kit.at({ p: [0.058, 0.11, 0.07], r: [0, PI / 2, 0] }, () => {
      hazard(kit, 0.12, 0.025, 4, { p: [-0.05, -0.03, 0] }, acc)
      decal(kit, 'number', 0.06, 0.06, { p: [0.07, 0.015, 0] }, C.black)
    })
  })
  rail(kit, -0.06, 0.24, 0.183)
  // Barrel with heat shield, under tube
  kit.add(cyl(0.03, 0.44, 'z', 16), 'metal', C.dsteel, { p: [0, 0.115, 0.46] })
  kit.add(cbox(0.07, 0.035, 0.34, { c: 0.008, top: [0.8, 1] }), 'metal', C.frame, { p: [0, 0.15, 0.44] })
  for (let i = 0; i < 6; i++)
    kit.add(cbox(0.04, 0.005, 0.025, { c: 0.002 }), 'metal', C.black, { p: [0, 0.169, 0.31 + i * 0.05] })
  kit.add(cyl(0.025, 0.36, 'z', 14), 'metal', C.gun, { p: [0, 0.055, 0.44] })
  // Pump forend
  kit.add(cbox(0.08, 0.075, 0.2, { c: 0.014 }), 'paint', C.dgrey, { p: [0, 0.055, 0.43] })
  kit.mirrorX(() => {
    for (let i = 0; i < 5; i++)
      kit.add(cbox(0.006, 0.05, 0.012, { c: 0.002 }), 'metal', C.black, {
        p: [0.041, 0.055, 0.36 + i * 0.035],
      })
  })
  // Breacher muzzle
  kit.add(ccyl(0.042, 0.08, 'z', 16), 'metal', C.frame, { p: [0, 0.115, 0.68] })
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2
    kit.add(cbox(0.012, 0.012, 0.03, { c: 0.003 }), 'metal', C.steel, {
      p: [Math.cos(a) * 0.035, 0.115 + Math.sin(a) * 0.035, 0.73],
    })
  }
  // Drum magazine
  kit.at({ p: [0, -0.06, 0.16] }, () => {
    kit.add(ccyl(0.1, 0.075, 'x', 24), 'paint', C.dgrey)
    kit.add(torus(0.1, 0.008, 'x', 24), 'paint', acc, {})
    kit.mirrorX(() => {
      kit.add(ccyl(0.04, 0.012, 'x', 16), 'metal', C.frame, { p: [0.04, 0, 0] })
      decal(kit, 'ring', 0.09, 0.09, { p: [0.039, 0, 0], r: [0, PI / 2, 0] }, C.black)
    })
  })
  // Stock
  kit.add(cbox(0.06, 0.09, 0.2, { c: 0.014 }), 'metal', C.frame, { p: [0, 0.09, -0.19] })
  kit.add(cbox(0.065, 0.17, 0.05, { c: 0.012 }), 'metal', C.rubber, { p: [0, 0.06, -0.3] })
  kit.add(cbox(0.02, 0.012, 0.006), 'glow', glow, { p: [0.0, 0.17, -0.06] }, { jitter: 0 })
}

function railgun(kit: Kit, cfg: Config): void {
  const acc = accentColor(cfg)
  const glow = glowColor(cfg, 2)
  pistolGrip(kit, cfg)
  // Body
  kit.add(cbox(0.12, 0.17, 0.38, { c: 0.02, top: [0.9, 1] }), 'paint', C.white, { p: [0, 0.1, 0.05] })
  kit.mirrorX(() => {
    kit.at({ p: [0.06, 0.1, 0.05], r: [0, PI / 2, 0] }, () => {
      stripe(kit, 0.3, 0.02, { p: [0, -0.045, 0] }, acc)
      decal(kit, 'text', 0.14, 0.07, { p: [0, 0.02, 0] }, C.black)
    })
    vent(kit, 0.1, 0.06, 4, { p: [0.061, 0.11, -0.08], r: [0, PI / 2, 0] }, C.frame, C.dsteel)
  })
  // Rails, coils and the charge channel
  kit.add(cbox(0.03, 0.03, 0.82, { c: 0.006 }), 'metal', C.steel, { p: [0, 0.17, 0.6] })
  kit.add(cbox(0.03, 0.03, 0.82, { c: 0.006 }), 'metal', C.steel, { p: [0, 0.04, 0.6] })
  kit.add(cbox(0.006, 0.1, 0.78, { c: 0.002 }), 'glow', glow, { p: [0, 0.105, 0.6] }, { jitter: 0 })
  kit.mirrorX(() => {
    kit.add(cbox(0.006, 0.12, 0.72, { c: 0.002 }), 'metal', C.frame, { p: [0.025, 0.105, 0.58] })
  })
  for (let i = 0; i < 6; i++) {
    const z = 0.32 + i * 0.11
    kit.add(torus(0.078, 0.014, 'z', 18), 'metal', C.dsteel, { p: [0, 0.105, z], s: [0.85, 1, 1] })
    kit.add(
      torus(0.078, 0.005, 'z', 18),
      'glow',
      glow,
      { p: [0, 0.105, z + 0.016], s: [0.85, 1, 1] },
      { jitter: 0 },
    )
  }
  kit.add(ccyl(0.04, 0.05, 'z', 16), 'metal', C.frame, { p: [0, 0.105, 0.99] })
  // Capacitor bank
  for (const x of [-0.035, 0.035]) {
    kit.add(ccyl(0.026, 0.28, 'z', 12), 'metal', C.gun, { p: [x, -0.005, 0.12] })
    kit.add(cyl(0.018, 0.004, 'z', 12), 'glow', glow, { p: [x, -0.005, 0.262] }, { jitter: 0 })
  }
  // Foregrip handguard
  kit.add(cbox(0.075, 0.06, 0.24, { c: 0.014 }), 'metal', C.gun, { p: [0, 0.0, 0.36] })
  // Stock + energy cell
  kit.add(cbox(0.05, 0.08, 0.22, { c: 0.012 }), 'metal', C.frame, { p: [0, 0.1, -0.22] })
  kit.add(cbox(0.07, 0.11, 0.09, { c: 0.014 }), 'paint', C.dgrey, { p: [0, 0.03, -0.17] })
  hazard(kit, 0.06, 0.02, 3, { p: [0, 0.03, -0.124] }, acc)
  kit.add(cbox(0.06, 0.17, 0.045, { c: 0.012 }), 'metal', C.rubber, { p: [0, 0.07, -0.33] })
  // Long optic
  kit.add(ccyl(0.026, 0.3, 'z', 16), 'metal', C.gun, { p: [0, 0.25, 0.08] })
  kit.add(cbox(0.026, 0.04, 0.04, { c: 0.005 }), 'metal', C.frame, { p: [0, 0.205, 0.0] })
  kit.add(cbox(0.026, 0.04, 0.04, { c: 0.005 }), 'metal', C.frame, { p: [0, 0.205, 0.16] })
  kit.add(cyl(0.022, 0.004, 'z', 14), 'glow', glow, { p: [0, 0.25, 0.232] }, { jitter: 0 })
}

function plasma(kit: Kit, cfg: Config): void {
  const acc = accentColor(cfg)
  const glow = glowColor(cfg, 1.7)
  pistolGrip(kit, cfg)
  // Chunky body
  kit.add(cbox(0.13, 0.18, 0.34, { c: 0.04, front: [0.85, 0.9] }), 'paint', C.white, { p: [0, 0.11, 0.06] })
  kit.add(cbox(0.06, 0.05, 0.2, { c: 0.012 }), 'metal', C.frame, { p: [0, 0.22, 0.04] })
  kit.add(cbox(0.03, 0.03, 0.12, { c: 0.006 }), 'metal', C.gun, { p: [0, 0.255, 0.04] })
  kit.mirrorX(() => {
    for (let i = 0; i < 7; i++)
      kit.add(cbox(0.03, 0.11, 0.008, { c: 0.002 }), 'metal', C.dsteel, {
        p: [0.07, 0.11, -0.06 + i * 0.022],
      })
    kit.at({ p: [0.066, 0.12, 0.15], r: [0, PI / 2, 0] }, () => {
      stripe(kit, 0.05, 0.11, { p: [0, 0, 0] }, acc, 0.3)
      decal(kit, 'warning', 0.035, 0.035, { p: [-0.05, 0.03, 0.001] }, C.black)
    })
  })
  // Plasma chamber in a cage
  kit.add(cyl(0.042, 0.2, 'z', 18), 'glow', glow, { p: [0, 0.1, 0.34] }, { jitter: 0 })
  for (const z of [0.23, 0.45]) kit.add(torus(0.06, 0.016, 'z', 20), 'metal', C.dsteel, { p: [0, 0.1, z] })
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2 + PI / 6
    const x = Math.cos(a) * 0.058
    const y = 0.1 + Math.sin(a) * 0.058
    kit.add(cbox(0.016, 0.016, 0.22, { c: 0.004 }), 'metal', C.gun, { p: [x, y, 0.34], r: [0, 0, a] })
  }
  // Emitter nozzle
  kit.add(
    lathe(
      [
        [0.0001, 0],
        [0.065, 0],
        [0.07, 0.03],
        [0.05, 0.08],
        [0.048, 0.18],
        [0.058, 0.2],
        [0.058, 0.23],
        [0.03, 0.23],
        [0.0001, 0.2],
      ],
      'z',
      22,
    ),
    'metal',
    C.gun,
    { p: [0, 0.1, 0.47] },
  )
  for (let i = 0; i < 3; i++)
    kit.add(torus(0.054, 0.006, 'z', 18), 'metal', C.steel, { p: [0, 0.1, 0.57 + i * 0.03] })
  kit.add(torus(0.042, 0.007, 'z', 18), 'glow', glow, { p: [0, 0.1, 0.701] }, { jitter: 0 })
  // Lower handle for the support hand
  kit.add(cbox(0.06, 0.05, 0.2, { c: 0.014 }), 'metal', C.gun, { p: [0, 0.015, 0.36] })
  link(kit, [0, 0.03, 0.27], [0, 0.07, 0.25], (l) => cbox(0.03, l, 0.03, { c: 0.006 }), 'metal', C.frame)
  // Rear battery with charge pips
  kit.add(cbox(0.1, 0.15, 0.12, { c: 0.025 }), 'paint', C.dgrey, { p: [0, 0.1, -0.17] })
  for (let i = 0; i < 4; i++)
    kit.add(cbox(0.012, 0.022, 0.004), 'glow', glow, { p: [-0.03 + i * 0.02, 0.12, -0.232] }, { jitter: 0 })
  kit.add(cbox(0.07, 0.16, 0.04, { c: 0.012 }), 'metal', C.rubber, { p: [0, 0.07, -0.25] })
}

/** Horizontal support-hand bar centred on the left grip, hung from two brackets. */
function supportBar(kit: Kit, y: number, z: number, len: number, top: number): void {
  kit.add(cbox(0.056, 0.048, len, { c: 0.012 }), 'metal', C.gun, { p: [0, y - 0.01, z] })
  kit.mirrorX(() => {
    for (let i = 0; i < 4; i++)
      kit.add(cbox(0.004, 0.03, 0.022, { c: 0.001 }), 'metal', C.rubber, {
        p: [0.029, y - 0.01, z - len * 0.3 + i * len * 0.2],
      })
  })
  for (const dz of [-len * 0.38, len * 0.38])
    link(
      kit,
      [0, y + 0.01, z + dz],
      [0, top, z + dz],
      (l) => cbox(0.034, l, 0.03, { c: 0.006 }),
      'metal',
      C.frame,
    )
}

function minigun(kit: Kit, cfg: Config): void {
  const acc = accentColor(cfg)
  const glow = glowColor(cfg, 1.8)
  pistolGrip(kit, cfg)
  // Receiver: squat armoured gearbox
  kit.add(cbox(0.13, 0.15, 0.3, { c: 0.022, top: [0.85, 0.95] }), 'paint', C.dgrey, { p: [0, 0.1, 0.02] })
  kit.add(cbox(0.08, 0.03, 0.24, { c: 0.008 }), 'metal', C.frame, { p: [0, 0.185, 0.02] })
  kit.mirrorX(() => {
    kit.add(cbox(0.008, 0.09, 0.2, { c: 0.003 }), 'paint', C.white2, { p: [0.066, 0.1, 0.01] })
    kit.at({ p: [0.071, 0.1, 0.01], r: [0, PI / 2, 0] }, () => {
      stripe(kit, 0.18, 0.014, { p: [0, -0.034, 0] }, acc)
      decal(kit, 'code', 0.1, 0.045, { p: [0, 0.01, 0] }, C.black)
    })
    bolts(
      kit,
      [
        [0.04, 0.155],
        [0.04, 0.045],
      ],
      0.165,
    )
  })
  // Drive motor drum and rotor hub
  kit.add(ccyl(0.085, 0.1, 'z', 22), 'metal', C.frame, { p: [0, 0.1, 0.22] })
  for (const z of [0.19, 0.25]) kit.add(torus(0.086, 0.006, 'z', 22), 'metal', C.dsteel, { p: [0, 0.1, z] })
  kit.add(ccyl(0.066, 0.05, 'z', 6), 'metal', C.gun, { p: [0, 0.1, 0.295] })
  kit.add(cyl(0.012, 0.72, 'z', 8), 'metal', C.steel, { p: [0, 0.1, 0.64] })
  // Six rotating barrels
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2 + PI / 6
    const x = Math.cos(a) * 0.044
    const y = 0.1 + Math.sin(a) * 0.044
    kit.add(cyl(0.0135, 0.68, 'z', 10), 'metal', C.dsteel, { p: [x, y, 0.64] })
    kit.add(ccyl(0.017, 0.035, 'z', 10), 'metal', C.steel, { p: [x, y, 0.965] })
    kit.add(cyl(0.008, 0.004, 'z', 8), 'metal', C.black, { p: [x, y, 0.984] }, { jitter: 0 })
  }
  // Barrel clamps: hex mid-clamps, a round front clamp with an accent ring
  for (const z of [0.5, 0.74]) kit.add(ccyl(0.068, 0.028, 'z', 6), 'metal', C.frame, { p: [0, 0.1, z] })
  kit.add(ccyl(0.07, 0.04, 'z', 20), 'metal', C.frame, { p: [0, 0.1, 0.9] })
  kit.add(torus(0.07, 0.006, 'z', 20), 'paint', acc, { p: [0, 0.1, 0.9] })
  // Slotted heat shield over the top of the cluster
  kit.add(cbox(0.11, 0.012, 0.36, { c: 0.004, top: [0.8, 1] }), 'metal', C.gun, { p: [0, 0.163, 0.5] })
  for (let i = 0; i < 6; i++)
    kit.add(cbox(0.05, 0.004, 0.022, { c: 0.001 }), 'metal', C.black, { p: [0, 0.17, 0.37 + i * 0.052] })
  // Carry handle
  for (const z of [-0.06, 0.12])
    kit.add(cbox(0.026, 0.05, 0.026, { c: 0.006 }), 'metal', C.frame, { p: [0, 0.215, z] })
  kit.add(cbox(0.032, 0.026, 0.25, { c: 0.008 }), 'metal', C.rubber, { p: [0, 0.248, 0.03] })
  // Support bar under the cluster
  supportBar(kit, -0.005, 0.42, 0.2, 0.054)
  // Side ammo box and feed chute (on -X, clear of the support arm)
  kit.at({ p: [-0.12, 0.02, 0.06] }, () => {
    kit.add(cbox(0.09, 0.16, 0.2, { c: 0.012 }), 'paint', C.white, {})
    kit.add(cbox(0.096, 0.02, 0.206, { c: 0.004 }), 'metal', C.frame, { p: [0, 0.075, 0] })
    kit.add(cbox(0.096, 0.016, 0.206, { c: 0.004 }), 'metal', C.frame, { p: [0, -0.072, 0] })
    kit.at({ p: [-0.046, 0, 0], r: [0, -PI / 2, 0] }, () => {
      hazard(kit, 0.16, 0.024, 5, { p: [0, -0.04, 0] }, acc)
      decal(kit, 'number', 0.06, 0.06, { p: [0.04, 0.025, 0] }, C.black)
      decal(kit, 'barcode', 0.07, 0.03, { p: [-0.045, 0.025, 0] }, C.black)
    })
    kit.add(cbox(0.03, 0.012, 0.05, { c: 0.003 }), 'metal', C.steel, { p: [0, 0.088, -0.04] })
    kit.add(cbox(0.004, 0.008, 0.008), 'glow', glow, { p: [-0.0465, 0.06, 0.08] }, { jitter: 0 })
  })
  kit.add(
    tube(
      [
        [-0.105, 0.1, 0.1],
        [-0.1, 0.15, 0.14],
        [-0.07, 0.175, 0.17],
        [-0.035, 0.16, 0.2],
      ],
      0.017,
      14,
      4,
    ),
    'metal',
    C.frame,
  )
  for (let i = 0; i < 4; i++)
    kit.add(cbox(0.04, 0.008, 0.012, { c: 0.002 }), 'metal', C.brass, {
      p: [-0.12 + i * 0.008, 0.105, 0.02 + i * 0.026],
    })
  // Battery stock
  kit.add(cbox(0.08, 0.1, 0.14, { c: 0.016 }), 'paint', C.dgrey, { p: [0, 0.1, -0.2] })
  for (let i = 0; i < 3; i++)
    kit.add(cbox(0.014, 0.02, 0.004), 'glow', glow, { p: [-0.02 + i * 0.02, 0.12, -0.272] }, { jitter: 0 })
  kit.add(cbox(0.065, 0.16, 0.045, { c: 0.012 }), 'metal', C.rubber, { p: [0, 0.07, -0.3] })
}

function cryocannon(kit: Kit, cfg: Config): void {
  const acc = accentColor(cfg)
  const cryo = new THREE.Color(CRYO).multiplyScalar(2)
  const frost = 0xb7cbd6
  pistolGrip(kit, cfg)
  // Insulated body
  kit.add(cbox(0.14, 0.17, 0.36, { c: 0.03, front: [0.9, 0.92] }), 'paint', C.white, { p: [0, 0.1, 0.04] })
  kit.mirrorX(() => {
    // Coolant sight window
    kit.add(cbox(0.008, 0.07, 0.18, { c: 0.003 }), 'metal', C.frame, { p: [0.07, 0.095, 0.08] })
    kit.add(cbox(0.006, 0.04, 0.15, { c: 0.002 }), 'glow', cryo, { p: [0.074, 0.095, 0.08] }, { jitter: 0 })
    for (let i = 0; i < 4; i++)
      kit.add(cbox(0.008, 0.05, 0.006), 'metal', C.frame, { p: [0.076, 0.095, 0.02 + i * 0.04] })
    kit.at({ p: [0.071, 0.1, -0.08], r: [0, PI / 2, 0] }, () => {
      decal(kit, 'warning', 0.04, 0.04, { p: [0, 0.03, 0] }, C.black)
      stripe(kit, 0.07, 0.018, { p: [0, -0.04, 0] }, acc)
    })
    // Twin coolant tanks on saddles
    kit.at({ p: [0.058, 0.225, 0.02] }, () => {
      kit.add(ccyl(0.04, 0.3, 'z', 18), 'paint', C.white2, {})
      for (const z of [-0.15, 0.15]) kit.add(ccyl(0.043, 0.03, 'z', 18), 'metal', C.frame, { p: [0, 0, z] })
      kit.add(torus(0.041, 0.006, 'z', 18), 'paint', acc, { p: [0, 0, 0.06] })
      kit.add(torus(0.041, 0.006, 'z', 18), 'paint', acc, { p: [0, 0, 0.08] })
      kit.add(ccyl(0.012, 0.03, 'z', 10), 'metal', C.steel, { p: [0, 0, 0.18] })
    })
    kit.add(
      tube(
        [
          [0.058, 0.225, 0.19],
          [0.06, 0.2, 0.24],
          [0.05, 0.16, 0.26],
        ],
        0.011,
        10,
        6,
      ),
      'metal',
      C.rubber,
    )
  })
  for (const z of [-0.06, 0.1])
    kit.add(cbox(0.17, 0.022, 0.035, { c: 0.006 }), 'metal', C.frame, { p: [0, 0.19, z] })
  // Pressure gauge between the tanks
  kit.add(ccyl(0.02, 0.012, 'y', 14), 'metal', C.frame, { p: [0, 0.245, -0.03] })
  kit.add(cyl(0.015, 0.004, 'y', 14), 'glow', cryo, { p: [0, 0.252, -0.03] }, { jitter: 0 })
  // Heat-exchanger fin stack: a wide square block from above
  kit.add(cbox(0.06, 0.06, 0.2, { c: 0.01 }), 'metal', C.gun, { p: [0, 0.1, 0.33] })
  kit.add(cbox(0.012, 0.012, 0.19, { c: 0.002 }), 'glow', cryo, { p: [0, 0.135, 0.33] }, { jitter: 0 })
  for (let i = 0; i < 9; i++)
    kit.add(cbox(0.15, 0.13, 0.008, { c: 0.003 }), 'metal', frost, { p: [0, 0.1, 0.25 + i * 0.02] })
  // Bore and flared emitter
  kit.add(ccyl(0.046, 0.18, 'z', 18), 'metal', C.frame, { p: [0, 0.1, 0.52] })
  for (let i = 0; i < 3; i++)
    kit.add(torus(0.047, 0.006, 'z', 18), 'metal', C.steel, { p: [0, 0.1, 0.46 + i * 0.05] })
  kit.add(
    lathe(
      [
        [0.0001, 0],
        [0.05, 0],
        [0.054, 0.03],
        [0.07, 0.12],
        [0.08, 0.17],
        [0.074, 0.18],
        [0.058, 0.17],
        [0.0001, 0.14],
      ],
      'z',
      24,
    ),
    'metal',
    C.gun,
    { p: [0, 0.1, 0.61] },
  )
  kit.add(torus(0.072, 0.006, 'z', 24), 'glow', cryo, { p: [0, 0.1, 0.785] }, { jitter: 0 })
  kit.add(cyl(0.05, 0.004, 'z', 20), 'glow', cryo, { p: [0, 0.1, 0.758] }, { jitter: 0 })
  // Frost vanes around the emitter
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2 + PI / 2
    kit.at({ p: [0, 0.1, 0.7], r: [0, 0, a] }, () => {
      kit.add(cbox(0.05, 0.012, 0.12, { c: 0.004, top: [1, 0.6] }), 'paint', C.white2, { p: [0.085, 0, 0] })
    })
  }
  supportBar(kit, 0.0, 0.36, 0.2, 0.035)
  // Stock with coolant pump
  kit.add(cbox(0.055, 0.075, 0.22, { c: 0.012 }), 'metal', C.frame, { p: [0, 0.1, -0.22] })
  kit.add(ccyl(0.038, 0.08, 'x', 16), 'metal', C.dsteel, { p: [0, 0.04, -0.17] })
  kit.add(cbox(0.065, 0.17, 0.045, { c: 0.012 }), 'metal', C.rubber, { p: [0, 0.07, -0.34] })
}

function teslaRifle(kit: Kit, cfg: Config): void {
  const acc = accentColor(cfg)
  const glow = glowColor(cfg, 1.8)
  const arc = new THREE.Color(ARC).multiplyScalar(2.4)
  const ceramic = 0xe6e2d8
  pistolGrip(kit, cfg)
  // Body: tapered shell over a dark spine
  kit.add(cbox(0.11, 0.15, 0.34, { c: 0.025, top: [0.8, 0.92] }), 'paint', C.white2, { p: [0, 0.1, 0.04] })
  kit.add(cbox(0.05, 0.03, 0.36, { c: 0.008 }), 'metal', C.frame, { p: [0, 0.18, 0.05] })
  kit.mirrorX(() => {
    kit.at({ p: [0.056, 0.1, 0.04], r: [0, PI / 2, 0] }, () => {
      stripe(kit, 0.26, 0.012, { p: [0, -0.04, 0] }, acc, 0.4)
      decal(kit, 'text', 0.13, 0.06, { p: [0, 0.015, 0] }, C.black)
    })
    // Power cables from the cell to the coil
    kit.add(
      tube(
        [
          [0.05, 0.04, 0.12],
          [0.068, 0.05, 0.22],
          [0.06, 0.08, 0.28],
          [0.035, 0.1, 0.3],
        ],
        0.009,
        12,
        6,
      ),
      'metal',
      C.rubber,
    )
  })
  // Top-load: an insulator column crowned by a ring (reads clearly from above)
  kit.add(ccyl(0.022, 0.07, 'y', 12), 'metal', ceramic, { p: [0, 0.225, 0.02] })
  for (let i = 0; i < 3; i++)
    kit.add(torus(0.026, 0.006, 'y', 14), 'metal', ceramic, { p: [0, 0.205 + i * 0.02, 0.02] })
  kit.add(torus(0.05, 0.016, 'y', 24), 'metal', C.chrome, { p: [0, 0.27, 0.02] })
  kit.add(cyl(0.032, 0.006, 'y', 16), 'glow', arc, { p: [0, 0.27, 0.02] }, { jitter: 0 })
  // Coil barrel: core, copper windings, ceramic insulator discs
  kit.add(cyl(0.028, 0.38, 'z', 14), 'metal', C.frame, { p: [0, 0.1, 0.41] })
  // One ridged lathe for all windings: far cheaper than a torus per turn.
  const winding: Array<readonly [number, number]> = [[0.029, 0]]
  for (let i = 0; i <= 32; i++) winding.push([i % 2 === 0 ? 0.033 : 0.039, (i / 32) * 0.31])
  winding.push([0.029, 0.31])
  kit.add(lathe(winding, 'z', 16, 1.2), 'metal', C.brass, { p: [0, 0.1, 0.25] })
  for (const z of [0.235, 0.42, 0.6]) {
    kit.add(ccyl(0.062, 0.014, 'z', 20), 'metal', ceramic, { p: [0, 0.1, z] })
    kit.add(torus(0.062, 0.004, 'z', 20), 'metal', C.dsteel, { p: [0, 0.1, z] })
  }
  // Emitter: forked electrodes and a glowing needle
  kit.add(ccyl(0.04, 0.04, 'z', 16), 'metal', C.gun, { p: [0, 0.1, 0.63] })
  kit.add(cyl(0.006, 0.18, 'z', 8, 0.002), 'glow', arc, { p: [0, 0.1, 0.74] }, { jitter: 0 })
  kit.mirrorX(() => {
    link(
      kit,
      [0.03, 0.1, 0.63],
      [0.075, 0.1, 0.77],
      (l) => cbox(0.022, l, 0.024, { c: 0.006 }),
      'metal',
      C.gun,
    )
    link(
      kit,
      [0.075, 0.1, 0.77],
      [0.045, 0.1, 0.89],
      (l) => cbox(0.018, l, 0.02, { c: 0.005 }),
      'metal',
      C.steel,
    )
    kit.add(sphere(0.014, 10), 'glow', arc, { p: [0.045, 0.1, 0.892] }, { jitter: 0 })
    kit.add(torus(0.014, 0.004, 'z', 10), 'metal', ceramic, { p: [0.068, 0.1, 0.79] })
  })
  // Power cell magazine with charge window
  kit.at({ p: [0, -0.03, 0.17], r: [0.12, 0, 0] }, () => {
    kit.add(cbox(0.06, 0.16, 0.09, { c: 0.012 }), 'paint', C.dgrey, {})
    kit.mirrorX(() => {
      kit.add(cbox(0.004, 0.09, 0.02), 'glow', glow, { p: [0.031, 0.0, 0.02] }, { jitter: 0 })
      decal(kit, 'barcode', 0.05, 0.025, { p: [0.0305, -0.06, -0.015], r: [0, PI / 2, 0] }, C.black)
    })
    kit.add(cbox(0.066, 0.02, 0.096, { c: 0.004 }), 'metal', C.frame, { p: [0, -0.08, 0] })
  })
  supportBar(kit, 0.01, 0.38, 0.18, 0.04)
  // Skeletal stock
  link(kit, [0, 0.15, -0.12], [0, 0.12, -0.32], (l) => cbox(0.03, l, 0.022, { c: 0.006 }), 'metal', C.frame)
  link(kit, [0, 0.04, -0.1], [0, 0.0, -0.32], (l) => cbox(0.03, l, 0.022, { c: 0.006 }), 'metal', C.frame)
  kit.add(cbox(0.06, 0.17, 0.045, { c: 0.012 }), 'metal', C.rubber, { p: [0, 0.06, -0.34] })
  kit.add(cbox(0.012, 0.008, 0.004), 'glow', glow, { p: [0, 0.155, -0.131] }, { jitter: 0 })
}

function missileLauncher(kit: Kit, cfg: Config): void {
  const acc = accentColor(cfg)
  const glow = glowColor(cfg, 1.8)
  pistolGrip(kit, cfg)
  const Y = 0.15
  const tubes: ReadonlyArray<readonly [number, number]> = [
    [-0.047, Y - 0.047],
    [0.047, Y - 0.047],
    [-0.047, Y + 0.047],
    [0.047, Y + 0.047],
  ]
  // Pod housing
  kit.add(cbox(0.2, 0.2, 0.56, { c: 0.026 }), 'paint', C.white, { p: [0, Y, 0.24] })
  kit.add(cbox(0.21, 0.21, 0.04, { c: 0.01 }), 'metal', C.frame, { p: [0, Y, 0.505] })
  kit.add(cbox(0.21, 0.21, 0.04, { c: 0.01 }), 'metal', C.frame, { p: [0, Y, -0.02] })
  kit.add(cbox(0.205, 0.205, 0.03, { c: 0.008 }), 'metal', C.frame, { p: [0, Y, 0.24] })
  kit.mirrorX(() => {
    kit.at({ p: [0.101, Y, 0.24], r: [0, PI / 2, 0] }, () => {
      hazard(kit, 0.2, 0.03, 6, { p: [0.1, -0.07, 0] }, acc)
      decal(kit, 'number', 0.07, 0.07, { p: [0.12, 0.03, 0] }, C.black)
      decal(kit, 'warning', 0.04, 0.04, { p: [-0.12, 0.05, 0] }, C.black)
      stripe(kit, 0.18, 0.012, { p: [-0.1, -0.02, 0] }, acc)
    })
    vent(kit, 0.06, 0.08, 3, { p: [0.1, Y, 0.06], r: [0, PI / 2, 0] }, C.frame, C.dsteel)
  })
  // Front: tube mouths with nose cones
  for (const [x, y] of tubes) {
    kit.add(ccyl(0.04, 0.02, 'z', 18), 'metal', C.dsteel, { p: [x, y, 0.53] })
    kit.add(cyl(0.033, 0.004, 'z', 16), 'metal', C.black, { p: [x, y, 0.54] }, { jitter: 0 })
    kit.add(
      lathe(
        [
          [0.0001, 0.07],
          [0.012, 0.055],
          [0.026, 0.025],
          [0.03, 0],
          [0.0001, 0],
        ],
        'z',
        14,
      ),
      'paint',
      C.white2,
      { p: [x, y, 0.505] },
    )
    kit.add(torus(0.029, 0.004, 'z', 14), 'paint', acc, { p: [x, y, 0.518] })
  }
  // Rear: venturi exhausts and a blast plate
  for (const [x, y] of tubes) {
    kit.add(
      lathe(
        [
          [0.03, 0],
          [0.038, -0.035],
          [0.034, -0.035],
          [0.026, 0],
        ],
        'z',
        16,
      ),
      'metal',
      C.dsteel,
      { p: [x, y, -0.04] },
    )
    kit.add(cyl(0.026, 0.004, 'z', 14), 'metal', C.black, { p: [x, y, -0.042] }, { jitter: 0 })
  }
  // Offset targeting unit on +X (asymmetric from above) and top rail
  rail(kit, 0.0, 0.44, Y + 0.106)
  kit.at({ p: [0.13, Y + 0.05, 0.16] }, () => {
    kit.add(cbox(0.06, 0.07, 0.16, { c: 0.012 }), 'metal', C.gun, {})
    kit.add(cbox(0.03, 0.02, 0.05, { c: 0.004 }), 'metal', C.frame, { p: [-0.035, -0.01, 0] })
    kit.add(cyl(0.022, 0.004, 'z', 16), 'metal', C.lens, { p: [0, 0.005, 0.081] })
    kit.add(cyl(0.008, 0.004, 'z', 10), 'glow', glow, { p: [0.015, -0.024, 0.081] }, { jitter: 0 })
    kit.add(cbox(0.05, 0.004, 0.02), 'glow', glow, { p: [0, 0.036, -0.03] }, { jitter: 0 })
  })
  // Lock-on lamps on the back plate
  for (let i = 0; i < 4; i++)
    kit.add(
      cbox(0.012, 0.012, 0.004),
      'glow',
      glow,
      { p: [-0.03 + i * 0.02, Y + 0.0, -0.041] },
      { jitter: 0 },
    )
  supportBar(kit, 0.01, 0.36, 0.18, Y - 0.1)
  // Shoulder stock below the rear exhausts
  link(kit, [0, 0.04, -0.06], [0, 0.03, -0.26], (l) => cbox(0.04, l, 0.03, { c: 0.006 }), 'metal', C.frame)
  kit.add(cbox(0.065, 0.15, 0.045, { c: 0.012 }), 'metal', C.rubber, { p: [0, 0.04, -0.29] })
}

export const WEAPON_BUILDERS: ReadonlyArray<(kit: Kit, cfg: Config) => void> = [
  rifle,
  shotgun,
  railgun,
  plasma,
  minigun,
  cryocannon,
  teslaRifle,
  missileLauncher,
]

/** Crossed additive quads forming a muzzle flash pointing along +Z. */
export function flashGeometry(color: THREE.Color, size: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const disc = new THREE.PlaneGeometry(size * 0.7, size * 0.7)
  parts.push(disc)
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(size * 0.55, size * 1.5)
    p.rotateX(PI / 2)
    p.rotateZ((i / 3) * PI)
    p.translate(0, 0, size * 0.62)
    parts.push(p)
  }
  const pos: number[] = []
  const uv: number[] = []
  for (const p of parts) {
    const g = p.toNonIndexed()
    pos.push(...(g.getAttribute('position').array as Float32Array))
    uv.push(...(g.getAttribute('uv').array as Float32Array))
    g.dispose()
    p.dispose()
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  const col = new Float32Array((pos.length / 3) * 3)
  for (let i = 0; i < col.length; i += 3) {
    col[i] = color.r
    col[i + 1] = color.g
    col[i + 2] = color.b
  }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3))
  out.computeBoundingSphere()
  return out
}

export function flashColor(cfg: Config, spec: WeaponSpec): THREE.Color {
  return spec.flash === 0 ? glowColor(cfg, 1.6) : new THREE.Color(spec.flash).multiplyScalar(1.6)
}
