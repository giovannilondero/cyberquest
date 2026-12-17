// The four weapons. Weapon space: origin at the pistol grip centre, +Z along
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
  stripe,
  torus,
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
]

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

export const WEAPON_BUILDERS: ReadonlyArray<(kit: Kit, cfg: Config) => void> = [
  rifle,
  shotgun,
  railgun,
  plasma,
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
