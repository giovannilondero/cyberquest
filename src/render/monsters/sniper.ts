import type { Models } from '../baku.ts'
// Sniper: stilt-legged marksman. A compact armoured sensor body on four long
// spindly legs carries a turreted head fused to a segmented bone spike — a
// living rifle with a glowing bore channel. While idle the head sweeps and
// the sensor vanes twitch; on charge the body squats and braces, the vanes
// fan open, the spike telescopes and steadies, and a thin targeting ray
// grows out of the muzzle. On release the spike kicks back and the ray
// flares, then collapses.

import { CylinderGeometry, LatheGeometry, Matrix4, SphereGeometry, Vector2 } from 'three'
import { anatomy, Kit, blob, horn, limb, plate, ring, roughen } from './geometry.ts'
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

const H = 0.78
const A = 0.58
const B = 0.82
const SPIKE = 1.25
const RAY = 7

const LEGS: LegSpec[] = bothSides([
  { hip: [0.18, H - 0.04, 0.14], rest: [0.62, 0.62], offset: 0, pole: [0.5, 1, 0.3] },
  { hip: [0.18, H - 0.04, -0.14], rest: [0.62, -0.58], offset: 0.5, pole: [0.5, 1, -0.3] },
])

function body(): Kit {
  const k = new Kit()
  k.add(blob(0.24, 0.15, 0.3, 0.06, 3, 61), { at: [0, H, -0.02] })
  k.add(plate(0.27, 0.08, 0.3, 0.55, 62), { shell: 1, at: [0, H + 0.1, -0.02] })
  k.add(plate(0.2, 0.06, 0.2, 0.4, 63), { shell: 1, at: [0, H + 0.08, -0.3], rot: [-0.25, 0, 0] })
  // ventral ammo gland: the shot is grown here
  k.add(blob(0.13, 0.1, 0.16, 0.05, 5, 64), { glow: 0.45, crack: 1, at: [0, H - 0.12, -0.08] })
  // hip armour collars
  for (const z of [0.14, -0.14])
    k.add(ring(0.07, 0.025, Math.PI * 2, 12), {
      shell: 1,
      at: [0.19, H - 0.04, z],
      rot: [0, 0, Math.PI / 2],
      mirror: true,
    })
  // tail spine counterweight
  k.add(horn(0.36, 0.05, -0.25, 0.7), { shell: 1, at: [0, H + 0.02, -0.34], rot: [-1.85, 0, 0] })
  return k
}

/** Turret head and spike, origin at the neck pivot, firing along +Z. */
function head(): Kit {
  const k = new Kit()
  k.add(blob(0.13, 0.1, 0.17, 0.04, 5, 65), { shell: 1, at: [0, 0.05, 0.05] })
  // eye cluster: one big lens, three pairs of side ocelli
  k.add(new SphereGeometry(1, 14, 10), { glow: 1, at: [0, 0.03, 0.2], scale: [0.055, 0.045, 0.03] })
  k.add(ring(0.06, 0.012, Math.PI * 2, 16), { shell: 1, at: [0, 0.03, 0.2], rot: [Math.PI / 2, 0, 0] })
  const eye = new SphereGeometry(1, 8, 6)
  for (let i = 0; i < 3; i++)
    k.add(eye.clone(), {
      glow: 1,
      at: [0.08 + i * 0.015, 0.06 - i * 0.03, 0.15 - i * 0.04],
      scale: 0.016,
      mirror: true,
    })
  eye.dispose()
  // spike: tapering lathe barrel with knuckled segments
  const pts: Vector2[] = [new Vector2(0.001, 0)]
  const steps = 18
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const knuckle = Math.max(0, Math.sin(t * Math.PI * 6)) ** 6 * 0.018
    pts.push(new Vector2(0.06 - 0.04 * t + knuckle, t * SPIKE))
  }
  pts.push(new Vector2(0.028, SPIKE + 0.02))
  pts.push(new Vector2(0.012, SPIKE + 0.04))
  const spike = new LatheGeometry(pts, 10)
  spike.rotateX(Math.PI / 2)
  roughen(spike, 0.004, 9, 66)
  k.add(spike, { shell: 1, at: [0, 0.1, 0.06] })
  // bore channel glowing along the spine of the spike
  const ch = new CylinderGeometry(0.012, 0.02, SPIKE * 0.92, 5, 1)
  ch.rotateX(Math.PI / 2)
  k.add(ch, { glow: 1, at: [0, 0.145, 0.06 + SPIKE * 0.47] })
  k.add(new SphereGeometry(1, 8, 6), { glow: 1, at: [0, 0.1, 0.06 + SPIKE + 0.04], scale: 0.026 })
  // muzzle brake flanges
  for (let i = 0; i < 3; i++)
    k.add(horn(0.09, 0.018, 0.4, 0.35, 5), {
      shell: 1,
      at: [0, 0.1, 0.06 + SPIKE - 0.04 - i * 0.06],
      rot: [-0.4, 0, (i / 3) * Math.PI * 2],
    })
  return k
}

/** Sensor vane: thin blade along +Y with glowing edge. */
function vane(): Kit {
  const k = new Kit()
  k.add(horn(0.3, 0.06, -0.35, 0.18, 8), { shell: 1 })
  k.add(horn(0.26, 0.016, -0.37, 0.5, 5), { glow: 1, at: [0, 0.02, -0.03] })
  return k
}

export function sniperRig(models?: Models): Rig {
  const ray = new CylinderGeometry(0.014, 0.014, 1, 6, 1, true)
  ray.translate(0, 0.5, 0).rotateX(Math.PI / 2)
  const parts = [
    { geometry: anatomy(models, 'sniper', body).build(), count: 1 },
    { geometry: head().build(), count: 1 },
    { geometry: new Kit().add(ray, { glow: 1 }).build(), count: 1, shadow: false },
    { geometry: vane().build(), count: 2 },
    {
      geometry: new Kit()
        .add(limb(A, 0.05, 0.035, { spurs: 1, spurLen: 0.08, seed: 67 }), { shell: 1 })
        .build(),
      count: 4,
    },
    {
      geometry: new Kit()
        .add(limb(B, 0.035, 0.008, { claw: 0.12, spurs: 2, spurLen: 0.05, seed: 68 }), { shell: 1 })
        .build(),
      count: 4,
    },
  ]
  const B0 = new Matrix4()
  const HD = new Matrix4()
  return {
    nominalRadius: 0.8,
    detail: 2.6,
    strideLen: 0.95,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const s = ctx.seed * 17
      const brace = c * (1 - r * 0.5)
      const cyc = Math.sin(ctx.gait * Math.PI * 2)
      bodyMatrix(
        B0,
        H,
        0,
        Math.abs(cyc) * 0.03 * ctx.move - brace * 0.2 + Math.sin(t * 1.3 + s) * 0.01 - ctx.death * 0.45,
        -r * 0.1,
        0.05 * ctx.move - brace * 0.06 + r * -0.12,
        cyc * 0.05 * ctx.move,
        -ctx.turn * 0.06 + ctx.death * 0.45,
      )
      at(out, 0)[0]?.copy(B0)
      // head scans while idle, locks while charging
      const lock = clamp01(c * 1.6)
      const scan = (Math.sin(t * 0.7 + s) * 0.35 + Math.sin(t * 2.9 + s * 2) * 0.06) * (1 - lock)
      const tremor = c > 0.75 ? Math.sin(t * 53 + s) * 0.006 : 0
      child(HD, B0, 0, H + 0.12, 0.2 - r * 0.16, -0.06 + tremor - r * 0.32 + ctx.death * 0.4, scan, 0)
      at(out, 1)[0]?.copy(HD)
      // targeting ray grows with charge, flares on release
      const len = RAY * clamp01((c - 0.08) * 1.4 + r * 0.8)
      const thick = 0.6 + c * 1.1 + r * 3.5 + Math.sin(t * 40 + s) * 0.15 * c
      const vis = len > 0.02 && ctx.death < 0.05
      child(
        at(at(out, 2), 0),
        HD,
        0,
        0.1,
        0.06 + SPIKE + 0.05,
        0,
        0,
        0,
        vis ? thick : 1e-4,
        vis ? thick : 1e-4,
        vis ? len : 1e-4,
      )
      // vanes twitch, then fan wide to read as "aiming"
      const vanes = at(out, 3)
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 1 : -1
        const twitch = Math.max(0, Math.sin(t * 3.7 + i * 2.3 + s)) ** 8 * 0.3
        child(
          at(vanes, i),
          HD,
          0.09 * side,
          0.12,
          0.02,
          0.15 - c * 0.35,
          0,
          side * (-0.45 - c * 0.75 - twitch),
        )
      }
      poseLegs(ctx, B0, LEGS, A, B, 0.95 / 4, 0.2, at(out, 4), at(out, 5), ctx.death * 0.7)
    },
  }
}
