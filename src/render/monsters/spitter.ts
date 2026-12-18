import type { Models } from '../baku.ts'
// Spitter: artillery organism. A swollen, rib-caged acid sac on four
// digitigrade legs, a segmented neck carrying a lamprey skull whose four
// lip-petals peel open as the shot builds. Rears back on charge and snaps
// forward on release.

import { Matrix4, SphereGeometry, TorusGeometry } from 'three'
import { anatomy, Kit, blob, horn, limb, plate, ring } from './geometry.ts'
import { at, bodyMatrix, bothSides, child, poseLegs, type LegSpec, type PoseCtx, type Rig } from './rig.ts'

const H = 0.56
const A = 0.5
const B = 0.62
const NECK = 3
const NECK_LEN = 0.2

const LEGS: LegSpec[] = bothSides([
  { hip: [0.24, H - 0.04, 0.22], rest: [0.72, 0.52], offset: 0, pole: [0.2, 1, -0.6] },
  { hip: [0.26, H - 0.04, -0.22], rest: [0.74, -0.5], offset: 0.5, pole: [0.2, 1, -0.6] },
])

function thorax(): Kit {
  const k = new Kit()
  k.add(blob(0.27, 0.2, 0.32, 0.07, 3, 11), { at: [0, H, 0.08] })
  k.add(plate(0.3, 0.1, 0.26, 0.8, 2), { shell: 1, at: [0, H + 0.14, 0.1], rot: [-0.08, 0, 0] })
  for (let i = 0; i < 3; i++)
    k.add(horn(0.16 - i * 0.03, 0.035, -0.3, 0.6), {
      shell: 1,
      at: [0, H + 0.22, 0.2 - i * 0.11],
      rot: [-0.6, 0, 0],
    })
  k.add(horn(0.18, 0.04, 0.35, 0.7), {
    shell: 1,
    at: [0.24, H + 0.06, 0.14],
    rot: [-0.2, 0, -1.1],
    mirror: true,
  })
  // hip armour
  k.add(plate(0.14, 0.06, 0.14, 0.5, 6), {
    shell: 1,
    at: [0.24, H + 0.02, 0.22],
    rot: [0, 0, -0.5],
    mirror: true,
  })
  k.add(plate(0.14, 0.06, 0.14, 0.5, 7), {
    shell: 1,
    at: [0.25, H + 0.02, -0.22],
    rot: [0, 0, -0.5],
    mirror: true,
  })
  return k
}

/** Acid sac with a cage of chitin ribs; its origin is the attachment point. */
function sac(): Kit {
  const k = new Kit()
  k.add(blob(0.4, 0.34, 0.46, 0.06, 2.5, 21), { glow: 0.25, crack: 1, at: [0, 0.05, -0.38] })
  for (let i = 0; i < 4; i++) {
    const z = -0.12 - i * 0.18
    const r = 0.36 * Math.sin(Math.PI * (0.25 + i * 0.17)) + 0.07
    const rib = new TorusGeometry(r, 0.03, 6, 20, Math.PI * 1.15)
    rib.rotateZ(-Math.PI * 0.075)
    k.add(rib, { shell: 1, at: [0, 0.05, z] })
  }
  k.add(plate(0.22, 0.07, 0.38, 0.6, 12), { shell: 1, at: [0, 0.38, -0.38] })
  k.add(blob(0.09, 0.08, 0.1, 0.03, 4, 3), { glow: 1, at: [0, -0.02, -0.82] })
  return k
}

function head(): Kit {
  const k = new Kit()
  k.add(blob(0.15, 0.13, 0.26, 0.05, 4, 31), { shell: 1, at: [0, 0, 0.14] })
  k.add(plate(0.17, 0.06, 0.2, 0.7, 8), { shell: 1, at: [0, 0.09, 0.1], rot: [0.1, 0, 0] })
  k.add(horn(0.2, 0.035, -0.5, 0.7), { shell: 1, at: [0.08, 0.1, 0.02], rot: [-1.1, 0, -0.35], mirror: true })
  // gullet glow inside the mouth ring
  k.add(new SphereGeometry(1, 10, 8), { glow: 1, at: [0, 0, 0.38], scale: [0.09, 0.09, 0.06] })
  k.add(ring(0.1, 0.025, Math.PI * 2, 14), { shell: 1, at: [0, 0, 0.39], rot: [Math.PI / 2, 0, 0] })
  const eye = new SphereGeometry(1, 8, 6)
  k.add(eye.clone(), { glow: 1, at: [0.11, 0.05, 0.26], scale: 0.025, mirror: true })
  k.add(eye, { glow: 1, at: [0.13, 0.02, 0.18], scale: 0.02, mirror: true })
  return k
}

export function spitterRig(models?: Models): Rig {
  const neck = new Kit()
    .add(limb(NECK_LEN, 0.1, 0.085, { spurs: 1, spurLen: 0.1, seed: 4 }), { shell: 0.6 })
    .build()
  // lip petal: hooked blade pointing forward, hooking inward (toward -Y)
  const petal = new Kit().add(limb(0.2, 0.05, 0.015, { claw: 0.5, seed: 6 }), { shell: 1 }).build()
  const parts = [
    { geometry: anatomy(models, 'spitter', thorax).build(), count: 1 },
    { geometry: sac().build(), count: 1 },
    { geometry: neck, count: NECK },
    { geometry: head().build(), count: 1 },
    { geometry: petal, count: 4 },
    {
      geometry: new Kit()
        .add(limb(A, 0.07, 0.05, { spurs: 1, spurLen: 0.12, seed: 8 }), { shell: 1 })
        .build(),
      count: 4,
    },
    {
      geometry: new Kit()
        .add(limb(B, 0.05, 0.018, { claw: 0.18, spurs: 2, spurLen: 0.07, seed: 9 }), { shell: 1 })
        .build(),
      count: 4,
    },
  ]
  const B0 = new Matrix4()
  const N = new Matrix4()
  const HEAD = new Matrix4()
  return {
    nominalRadius: 0.85,
    detail: 2,
    strideLen: 0.8,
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
        Math.abs(sway) * 0.03 + Math.sin(t * 1.7 + ctx.seed * 4) * 0.012 - ctx.death * 0.3,
        -c * 0.08 + r * 0.06,
        c * 0.1 - r * 0.08,
        sway * 0.06,
        -ctx.turn * 0.07 + ctx.death * 0.5,
      )
      at(out, 0)[0]?.copy(B0)
      const swell = 1 + c * 0.22 + Math.sin(t * (2 + c * 10) + ctx.seed * 6) * (0.03 + c * 0.04) - r * 0.12
      child(
        at(at(out, 1), 0),
        B0,
        0,
        H + 0.04,
        -0.12,
        -0.12 + c * 0.1,
        sway * 0.08,
        0,
        swell,
        swell * 0.96,
        swell,
      )
      // neck: starts rising, curls forward; rears back while charging
      N.copy(B0)
      const necks = at(out, 2)
      const rear = c * 0.55 - r * 0.7
      for (let i = 0; i < NECK; i++) {
        const pitch =
          i === 0 ? -0.9 - rear * 0.6 : 0.35 + rear * -0.15 + Math.sin(t * 2 + i + ctx.seed * 3) * 0.06
        const yaw = Math.sin(t * 1.3 + i * 0.7 + ctx.seed * 11) * 0.12 * (1 - c)
        const m = at(necks, i)
        if (i === 0) child(m, N, 0, H + 0.14, 0.32, pitch, yaw, 0)
        else child(m, N, 0, 0, NECK_LEN * 0.92, pitch, yaw, 0)
        N.copy(m)
      }
      child(HEAD, N, 0, 0, NECK_LEN * 0.9, 0.55 - rear * 0.25, 0, 0)
      at(out, 3)[0]?.copy(HEAD)
      const open = 0.15 + c * 0.85 + r * 0.4 + Math.sin(t * 9 + ctx.seed) * 0.05
      const petals = at(out, 4)
      for (let i = 0; i < 4; i++) {
        const roll = (i / 4) * Math.PI * 2 + Math.PI / 4
        // petal hooks toward its local -Y; rolling it around Z distributes the
        // four lips, and pitching about the rolled X opens them outward.
        child(
          at(petals, i),
          HEAD,
          Math.cos(roll + Math.PI / 2) * 0.08,
          Math.sin(roll + Math.PI / 2) * 0.08,
          0.33,
          0,
          0,
          roll,
        )
        at(petals, i).multiply(N.makeRotationX(-open * 0.9))
      }
      poseLegs(ctx, B0, LEGS, A, B, 0.8 / 4, 0.16, at(out, 5), at(out, 6), ctx.death)
    },
  }
}
