// Predator body replacements (rig-local coordinates, +Y up, +Z forward).
//  crawler — armoured scorpion-beetle: arrowhead carapace, keel, dorsal lens (parts[0])
//  brute   — siege bull: domed hump, rear crest, shoulder horns, hump reactor  (parts[0])
//  reaper  — hooded mantis-wraith: hunched shield, swept horns, spine lens     (parts[0])
//  swarm   — dart hornet: thorax shield with a single glowing sigil            (parts[0])
// Sockets and pivots follow src/render/monsters/{crawler,brute,reaper,swarm}.ts
// so the original pose() animation drives these unchanged.

export default function build(kit) {
  const { part, loft, rod } = kit

  const both = (f) => {
    f(1)
    f(-1)
  }

  /** ellipsoid as a loft along Z */
  function ell(fin, c, r, n = 5, seg = 8, power = 1) {
    const s = []
    for (let i = 0; i < n; i++) {
      const th = Math.PI - 0.2 - ((Math.PI - 0.4) * i) / (n - 1)
      const k = Math.sin(th)
      s.push([c[0], c[1], c[2] + r[2] * Math.cos(th), Math.max(0.003, r[0] * k), Math.max(0.003, r[1] * k)])
    }
    loft(fin, s, seg, 0, power)
  }

  /** curved tapering horn: chain of conical rods */
  function horn(fin, p0, dir, len, r, bend = [0, 0, 0], n = 2, sides = 5, tip = 0.008) {
    let prev = p0
    for (let k = 1; k <= n; k++) {
      const t = k / n
      const p = [0, 1, 2].map((i) => p0[i] + dir[i] * len * t + bend[i] * len * t * t)
      rod(fin, prev, p, Math.max(tip, r * (1 - (k - 1) / n)), Math.max(tip, r * (1 - t)), sides)
      prev = p
    }
  }

  // ================================================================== crawler
  {
    part('crawler')
    const H = 0.34
    // soft segmented underbody, reaching the tail socket at z -0.72
    ell('flesh', [0, H, -0.1], [0.2, 0.13, 0.58], 4, 8)
    // arrowhead carapace: broad at the shoulders, tapering to the tail
    loft(
      'shell',
      [
        [0, 0.42, -0.72, 0.07, 0.03],
        [0, 0.47, -0.4, 0.26, 0.055],
        [0, 0.5, 0.0, 0.35, 0.06],
        [0, 0.48, 0.28, 0.27, 0.05],
        [0, 0.44, 0.5, 0.11, 0.03],
      ],
      10,
      0,
      0.6,
    )
    // dorsal lens in a raised collar
    ell('rim', [0, 0.555, 0.02], [0.13, 0.035, 0.19], 4, 6)
    ell('core', [0, 0.58, 0.02], [0.085, 0.035, 0.14], 4, 6)
    // spined keel running back from the lens
    loft(
      'shell',
      [
        [0, 0.49, -0.64, 0.02, 0.03],
        [0, 0.54, -0.4, 0.035, 0.07],
        [0, 0.55, -0.16, 0.025, 0.05],
      ],
      4,
    )
    // three bold flank blades a side, swept back
    both((s) => {
      for (const [z, w, y, l] of [
        [0.22, 0.24, 0.48, 0.2],
        [-0.04, 0.3, 0.5, 0.24],
        [-0.32, 0.22, 0.47, 0.2],
      ])
        horn('shell', [w * s, y, z], [0.8 * s, -0.12, -0.58], l, 0.045, [0, 0, -0.2], 1, 4)
    })
    // wedge head with forward horns and twin eyes
    ell('shell', [0, H + 0.02, 0.48], [0.15, 0.1, 0.18], 4, 8)
    both((s) => {
      horn('shell', [0.07 * s, H + 0.07, 0.52], [0.35 * s, 0.25, 0.9], 0.2, 0.03, [0, -0.2, 0], 1, 4)
      ell('vein', [0.075 * s, H + 0.06, 0.6], [0.035, 0.03, 0.035], 3, 5)
    })
  }

  // ==================================================================== brute
  {
    part('brute')
    const H = 1.0
    ell('flesh', [0, H, -0.02], [0.5, 0.44, 0.6], 4, 10)
    // domed hump, wide over the shoulders
    loft(
      'shell',
      [
        [0, H + 0.15, -0.62, 0.35, 0.18],
        [0, H + 0.3, -0.3, 0.6, 0.3],
        [0, H + 0.38, 0.1, 0.72, 0.34],
        [0, H + 0.3, 0.45, 0.6, 0.26],
        [0, H + 0.18, 0.62, 0.36, 0.14],
      ],
      12,
      0,
      0.8,
    )
    // reactor window on the hump
    ell('rim', [0, H + 0.7, -0.02], [0.23, 0.06, 0.3], 4, 8)
    ell('core', [0, H + 0.73, -0.02], [0.16, 0.06, 0.22], 4, 8)
    // rear crest
    loft(
      'shell',
      [
        [0, H + 0.36, -0.68, 0.03, 0.06],
        [0, H + 0.56, -0.46, 0.07, 0.14],
        [0, H + 0.62, -0.3, 0.04, 0.08],
      ],
      4,
    )
    // shoulder horns sweeping up and back: a V from above
    both((s) => {
      horn('shell', [0.52 * s, H + 0.5, 0.3], [0.55 * s, 0.45, -0.7], 0.65, 0.11, [0.1 * s, 0, -0.2], 2, 6)
      // hip plates
      ell('basalt', [0.36 * s, H - 0.12, -0.42], [0.16, 0.16, 0.18], 3, 6)
    })
    // chest heart under the hump lip
    ell('vein', [0, H - 0.05, 0.52], [0.18, 0.2, 0.12], 3, 8)
    // low tusked head
    ell('shell', [0, H, 0.78], [0.26, 0.2, 0.26], 4, 8)
    both((s) => {
      horn('shell', [0.16 * s, H - 0.08, 0.92], [0.45 * s, 0.15, 0.85], 0.42, 0.065, [0, 0.4, 0], 2, 5)
      ell('vein', [0.12 * s, H + 0.075, 0.943], [0.048, 0.033, 0.052], 3, 5)
    })
  }

  // =================================================================== reaper
  {
    part('reaper')
    const H = 0.92
    ell('flesh', [0, H, -0.04], [0.15, 0.12, 0.14], 4, 8)
    rod('flesh', [0, H + 0.02, -0.02], [0, H + 0.4, 0.1], 0.07, 0.09, 6)
    ell('flesh', [0, H + 0.44, 0.14], [0.2, 0.18, 0.22], 4, 8)
    // hunched dorsal shield
    loft(
      'shell',
      [
        [0, H + 0.4, -0.18, 0.08, 0.05],
        [0, H + 0.56, -0.02, 0.22, 0.1],
        [0, H + 0.62, 0.16, 0.28, 0.115],
        [0, H + 0.66, 0.34, 0.2, 0.1],
      ],
      10,
      0,
      0.7,
    )
    // spine lens
    ell('rim', [0, H + 0.74, 0.1], [0.09, 0.04, 0.2], 4, 8)
    ell('core', [0, H + 0.77, 0.1], [0.06, 0.04, 0.16], 4, 8)
    // rear spine
    rod('shell', [0, H + 0.52, -0.06], [0, H + 0.62, -0.34], 0.045, 0.01, 4)
    // cowl, pauldrons and swept horns
    ell('shell', [0, H + 0.68, 0.38], [0.15, 0.13, 0.2], 5, 8)
    ell('vein', [0, H + 0.66, 0.56], [0.1, 0.02, 0.03], 3, 6)
    both((s) => {
      ell('shell', [0.22 * s, H + 0.58, 0.18], [0.1, 0.07, 0.12], 3, 6)
      horn('shell', [0.08 * s, H + 0.76, 0.34], [0.35 * s, 0.3, -0.9], 0.55, 0.05, [0, -0.25, 0], 2, 5)
    })
  }

  // ==================================================================== swarm
  {
    part('swarm')
    ell('flesh', [0, 0, 0], [0.09, 0.08, 0.11], 5, 8)
    // dorsal shield carrying the sigil
    loft(
      'shell',
      [
        [0, 0.05, -0.1, 0.05, 0.025],
        [0, 0.07, 0.0, 0.1, 0.04],
        [0, 0.065, 0.1, 0.07, 0.03],
      ],
      8,
      0,
      0.7,
    )
    ell('core', [0, 0.105, 0.0], [0.04, 0.025, 0.065], 4, 8)
    // head with big compound eyes and swept antennae
    ell('shell', [0, 0.01, 0.15], [0.07, 0.06, 0.06], 4, 8)
    both((s) => {
      ell('vein', [0.05 * s, 0.025, 0.165], [0.035, 0.04, 0.04], 3, 6)
      horn('shell', [0.025 * s, 0.05, 0.16], [0.3 * s, 0.55, -0.78], 0.14, 0.012, [0, -0.3, 0], 1, 4, 0.003)
    })
  }
}
