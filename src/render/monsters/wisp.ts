import type { Models } from '../baku.ts'
// Wisp: hovering bio-drone. A naked plasma nucleus held in a chitin cage,
// four orbiting carapace petals that bloom open as it charges, a counter-
// rotating spined halo and trailing luminous tendrils.

import { Matrix4, SphereGeometry } from 'three'
import { anatomy, Kit, blob, horn, limb, ring, warp } from './geometry.ts'
import { at, child, trs, type PoseCtx, type Rig } from './rig.ts'

const HOVER = 1.0
const TENDRILS = 5
const SEGS = 4
const SEG_LEN = 0.2

function core(): Kit {
  const k = new Kit()
  k.add(new SphereGeometry(1, 18, 14), { glow: 1, scale: 0.15 })
  k.add(blob(0.07, 0.07, 0.07, 0.05, 6, 3), { glow: 0.2, crack: 1, at: [0, 0, 0.11] })
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const bar = horn(0.36, 0.022, 0.55, 1, 5)
    k.add(bar, { shell: 1, at: [Math.sin(a) * 0.17, -0.16, Math.cos(a) * 0.17], rot: [0, a, 0] })
  }
  k.add(blob(0.12, 0.06, 0.12, 0.05, 4, 7), { shell: 1, at: [0, -0.17, 0] })
  k.add(blob(0.09, 0.05, 0.09, 0.05, 4, 8), { shell: 1, at: [0, 0.18, 0] })
  k.add(horn(0.14, 0.03, 0, 1, 5), { shell: 1, at: [0, 0.21, 0] })
  return k
}

function petal(): Kit {
  const g = horn(0.46, 0.13, 0, 1, 10)
  warp(g, (p) => {
    const t = Math.max(0, p.y / 0.46)
    p.z = p.z * 0.25 - 0.12 * t * t
    p.x *= 1 - 0.25 * t
  })
  const k = new Kit()
  k.add(g, { shell: 1 })
  k.add(horn(0.16, 0.025, -0.4, 1, 5), {
    shell: 1,
    at: [0.08, 0.15, 0.02],
    rot: [0.6, 0, -0.5],
    mirror: true,
  })
  k.add(new SphereGeometry(1, 6, 5), { glow: 1, at: [0, 0.08, 0.03], scale: [0.025, 0.05, 0.015] })
  return k
}

function halo(): Kit {
  const k = new Kit()
  k.add(ring(0.42, 0.022, Math.PI * 2, 36), { shell: 1 })
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    k.add(horn(0.14, 0.025, 0.3, 0.6, 5), {
      shell: 1,
      at: [Math.sin(a) * 0.42, 0, Math.cos(a) * 0.42],
      rot: [Math.PI / 2, a, 0],
    })
    k.add(new SphereGeometry(1, 6, 4), {
      glow: 1,
      at: [Math.sin(a + 0.39) * 0.42, 0.02, Math.cos(a + 0.39) * 0.42],
      scale: 0.02,
    })
  }
  return k
}

export function wispRig(models?: Models): Rig {
  const seg = new Kit()
    .add(limb(SEG_LEN, 0.035, 0.022, { seed: 21, seg: 6 }), { crack: 1, glow: 0.15 })
    .build()
  const tip = new Kit()
    .add(limb(SEG_LEN, 0.022, 0.004, { claw: 0.4, seed: 22, seg: 6 }), { crack: 1, glow: 0.3 })
    .add(new SphereGeometry(1, 6, 4), { glow: 1, at: [0, 0, SEG_LEN * 0.55], scale: 0.025 })
    .build()
  const parts = [
    { geometry: anatomy(models, 'wisp', core).build(), count: 1 },
    { geometry: petal().build(), count: 4 },
    { geometry: halo().build(), count: 1 },
    { geometry: seg, count: TENDRILS * (SEGS - 1) },
    { geometry: tip, count: TENDRILS },
  ]
  const C = new Matrix4()
  const M = new Matrix4()
  return {
    nominalRadius: 0.55,
    detail: 3,
    strideLen: 1,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const s = ctx.seed * 20
      const lean = 0.35 * ctx.move
      const y = HOVER + Math.sin(t * 1.8 + s) * 0.1 - ctx.death * 0.7 + c * 0.12
      const shake = c > 0.5 ? Math.sin(t * 47) * 0.02 * c : 0
      // lean into travel, then spin the whole organism about its own axis
      trs(C, shake, y, ctx.recoil * -0.15, ctx.dirZ * lean, 0, -ctx.dirX * lean)
      C.multiply(M.makeRotationY(t * (0.6 + c * 4) + s))
      at(out, 0)[0]?.copy(C)
      const petals = at(out, 1)
      const bloom = 0.1 + c * 1.1 + ctx.recoil * 0.4 + Math.sin(t * 2.5 + s) * 0.06
      for (let i = 0; i < 4; i++) {
        child(at(petals, i), C, 0, 0, 0, 0, (i / 4) * Math.PI * 2, 0)
        at(petals, i).multiply(trs(M, 0, -0.1, 0.2, bloom))
      }
      child(
        at(at(out, 2), 0),
        C,
        0,
        -0.02 + Math.sin(t * 3 + s) * 0.03,
        0,
        Math.sin(t * 0.9) * 0.2,
        -t * (1.6 + c * 6) * 2,
        0.15,
      )
      const segs = at(out, 3)
      const tips = at(out, 4)
      for (let i = 0; i < TENDRILS; i++) {
        const yaw = (i / TENDRILS) * Math.PI * 2
        let prev = C
        for (let j = 0; j < SEGS; j++) {
          const m = j < SEGS - 1 ? at(segs, i * (SEGS - 1) + j) : at(tips, i)
          const wave = Math.sin(t * 3.2 - j * 0.9 + i * 1.7 + s) * (0.35 + c * 0.3)
          if (j === 0) child(m, prev, 0, -0.17, 0, 1.15 - c * 0.5, yaw, 0)
          else child(m, prev, 0, 0, SEG_LEN * 0.95, 0.12 + wave * 0.5, wave * 0.4, 0)
          prev = m
        }
      }
    },
  }
}
