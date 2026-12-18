import type { Models } from '../baku.ts'
// Brute: hunched siege beast. A massive spined dorsal shell and horned
// pauldrons over a glowing reactor-heart caged by ribs, knuckle-walking on
// two hammer-fisted arms with short stocky hind legs. Raises both fists
// overhead while charging and slams them down on release.

import { Matrix4, SphereGeometry, Vector3 } from 'three'
import { anatomy, Kit, blob, horn, limb, plate } from './geometry.ts'
import {
  at,
  bodyMatrix,
  bothSides,
  ik2,
  phase,
  poseLegs,
  type LegSpec,
  type PoseCtx,
  type Rig,
} from './rig.ts'

const H = 1.0
const ARM_A = 0.62
const ARM_B = 0.78
const LEG_A = 0.5
const LEG_B = 0.56

const LEGS: LegSpec[] = bothSides([
  { hip: [0.36, H - 0.18, -0.42], rest: [0.52, -0.5], offset: 0.25, pole: [0.25, 0.2, 1] },
])

function torso(): Kit {
  const k = new Kit()
  k.add(blob(0.55, 0.48, 0.6, 0.08, 2.5, 41), { at: [0, H, -0.02], crack: 0.35 })
  // dorsal shell: overlapping transverse plates like an armoured isopod,
  // with glowing tissue showing through the seams
  k.add(plate(0.62, 0.3, 0.7, 0.3, 1), { shell: 1, at: [0, H + 0.2, -0.1], rot: [-0.15, 0, 0] })
  for (let i = 0; i < 5; i++) {
    const z = 0.48 - i * 0.27
    const w = 0.74 - Math.abs(i - 1.6) * 0.07
    const y = H + 0.46 - Math.abs(i - 1.4) * 0.07 - Math.max(0, i - 2) * 0.08
    k.add(plate(w, 0.24, 0.2, 0.35, i), {
      shell: 1,
      crack: 0.1,
      at: [0, y, z],
      rot: [-0.12 - i * 0.12, 0, 0],
    })
    if (i > 0)
      k.add(blob(w * 0.82, 0.06, 0.06, 0.04, 6, 5 + i), { glow: 0.7, crack: 1, at: [0, y + 0.1, z + 0.15] })
    k.add(horn(0.44 - i * 0.04, 0.085, -0.35, 0.55), {
      shell: 1,
      at: [0, y + 0.2, z - 0.02],
      rot: [-0.7, 0, 0],
    })
    k.add(horn(0.26, 0.055, 0.3, 0.7), {
      shell: 1,
      at: [w * 0.82, y - 0.04, z],
      rot: [-0.4, 0, -0.95],
      mirror: true,
    })
  }
  // pauldrons
  k.add(plate(0.38, 0.24, 0.42, 0.5, 4), {
    shell: 1,
    at: [0.6, H + 0.32, 0.24],
    rot: [0, 0, -0.45],
    mirror: true,
  })
  k.add(horn(0.42, 0.09, 0.4, 0.7), {
    shell: 1,
    at: [0.72, H + 0.45, 0.2],
    rot: [-0.2, 0, -0.9],
    mirror: true,
  })
  k.add(horn(0.26, 0.06, 0.4, 0.7), {
    shell: 1,
    at: [0.55, H + 0.52, 0.36],
    rot: [0.3, 0, -0.4],
    mirror: true,
  })
  // reactor heart in a rib cage
  k.add(new SphereGeometry(1, 14, 10), { glow: 1, at: [0, H - 0.05, 0.52], scale: [0.2, 0.22, 0.14] })
  for (let i = 0; i < 3; i++)
    k.add(horn(0.3, 0.045, 0.5, 0.8), {
      shell: 1,
      at: [0.25, H + 0.12 - i * 0.14, 0.42],
      rot: [0, -0.4, 1.9],
      mirror: true,
    })
  // head: low, armoured, tusked
  k.add(blob(0.26, 0.2, 0.28, 0.06, 4, 43), { shell: 1, at: [0, H + 0.02, 0.74] })
  k.add(plate(0.3, 0.1, 0.24, 0.8, 9), { shell: 1, at: [0, H + 0.16, 0.76], rot: [0.25, 0, 0] })
  k.add(horn(0.46, 0.07, 0.6, 0.8), {
    shell: 1,
    at: [0.17, H + 0.14, 0.82],
    rot: [1.25, 0, -0.5],
    mirror: true,
  })
  k.add(horn(0.22, 0.045, -0.4, 0.8), {
    shell: 1,
    at: [0.14, H - 0.12, 0.94],
    rot: [1.9, 0, 0.3],
    mirror: true,
  })
  k.add(new SphereGeometry(1, 8, 6), {
    glow: 1,
    at: [0.11, H + 0.08, 0.98],
    scale: [0.05, 0.02, 0.03],
    mirror: true,
  })
  k.add(new SphereGeometry(1, 8, 6), {
    glow: 1,
    at: [0.16, H + 0.04, 0.93],
    scale: [0.03, 0.015, 0.02],
    mirror: true,
  })
  return k
}

function forearm(): Kit {
  const k = new Kit()
  k.add(limb(ARM_B, 0.15, 0.17, { spurs: 2, spurLen: 0.22, seed: 12 }), { shell: 1 })
  // hammer fist: dense knuckle mass with glowing vents
  k.add(blob(0.24, 0.2, 0.22, 0.12, 4, 13), { shell: 1, at: [0, 0, ARM_B] })
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.12
    k.add(horn(0.18, 0.06, 0.3, 0.8), { shell: 1, at: [x, -0.04, ARM_B + 0.14], rot: [1.3, 0, 0] })
  }
  k.add(new SphereGeometry(1, 8, 6), {
    glow: 1,
    at: [0.12, 0.14, ARM_B - 0.08],
    scale: [0.04, 0.03, 0.08],
    mirror: true,
  })
  k.add(plate(0.2, 0.1, 0.32, 0.6, 14), { shell: 1, at: [0, 0.14, ARM_B * 0.55] })
  return k
}

export function bruteRig(models?: Models): Rig {
  const parts = [
    { geometry: anatomy(models, 'brute', torso).build(), count: 1 },
    {
      geometry: new Kit()
        .add(limb(ARM_A, 0.17, 0.14, { spurs: 1, spurLen: 0.18, seed: 15 }), { shell: 0.7 })
        .build(),
      count: 2,
    },
    { geometry: forearm().build(), count: 2 },
    { geometry: new Kit().add(limb(LEG_A, 0.15, 0.12, { seed: 16 }), { shell: 0.6 }).build(), count: 2 },
    {
      geometry: new Kit()
        .add(limb(LEG_B, 0.12, 0.1, { claw: 0.15, spurs: 1, spurLen: 0.15, seed: 17 }), { shell: 1 })
        .build(),
      count: 2,
    },
  ]
  const B0 = new Matrix4()
  const sh = new Vector3()
  const fist = new Vector3()
  return {
    nominalRadius: 1.15,
    detail: 1.5,
    strideLen: 1.3,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const lurch = Math.sin(ctx.gait * Math.PI * 2)
      bodyMatrix(
        B0,
        H,
        0,
        Math.abs(lurch) * 0.05 * ctx.move +
          Math.sin(t * 1.4 + ctx.seed * 5) * 0.02 +
          c * 0.12 -
          r * 0.15 -
          ctx.death * 0.45,
        r * 0.15,
        0.22 * ctx.move - c * 0.35 + r * 0.45,
        lurch * 0.08 * ctx.move,
        lurch * 0.06 * ctx.move - ctx.turn * 0.08 + ctx.death * 0.3,
      )
      at(out, 0)[0]?.copy(B0)
      const uppers = at(out, 1)
      const lowers = at(out, 2)
      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? 1 : -1
        sh.set(0.66 * side, H + 0.22, 0.26).applyMatrix4(B0)
        // knuckle-walk: fists plant alternately ahead of the shoulders
        const p = phase(ctx.gait, s * 0.5)
        const swing = p < 0.5 ? 1 - p * 4 : -1 + (p - 0.5) * 4
        const lift = p < 0.5 ? 0 : Math.sin((p - 0.5) * 2 * Math.PI) * 0.25
        const k = 0.32 * ctx.move
        fist.set(0.85 * side + ctx.dirX * swing * k, 0.2 + lift * ctx.move, 0.75 + ctx.dirZ * swing * k)
        // charge: fists rise overhead; recoil slams them down ahead
        const up = c * (1 - r)
        fist.x += (0.45 * side - fist.x) * up
        fist.y += (H + 1.15 + Math.sin(t * 30) * 0.03 * c - fist.y) * up
        fist.z += (0.15 - fist.z) * up
        fist.z += r * 0.35
        fist.y += (Math.sin(t * 2.1 + s * 2 + ctx.seed * 3) * 0.04 - 0.06 * r) * (1 - up)
        ik2(at(uppers, s), at(lowers, s), sh, fist, ARM_A, ARM_B, 0.6 * side, 0.4 - up * 0.6, -1)
      }
      poseLegs(ctx, B0, LEGS, LEG_A, LEG_B, 1.3 / 4, 0.18, at(out, 3), at(out, 4), ctx.death * 0.6)
    },
  }
}
