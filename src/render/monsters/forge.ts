// Forgia: colossal biomechanical siege centaur. An armoured quadruped barrel
// with riveted skirts and rear exhausts carries an upright war torso whose
// chest is an open furnace behind a grate. Twin smokestacks rise from its
// back and each arm ends in a heavy coil-banded siege cannon that projects
// well past the body, so the top-down silhouette reads as a broad arrowhead
// with two long barrels. Charging stokes the furnace, levels and converges
// the cannons; release kicks both barrels back and rocks the torso.

import { CylinderGeometry, LatheGeometry, Matrix4, SphereGeometry, Vector2, type BufferGeometry } from 'three'
import { Kit, blob, horn, limb, plate, ring } from './geometry.ts'
import { at, bodyMatrix, bothSides, child, poseLegs, type LegSpec, type PoseCtx, type Rig } from './rig.ts'

const R = 2.45
const H = 1.75
const LA = 1.05
const LB = 1.2
const UA = 0.85
const BARREL = 1.75
const STRIDE = 2.4

const WAIST: readonly [number, number, number] = [0, H + 0.55, 1.05]
const SHOULDER: readonly [number, number, number] = [1.08, 1.05, 0.05]

const LEGS: LegSpec[] = bothSides([
  { hip: [0.72, H - 0.25, 1.0], rest: [1.1, 1.3], offset: 0, pole: [0.2, 0.3, 1] },
  { hip: [0.72, H - 0.25, -1.05], rest: [1.1, -1.25], offset: 0.5, pole: [0.2, 0.3, -1] },
])

/** horn pointing +Z, drooping toward -Y */
function hornZ(len: number, r: number, curve = 0.3, flat = 1, seg = 8): BufferGeometry {
  return horn(len, r, curve, flat, seg).rotateX(Math.PI / 2)
}

/** open cylinder along +Z from 0 to len */
function tube(len: number, r0: number, r1: number, seg = 14): BufferGeometry {
  return new CylinderGeometry(r1, r0, len, seg, 1, false).translate(0, len / 2, 0).rotateX(Math.PI / 2)
}

function stackGeo(): BufferGeometry {
  const pts: Vector2[] = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    const flare = t > 0.8 ? (t - 0.8) * 0.9 : 0
    pts.push(new Vector2(0.2 - 0.05 * t + flare + 0.025 * Math.max(0, Math.sin(t * 30)), t * 1.15))
  }
  pts.push(new Vector2(0.14, 1.1))
  pts.push(new Vector2(0.12, 0.5))
  return new LatheGeometry(pts, 14)
}

function barrel(): Kit {
  const k = new Kit()
  k.add(blob(1.0, 0.72, 1.55, 0.06, 2.2, 101), { crack: 0.55, at: [0, H, -0.05] })
  // dorsal armour: overlapping saddle plates down the spine
  for (let i = 0; i < 5; i++) {
    const z = 0.95 - i * 0.48
    const w = 0.98 - Math.abs(i - 1.8) * 0.07
    k.add(plate(w, 0.26, 0.34, 0.32, 102 + i), {
      shell: 1,
      crack: 0.08,
      at: [0, H + 0.56 - Math.abs(i - 1.5) * 0.04, z],
      rot: [-0.14, 0, 0],
    })
    // riveted side skirts with a glowing seam beneath each
    k.add(plate(0.5, 0.2, 0.38, 0.25, 110 + i), {
      shell: 1,
      at: [0.86, H - 0.1, z],
      rot: [0, 0, -1.15],
      mirror: true,
    })
    k.add(blob(0.04, 0.03, 0.3, 0.02, 6, 120 + i), {
      glow: 0.8,
      crack: 1,
      at: [0.95, H - 0.42, z],
      mirror: true,
    })
    k.add(new SphereGeometry(1, 6, 4), { shell: 1, at: [0.99, H + 0.1, z + 0.12], scale: 0.05, mirror: true })
  }
  // spinal heat sinks
  for (let i = 0; i < 6; i++)
    k.add(horn(0.32 + 0.06 * (i % 2), 0.08, -0.4, 0.35), {
      shell: 1,
      crack: 0.2,
      at: [0, H + 0.74, 0.55 - i * 0.36],
      rot: [-0.55, 0, 0],
    })
  // rear exhaust cluster and armoured rump
  k.add(plate(0.85, 0.42, 0.5, 0.4, 130), { shell: 1, at: [0, H + 0.15, -1.5], rot: [-0.6, 0, 0] })
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.34
    k.add(tube(0.55, 0.13, 0.16), { shell: 1, at: [x, H + 0.2, -1.55], rot: [0.35, Math.PI, 0] })
    k.add(new CylinderGeometry(0.11, 0.11, 0.04, 10), {
      glow: 1,
      at: [x, H + 0.38, -2.05],
      rot: [Math.PI / 2 - 0.35, 0, 0],
    })
  }
  // ventral furnace glow and hanging ammunition belt
  k.add(blob(0.55, 0.12, 1.0, 0.05, 3, 131), { glow: 0.6, crack: 1, at: [0, H - 0.64, 0] })
  for (let i = 0; i < 9; i++) {
    const a = (i / 8) * Math.PI
    k.add(new SphereGeometry(1, 6, 4), {
      shell: 1,
      at: [0.6 * Math.cos(a), H - 0.5 - 0.15 * Math.sin(a), -0.25],
      scale: [0.07, 0.09, 0.05],
    })
  }
  // chest skirt where the war torso grows from the barrel
  k.add(blob(0.75, 0.55, 0.55, 0.06, 3, 132), { crack: 0.7, at: [0, H + 0.35, 1.05] })
  k.add(plate(0.85, 0.3, 0.5, 0.4, 133), { shell: 1, at: [0, H + 0.05, 1.45], rot: [0.9, 0, 0] })
  return k
}

function torso(): Kit {
  const k = new Kit()
  // abdomen and ribbed waist
  k.add(blob(0.62, 0.55, 0.5, 0.06, 3, 140), { crack: 0.6, at: [0, 0.35, 0] })
  for (let i = 0; i < 3; i++)
    k.add(ring(0.58 - i * 0.03, 0.05, Math.PI * 2, 24), { shell: 1, at: [0, 0.15 + i * 0.18, 0] })
  // furnace chest: armoured barrel with an open grate on the front
  k.add(blob(0.9, 0.62, 0.62, 0.05, 2.5, 141), { shell: 1, crack: 0.15, at: [0, 0.95, -0.05] })
  k.add(plate(0.95, 0.35, 0.62, 0.45, 142), { shell: 1, at: [0, 1.38, -0.1], rot: [-0.1, 0, 0] })
  k.add(ring(0.42, 0.07, Math.PI * 2, 28), { shell: 1, at: [0, 0.95, 0.52], rot: [Math.PI / 2, 0, 0] })
  for (let i = 0; i < 5; i++)
    k.add(new CylinderGeometry(0.03, 0.03, 0.8, 6), {
      shell: 1,
      at: [(i - 2) * 0.16, 0.95, 0.6],
    })
  k.add(new CylinderGeometry(0.03, 0.03, 0.8, 6), { shell: 1, at: [0, 0.95, 0.6], rot: [0, 0, Math.PI / 2] })
  // pauldrons: stacked lames with siege horns sweeping back
  for (let i = 0; i < 3; i++)
    k.add(plate(0.5 - i * 0.06, 0.2, 0.55 - i * 0.05, 0.4, 143 + i), {
      shell: 1,
      at: [0.92 + i * 0.12, 1.42 - i * 0.16, 0.02],
      rot: [0, 0, -0.35 - i * 0.25],
      mirror: true,
    })
  k.add(horn(0.75, 0.12, 0.5, 0.6), {
    shell: 1,
    crack: 0.2,
    at: [1.0, 1.55, -0.05],
    rot: [-1.1, 0, -0.75],
    mirror: true,
  })
  k.add(blob(0.05, 0.04, 0.32, 0.02, 6, 146), { glow: 1, at: [1.1, 1.38, 0.05], mirror: true })
  // gorget and helmed head with a burning visor slit
  k.add(plate(0.45, 0.22, 0.4, 0.4, 147), { shell: 1, at: [0, 1.55, 0.12] })
  k.add(blob(0.27, 0.32, 0.3, 0.05, 4, 148), { shell: 1, at: [0, 1.85, 0.2] })
  k.add(plate(0.3, 0.12, 0.34, 0.9, 149), { shell: 1, at: [0, 2.08, 0.18], rot: [0.15, 0, 0] })
  k.add(blob(0.2, 0.035, 0.05, 0.02, 6, 150), { glow: 1, at: [0, 1.88, 0.48] })
  k.add(hornZ(0.75, 0.09, -0.3, 0.4), { shell: 1, at: [0, 2.12, 0.05], rot: [-0.4, Math.PI, 0] })
  k.add(hornZ(0.4, 0.06, 0.4, 0.7), { shell: 1, at: [0.24, 1.95, 0.25], rot: [0.5, 0.6, 0], mirror: true })
  // stack collars on the back
  k.add(blob(0.62, 0.25, 0.3, 0.05, 4, 151), { shell: 1, at: [0, 1.25, -0.55] })
  return k
}

function core(): Kit {
  const k = new Kit()
  k.add(blob(0.36, 0.36, 0.26, 0.04, 3, 160), { glow: 1, crack: 1 })
  k.add(new SphereGeometry(1, 14, 10), { glow: 1, scale: [0.2, 0.2, 0.12], at: [0, 0, 0.12] })
  return k
}

function stack(): Kit {
  const k = new Kit()
  k.add(stackGeo(), { shell: 1, crack: 0.25 })
  k.add(ring(0.3, 0.035, Math.PI * 2, 16), { glow: 1, at: [0, 1.15, 0] })
  k.add(new CylinderGeometry(0.15, 0.15, 0.03, 12), { glow: 1, at: [0, 1.06, 0] })
  for (let i = 0; i < 3; i++)
    k.add(ring(0.21, 0.025, Math.PI * 2, 14), { shell: 1, at: [0, 0.25 + i * 0.25, 0] })
  return k
}

function upperArm(): Kit {
  const k = new Kit()
  k.add(limb(UA, 0.24, 0.2, { spurs: 1, spurLen: 0.2, seed: 170 }), { shell: 1 })
  k.add(new SphereGeometry(1, 12, 8), { shell: 1, scale: 0.3 })
  k.add(blob(0.04, 0.04, 0.4, 0.02, 5, 171), { glow: 0.7, crack: 1, at: [0.17, 0, UA * 0.5], mirror: true })
  return k
}

function cannon(): Kit {
  const k = new Kit()
  // breech housing with a side ammunition drum
  k.add(blob(0.34, 0.34, 0.55, 0.05, 3, 180), { shell: 1, crack: 0.2, at: [0, 0, 0.15] })
  k.add(new CylinderGeometry(0.24, 0.24, 0.26, 16), {
    shell: 1,
    at: [0.34, 0.05, 0.1],
    rot: [0, 0, Math.PI / 2],
  })
  k.add(ring(0.2, 0.03, Math.PI * 2, 16), { glow: 1, at: [0.48, 0.05, 0.1], rot: [0, 0, Math.PI / 2] })
  k.add(plate(0.3, 0.16, 0.5, 0.6, 181), { shell: 1, at: [0, 0.3, 0.2] })
  // twin-bore barrel with coil bands and a flared muzzle brake
  k.add(tube(BARREL, 0.2, 0.17), { shell: 1, at: [0, 0, 0.5] })
  k.add(tube(BARREL * 0.82, 0.08, 0.07, 8), { shell: 1, at: [0, -0.24, 0.55] })
  for (let i = 0; i < 4; i++)
    k.add(ring(0.21 - i * 0.008, 0.035, Math.PI * 2, 18), {
      glow: 0.9,
      at: [0, 0, 0.75 + i * 0.3],
      rot: [Math.PI / 2, 0, 0],
    })
  for (let i = 0; i < 4; i++)
    k.add(plate(0.05, 0.16, 0.22, 0.2, 182 + i), {
      shell: 1,
      at: [0, 0.18, 0.85 + i * 0.3],
    })
  const mz = 0.5 + BARREL
  k.add(tube(0.3, 0.26, 0.3), { shell: 1, at: [0, 0, mz - 0.1] })
  k.add(ring(0.24, 0.05, Math.PI * 2, 20), { glow: 1, at: [0, 0, mz + 0.18], rot: [Math.PI / 2, 0, 0] })
  k.add(new CylinderGeometry(0.15, 0.15, 0.05, 14), {
    glow: 1,
    at: [0, 0, mz + 0.12],
    rot: [Math.PI / 2, 0, 0],
  })
  return k
}

/** Rig-space length of a cannon from elbow to muzzle. */
export const FORGE_MUZZLE = 0.5 + BARREL + 0.2

export function forgeRig(): Rig {
  const parts = [
    { geometry: barrel().build(), count: 1 },
    { geometry: torso().build(), count: 1 },
    { geometry: core().build(), count: 1 },
    { geometry: stack().build(), count: 2 },
    { geometry: upperArm().build(), count: 2 },
    { geometry: cannon().build(), count: 2 },
    {
      geometry: new Kit()
        .add(limb(LA, 0.32, 0.24, { spurs: 2, spurLen: 0.3, seed: 190 }), { shell: 1, crack: 0.15 })
        .build(),
      count: 4,
    },
    {
      geometry: new Kit()
        .add(limb(LB, 0.22, 0.2, { spurs: 1, spurLen: 0.22, seed: 191 }), { shell: 1, crack: 0.15 })
        .add(blob(0.32, 0.2, 0.38, 0.06, 4, 192), { shell: 1, at: [0, -0.04, LB] })
        .add(ring(0.24, 0.04, Math.PI * 2, 14), {
          glow: 0.8,
          at: [0, -0.04, LB - 0.25],
          rot: [Math.PI / 2, 0, 0],
        })
        .build(),
      count: 4,
    },
  ]
  const B0 = new Matrix4()
  const T = new Matrix4()
  return {
    nominalRadius: R,
    detail: 0.85,
    strideLen: STRIDE,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const d = ctx.death
      const sway = Math.sin(ctx.gait * Math.PI * 2) * ctx.move
      const shiver = c > 0.4 ? Math.sin(t * 55 + ctx.seed * 9) * 0.012 * c : 0
      bodyMatrix(
        B0,
        H,
        0,
        Math.abs(sway) * 0.08 + Math.sin(t * 1.0 + ctx.seed * 4) * 0.03 - c * 0.12 - d * 0.95,
        -r * 0.25,
        0.04 * ctx.move + c * 0.05 - r * 0.12 + d * 0.15,
        sway * 0.04,
        sway * 0.04 - ctx.turn * 0.06 + d * 0.35,
      )
      at(out, 0)[0]?.copy(B0)
      // war torso: braces back to fire, rocks on release, slumps when dying
      const scan = Math.sin(t * 0.55 + ctx.seed * 6) * 0.18 * (1 - c) * (1 - d)
      child(
        T,
        B0,
        WAIST[0],
        WAIST[1],
        WAIST[2],
        -0.08 * c - 0.32 * r + 0.06 * ctx.move + d * 0.9 + shiver,
        scan + ctx.turn * 0.12,
        -sway * 0.05 + d * 0.2,
      )
      at(out, 1)[0]?.copy(T)
      const stoke = 1 + c * 0.35 + Math.sin(t * (3 + c * 14)) * (0.05 + 0.08 * c) + r * 0.25
      child(at(at(out, 2), 0), T, 0, 0.95, 0.38, 0, 0, t * 0.6, stoke * (1 - d * 0.6))
      const stacks = at(out, 3)
      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? 1 : -1
        const puff = 1 + r * 0.25 + c * 0.1 + Math.sin(t * 6 + s * 2) * 0.03 * c
        child(at(stacks, s), T, 0.42 * side, 1.3, -0.62, -0.45, 0, -side * 0.18, 1, puff, 1)
      }
      const uppers = at(out, 4)
      const guns = at(out, 5)
      for (let s = 0; s < 2; s++) {
        const side = s === 0 ? 1 : -1
        // alternate idle sway; charge levels both barrels and converges them
        const idle = Math.sin(t * 0.9 + s * 2.3) * 0.06 * (1 - c)
        const drop = 1.2 - c * 0.15 + d * 0.3 + idle
        child(
          at(uppers, s),
          T,
          SHOULDER[0] * side,
          SHOULDER[1],
          SHOULDER[2],
          drop,
          side * (0.12 + c * 0.05),
          0,
        )
        child(
          at(guns, s),
          at(uppers, s),
          0,
          0,
          UA - r * 0.38,
          -drop - c * 0.06 - r * 0.42 + d * 0.9 + shiver,
          -side * (0.1 + c * 0.1),
          side * d * 0.4,
        )
      }
      poseLegs(ctx, B0, LEGS, LA, LB, STRIDE / 4, 0.42, at(out, 6), at(out, 7), d * 0.45 + c * 0.04)
    },
  }
}
