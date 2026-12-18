import { tissue, type Models } from '../baku.ts'
// Biome bosses. Each is a distinct rig at hit radius 2.45:
//  rain   — Tidecaller: storm siege-crab, tesla spine array, scythe pincers
//  lava   — Magma Colossus: obsidian-plated quadruped, molten seams, vents
//  forest — Brood Matriarch: spider queen with a glowing egg-sac abdomen
//  abyss  — Void Sovereign: hovering eye in a blooming crown of blades

import {
  CylinderGeometry,
  LatheGeometry,
  Matrix4,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three'
import { Kit, blob, horn, limb, plate, ring, warp } from './geometry.ts'
import type { MapId } from './material.ts'
import {
  at,
  bodyMatrix,
  bothSides,
  child,
  ik2,
  poseLegs,
  trs,
  type LegSpec,
  type PoseCtx,
  type Rig,
} from './rig.ts'

const R = 2.45

/** horn pointing +Z, drooping toward -Y */
function hornZ(len: number, r: number, curve = 0.3, flat = 1, seg = 8): BufferGeometry {
  return horn(len, r, curve, flat, seg).rotateX(Math.PI / 2)
}

const eyeGeo = (): SphereGeometry => new SphereGeometry(1, 10, 8)

// ===================================================================== rain

function anatomy(models: Models | undefined, part: string, original: () => Kit): Kit {
  const pieces = models?.get(part)
  if (!pieces) return original()
  const kit = new Kit()
  for (const { geometry, finish } of pieces) kit.add(geometry.clone(), tissue[finish])
  return kit
}

function tidecaller(models?: Models): Rig {
  const H = 1.25
  const LA = 1.4
  const LB = 1.8
  const CA = 1.05
  const CB = 1.15
  const legs: LegSpec[] = bothSides([
    { hip: [1.3, H - 0.05, 0.55], rest: [3.0, 1.25], offset: 0, pole: [0.4, 1, 0.1] },
    { hip: [1.4, H - 0.05, 0.12], rest: [3.3, 0.25], offset: 0.5, pole: [0.4, 1, 0] },
    { hip: [1.35, H - 0.05, -0.32], rest: [3.2, -0.8], offset: 0, pole: [0.4, 1, -0.1] },
    { hip: [1.2, H - 0.05, -0.75], rest: [2.8, -1.8], offset: 0.5, pole: [0.4, 1, -0.2] },
  ])
  const coils: [number, number, number][] = [
    [0.6, H + 0.72, 0.35],
    [1.05, H + 0.5, -0.25],
    [0.45, H + 0.72, -0.75],
  ]

  const body = anatomy(models, 'rain0', () => {
    const body = new Kit()
    body.add(plate(2.0, 0.55, 1.55, 0.25, 1), { shell: 1, at: [0, H + 0.25, -0.1] })
    body.add(plate(1.25, 0.32, 0.65, 0.5, 2), { shell: 1, at: [0, H + 0.62, 0.25] })
    body.add(plate(1.05, 0.3, 0.55, 0.5, 3), { shell: 1, at: [0, H + 0.58, -0.7], rot: [-0.1, 0, 0] })
    body.add(blob(1.6, 0.5, 1.25, 0.06, 2, 4), { crack: 0.7, at: [0, H - 0.12, -0.1] })
    // vent slits of exposed tissue on the carapace
    for (const z of [0.2, -0.35])
      body.add(blob(0.1, 0.05, 0.42, 0.04, 6, 5), {
        glow: 1,
        at: [0.85, H + 0.62, z],
        rot: [0, 0.25, -0.35],
        mirror: true,
      })
    body.add(blob(0.5, 0.06, 0.08, 0.04, 6, 6), { glow: 0.8, crack: 1, at: [0, H + 0.72, -0.27] })
    // serrated rim
    for (let i = 0; i < 11; i++) {
      const a = -1.25 + (i / 10) * 2.5
      body.add(hornZ(0.32 + 0.08 * (i % 2), 0.09, 0.2, 0.7), {
        shell: 1,
        at: [Math.sin(a) * 1.95, H + 0.16, Math.cos(a) * 1.45 - 0.1],
        rot: [0, a, 0],
      })
    }
    for (let i = 0; i < 4; i++)
      body.add(hornZ(0.35, 0.08, -0.3), {
        shell: 1,
        at: [0.45 + i * 0.18, H + 0.15, -1.5 + i * 0.05],
        rot: [0, Math.PI - 0.3 - i * 0.2, 0],
        mirror: true,
      })
    // face, mouthparts, eye stalks
    body.add(blob(0.62, 0.3, 0.32, 0.06, 4, 7), { at: [0, H - 0.08, 1.25], crack: 0.6 })
    for (let i = 0; i < 4; i++)
      body.add(hornZ(0.3, 0.05, 0.6, 0.6), {
        shell: 1,
        at: [-0.27 + i * 0.18, H - 0.22, 1.45],
        rot: [0.5, 0, 0],
      })
    body.add(limb(0.55, 0.07, 0.05, { seed: 8 }), {
      shell: 1,
      at: [0.34, H + 0.15, 1.25],
      rot: [-1.0, 0.25, 0],
      mirror: true,
    })
    body.add(eyeGeo(), { glow: 1, at: [0.45, H + 0.62, 1.53], scale: 0.1, mirror: true })
    body.add(eyeGeo(), { glow: 1, at: [0.18, H + 0.05, 1.55], scale: 0.05, mirror: true })
    return body
  })

  const coil = new Kit()
  coil.add(horn(1.0, 0.13, 0.15, 1, 8), { shell: 1 })
  coil.add(ring(0.12, 0.03, Math.PI * 2, 12), { glow: 1, at: [0, 0.3, 0.01] })
  coil.add(ring(0.08, 0.025, Math.PI * 2, 12), { glow: 1, at: [0, 0.6, 0.04] })
  coil.add(eyeGeo(), { glow: 1, at: [0, 1.0, 0.15], scale: 0.11 })

  const fore = new Kit()
  fore.add(limb(CB, 0.2, 0.28, { spurs: 2, spurLen: 0.3, seed: 9 }), { shell: 1 })
  fore.add(blob(0.36, 0.42, 0.5, 0.08, 3, 10), { shell: 1, at: [0, 0, CB + 0.2] })
  fore.add(hornZ(1.05, 0.2, 0.45, 0.55), { shell: 1, at: [0, 0.18, CB + 0.45] })
  fore.add(blob(0.08, 0.08, 0.2, 0.05, 5, 11), { glow: 1, at: [0, -0.05, CB + 0.6] })
  const jaw = new Kit().add(hornZ(0.95, 0.17, 0.45, 0.55).rotateZ(Math.PI), { shell: 1 }).build()

  const parts = [
    { geometry: body.build(), count: 1 },
    { geometry: coil.build(), count: 6 },
    {
      geometry: new Kit()
        .add(limb(CA, 0.22, 0.2, { spurs: 2, spurLen: 0.25, seed: 12 }), { shell: 1 })
        .build(),
      count: 2,
    },
    { geometry: fore.build(), count: 2 },
    { geometry: jaw, count: 2 },
    {
      geometry: new Kit()
        .add(limb(LA, 0.16, 0.12, { spurs: 2, spurLen: 0.22, seed: 13 }), { shell: 1 })
        .build(),
      count: 8,
    },
    {
      geometry: new Kit()
        .add(limb(LB, 0.12, 0.03, { claw: 0.2, spurs: 3, spurLen: 0.18, seed: 14 }), { shell: 1 })
        .build(),
      count: 8,
    },
  ]
  const B0 = new Matrix4()
  const sh = new Vector3()
  const wr = new Vector3()
  return {
    nominalRadius: R,
    detail: 0.9,
    strideLen: 2.2,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const sway = Math.sin(ctx.gait * Math.PI * 2) * ctx.move
      bodyMatrix(
        B0,
        H,
        0,
        Math.abs(sway) * 0.06 + Math.sin(t * 1.1) * 0.04 + c * 0.15 - ctx.death * 0.8,
        r * 0.2,
        -c * 0.12 + r * 0.1,
        sway * 0.04,
        sway * 0.05 - ctx.turn * 0.05,
      )
      at(out, 0)[0]?.copy(B0)
      const cs = at(out, 1)
      for (let i = 0; i < 6; i++) {
        const p = at(coils, i >> 1)
        const side = i % 2 === 0 ? 1 : -1
        const buzz = c > 0.3 ? Math.sin(t * 70 + i * 2.1) * 0.05 * c : 0
        child(
          at(cs, i),
          B0,
          p[0] * side,
          p[1],
          p[2],
          -0.4 - 0.25 * c + buzz,
          0,
          -side * (0.35 + 0.2 * c),
          1,
          1 + c * 0.45 + Math.sin(t * 3 + i) * 0.04,
          1,
        )
      }
      const ups = at(out, 2)
      const fores = at(out, 3)
      const jaws = at(out, 4)
      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? 1 : -1
        sh.set(1.0 * side, H + 0.05, 1.05).applyMatrix4(B0)
        const idle = Math.sin(t * 1.3 + s * 2.4) * 0.15
        wr.set((1.2 + c * 0.5) * side, 0.75 + idle + c * 1.0, 2.3 + idle * 0.5 - c * 0.5 + r * 0.9)
        ik2(at(ups, s), at(fores, s), sh, wr, CA, CB, side, 0.7, -0.3)
        const snap = Math.max(0, Math.sin(t * 2.2 + s * 1.7))
        child(
          at(jaws, s),
          at(fores, s),
          0,
          -0.2,
          CB + 0.45,
          0.15 + 0.55 * c + 0.3 * snap * snap * (1 - c),
          0,
          0,
        )
      }
      poseLegs(ctx, B0, legs, LA, LB, 2.2 / 4, 0.4, at(out, 5), at(out, 6), ctx.death * 0.5)
    },
  }
}

// ===================================================================== lava

function vent(): BufferGeometry {
  const pts: Vector2[] = []
  for (let i = 0; i <= 10; i++) {
    const t = i / 10
    pts.push(new Vector2(0.42 - 0.2 * t + 0.05 * Math.sin(t * 9), t * 0.75))
  }
  pts.push(new Vector2(0.15, 0.7))
  pts.push(new Vector2(0.18, 0.2))
  return new LatheGeometry(pts, 12)
}

function colossus(models?: Models): Rig {
  const H = 2.05
  const LA = 1.3
  const LB = 1.4
  const legs: LegSpec[] = bothSides([
    { hip: [1.05, H - 0.25, 1.0], rest: [1.95, 1.4], offset: 0, pole: [0.3, 0.2, 1] },
    { hip: [1.05, H - 0.25, -0.95], rest: [1.95, -1.35], offset: 0.5, pole: [0.3, 0.2, -1] },
  ])
  const ventPos: [number, number, number][] = [
    [0, H + 1.0, 0.25],
    [0.78, H + 0.75, -0.55],
    [-0.78, H + 0.75, -0.55],
  ]

  const body = anatomy(models, 'lava0', () => {
    const body = new Kit()
    body.add(blob(1.35, 1.0, 1.75, 0.07, 2, 21), { crack: 1, at: [0, H, 0] })
    for (let i = 0; i < 5; i++) {
      const z = 1.05 - i * 0.52
      const y = H + 0.78 - Math.abs(i - 1.5) * 0.08
      body.add(plate(1.05 - Math.abs(i - 1.5) * 0.08, 0.32, 0.38, 0.45, i), {
        shell: 1,
        crack: 0.12,
        at: [0, y, z],
        rot: [-0.15, 0, 0],
      })
      body.add(plate(0.6, 0.28, 0.42, 0.4, i + 7), {
        shell: 1,
        crack: 0.12,
        at: [1.05, y - 0.5, z],
        rot: [0, 0, -0.75],
        mirror: true,
      })
      body.add(horn(0.5 + 0.1 * (i % 2), 0.13, -0.3, 0.5), {
        shell: 1,
        at: [0.42, y + 0.15, z],
        rot: [-0.5, 0, -0.5],
        mirror: true,
      })
    }
    // shoulders and head
    body.add(plate(0.75, 0.4, 0.7, 0.5, 31), {
      shell: 1,
      crack: 0.1,
      at: [1.1, H + 0.25, 1.0],
      rot: [0, 0, -0.5],
      mirror: true,
    })
    body.add(blob(0.72, 0.55, 0.72, 0.07, 3, 22), { shell: 1, crack: 0.25, at: [0, H - 0.25, 1.85] })
    body.add(plate(0.75, 0.25, 0.6, 0.6, 32), { shell: 1, at: [0, H + 0.12, 1.9], rot: [0.2, 0, 0] })
    for (let i = 0; i < 4; i++) {
      const x = 0.2 + i * 0.17
      body.add(horn(0.85 - i * 0.12, 0.14, -0.5, 0.8), {
        shell: 1,
        at: [x, H + 0.15, 1.95 - i * 0.12],
        rot: [-0.6, 0, -0.35 - i * 0.2],
        mirror: true,
      })
    }
    body.add(hornZ(0.9, 0.16, 0.5, 0.8), {
      shell: 1,
      at: [0.45, H - 0.35, 2.25],
      rot: [0.1, 0.3, 0],
      mirror: true,
    })
    body.add(blob(0.38, 0.12, 0.22, 0.05, 4, 23), { glow: 1, at: [0, H - 0.5, 2.38] })
    body.add(eyeGeo(), { glow: 1, at: [0.28, H - 0.05, 2.45], scale: [0.12, 0.05, 0.06], mirror: true })
    body.add(eyeGeo(), { glow: 1, at: [0.42, H - 0.12, 2.32], scale: [0.08, 0.035, 0.04], mirror: true })
    // dragging tail
    body.add(limb(2.0, 0.5, 0.12, { spurs: 4, spurLen: 0.45, seed: 24 }), {
      shell: 1,
      crack: 0.25,
      at: [0, H - 0.2, -1.5],
      rot: [-0.55, Math.PI, Math.PI],
    })
    return body
  })

  const v = new Kit()
  v.add(vent(), { shell: 1, crack: 0.5 })
  v.add(new CylinderGeometry(0.2, 0.25, 0.1, 12), { glow: 1, at: [0, 0.6, 0] })

  const parts = [
    { geometry: body.build(), count: 1 },
    { geometry: v.build(), count: 3 },
    {
      geometry: new Kit()
        .add(limb(LA, 0.4, 0.3, { spurs: 2, spurLen: 0.35, seed: 25 }), { shell: 1, crack: 0.2 })
        .build(),
      count: 4,
    },
    {
      geometry: new Kit()
        .add(limb(LB, 0.3, 0.42, { seed: 26 }), { shell: 1, crack: 0.2 })
        .add(blob(0.5, 0.18, 0.55, 0.1, 3, 27), { shell: 1, at: [0, -0.02, LB - 0.05] })
        .build(),
      count: 4,
    },
  ]
  const B0 = new Matrix4()
  return {
    nominalRadius: R,
    detail: 0.8,
    strideLen: 2.6,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const sway = Math.sin(ctx.gait * Math.PI * 2) * ctx.move
      bodyMatrix(
        B0,
        H,
        0,
        Math.abs(sway) * 0.1 + Math.sin(t * 0.9) * 0.05 - c * 0.35 + r * 0.25 - ctx.death * 1.2,
        r * 0.2,
        0.06 + c * 0.12 - r * 0.2,
        sway * 0.05,
        sway * 0.06 - ctx.turn * 0.05 + ctx.death * 0.3,
      )
      at(out, 0)[0]?.copy(B0)
      const vs = at(out, 1)
      for (let i = 0; i < 3; i++) {
        const p = at(ventPos, i)
        const throb = 1 + c * 0.25 + Math.sin(t * (3 + c * 12) + i * 2) * (0.04 + 0.06 * c) + r * 0.3
        child(at(vs, i), B0, p[0], p[1], p[2], -0.2, 0, -p[0] * 0.5, throb, throb * (1 + c * 0.2), throb)
      }
      poseLegs(ctx, B0, legs, LA, LB, 2.6 / 4, 0.45, at(out, 2), at(out, 3), ctx.death * 0.3 + c * 0.05)
    },
  }
}

// =================================================================== forest

function matriarch(models?: Models): Rig {
  const H = 1.55
  const LA = 2.05
  const LB = 2.6
  const legs: LegSpec[] = bothSides([
    { hip: [0.62, H, 0.75], rest: [2.9, 2.9], offset: 0, pole: [0.3, 1, 0.3] },
    { hip: [0.72, H, 0.35], rest: [3.6, 1.0], offset: 0.5, pole: [0.3, 1, 0.1] },
    { hip: [0.72, H, -0.05], rest: [3.6, -0.9], offset: 0, pole: [0.3, 1, -0.1] },
    { hip: [0.62, H, -0.4], rest: [2.9, -2.5], offset: 0.5, pole: [0.3, 1, -0.3] },
  ])

  const body = anatomy(models, 'forest0', () => {
    const body = new Kit()
    body.add(blob(0.82, 0.5, 0.95, 0.07, 2.5, 41), { at: [0, H, 0.2], crack: 0.4 })
    body.add(plate(0.88, 0.32, 0.9, 0.55, 41), { shell: 1, at: [0, H + 0.32, 0.2] })
    for (let i = 0; i < 5; i++)
      body.add(horn(0.42 - i * 0.04, 0.08, -0.4, 0.5), {
        shell: 1,
        at: [0.26, H + 0.55, 0.65 - i * 0.22],
        rot: [-0.7, 0, -0.35],
        mirror: true,
      })
    body.add(blob(0.55, 0.42, 0.55, 0.06, 3, 42), { shell: 1, at: [0, H - 0.1, 1.25] })
    body.add(plate(0.55, 0.2, 0.45, 0.6, 43), { shell: 1, at: [0, H + 0.2, 1.25], rot: [0.2, 0, 0] })
    // eight eyes
    const eyes: [number, number, number, number][] = [
      [0.17, H + 0.12, 1.72, 0.11],
      [0.38, H + 0.12, 1.55, 0.08],
      [0.11, H + 0.32, 1.6, 0.06],
      [0.3, H + 0.3, 1.45, 0.05],
    ]
    for (const e of eyes) body.add(eyeGeo(), { glow: 1, at: [e[0], e[1], e[2]], scale: e[3], mirror: true })
    body.add(horn(0.55, 0.08, -0.5, 0.6), {
      shell: 1,
      at: [0.28, H + 0.35, 1.3],
      rot: [-0.9, 0, -0.4],
      mirror: true,
    })
    // palps
    body.add(limb(0.55, 0.07, 0.03, { claw: 0.3, seed: 44 }), {
      shell: 1,
      at: [0.38, H - 0.3, 1.55],
      rot: [0.7, 0.3, 0],
      mirror: true,
    })
    // petiole
    body.add(blob(0.3, 0.25, 0.35, 0.05, 4, 45), { at: [0, H + 0.05, -0.75], crack: 0.6 })
    return body
  })

  const abd = anatomy(models, 'forest1', () => {
    const abd = new Kit()
    abd.add(blob(1.35, 1.1, 1.7, 0.06, 1.6, 46), { glow: 0.04, crack: 0.75, at: [0, 0.2, -1.55] })
    // overlapping tergites sheathing the top of the sac, leaving glowing flanks
    for (let i = 0; i < 7; i++) {
      const z = -0.3 - i * 0.4
      const u = (z + 1.55) / 1.7
      const top = 0.2 + 1.1 * Math.sqrt(Math.max(0, 1 - u * u))
      const w = 1.35 * Math.sqrt(Math.max(0.05, 1 - u * u)) * 0.92
      abd.add(plate(w, 0.1, 0.3, 0.9, 47 + i), {
        shell: 1,
        at: [0, top - 0.02, z],
        rot: [-0.3 * u - 0.12, 0, 0],
      })
      abd.add(horn(0.32, 0.06, -0.4, 0.6), {
        shell: 1,
        at: [w * 0.55, top - 0.02, z],
        rot: [-0.5, 0, -0.7],
        mirror: true,
      })
    }
    // brood: clusters of glowing eggs bulging from the flanks
    for (let i = 0; i < 7; i++) {
      const a = 0.6 + i * 0.32
      const z = -0.7 - i * 0.24
      abd.add(eyeGeo(), {
        glow: 1,
        at: [Math.sin(a) * 1.25, 0.15 + Math.cos(a * 2.1) * 0.35, z],
        scale: 0.14 + 0.04 * (i % 3),
        mirror: true,
      })
    }
    abd.add(blob(0.22, 0.2, 0.2, 0.05, 4, 51), { glow: 1, at: [0, 0.05, -3.2] })
    return abd
  })

  const mand = new Kit()
  mand.add(limb(0.95, 0.15, 0.05, { claw: 0.45, spurs: 2, spurLen: 0.12, seed: 52 }), {
    shell: 1,
    rot: [0, 0, -Math.PI / 2],
  })
  mand.add(eyeGeo(), { glow: 0.8, at: [0, -0.02, 0.85], scale: 0.05 })

  const parts = [
    { geometry: body.build(), count: 1 },
    { geometry: abd.build(), count: 1 },
    { geometry: mand.build(), count: 2 },
    {
      geometry: new Kit()
        .add(limb(LA, 0.14, 0.11, { spurs: 3, spurLen: 0.22, seed: 53 }), { shell: 1 })
        .build(),
      count: 8,
    },
    {
      geometry: new Kit()
        .add(limb(LB, 0.1, 0.02, { claw: 0.15, spurs: 4, spurLen: 0.16, seed: 54 }), { shell: 1 })
        .build(),
      count: 8,
    },
  ]
  const B0 = new Matrix4()
  return {
    nominalRadius: R,
    detail: 0.9,
    strideLen: 2.6,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const sway = Math.sin(ctx.gait * Math.PI * 2) * ctx.move
      bodyMatrix(
        B0,
        H,
        0,
        Math.abs(sway) * 0.06 + Math.sin(t * 1.3) * 0.04 + c * 0.25 - ctx.death * 0.9,
        r * 0.35,
        -c * 0.25 + r * 0.15,
        sway * 0.05,
        -ctx.turn * 0.06 + ctx.death * 0.25,
      )
      at(out, 0)[0]?.copy(B0)
      const pulse = 1 + Math.sin(t * (1.6 + c * 7)) * (0.035 + c * 0.05) + c * 0.08
      child(
        at(at(out, 1), 0),
        B0,
        0,
        H + 0.1,
        -0.75,
        0.15 - c * 0.45 + Math.sin(t * 0.8) * 0.04,
        sway * 0.12,
        0,
        pulse,
        pulse,
        pulse,
      )
      const open = 0.25 + c * 0.7 + Math.max(0, Math.sin(t * 3.3)) * 0.2 - r * 0.4
      const ms = at(out, 2)
      child(at(ms, 0), B0, 0.22, H - 0.35, 1.65, 0.35, open, 0)
      child(at(ms, 1), B0, -0.22, H - 0.35, 1.65, 0.35, -open, Math.PI)
      poseLegs(ctx, B0, legs, LA, LB, 2.6 / 4, 0.55, at(out, 3), at(out, 4), ctx.death * 0.5 + c * 0.08)
    },
  }
}

// ==================================================================== abyss

function sovereign(models?: Models): Rig {
  const HOVER = 2.5
  const T = 8
  const SEGS = 5
  const SL = 0.55

  const eye = anatomy(models, 'abyss0', () => {
    const eye = new Kit()
    eye.add(blob(0.95, 0.95, 0.95, 0.03, 2, 61, 28), { crack: 0.8 })
    eye.add(new SphereGeometry(1, 28, 20), { glow: 1, at: [0, 0, 0.78], scale: [0.6, 0.6, 0.24] })
    eye.add(blob(0.09, 0.42, 0.06, 0.02, 4, 62), { at: [0, 0, 0.99] })
    // lids
    eye.add(plate(1.05, 0.35, 1.0, 0.4, 63), { shell: 1, at: [0, 0.45, -0.05], rot: [0.35, 0, 0] })
    eye.add(plate(1.0, 0.3, 0.95, 0.4, 64), { shell: 1, at: [0, -0.5, -0.05], rot: [Math.PI - 0.35, 0, 0] })
    return eye
  })

  const mantle = anatomy(models, 'abyss1', () => {
    const mantle = new Kit()
    mantle.add(ring(1.25, 0.16, Math.PI * 2, 40), { shell: 1 })
    mantle.add(ring(1.05, 0.06, Math.PI * 2, 40), { glow: 1, at: [0, -0.1, 0] })
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      mantle.add(hornZ(0.55 + 0.2 * (i % 2), 0.1, -0.3, 0.6), {
        shell: 1,
        at: [Math.sin(a) * 1.3, 0, Math.cos(a) * 1.3],
        rot: [0, a, 0],
      })
    }
    mantle.add(blob(0.75, 0.4, 0.75, 0.06, 2, 65), { crack: 1, at: [0, -0.55, 0] })
    return mantle
  })

  const bladeG = horn(2.1, 0.32, 0, 1, 10)
  warp(bladeG, (p) => {
    const t = Math.max(0, p.y / 2.1)
    p.z = p.z * 0.22 - 0.55 * t * t
    p.x *= 1 + 0.4 * Math.sin(t * Math.PI)
  })
  const blade = new Kit()
  blade.add(bladeG, { shell: 1 })
  blade.add(blob(0.05, 0.6, 0.03, 0.02, 4, 66), { glow: 1, at: [0, 0.7, 0.06] })
  blade.add(horn(0.3, 0.06, -0.4, 0.6), { shell: 1, at: [0.2, 0.5, 0.02], rot: [0, 0, -0.9], mirror: true })

  const seg = new Kit()
    .add(limb(SL, 0.16, 0.12, { spurs: 1, spurLen: 0.12, seed: 67 }), { crack: 0.8, shell: 0.3 })
    .build()
  const tip = new Kit()
    .add(limb(SL * 1.3, 0.12, 0.01, { claw: 0.3, spurs: 2, spurLen: 0.1, seed: 68 }), { crack: 1, glow: 0.2 })
    .add(eyeGeo(), { glow: 1, at: [0, 0, SL * 0.8], scale: 0.07 })
    .build()

  const parts = [
    { geometry: eye.build(), count: 1 },
    { geometry: mantle.build(), count: 1 },
    { geometry: blade.build(), count: 6 },
    { geometry: seg, count: T * (SEGS - 1) },
    { geometry: tip, count: T },
  ]
  const C = new Matrix4()
  const M = new Matrix4()
  return {
    nominalRadius: R,
    detail: 0.9,
    strideLen: 3,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const lean = 0.18 * ctx.move
      const y = HOVER + Math.sin(t * 0.9) * 0.18 - ctx.death * 1.6 + c * 0.3 - r * 0.3
      trs(C, 0, y, 0, ctx.dirZ * lean, 0, -ctx.dirX * lean)
      // the eye stares up at the camera, darting while idle
      const dart = Math.sin(t * 0.7) * 0.25 + (Math.sin(t * 2.9) > 0.92 ? 0.3 : 0)
      child(at(at(out, 0), 0), C, 0, 0, 0.1, -0.85 + Math.sin(t * 0.5) * 0.1 + r * 0.3, dart * (1 - c), 0)
      const spin = t * (0.25 + c * 1.5)
      child(at(at(out, 1), 0), C, 0, -0.1, 0, 0, spin, 0, 1 + c * 0.08)
      const bs = at(out, 2)
      const bloom = 0.55 + c * 0.85 + r * 0.4
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - spin * 0.6
        child(at(bs, i), C, 0, 0, 0, 0, a, 0)
        at(bs, i).multiply(
          trs(
            M,
            0,
            -0.1,
            1.0,
            bloom + Math.sin(t * 1.7 + i) * 0.06 + (c > 0.5 ? Math.sin(t * 40 + i) * 0.04 * c : 0),
          ),
        )
      }
      const segs = at(out, 3)
      const tips = at(out, 4)
      for (let i = 0; i < T; i++) {
        const a = (i / T) * Math.PI * 2 + 0.2
        let prev = C
        for (let j = 0; j < SEGS; j++) {
          const m = j < SEGS - 1 ? at(segs, i * (SEGS - 1) + j) : at(tips, i)
          const wave = Math.sin(t * 1.8 - j * 0.8 + i * 1.3)
          if (j === 0) child(m, prev, Math.sin(a) * 0.55, -0.7, Math.cos(a) * 0.55, 0.4 - c * 0.3, a, 0)
          else child(m, prev, 0, 0, SL * 0.95, 0.1 + wave * 0.22 - c * 0.12, wave * 0.25, 0, 0.96)
          prev = m
        }
      }
    },
  }
}

export function bossRig(map: MapId, models?: Models): Rig {
  switch (map) {
    case 'rain':
      return tidecaller(models)
    case 'lava':
      return colossus(models)
    case 'forest':
      return matriarch(models)
    case 'abyss':
      return sovereign(models)
  }
}

/** For callers that want every boss (e.g. previews). */
export const BOSS_MAPS: readonly MapId[] = ['rain', 'lava', 'forest', 'abyss']
