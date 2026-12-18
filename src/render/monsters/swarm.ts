import type { Models } from '../baku.ts'
// Swarm: small, fast biting flier. A wasp-waisted hornet-thing with a
// glowing, segmented abdomen, oversized compound eyes, hooked mandibles and
// two pairs of blurred membrane wings. It weaves and banks in flight,
// hovers with its abdomen pumping, and on charge pitches nose-down into a
// strafing dive with jaws flared.

import { Matrix4, SphereGeometry } from 'three'
import { anatomy, Kit, blob, horn, limb, warp } from './geometry.ts'
import { at, child, clamp01, trs, type PoseCtx, type Rig } from './rig.ts'

const HOVER = 0.85

function body(): Kit {
  const k = new Kit()
  // thorax
  k.add(blob(0.1, 0.09, 0.12, 0.05, 5, 91), { shell: 1 })
  // head with big compound eyes
  k.add(blob(0.075, 0.07, 0.07, 0.04, 6, 92), { shell: 1, at: [0, 0.01, 0.14] })
  k.add(new SphereGeometry(1, 10, 8), {
    glow: 1,
    at: [0.055, 0.025, 0.16],
    scale: [0.04, 0.045, 0.045],
    mirror: true,
  })
  k.add(horn(0.12, 0.01, -0.6, 1, 4), {
    shell: 1,
    at: [0.025, 0.06, 0.18],
    rot: [0.9, 0, -0.3],
    mirror: true,
  })
  // waist and pumping abdomen are separate; dangling legs are merged here
  for (let i = 0; i < 3; i++)
    k.add(limb(0.16, 0.014, 0.006, { claw: 0.3, seed: 93 + i, seg: 5 }), {
      shell: 1,
      at: [0.05, -0.06, 0.05 - i * 0.05],
      rot: [1.1 + i * 0.15, 0.4 - i * 0.4, 0],
      mirror: true,
    })
  return k
}

function abdomen(): Kit {
  const k = new Kit()
  for (let i = 0; i < 4; i++) {
    const r = 0.085 - Math.abs(i - 1.2) * 0.014
    k.add(blob(r, r * 0.9, 0.06, 0.04, 6, 96 + i), { shell: 1, at: [0, 0, -0.06 - i * 0.065] })
  }
  k.add(blob(0.07, 0.065, 0.13, 0.05, 6, 100), { glow: 0.8, crack: 1, at: [0, -0.015, -0.15] })
  k.add(horn(0.1, 0.018, 0.2, 1, 5), { shell: 1, at: [0, -0.01, -0.3], rot: [-Math.PI / 2 - 0.2, 0, 0] })
  return k
}

function wing(): Kit {
  const g = new SphereGeometry(1, 14, 6)
  warp(g, (p) => {
    // swept back and narrow toward the tip
    const x = Math.max(0, p.x)
    p.z -= x * 0.35
    p.z *= 1 - x * 0.35
  })
  g.scale(0.17, 0.006, 0.05)
  g.translate(0.17, 0, 0)
  const k = new Kit()
  k.add(g, { glow: 0.12, crack: 0.6 })
  k.add(horn(0.3, 0.006, 0, 1, 4), { shell: 1, at: [0.0, 0.004, 0.02], rot: [0, 0, -Math.PI / 2 + 0.08] })
  return k
}

export function swarmRig(models?: Models): Rig {
  const mandible = new Kit()
    .add(limb(0.1, 0.02, 0.008, { claw: 0.6, seed: 101, seg: 5 }), { shell: 1, rot: [0, 0, -Math.PI / 2] })
    .build()
  const parts = [
    { geometry: anatomy(models, 'swarm', body).build(), count: 1 },
    { geometry: abdomen().build(), count: 1 },
    { geometry: wing().build(), count: 4 },
    { geometry: mandible, count: 2 },
  ]
  const C = new Matrix4()
  return {
    nominalRadius: 0.45,
    detail: 4,
    strideLen: 1,
    parts,
    pose(ctx: PoseCtx, out: Matrix4[][]): void {
      const t = ctx.t
      const c = ctx.charge
      const r = ctx.recoil
      const s = ctx.seed * 29
      const dive = clamp01(c * 1.3) * (1 - r)
      const weave = Math.sin(t * 4.3 + s) * 0.05 + Math.sin(t * 7.1 + s * 2) * 0.025
      const y =
        HOVER +
        Math.sin(t * 5.2 + s) * 0.05 +
        Math.sin(t * 1.7 + s) * 0.06 -
        dive * 0.3 +
        r * 0.15 -
        ctx.death * 0.75
      const fast = clamp01(ctx.speed / 4)
      const pitch = ctx.dirZ * (0.2 + 0.35 * fast) * ctx.move + dive * 0.55 - r * 0.4 + ctx.death * 0.9
      const roll =
        -ctx.dirX * 0.4 * ctx.move - ctx.turn * 0.12 + Math.sin(t * 3.1 + s) * 0.08 + ctx.death * 1.4
      trs(C, weave, y, dive * 0.12 - r * 0.1, pitch, Math.sin(t * 2.3 + s) * 0.12, roll)
      at(out, 0)[0]?.copy(C)
      // abdomen pumps and curls under when diving
      const pump = 1 + Math.sin(t * 9 + s) * 0.06
      child(
        at(at(out, 1), 0),
        C,
        0,
        0,
        -0.08,
        -0.15 - dive * 0.5 + Math.sin(t * 2.6 + s) * 0.1,
        Math.sin(t * 3.4 + s) * 0.12,
        0,
        1,
        pump,
        1 + (pump - 1) * 0.5,
      )
      // wings: fast, slightly phase-shifted pairs
      const wings = at(out, 2)
      const hz = 42 + ctx.seed * 6 + c * 10
      for (let i = 0; i < 4; i++) {
        const side = i % 2 === 0 ? 1 : -1
        const rear = i >= 2
        const flap = Math.sin(t * hz + (rear ? 0.9 : 0)) * (ctx.death > 0 ? 1 - ctx.death : 1)
        child(
          at(wings, i),
          C,
          0.06 * side,
          0.07,
          rear ? -0.04 : 0.03,
          0,
          side * (rear ? 0.35 : -0.1),
          // the left pair is the right wing rolled half a turn, keeping its sweep
          side > 0 ? 0.2 + flap * 0.85 : Math.PI - 0.2 - flap * 0.85,
        )
      }
      const jaws = at(out, 3)
      const open = 0.15 + c * 0.9 + Math.max(0, Math.sin(t * 14 + s)) * 0.15 - r * 0.6
      child(at(jaws, 0), C, 0.03, -0.03, 0.19, 0.2, open, 0)
      child(at(jaws, 1), C, -0.03, -0.03, 0.19, 0.2, -open, Math.PI)
    },
  }
}
