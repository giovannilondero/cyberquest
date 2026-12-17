import * as T from 'three'
import { Kit, box, cyl, mat, torus } from './kit.ts'

/** Paint palette (linear conversion happens inside Kit). */
export const P = {
  dark: 0x1b1f26,
  steel: 0x3b424d,
  plate: 0x56606c,
  light: 0x9aa3ae,
  white: 0xdfe5ea,
  black: 0x121317,
  gold: 0xd9a521,
  red: 0xc11d2a,
  orange: 0xe0661a,
  olive: 0x3f4a35,
  purple: 0x2b2136,
} as const

const TAU = Math.PI * 2

export interface Prop {
  body: T.BufferGeometry
  glow: T.BufferGeometry
}

/* ------------------------------------------------------------------ pickups */

export function creditsModel(): Prop {
  const tilt = mat(0, 0, 0, 0.62)
  const b = new Kit()
    .add(cyl(0.42, 0.42, 0.1, 6), P.gold, mat(0, 0, 0, Math.PI / 2, 0, 0))
    .add(cyl(0.46, 0.46, 0.06, 6), 0x8a6410, mat(0, 0, 0, Math.PI / 2))
    .add(cyl(0.34, 0.34, 0.11, 6), 0x7a560b, mat(0, 0, 0, Math.PI / 2))
  const g = new Kit()
  for (const s of [1, -1]) {
    // diamond glyph + inner ring on both faces
    g.add(cyl(0.16, 0.16, 0.02, 4), 0xffd65a, mat(0, 0, 0.065 * s, Math.PI / 2), 2.4)
    g.add(torus(0.27, 0.022, 4, 6), 0xffd65a, mat(0, 0, 0.058 * s, 0, 0, Math.PI / 6), 1.8)
  }
  return { body: b.build(tilt), glow: g.build(tilt) }
}

export function medkitModel(): Prop {
  const k = new Kit()
    .add(box(0.74, 0.44, 0.52), P.white, mat(0, 0, 0))
    .add(box(0.76, 0.05, 0.54), 0x30363e, mat(0, 0.07, 0))
  for (const x of [-1, 1])
    for (const z of [-1, 1]) k.add(box(0.1, 0.48, 0.1), 0x2a2f36, mat(x * 0.35, 0, z * 0.24))
  k.add(box(0.05, 0.1, 0.05), 0x2a2f36, mat(-0.16, 0.26, -0.21))
    .add(box(0.05, 0.1, 0.05), 0x2a2f36, mat(0.16, 0.26, -0.21))
    .add(box(0.38, 0.05, 0.07), 0x2a2f36, mat(0, 0.31, -0.21))
    .add(box(0.1, 0.08, 0.03), P.light, mat(-0.2, 0.07, 0.27))
    .add(box(0.1, 0.08, 0.03), P.light, mat(0.2, 0.07, 0.27))
  const red = 0xff1a36
  const g = new Kit()
    .add(box(0.32, 0.02, 0.1), red, mat(0, 0.225, 0.04), 3.2)
    .add(box(0.1, 0.02, 0.32), red, mat(0, 0.225, 0.04), 3.2)
    .add(box(0.26, 0.08, 0.02), red, mat(0, -0.07, 0.262), 2.6)
    .add(box(0.08, 0.26, 0.02), red, mat(0, -0.07, 0.262), 2.6)
    .add(box(0.26, 0.08, 0.02), red, mat(0, -0.07, -0.262), 2.6)
    .add(box(0.08, 0.26, 0.02), red, mat(0, -0.07, -0.262), 2.6)
  return { body: k.build(), glow: g.build() }
}

export function sentryKitModel(): Prop {
  const k = new Kit()
    .add(box(0.72, 0.34, 0.72), 0x2b333d, mat(0, -0.06, 0))
    .add(box(0.76, 0.06, 0.76), P.dark, mat(0, 0.12, 0))
    .add(box(0.76, 0.06, 0.76), P.dark, mat(0, -0.24, 0))
    .hazard(0.62, 0.08, 0.02, 0, -0.14, 0.37)
    .hazard(0.62, 0.08, 0.02, 0, -0.14, -0.37)
    // folded mini turret on the lid
    .add(box(0.34, 0.18, 0.34), P.plate, mat(0, 0.24, -0.04))
    .add(cyl(0.05, 0.05, 0.5, 8), P.dark, mat(-0.07, 0.25, 0.26, Math.PI / 2))
    .add(cyl(0.05, 0.05, 0.5, 8), P.dark, mat(0.07, 0.25, 0.26, Math.PI / 2))
  for (let i = 0; i < 3; i++)
    k.add(box(0.06, 0.04, 0.5), P.steel, mat(-0.26 + i * 0.26, 0.17, 0, 0, 0.3 * (i - 1)))
  const cyan = 0x33dfff
  const g = new Kit()
    .add(box(0.16, 0.05, 0.02), cyan, mat(0, 0.27, 0.135), 2.6)
    .add(box(0.5, 0.04, 0.02), cyan, mat(0, 0.02, 0.37), 2.2)
    .add(box(0.5, 0.04, 0.02), cyan, mat(0, 0.02, -0.37), 2.2)
    .add(box(0.02, 0.04, 0.5), cyan, mat(0.37, 0.02, 0), 2.2)
    .add(box(0.02, 0.04, 0.5), cyan, mat(-0.37, 0.02, 0), 2.2)
  return { body: k.build(), glow: g.build() }
}

export function welderModel(): Prop {
  const k = new Kit()
    .add(cyl(0.14, 0.14, 0.58, 14), P.orange, mat(-0.16, -0.02, -0.05))
    .add(cyl(0.12, 0.12, 0.52, 14), P.light, mat(0.15, -0.05, -0.05))
    .add(new T.SphereGeometry(0.14, 12, 6, 0, TAU, 0, Math.PI / 2), P.orange, mat(-0.16, 0.27, -0.05))
    .add(new T.SphereGeometry(0.12, 12, 6, 0, TAU, 0, Math.PI / 2), P.light, mat(0.15, 0.21, -0.05))
    .add(box(0.5, 0.06, 0.32), P.dark, mat(0, -0.32, -0.05))
    .add(box(0.52, 0.05, 0.05), P.dark, mat(0, 0.05, 0.1))
    .add(cyl(0.035, 0.035, 0.12, 8), P.dark, mat(-0.16, 0.36, -0.05))
    .add(cyl(0.035, 0.035, 0.12, 8), P.dark, mat(0.15, 0.3, -0.05))
    // hose and torch gun
    .add(torus(0.2, 0.025, 6, 14, Math.PI), P.black, mat(0.02, 0.32, 0.12, 0, Math.PI / 2, 0))
    .add(box(0.08, 0.2, 0.08), P.dark, mat(0.02, 0.18, 0.33, 0.3))
    .add(cyl(0.04, 0.05, 0.3, 8), P.light, mat(0.02, 0.28, 0.48, 1.1))
  const g = new Kit()
    .add(new T.ConeGeometry(0.06, 0.22, 8), 0x8fe3ff, mat(0.02, 0.36, 0.68, 1.1 + Math.PI / 2 - Math.PI), 3)
    .add(box(0.06, 0.06, 0.02), 0xffa040, mat(-0.16, 0.12, 0.095), 2.6)
    .add(box(0.06, 0.06, 0.02), 0xffa040, mat(0.15, 0.12, 0.075), 2.6)
  return { body: k.build(), glow: g.build() }
}

export function extinguisherModel(): Prop {
  const k = new Kit()
    .add(cyl(0.17, 0.17, 0.6, 18), P.red, mat(0, -0.05, 0))
    .add(new T.SphereGeometry(0.17, 18, 6, 0, TAU, 0, Math.PI / 2), P.red, mat(0, 0.25, 0))
    .add(cyl(0.18, 0.18, 0.06, 18), P.black, mat(0, -0.36, 0))
    .add(cyl(0.05, 0.06, 0.1, 8), P.black, mat(0, 0.44, 0))
    .add(box(0.12, 0.1, 0.14), P.black, mat(0, 0.52, 0.02))
    .add(box(0.05, 0.03, 0.3), P.light, mat(0, 0.6, 0.06, -0.25))
    .add(box(0.05, 0.03, 0.26), P.light, mat(0, 0.55, 0.06, 0.1))
    .add(torus(0.16, 0.022, 6, 12, Math.PI * 1.2), P.black, mat(0.2, 0.28, 0, 0, 0, Math.PI / 2 + 0.2))
    .add(new T.ConeGeometry(0.06, 0.16, 8), P.black, mat(0.22, 0.05, 0.02, Math.PI))
  const g = new Kit()
    .add(cyl(0.176, 0.176, 0.12, 18, true), 0xc8f4ff, mat(0, 0.02, 0), 2.2)
    .add(cyl(0.035, 0.035, 0.012, 10), 0x5dff8a, mat(0, 0.49, 0.095, Math.PI / 2), 2.6)
  return { body: k.build(), glow: g.build() }
}

/* -------------------------------------------------------------------- gates */

/** Two pylons at x=±4.15, origin on the floor at the gate centre, long axis X. */
export function gateFrameModel(): T.BufferGeometry {
  const k = new Kit()
  for (const s of [-1, 1]) {
    const x = s * 4.15
    k.add(box(0.95, 0.35, 1.6), P.dark, mat(x, 0.175, 0))
      .add(box(0.7, 3.2, 1.3), P.steel, mat(x, 1.85, 0))
      .add(box(0.85, 0.25, 1.45), P.dark, mat(x, 3.5, 0))
      .add(box(0.22, 2.9, 0.12), P.plate, mat(x + s * 0.12, 1.9, 0.68))
      .add(box(0.22, 2.9, 0.12), P.plate, mat(x + s * 0.12, 1.9, -0.68))
      .add(box(0.12, 2.9, 1.0), P.dark, mat(x - s * 0.38, 1.9, 0))
      .hazard(0.9, 0.2, 0.04, x, 0.48, 0.82)
      .hazard(0.9, 0.2, 0.04, x, 0.48, -0.82)
      .add(cyl(0.08, 0.08, 0.5, 8), P.light, mat(x, 3.8, 0.3))
      .add(cyl(0.11, 0.11, 0.12, 8), P.dark, mat(x, 4.08, 0.3))
  }
  return k.build()
}

/** One 1.95 wide blast panel, origin at its bottom centre. */
export function gatePanelModel(): T.BufferGeometry {
  const k = new Kit()
    .add(box(1.86, 2.56, 0.4), 0x4a525d, mat(0, 1.32, 0))
    .add(box(1.95, 0.16, 0.5), P.dark, mat(0, 0.08, 0))
    .add(box(1.95, 0.16, 0.5), P.dark, mat(0, 2.62, 0))
    .add(box(0.1, 2.7, 0.5), P.dark, mat(-0.925, 1.35, 0))
    .add(box(0.1, 2.7, 0.5), P.dark, mat(0.925, 1.35, 0))
  for (const s of [-1, 1]) {
    const z = s * 0.22
    k.add(box(1.7, 0.1, 0.06), 0x68717d, mat(0, 1.0, z))
      .add(box(1.7, 0.1, 0.06), 0x68717d, mat(0, 1.8, z))
      .add(box(1.7, 0.1, 0.06), 0x68717d, mat(0, 2.35, z))
      .add(box(2.0, 0.1, 0.05), P.steel, mat(0, 1.4, z * 1.12, 0, 0, 0.62))
      .add(box(2.0, 0.1, 0.05), P.steel, mat(0, 1.4, z * 1.12, 0, 0, -0.62))
      .hazard(1.76, 0.24, 0.05, 0, 0.36, z * 1.05)
      .add(box(0.3, 0.14, 0.05), P.light, mat(0, 2.08, z * 1.15))
  }
  return k.build()
}

/** Header beam spanning both pylons, origin at its centre. */
export function gateHeaderModel(): T.BufferGeometry {
  return new Kit()
    .add(box(8.9, 0.4, 0.6), P.steel, mat(0, 0, 0))
    .add(box(8.2, 0.1, 0.7), P.dark, mat(0, -0.24, 0))
    .hazard(7.6, 0.11, 0.04, 0, 0.13, 0.31)
    .hazard(7.6, 0.11, 0.04, 0, 0.13, -0.31)
    .build()
}

/* --------------------------------------------------------------- objectives */

export interface HackModel extends Prop {
  screen: T.BufferGeometry
  holo: T.BufferGeometry
}

const SCREEN_TILT = -0.62
export function hackModel(): HackModel {
  const k = new Kit()
    .add(cyl(1.05, 1.15, 0.22, 8), P.dark, mat(0, 0.11, 0, 0, Math.PI / 8))
    .add(cyl(0.85, 0.95, 0.12, 8), P.steel, mat(0, 0.28, 0, 0, Math.PI / 8))
    .add(box(0.7, 1.0, 0.5), P.steel, mat(0, 0.84, 0))
    .add(box(0.5, 0.7, 0.04), P.dark, mat(0, 0.8, 0.26))
    .add(box(1.15, 0.1, 0.55), P.plate, mat(0, 1.38, 0.18, 0.25))
    .add(box(1.38, 0.92, 0.12), P.dark, mat(0, 1.95, -0.06, SCREEN_TILT))
    .add(box(0.2, 0.5, 0.2), P.steel, mat(0, 1.55, -0.25))
  for (const s of [-1, 1]) {
    k.add(box(0.42, 1.35, 0.42), P.steel, mat(s * 0.6, 0.95, -0.75))
      .add(box(0.46, 0.08, 0.46), P.dark, mat(s * 0.6, 1.66, -0.75))
      .add(box(0.34, 0.9, 0.03), P.dark, mat(s * 0.6, 1.0, -0.53))
  }
  k.add(cyl(0.025, 0.03, 1.1, 6), P.light, mat(0.6, 2.25, -0.75)).add(
    cyl(0.16, 0.02, 0.1, 10),
    P.light,
    mat(0.6, 2.55, -0.75, 0.4),
  )
  const g = new Kit()
    .add(box(0.9, 0.025, 0.2), 0xffffff, mat(0, 1.44, 0.24, 0.25), 1.6)
    .add(torus(0.98, 0.025, 4, 8), 0xffffff, mat(0, 0.235, 0, Math.PI / 2, 0, Math.PI / 8), 1.6)
    .add(new T.SphereGeometry(0.05, 8, 6), 0xffffff, mat(0.6, 2.82, -0.75), 2.5)
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++)
      g.add(box(0.26, 0.04, 0.02), 0xffffff, mat(s * 0.6, 0.7 + i * 0.18, -0.515), 1.8)
  // ground cables to junction boxes inside the hack radius
  for (const a of [0.55, 2.6, 4.4]) {
    const len = 1.3
    const r0 = 0.95
    const cx = Math.sin(a) * (r0 + len / 2),
      cz = Math.cos(a) * (r0 + len / 2)
    k.add(cyl(0.045, 0.045, len, 6), P.black, mat(cx, 0.045, cz, Math.PI / 2, a, 0, 1))
    const jx = Math.sin(a) * (r0 + len + 0.15),
      jz = Math.cos(a) * (r0 + len + 0.15)
    k.add(box(0.36, 0.24, 0.36), P.steel, mat(jx, 0.12, jz, 0, a))
    g.add(box(0.14, 0.03, 0.14), 0xffffff, mat(jx, 0.255, jz, 0, a), 2)
  }
  const screen = new T.PlaneGeometry(1.2, 0.74)
  // housing centre plus its normal times half thickness
  const n = new T.Vector3(0, 0, 1).applyEuler(new T.Euler(SCREEN_TILT, 0, 0))
  screen.applyMatrix4(mat(n.x * 0.065, 1.95 + n.y * 0.065, -0.06 + n.z * 0.065, SCREEN_TILT))
  const holo = new Kit()
    .add(new T.OctahedronGeometry(0.26), 0xffffff, undefined, 1.6)
    .add(torus(0.44, 0.018, 4, 32), 0xffffff, mat(0, 0, 0, Math.PI / 2), 2)
    .build()
  return { body: k.build(), glow: g.build(), screen, holo }
}

export interface GeneratorModel extends Prop {
  core: T.BufferGeometry
  ring: T.BufferGeometry
}

export function generatorModel(): GeneratorModel {
  const k = new Kit()
    .add(cyl(1.7, 1.85, 0.3, 12), P.dark, mat(0, 0.15, 0))
    .add(cyl(1.45, 1.5, 0.18, 12), P.steel, mat(0, 0.39, 0))
    .add(cyl(0.95, 1.05, 0.32, 12), P.plate, mat(0, 0.64, 0))
    .add(cyl(0.95, 1.1, 0.35, 12), P.plate, mat(0, 2.78, 0))
    .add(cyl(0.5, 0.6, 0.35, 10), P.dark, mat(0, 3.12, 0))
    .add(cyl(0.62, 0.62, 0.06, 10), P.steel, mat(0, 3.32, 0))
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU
    k.add(box(0.14, 2.1, 0.14), P.light, mat(Math.sin(a) * 0.82, 1.7, Math.cos(a) * 0.82, 0, a))
    const b = a + Math.PI / 4
    k.add(box(0.38, 1.5, 0.75), P.steel, mat(Math.sin(b) * 1.15, 1.2, Math.cos(b) * 1.15, 0, b, 0))
      .add(box(0.42, 0.18, 0.8), P.dark, mat(Math.sin(b) * 1.15, 2.0, Math.cos(b) * 1.15, 0, b))
      .hazard(0.6, 0.12, 0.04, Math.sin(b) * 1.34, 0.55, Math.cos(b) * 1.34, b + Math.PI / 2)
    // capacitor pylons and cables, readable silhouettes inside the defend radius
    const r = 3.3
    const px = Math.sin(b) * r,
      pz = Math.cos(b) * r
    k.add(box(0.7, 0.2, 0.7), P.dark, mat(px, 0.1, pz, 0, b))
      .add(cyl(0.18, 0.24, 1.2, 8), P.steel, mat(px, 0.8, pz))
      .add(cyl(0.3, 0.2, 0.2, 8), P.plate, mat(px, 1.45, pz))
      .add(
        cyl(0.05, 0.05, 1.45, 6),
        P.black,
        mat(Math.sin(b) * 2.45, 0.05, Math.cos(b) * 2.45, Math.PI / 2, b, 0),
      )
  }
  const g = new Kit().add(torus(1.47, 0.03, 4, 12), 0xffffff, mat(0, 0.48, 0, Math.PI / 2, 0, 0), 1.6)
  for (let i = 0; i < 4; i++) {
    const b = (i / 4) * TAU + Math.PI / 4
    g.add(new T.SphereGeometry(0.15, 10, 6), 0xffffff, mat(Math.sin(b) * 3.3, 1.65, Math.cos(b) * 3.3), 2.2)
    g.add(box(0.06, 0.9, 0.02), 0xffffff, mat(Math.sin(b) * 1.535, 1.2, Math.cos(b) * 1.535, 0, b), 1.8)
  }
  const core = new Kit()
    .add(cyl(0.5, 0.5, 1.95, 16), 0xffffff, mat(0, 1.65, 0), 1.6)
    .add(cyl(0.3, 0.3, 2.05, 12), 0xffffff, mat(0, 1.65, 0), 3)
    .build()
  const ring = new Kit()
    .add(torus(0.88, 0.045, 6, 40), 0xffffff, mat(0, 0, 0, Math.PI / 2), 2.2)
    .add(box(0.16, 0.1, 0.16), 0xffffff, mat(0.88, 0, 0), 2.6)
    .add(box(0.16, 0.1, 0.16), 0xffffff, mat(-0.88, 0, 0), 2.6)
    .build()
  return { body: k.build(), glow: g.build(), core, ring }
}

export interface ReactorModel extends Prop {
  cage: T.BufferGeometry
  cageGlow: T.BufferGeometry
  core: T.BufferGeometry
  band: T.BufferGeometry
}

export function reactorModel(): ReactorModel {
  const k = new Kit()
    .add(cyl(1.2, 1.32, 0.35, 10), P.dark, mat(0, 0.175, 0))
    .add(cyl(0.95, 1.1, 0.3, 10), P.steel, mat(0, 0.5, 0))
    .add(cyl(0.6, 0.8, 0.22, 10), P.plate, mat(0, 0.76, 0))
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4
    k.hazard(0.62, 0.14, 0.04, Math.sin(a) * 1.24, 0.2, Math.cos(a) * 1.24, a + Math.PI / 2)
    // coolant pipes to floor blocks
    k.add(cyl(0.08, 0.08, 0.7, 8), P.light, mat(Math.sin(a) * 1.25, 0.65, Math.cos(a) * 1.25, 0.9, a, 0))
  }
  const c = new Kit()
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU
    const x = Math.sin(a) * 1.0,
      z = Math.cos(a) * 1.0
    c.add(box(0.14, 2.2, 0.18), P.steel, mat(x, 1.75, z, 0, a, 0)).add(
      box(0.2, 0.16, 0.3),
      P.dark,
      mat(x * 1.03, 0.85, z * 1.03, 0, a),
    )
  }
  c.add(cyl(0.55, 1.08, 0.3, 10), P.plate, mat(0, 2.95, 0))
    .add(cyl(0.18, 0.3, 0.55, 8), P.dark, mat(0, 3.35, 0))
    .add(torus(1.03, 0.06, 6, 30), P.dark, mat(0, 1.75, 0, Math.PI / 2))
  const g = new Kit().add(
    torus(1.22, 0.03, 4, 10),
    0xffffff,
    mat(0, 0.36, 0, Math.PI / 2, 0, Math.PI / 10),
    1.6,
  )
  const cg = new Kit()
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU
    cg.add(box(0.05, 1.4, 0.02), 0xffffff, mat(Math.sin(a) * 1.1, 1.75, Math.cos(a) * 1.1, 0, a), 1.6)
  }
  cg.add(new T.SphereGeometry(0.08, 8, 6), 0xffffff, mat(0, 3.66, 0), 2.6)
  const core = new Kit()
    .add(new T.IcosahedronGeometry(0.72, 1), 0xffffff, undefined, 1.8)
    .add(new T.IcosahedronGeometry(0.42, 0), 0xffffff, mat(0, 0, 0, 0.4, 0.3), 3.2)
    .build()
  const band = new Kit().add(torus(0.92, 0.04, 6, 40, Math.PI * 1.6), 0xffffff, undefined, 2.2).build()
  return { body: k.build(), glow: g.build(), cage: c.build(), cageGlow: cg.build(), core, band }
}

/* ----------------------------------------------------------------- turret */

export interface TurretModel {
  base: T.BufferGeometry
  baseGlow: T.BufferGeometry
  head: T.BufferGeometry
  headGlow: T.BufferGeometry
  barrels: T.BufferGeometry
}

export function turretModel(): TurretModel {
  const b = new Kit()
    .add(cyl(0.42, 0.48, 0.14, 6), P.dark, mat(0, 0.07, 0))
    .add(cyl(0.11, 0.15, 0.7, 8), P.steel, mat(0, 0.5, 0))
    .add(cyl(0.22, 0.22, 0.1, 10), P.plate, mat(0, 0.82, 0))
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU
    b.add(box(0.1, 0.07, 0.7), P.steel, mat(Math.sin(a) * 0.45, 0.2, Math.cos(a) * 0.45, 0.42, a, 0)).add(
      box(0.2, 0.06, 0.22),
      P.dark,
      mat(Math.sin(a) * 0.75, 0.03, Math.cos(a) * 0.75, 0, a),
    )
  }
  const bg = new Kit().add(
    torus(0.4, 0.022, 4, 6),
    0xffffff,
    mat(0, 0.145, 0, Math.PI / 2, 0, Math.PI / 6),
    2,
  )
  const h = new Kit()
    .add(box(0.52, 0.34, 0.58), P.plate, mat(0, 0, 0))
    .add(box(0.56, 0.08, 0.62), P.dark, mat(0, 0.2, -0.02))
    .add(box(0.1, 0.32, 0.5), P.steel, mat(0.32, -0.02, 0))
    .add(box(0.1, 0.32, 0.5), P.steel, mat(-0.32, -0.02, 0))
    .add(box(0.38, 0.24, 0.24), P.dark, mat(0, -0.02, -0.4))
    .add(cyl(0.12, 0.12, 0.16, 10), P.olive, mat(0.42, -0.04, -0.05, 0, 0, Math.PI / 2))
    .add(box(0.18, 0.1, 0.2), P.dark, mat(0, 0.27, -0.06))
    .add(cyl(0.1, 0.1, 0.12, 10), P.dark, mat(0, 0, 0.31, Math.PI / 2))
  const hg = new Kit()
    .add(box(0.22, 0.06, 0.02), 0xffffff, mat(0, 0.1, 0.3), 2.6)
    .add(box(0.02, 0.05, 0.36), 0xffffff, mat(0.375, 0.08, 0), 2)
    .add(box(0.02, 0.05, 0.36), 0xffffff, mat(-0.375, 0.08, 0), 2)
    .add(box(0.1, 0.03, 0.1), 0xffffff, mat(0, 0.335, -0.06), 2)
  const br = new Kit()
  for (const s of [-1, 1])
    br.add(cyl(0.045, 0.045, 0.7, 8), P.dark, mat(s * 0.08, 0, 0.35, Math.PI / 2)).add(
      cyl(0.06, 0.06, 0.12, 8),
      P.light,
      mat(s * 0.08, 0, 0.66, Math.PI / 2),
    )
  br.add(box(0.26, 0.06, 0.06), P.steel, mat(0, 0, 0.3))
  return { base: b.build(), baseGlow: bg.build(), head: h.build(), headGlow: hg.build(), barrels: br.build() }
}

/* ----------------------------------------------------------------- beacon */

export interface BeaconModel extends Prop {
  crystal: T.BufferGeometry
  halo: T.BufferGeometry
  beam: T.BufferGeometry
}

export function beaconModel(): BeaconModel {
  const k = new Kit()
    .add(cyl(1.2, 1.4, 0.3, 6), P.dark, mat(0, 0.15, 0))
    .add(cyl(0.3, 0.6, 3.0, 4), P.purple, mat(0, 1.8, 0, 0, Math.PI / 4))
    .add(cyl(0.55, 0.65, 0.2, 6), P.steel, mat(0, 0.95, 0))
    .add(cyl(0.42, 0.5, 0.16, 6), P.steel, mat(0, 2.2, 0))
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU
    k.add(box(0.18, 2.4, 0.22), P.steel, mat(Math.sin(a) * 0.95, 1.1, Math.cos(a) * 0.95, -0.38, a, 0, 1))
      .add(box(0.4, 0.14, 0.5), P.dark, mat(Math.sin(a) * 1.4, 0.07, Math.cos(a) * 1.4, 0, a))
      .add(new T.ConeGeometry(0.12, 0.6, 4), P.light, mat(Math.sin(a) * 0.55, 2.9, Math.cos(a) * 0.55, 0, a))
  }
  const g = new Kit()
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU
    g.add(box(0.06, 1.8, 0.02), 0xffffff, mat(Math.sin(a) * 0.32, 1.8, Math.cos(a) * 0.32, 0, a, 0), 2)
  }
  g.add(torus(1.25, 0.03, 4, 6), 0xffffff, mat(0, 0.31, 0, Math.PI / 2), 1.8)
  const crystal = new Kit()
    .add(new T.OctahedronGeometry(0.45), 0xffffff, mat(0, 0, 0, 0, 0, 0, 1, 1.7, 1), 2.4)
    .build()
  const halo = new Kit()
    .add(torus(0.85, 0.035, 4, 40), 0xffffff, mat(0, 0, 0, Math.PI / 2), 2)
    .add(torus(1.15, 0.02, 4, 6), 0xffffff, mat(0, 0, 0, Math.PI / 2), 1.6)
    .build()
  // open tapered column with a vertical fade baked into vertex colours
  const beam = new T.CylinderGeometry(0.32, 0.6, 22, 20, 8, true).translate(0, 11, 0)
  const pos = beam.getAttribute('position')
  const col = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const f = Math.pow(1 - pos.getY(i) / 22, 2)
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = f
  }
  beam.setAttribute('color', new T.BufferAttribute(col, 3))
  return { body: k.build(), glow: g.build(), crystal, halo, beam }
}
