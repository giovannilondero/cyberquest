import type { Models } from '../baku.ts'
// Reaper: gaunt scythe assassin. A hunched, hooded thorax on two backward-
// jointed raptor legs, a pale eye-slit under a horned cowl, tattered membrane
// mantle that streams behind it, and two mantis forelimbs ending in long
// glowing scythe blades. Stalks with blades folded, sweeps them back into a
// knife-low sprint while dashing, hoists them overhead on charge and cuts
// down through the target on release.

import { Matrix4, SphereGeometry, TorusGeometry } from 'three'
import { anatomy, Kit, blob, horn, limb, plate, warp } from './geometry.ts'
import {
  at,
  bodyMatrix,
  bothSides,
  child,
  clamp01,
  poseLegs,
  type LegSpec,
  type PoseCtx,
  type Rig,
} from './rig.ts'

const H = 0.92
const A = 0.56
const B = 0.62
const ARM = 0.42
const STRIDE = 1.2

const LEGS: LegSpec[] = bothSides([
  { hip: [0.15, H - 0.04, -0.06], rest: [0.3, 0.02], offset: 0, pole: [0.15, 0.25, -1] },
])

function torso(): Kit {
  const k = new Kit()
  // pelvis and wasp waist
  k.add(blob(0.17, 0.13, 0.15, 0.06, 4, 41), { shell: 0.6, at: [0, H, -0.04] })
  k.add(limb(0.32, 0.07, 0.09, { seed: 42, seg: 8 }), { at: [0, H + 0.04, -0.02], rot: [-1.15, 0, 0] })
  // ribbed thorax leaning forward
  k.add(blob(0.22, 0.2, 0.24, 0.05, 3, 43), { at: [0, H + 0.42, 0.14], rot: [0.35, 0, 0] })
  for (let i = 0; i < 4; i++) {
    const rib = new TorusGeometry(0.2 - i * 0.012, 0.022, 5, 18, Math.PI * 1.25)
    rib.rotateZ(-Math.PI * 0.125)
    rib.rotateX(Math.PI / 2 + 0.35)
    k.add(rib, { shell: 1, at: [0, H + 0.34 + i * 0.06, 0.06 + i * 0.05], rot: [0, 0, Math.PI] })
  }
  // glowing heart seen through the ribs
  k.add(blob(0.08, 0.09, 0.08, 0.05, 5, 44), { glow: 0.7, crack: 1, at: [0, H + 0.4, 0.16] })
  // shoulder pauldrons
  k.add(plate(0.15, 0.07, 0.16, 0.6, 45), {
    shell: 1,
    at: [0.21, H + 0.58, 0.18],
    rot: [0.2, 0, -0.55],
    mirror: true,
  })
  k.add(horn(0.24, 0.035, -0.5, 0.6), {
    shell: 1,
    at: [0.24, H + 0.62, 0.12],
    rot: [-0.9, 0, -0.5],
    mirror: true,
  })
  // dorsal spines down the hunched back
  for (let i = 0; i < 5; i++)
    k.add(horn(0.2 - i * 0.025, 0.03, -0.45, 0.5), {
      shell: 1,
      at: [0, H + 0.6 - i * 0.12, 0.05 - i * 0.08],
      rot: [-1.0 - i * 0.12, 0, 0],
    })
  // cowled skull
  const cowl = blob(0.16, 0.13, 0.21, 0.04, 4, 46)
  warp(cowl, (p) => {
    // pinch to a beak-like brow
    if (p.z > 0) p.y -= p.z * 0.35 * Math.max(0, -p.y + 0.05)
  })
  k.add(cowl, { shell: 1, at: [0, H + 0.68, 0.36], rot: [0.3, 0, 0] })
  k.add(blob(0.1, 0.08, 0.12, 0.05, 5, 47), { at: [0, H + 0.6, 0.42] })
  k.add(horn(0.42, 0.045, -0.55, 0.7), {
    shell: 1,
    at: [0.09, H + 0.76, 0.32],
    rot: [-1.45, 0, -0.28],
    mirror: true,
  })
  k.add(horn(0.2, 0.03, -0.3, 0.7), {
    shell: 1,
    at: [0.12, H + 0.66, 0.4],
    rot: [-1.7, 0, -0.9],
    mirror: true,
  })
  // eye slit and twin pupils
  k.add(new SphereGeometry(1, 12, 6), {
    glow: 1,
    at: [0, H + 0.66, 0.53],
    scale: [0.11, 0.016, 0.03],
    rot: [0.3, 0, 0],
  })
  const eye = new SphereGeometry(1, 8, 6)
  k.add(eye, { glow: 1, at: [0.045, H + 0.66, 0.545], scale: 0.022, mirror: true })
  // fang curtain
  for (let i = 0; i < 3; i++)
    k.add(horn(0.1 - i * 0.02, 0.012, 0.3, 1, 5), {
      shell: 1,
      at: [0.025 + i * 0.025, H + 0.56, 0.5 - i * 0.02],
      rot: [Math.PI, 0, 0],
      mirror: true,
    })
  return k
}

/** Tattered membrane hanging from the shoulder along -Y. */
function mantle(): Kit {
  const g = new SphereGeometry(1, 12, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)
  g.translate(0, -1, 0)
  warp(g, (p) => {
    const d = Math.max(0, -p.y)
    // ragged hem: deep notches at the bottom
    const notch = Math.max(0, Math.sin(p.x * 9 + 1.3) * Math.sin(p.z * 7)) * 0.25 * d
    p.y += notch
    p.z = p.z * 0.16 - d * d * 0.08
  })
  g.scale(0.2, 0.56, 1)
  const k = new Kit()
  k.add(g, { shell: 0.25, crack: 0.12 })
  // finger-bones stiffening the membrane
  for (let i = -1; i <= 1; i++)
    k.add(horn(0.55, 0.016, 0.1, 1, 4), { shell: 1, at: [i * 0.1, 0, -0.02], rot: [Math.PI, 0, i * 0.18] })
  return k
}

/** Forearm from the elbow along +Z with a scythe hanging from its tip. */
function scythe(): Kit {
  const k = new Kit()
  k.add(limb(0.44, 0.055, 0.04, { spurs: 3, spurLen: 0.08, seed: 48 }), { shell: 1 })
  const blade = horn(0.95, 0.12, 0.55, 0.16, 10)
  warp(blade, (p) => {
    // hollow-grind: thin the cutting edge (toward +Z after the curve)
    p.x *= 0.6 + 0.4 * Math.max(0, 1 - Math.abs(p.z) * 4)
  })
  k.add(blade, { shell: 1, at: [0, 0.02, 0.42], rot: [Math.PI - 0.35, 0, 0] })
  k.add(horn(0.88, 0.035, 0.58, 0.35, 6), { glow: 1, at: [0, 0.0, 0.405], rot: [Math.PI - 0.35, 0, 0] })
  k.add(blob(0.07, 0.07, 0.08, 0.05, 6, 49), { shell: 1, at: [0, 0.02, 0.43] })
  return k
}

export function reaperRig(models?: Models): Rig {
  const parts = [
    { geometry: anatomy(models, 'reaper', torso).build(), count: 1 },
    { geometry: mantle().build(), count: 2 },
    {
      geometry: new Kit()
        .add(limb(ARM, 0.07, 0.05, { spurs: 1, spurLen: 0.12, seed: 50 }), { shell: 0.8 })
        .build(),
      count: 2,
    },
    { geometry: scythe().build(), count: 2 },
    {
      geometry: new Kit()
        .add(limb(A, 0.075, 0.05, { spurs: 1, spurLen: 0.1, seed: 51 }), { shell: 0.7 })
        .build(),
      count: 2,
    },
    {
      geometry: new Kit()
        .add(limb(B, 0.05, 0.016, { claw: 0.22, spurs: 1, spurLen: 0.07, seed: 52 }), { shell: 1 })
        .build(),
      count: 2,
    },
  ]
  const B0 = new Matrix4()
  const S = new Matrix4()
  return {
    nominalRadius: 0.95,
    detail: 2.2,
    strideLen: STRIDE,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const s = ctx.seed * 13
      // dashes run several times faster than the stalk
      const dash = clamp01((ctx.speed - 3.2) / 3.5)
      const cyc = Math.sin(ctx.gait * Math.PI * 2)
      const bob = Math.abs(cyc) * (0.04 + dash * 0.05) * ctx.move
      bodyMatrix(
        B0,
        H,
        Math.sin(t * 0.9 + s) * 0.015,
        bob - dash * 0.16 + c * 0.04 - r * 0.12 - ctx.death * 0.4 + Math.sin(t * 1.6 + s) * 0.012,
        -c * 0.08 + r * 0.18,
        0.08 + ctx.move * 0.1 + dash * 0.55 - c * 0.22 + r * 0.5,
        cyc * 0.07 * ctx.move,
        -ctx.turn * 0.1 * (1 + dash) + ctx.death * 0.6,
      )
      at(out, 0)[0]?.copy(B0)

      // mantle streams back with speed and flutters
      const mantles = at(out, 1)
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 1 : -1
        const flutter = Math.sin(t * (5 + dash * 9) + i * 1.9 + s) * (0.08 + dash * 0.12)
        child(
          at(mantles, i),
          B0,
          0.17 * side,
          H + 0.6,
          0.02,
          0.2 + ctx.move * 0.25 + dash * 0.4 + flutter + c * 0.12,
          side * (0.15 + dash * 0.1),
          side * (0.12 + Math.sin(t * 2.3 + i + s) * 0.05),
        )
      }

      // arms: stalk (folded guard), dash (swept back), charge (raised), recoil (cut)
      const uppers = at(out, 2)
      const blades = at(out, 3)
      const raise = c * (1 - r)
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 1 : -1
        const sway = Math.sin(t * 1.4 + i * 2.1 + s) * 0.05 + cyc * side * 0.12 * ctx.move
        // guard: upper arm low and forward, forearm (the scythe's haft)
        // folded up so the blade hangs forward from its top like a mantis
        let pitch = 0.4 + sway
        let fold = -1.3
        let yaw = side * 0.25
        // dash: arms swept back, blades trailing like fins
        pitch += (2.35 - pitch) * dash
        fold += (-0.5 - fold) * dash
        yaw += (side * 0.55 - yaw) * dash
        // charge: upper arm up and back, blade cocked overhead
        pitch += (-1.75 + Math.sin(t * 24 + i) * 0.03 - pitch) * raise
        fold += (0.55 - fold) * raise
        yaw += (side * 0.35 - yaw) * raise
        // release: drive through, blade extended forward-down
        pitch += (0.8 - pitch) * r
        fold += (-0.4 - fold) * r
        yaw += (side * 0.12 - yaw) * r
        const up = at(uppers, i)
        child(up, B0, 0.24 * side, H + 0.56, 0.2, pitch, yaw, side * -0.15)
        child(at(blades, i), up, 0, 0, ARM * 0.96, fold, 0, 0)
        // a slight outward twist keeps the blades readable from above
        at(blades, i).multiply(S.makeRotationZ(side * -0.25))
      }

      poseLegs(
        ctx,
        B0,
        LEGS,
        A,
        B,
        (STRIDE / 4) * (1 + dash * 0.4),
        0.18 + dash * 0.1,
        at(out, 4),
        at(out, 5),
        Math.max(ctx.death, dash * 0.25),
      )
    },
  }
}
