import type { Models } from '../baku.ts'
// Crawler: low, fast six-legged hunter. Overlapping dorsal plates with a
// spined keel, glowing spiracle weak spots along the flanks, snapping
// mandibles and a raised stinger tail. Rears and flares when charging.

import { Matrix4, SphereGeometry } from 'three'
import { anatomy, Kit, blob, horn, limb, plate } from './geometry.ts'
import { at, bodyMatrix, bothSides, child, poseLegs, type LegSpec, type PoseCtx, type Rig } from './rig.ts'

const H = 0.34
const A = 0.42
const B = 0.52

const LEGS: LegSpec[] = bothSides([
  { hip: [0.19, H, 0.2], rest: [0.6, 0.5], offset: 0, pole: [0.3, 1, 0.2] },
  { hip: [0.21, H, 0.02], rest: [0.68, 0.04], offset: 0.5, pole: [0.3, 1, 0] },
  { hip: [0.19, H, -0.17], rest: [0.6, -0.44], offset: 0, pole: [0.3, 1, -0.2] },
])

function body(): Kit {
  const k = new Kit()
  k.add(blob(0.24, 0.16, 0.3, 0.07, 3, 1), { at: [0, H, 0.06] })
  k.add(blob(0.27, 0.2, 0.38, 0.08, 3, 2), { at: [0, H + 0.03, -0.38], crack: 0.55 })
  const plates = 5
  for (let i = 0; i < plates; i++) {
    const z = 0.27 - i * 0.22
    const w = 0.3 + 0.05 * Math.sin(i * 1.1) - (i > 3 ? 0.05 : 0)
    const y = 0.47 + (i >= 2 ? 0.04 : 0) - i * 0.008
    k.add(plate(w, 0.085, 0.16, 0.7, i), { shell: 1, at: [0, y, z], rot: [-0.1, 0, 0] })
    k.add(horn(0.13 + 0.03 * (i % 2), 0.035, -0.35, 0.6), {
      shell: 1,
      at: [0, y + 0.07, z - 0.02],
      rot: [-0.75, 0, 0],
    })
    k.add(horn(0.11, 0.03, 0.25, 0.7), {
      shell: 1,
      at: [w * 0.92, y - 0.04, z],
      rot: [-0.3, 0, -1.25],
      mirror: true,
    })
    if (i > 0 && i < plates - 1)
      k.add(new SphereGeometry(1, 8, 6), {
        glow: 1,
        at: [w * 0.85, y - 0.08, z + 0.11],
        scale: [0.04, 0.03, 0.06],
        mirror: true,
      })
  }
  // head
  k.add(blob(0.17, 0.12, 0.2, 0.05, 4, 3), { shell: 1, at: [0, H - 0.02, 0.43] })
  k.add(plate(0.2, 0.06, 0.14, 0.6, 7), { shell: 1, at: [0, H + 0.07, 0.47], rot: [0.22, 0, 0] })
  k.add(horn(0.17, 0.032, 0.55, 0.8), {
    shell: 1,
    at: [0.08, H + 0.1, 0.5],
    rot: [1.05, 0, -0.35],
    mirror: true,
  })
  const eye = new SphereGeometry(1, 8, 6)
  k.add(eye.clone(), { glow: 1, at: [0.07, H + 0.04, 0.58], scale: 0.03, mirror: true })
  k.add(eye.clone(), { glow: 1, at: [0.12, H + 0.02, 0.52], scale: 0.024, mirror: true })
  k.add(eye, { glow: 1, at: [0.045, H, 0.62], scale: 0.02, mirror: true })
  // throat sac glimpsed under the head
  k.add(blob(0.1, 0.06, 0.1, 0.05, 4, 4), { glow: 0.35, crack: 0.8, at: [0, H - 0.1, 0.36] })
  return k
}

function tail(): Kit {
  const k = new Kit()
  k.add(limb(0.46, 0.1, 0.035, { claw: 0.35, spurs: 2, spurLen: 0.08, seed: 5 }), {
    shell: 1,
    rot: [0, Math.PI, Math.PI],
  })
  k.add(blob(0.055, 0.05, 0.08, 0.04, 6, 9), { glow: 1, at: [0, 0.03, -0.34] })
  return k
}

export function crawlerRig(models?: Models): Rig {
  const mandible = new Kit()
    .add(limb(0.24, 0.045, 0.018, { claw: 0.55, seed: 3 }), { shell: 1, rot: [0, 0, -Math.PI / 2] })
    .build()
  const parts = [
    { geometry: anatomy(models, 'crawler', body).build(), count: 1 },
    { geometry: tail().build(), count: 1 },
    { geometry: mandible, count: 2 },
    {
      geometry: new Kit()
        .add(limb(A, 0.055, 0.035, { spurs: 1, spurLen: 0.09, seed: 1 }), { shell: 1 })
        .build(),
      count: 6,
    },
    {
      geometry: new Kit()
        .add(limb(B, 0.038, 0.012, { claw: 0.2, spurs: 2, spurLen: 0.06, seed: 2 }), { shell: 1 })
        .build(),
      count: 6,
    },
  ]
  const B0 = new Matrix4()
  return {
    nominalRadius: 0.65,
    detail: 2.4,
    strideLen: 0.62,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const breathe = Math.sin(t * 2.3 + ctx.seed * 9) * 0.01
      const bob = Math.abs(Math.sin(ctx.gait * Math.PI * 2)) * 0.03 * ctx.move + breathe - ctx.death * 0.18
      const jitter = c > 0.6 ? Math.sin(t * 61) * 0.015 * c : 0
      bodyMatrix(
        B0,
        H,
        jitter,
        bob + c * 0.05,
        ctx.recoil * 0.16 - c * 0.04,
        -0.26 * c + ctx.recoil * 0.12 + ctx.move * 0.05,
        Math.sin(ctx.gait * Math.PI * 2) * 0.05 * ctx.move,
        -ctx.turn * 0.06 + ctx.death * 0.4,
      )
      at(out, 0)[0]?.copy(B0)
      const tailM = at(at(out, 1), 0)
      child(
        tailM,
        B0,
        0,
        H + 0.06,
        -0.72,
        0.55 + 0.75 * c + Math.sin(t * 3.1 + ctx.seed * 5) * 0.08,
        Math.sin(t * 2.2 + ctx.seed * 7) * 0.3,
        0,
      )
      const open =
        0.25 + 0.75 * c + ctx.recoil * -0.5 + Math.max(0, Math.sin(t * (6 + 20 * c) + ctx.seed * 3)) * 0.18
      const mands = at(out, 2)
      child(at(mands, 0), B0, 0.06, H - 0.05, 0.6, 0.1, open, 0)
      child(at(mands, 1), B0, -0.06, H - 0.05, 0.6, 0.1, -open, Math.PI)
      poseLegs(ctx, B0, LEGS, A, B, 0.62 / 4, 0.13, at(out, 3), at(out, 4), Math.max(ctx.death, c * 0.15))
    },
  }
}
