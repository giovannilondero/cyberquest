// Eclisse: hovering radial star-seraph. Its body is an eclipsed sun, a dark
// armoured orb ringed by a blazing corona and a thin diamond-ring crescent,
// with a crystalline spire trailing beneath. Two gyroscopic halos tumble
// around it, eight scimitar blade-wings orbit in two counter-rotating tiers
// and a loose ring of light shards drifts at the edge, so from above it reads
// as a spinning starburst. Charging folds the wings up into a closing bloom
// and spins everything faster; release flares the blades flat and wide.

import { Matrix4, OctahedronGeometry, SphereGeometry, type BufferGeometry } from 'three'
import { Kit, blob, horn, limb, plate, ring, warp } from './geometry.ts'
import { at, child, trs, type PoseCtx, type Rig } from './rig.ts'

const R = 2.45
const HOVER = 2.6
const WINGS = 8
const SHARDS = 12
const BLADE = 2.0

/** Flat scimitar blade in the XZ plane, root at z = 0, curving toward +X. */
function bladeGeo(len: number, w: number): BufferGeometry {
  const g = horn(len, w, 0, 0.16, 10)
    .rotateX(Math.PI / 2)
    .rotateZ(Math.PI / 2)
  return warp(g, (p) => {
    const t = Math.max(0, p.z / len)
    p.x = p.x * (1 + 0.6 * Math.sin(t * Math.PI)) + 0.45 * len * t * t
    p.y += 0.12 * len * t * t
  })
}

function sun(): Kit {
  const k = new Kit()
  // the eclipsed disc: a near-black armoured orb
  k.add(blob(0.9, 0.82, 0.9, 0.03, 2, 201, 28), { shell: 1, crack: 0.25 })
  k.add(plate(0.82, 0.22, 0.82, 0.1, 202), { shell: 1, at: [0, 0.62, 0] })
  // corona: bright rings hugging the rim plus radiant flares in the XZ plane
  k.add(ring(0.96, 0.07, Math.PI * 2, 48), { glow: 1 })
  k.add(ring(1.12, 0.025, Math.PI * 2, 48), { glow: 1, at: [0, 0.05, 0] })
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    const long = i % 2 === 0
    k.add(horn(long ? 0.75 : 0.42, long ? 0.09 : 0.06, 0, 0.3, 6).rotateX(Math.PI / 2), {
      glow: 1,
      at: [Math.sin(a) * 0.98, 0, Math.cos(a) * 0.98],
      rot: [0, a, 0],
    })
    k.add(new SphereGeometry(1, 6, 4), {
      glow: 0.9,
      at: [Math.sin(a) * 1.02, 0, Math.cos(a) * 1.02],
      scale: 0.05,
    })
  }
  // diamond-ring crescent breaking over the top of the disc
  k.add(ring(0.7, 0.05, 1.4, 20), { glow: 1, at: [0, 0.8, 0], rot: [0, 0.6, 0] })
  k.add(new SphereGeometry(1, 10, 8), { glow: 1, at: [0.5, 0.8, 0.49], scale: 0.1 })
  // seraph mask: a crown of six watching eyes around the upper hemisphere
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6
    k.add(new SphereGeometry(1, 8, 6), {
      glow: 1,
      at: [Math.sin(a) * 0.62, 0.5, Math.cos(a) * 0.62],
      scale: [0.08, 0.04, 0.08],
    })
  }
  // trailing crystal spire and its ribbed collar
  k.add(ring(0.55, 0.08, Math.PI * 2, 28), { shell: 1, at: [0, -0.62, 0] })
  k.add(horn(1.6, 0.32, 0, 1, 8), { shell: 1, crack: 0.8, at: [0, -0.6, 0], rot: [Math.PI, 0, 0] })
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4
    k.add(horn(0.8, 0.09, 0.25, 0.5, 6), {
      shell: 1,
      crack: 0.4,
      at: [Math.sin(a) * 0.35, -0.7, Math.cos(a) * 0.35],
      rot: [Math.PI - 0.35 * Math.cos(a), 0, 0.35 * Math.sin(a)],
    })
  }
  return k
}

function halo(): Kit {
  const k = new Kit()
  k.add(ring(1.55, 0.06, Math.PI * 2, 56), { shell: 1 })
  k.add(ring(1.55, 0.025, Math.PI * 2, 56), { glow: 1, at: [0, 0.06, 0] })
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    k.add(new OctahedronGeometry(0.11), {
      glow: 1,
      at: [Math.sin(a) * 1.55, 0, Math.cos(a) * 1.55],
      scale: [1, 1.6, 1],
    })
  }
  return k
}

function wing(): Kit {
  const k = new Kit()
  // armoured strut from the hub to the blade root
  k.add(limb(0.95, 0.12, 0.09, { spurs: 1, spurLen: 0.14, seed: 210 }), { shell: 1, crack: 0.3 })
  k.add(blob(0.18, 0.12, 0.2, 0.05, 5, 211), { shell: 1, at: [0, 0, 0.95] })
  k.add(bladeGeo(BLADE, 0.34), { shell: 1, at: [0, 0, 0.95] })
  // burning edge running along the cutting curve
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6
    const z = 0.95 + t * BLADE
    k.add(blob(0.05, 0.025, 0.2, 0.02, 6, 212 + i), {
      glow: 1,
      at: [0.45 * BLADE * t * t + 0.28 * Math.sin(t * Math.PI) + 0.05, 0.12 * BLADE * t * t, z],
      rot: [0, 0.9 * t, 0],
    })
  }
  k.add(new SphereGeometry(1, 8, 6), { glow: 1, at: [0, 0.08, 0.95], scale: 0.09 })
  return k
}

export function eclipseRig(): Rig {
  const parts = [
    { geometry: sun().build(), count: 1 },
    { geometry: halo().build(), count: 2 },
    { geometry: wing().build(), count: WINGS },
    {
      geometry: new Kit().add(new OctahedronGeometry(0.16), { glow: 1, scale: [0.7, 0.5, 1.6] }).build(),
      count: SHARDS,
    },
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
      const d = ctx.death
      const lean = 0.16 * ctx.move
      const y = HOVER + Math.sin(t * 1.1 + ctx.seed * 6) * 0.15 + c * 0.35 - r * 0.3 - d * 1.9
      trs(C, 0, y, 0, ctx.dirZ * lean + d * 0.5, 0, -ctx.dirX * lean + d * 0.3)
      const spin = t * (0.35 + c * 2.2) * (1 - d * 0.8) + ctx.seed * 6
      const pulse = 1 + c * 0.12 + r * 0.18 + Math.sin(t * (2 + c * 10)) * (0.02 + 0.04 * c)
      child(at(at(out, 0), 0), C, 0, 0, 0, 0, spin * 0.25, 0, pulse * (1 - d * 0.25))
      // tumbling gyroscopic halos
      const hs = at(out, 1)
      for (let i = 0; i < 2; i++) {
        const dir = i === 0 ? 1 : -1
        const s = (i === 0 ? 1 : 0.82) * (1 - c * 0.15 + r * 0.2)
        child(
          at(hs, i),
          C,
          0,
          0.1,
          0,
          0.9 * dir + Math.sin(t * 0.7 + i) * 0.25 + d * 0.6,
          spin * 0.8 * dir,
          Math.cos(t * 0.5 + i * 2) * 0.3,
          s,
        )
      }
      // two tiers of blade-wings orbiting in opposite directions
      const ws = at(out, 2)
      const bloom = c * (1 - r)
      for (let i = 0; i < WINGS; i++) {
        const tier = i % 2
        const dir = tier === 0 ? 1 : -1
        const a = (i / WINGS) * Math.PI * 2 + spin * 0.6 * dir
        const flutter = Math.sin(t * 2.1 + i * 1.7) * 0.06
        const buzz = c > 0.5 ? Math.sin(t * 45 + i) * 0.03 * c : 0
        child(at(ws, i), C, 0, tier === 0 ? 0.12 : -0.12, 0, 0, a, 0)
        at(ws, i).multiply(
          trs(
            M,
            0,
            0,
            0.7 - bloom * 0.25 + r * 0.45 + d * 1.2,
            -0.08 - bloom * 0.95 + r * 0.12 + flutter + buzz + d * 0.9,
            0,
            dir > 0 ? 0 : Math.PI,
            tier === 0 ? 1 : 0.82,
          ),
        )
      }
      // drifting shard ring
      const ss = at(out, 3)
      for (let i = 0; i < SHARDS; i++) {
        const a = (i / SHARDS) * Math.PI * 2 - spin * 0.35
        const rad = 3.0 - c * 0.9 + r * 0.6 + d * 0.8
        child(
          at(ss, i),
          C,
          Math.sin(a) * rad,
          Math.sin(t * 1.5 + i * 0.9) * 0.18 - d * 0.8 * (i % 3),
          Math.cos(a) * rad,
          Math.PI / 2,
          a + t * 2,
          0,
          (1 + c * 0.4) * (1 - d * 0.5),
        )
      }
    },
  }
}
