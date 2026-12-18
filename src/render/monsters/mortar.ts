import type { Models } from '../baku.ts'
// Mortar: living siege artillery. A squat, heavily plated beetle-tortoise
// on six stocky legs, carrying a fleshy, ringed launch chimney on its back
// and a cluster of three glowing ordnance pods. On charge it plants its
// feet, the pods swell one after another and the chimney cranks upward to
// a high lob; on release the whole body slams down, the chimney recoils
// and the spent pods deflate.

import { LatheGeometry, Matrix4, SphereGeometry, Vector2 } from 'three'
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

const H = 0.6
const A = 0.44
const B = 0.5
const TUBE = 0.85

const LEGS: LegSpec[] = bothSides([
  { hip: [0.42, H - 0.12, 0.36], rest: [0.82, 0.68], offset: 0, pole: [0.5, 1, 0.2] },
  { hip: [0.48, H - 0.12, 0], rest: [0.95, 0.02], offset: 0.5, pole: [0.5, 1, 0] },
  { hip: [0.42, H - 0.12, -0.36], rest: [0.82, -0.66], offset: 0, pole: [0.5, 1, -0.2] },
])

const PODS: readonly (readonly [number, number, number])[] = [
  [0.3, H + 0.3, -0.34],
  [-0.3, H + 0.3, -0.34],
  [0, H + 0.26, -0.58],
]

function shell(): Kit {
  const k = new Kit()
  // belly and flank flesh
  k.add(blob(0.5, 0.25, 0.6, 0.06, 2.5, 71), { at: [0, H - 0.04, 0] })
  // domed carapace of overlapping scutes
  k.add(blob(0.58, 0.3, 0.66, 0.04, 2, 72), { shell: 1, at: [0, H + 0.08, -0.02] })
  for (let i = 0; i < 4; i++) {
    const z = 0.42 - i * 0.28
    k.add(plate(0.36 - Math.abs(i - 1.5) * 0.04, 0.08, 0.2, 0.3, 73 + i), {
      shell: 1,
      at: [0, H + 0.32 - Math.abs(z) * 0.18, z],
      rot: [-0.18 + z * 0.4, 0, 0],
    })
    k.add(plate(0.2, 0.07, 0.2, 0.3, 77 + i), {
      shell: 1,
      at: [0.42, H + 0.14, z * 0.9],
      rot: [0, 0, -0.75],
      mirror: true,
    })
  }
  // studded rim spikes along the skirt
  for (let i = 0; i < 5; i++) {
    const a = -1.1 + i * 0.55
    k.add(horn(0.16, 0.04, 0.3, 0.7), {
      shell: 1,
      at: [Math.sin(a) * 0.62, H - 0.02, Math.cos(a) * 0.62 - 0.05],
      rot: [Math.PI / 2 - 0.4, a, 0],
    })
    k.add(horn(0.14, 0.04, 0.3, 0.7), {
      shell: 1,
      at: [Math.sin(a + Math.PI) * 0.6, H - 0.02, Math.cos(a + Math.PI) * 0.6 - 0.05],
      rot: [Math.PI / 2 - 0.4, a + Math.PI, 0],
    })
  }
  // molten seams between the scutes
  k.add(blob(0.5, 0.06, 0.55, 0.08, 4, 81), { crack: 1, at: [0, H + 0.24, -0.02] })
  // chimney socket
  k.add(ring(0.24, 0.07, Math.PI * 2, 18), { shell: 1, at: [0, H + 0.34, -0.06] })
  return k
}

function head(): Kit {
  const k = new Kit()
  k.add(blob(0.24, 0.15, 0.2, 0.05, 4, 82), { shell: 1, at: [0, 0, 0.1] })
  k.add(plate(0.26, 0.07, 0.18, 0.5, 83), { shell: 1, at: [0, 0.1, 0.08], rot: [0.25, 0, 0] })
  k.add(horn(0.18, 0.05, 0.5, 0.8), { shell: 1, at: [0.14, 0.08, 0.12], rot: [1.25, 0, -0.5], mirror: true })
  // crushing mandibles
  k.add(limb(0.22, 0.05, 0.02, { claw: 0.5, seed: 84 }), {
    shell: 1,
    at: [0.1, -0.06, 0.2],
    rot: [0.2, -0.5, -Math.PI / 2],
    mirror: true,
  })
  const eye = new SphereGeometry(1, 8, 6)
  k.add(eye.clone(), { glow: 1, at: [0.11, 0.04, 0.28], scale: 0.03, mirror: true })
  k.add(eye, { glow: 1, at: [0.17, 0.02, 0.22], scale: 0.022, mirror: true })
  return k
}

/** Launch chimney growing along +Y from its socket. */
function tube(): Kit {
  const pts: Vector2[] = []
  const steps = 16
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const ringed = Math.max(0, Math.sin(t * Math.PI * 5)) ** 4 * 0.025
    const flare = t > 0.8 ? ((t - 0.8) / 0.2) ** 2 * 0.09 : 0
    pts.push(new Vector2(0.19 - 0.05 * t + ringed + flare, t * TUBE))
  }
  // fold the lip inward to make a mouth
  pts.push(new Vector2(0.17, TUBE + 0.02))
  pts.push(new Vector2(0.12, TUBE - 0.04))
  const g = new LatheGeometry(pts, 16)
  roughen(g, 0.008, 7, 85)
  const k = new Kit()
  k.add(g, { shell: 0.45 })
  // bracing tendons and spurs along the barrel
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5
    k.add(horn(0.5, 0.04, -0.12, 0.7, 6), {
      shell: 1,
      at: [Math.sin(a) * 0.17, 0.05, Math.cos(a) * 0.17],
      rot: [0, a, 0],
    })
  }
  // glowing bore
  k.add(new SphereGeometry(1, 12, 8), { glow: 1, at: [0, TUBE - 0.05, 0], scale: [0.12, 0.05, 0.12] })
  return k
}

function pod(): Kit {
  const k = new Kit()
  k.add(blob(0.13, 0.15, 0.13, 0.06, 5, 86), { glow: 0.6, crack: 1 })
  // membrane veining cage
  k.add(ring(0.12, 0.012, Math.PI * 2, 14), { shell: 1, at: [0, 0.03, 0], rot: [0.3, 0, 0] })
  k.add(ring(0.1, 0.012, Math.PI * 2, 14), { shell: 1, at: [0, -0.05, 0], rot: [Math.PI / 2, 0.5, 0] })
  k.add(horn(0.07, 0.02, 0, 1, 5), { shell: 1, at: [0, 0.13, 0] })
  return k
}

export function mortarRig(models?: Models): Rig {
  const parts = [
    { geometry: anatomy(models, 'mortar', shell).build(), count: 1 },
    { geometry: head().build(), count: 1 },
    { geometry: tube().build(), count: 1 },
    { geometry: pod().build(), count: 3 },
    {
      geometry: new Kit()
        .add(limb(A, 0.1, 0.08, { spurs: 1, spurLen: 0.12, seed: 87 }), { shell: 1 })
        .build(),
      count: 6,
    },
    {
      geometry: new Kit()
        .add(limb(B, 0.08, 0.05, { claw: 0.15, spurs: 1, spurLen: 0.08, seed: 88 }), { shell: 1 })
        .build(),
      count: 6,
    },
  ]
  const B0 = new Matrix4()
  return {
    nominalRadius: 1.05,
    detail: 1.7,
    strideLen: 0.9,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const s = ctx.seed * 11
      const cyc = Math.sin(ctx.gait * Math.PI * 2)
      const quiver = c > 0.55 ? Math.sin(t * 38 + s) * 0.012 * c : 0
      // heavy waddle: roll side to side with each step
      bodyMatrix(
        B0,
        H,
        quiver,
        Math.abs(cyc) * 0.035 * ctx.move -
          c * 0.1 -
          r * 0.16 +
          Math.sin(t * 1.1 + s) * 0.012 -
          ctx.death * 0.32,
        -r * 0.08,
        0.04 * ctx.move + c * 0.05 - r * 0.12,
        0,
        cyc * 0.07 * ctx.move - ctx.turn * 0.05 + ctx.death * 0.3,
      )
      at(out, 0)[0]?.copy(B0)
      const nod = Math.sin(ctx.gait * Math.PI * 4) * 0.06 * ctx.move + Math.sin(t * 0.8 + s) * 0.05
      child(
        at(at(out, 1), 0),
        B0,
        0,
        H + 0.02,
        0.58 - c * 0.05,
        nod + c * 0.2 - r * 0.15 + ctx.death * 0.5,
        Math.sin(t * 0.6 + s) * 0.2 * (1 - c),
        0,
      )
      // chimney: lazy tilt forward at rest, cranks up and shudders on charge
      const tilt = 0.75 - c * 0.5 + r * 0.25 + Math.sin(t * 0.9 + s) * 0.04 + ctx.death * 0.6
      const squash = 1 - r * 0.22 + c * 0.05
      child(
        at(at(out, 2), 0),
        B0,
        0,
        H + 0.34,
        -0.06 - r * 0.06,
        tilt,
        Math.sin(t * 0.5 + s) * 0.12 * (1 - c),
        quiver * 4,
        1 + r * 0.12,
        squash,
        1 + r * 0.12,
      )
      // pods swell in sequence as charge builds and deflate on release
      const pods = at(out, 3)
      for (let i = 0; i < 3; i++) {
        const p = at(PODS, i)
        const fill = clamp01(c * 3 - i * 0.8)
        const beat = Math.sin(t * (3 + fill * 9) + i * 1.7 + s) * (0.04 + fill * 0.05)
        const sc = (0.85 + fill * 0.45 + beat) * (1 - r * 0.45)
        child(
          at(pods, i),
          B0,
          p[0],
          p[1] + fill * 0.04,
          p[2],
          -0.2,
          0,
          p[0] * -0.6,
          sc,
          sc * (1 + fill * 0.12),
          sc,
        )
      }
      poseLegs(ctx, B0, LEGS, A, B, 0.9 / 4, 0.12, at(out, 4), at(out, 5), ctx.death * 0.8)
    },
  }
}
