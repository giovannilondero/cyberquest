// Ranged monster body replacements (rig-local coordinates, +Y up, +Z forward).
//  spitter — thorax under the acid sac, forward V-crest     (parts[0])
//  mortar  — domed siege carapace with chimney collar      (parts[0])
//  sniper  — compact sensor body with swept twin fins      (parts[0])
//  wisp    — plasma nucleus, meridian cage, pinwheel crown (parts[0])
// Pivots and sockets follow src/render/monsters/{spitter,mortar,sniper,wisp}.ts
// so the original pose() animation drives these unchanged.

export default function build(kit) {
  const { part, loft, rod, mesh } = kit

  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const both = (f) => {
    f(1)
    f(-1)
  }

  /** ellipsoid as a loft along Z */
  function ell(fin, c, r, n = 6, seg = 10, power = 1) {
    const s = []
    for (let i = 0; i < n; i++) {
      const th = Math.PI - 0.14 - ((Math.PI - 0.28) * i) / (n - 1)
      const k = Math.sin(th)
      s.push([c[0], c[1], c[2] + r[2] * Math.cos(th), Math.max(0.004, r[0] * k), Math.max(0.004, r[1] * k)])
    }
    loft(fin, s, seg, 0, power)
  }

  /** curved tapering horn: chain of conical rods */
  function horn(fin, p0, dir, len, r, bend = [0, 0, 0], n = 2, sides = 4, tip = 0.01) {
    let prev = p0
    for (let k = 1; k <= n; k++) {
      const t = k / n
      const p = [0, 1, 2].map((j) => p0[j] + dir[j] * len * t + bend[j] * len * t * t)
      rod(fin, prev, p, Math.max(tip, r * (1 - (k - 1) / n)), Math.max(tip, r * (1 - t)), sides)
      prev = p
    }
  }

  /** closed mesh whose faces are oriented away from a per-face reference point */
  function solid(fin, verts, faces, refs) {
    const out = faces.map((f, i) => {
      const [a, b, c] = f.map((j) => verts[j])
      const nrm = cross(sub(b, a), sub(c, a))
      let cx = [0, 0, 0]
      for (const j of f) cx = add(cx, verts[j])
      cx = cx.map((v) => v / f.length)
      return dot(nrm, sub(cx, refs[i])) < 0 ? f.slice().reverse() : f
    })
    mesh(fin, verts, out)
  }

  /** arched band in XY (angle from +Y toward +X), extruded `hw` either side along Z */
  function arch(fin, c, rx, ry, t, a0, a1, hw, n = 8) {
    const P = (a, r1, r2, w) => [c[0] + r1 * Math.sin(a), c[1] + r2 * Math.cos(a), c[2] + w]
    const verts = []
    const mid = []
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n
      verts.push(P(a, rx, ry, -hw), P(a, rx + t, ry + t, -hw), P(a, rx + t, ry + t, hw), P(a, rx, ry, hw))
      mid.push(P(a, rx + t / 2, ry + t / 2, 0))
    }
    const faces = []
    const refs = []
    for (let i = 0; i < n; i++) {
      const ref = mid[i].map((v, k) => (v + mid[i + 1][k]) / 2)
      for (let e = 0; e < 4; e++) {
        const e1 = (e + 1) % 4
        faces.push([i * 4 + e, i * 4 + e1, i * 4 + 4 + e1, i * 4 + 4 + e])
        refs.push(ref)
      }
    }
    faces.push([0, 1, 2, 3])
    refs.push(mid[1])
    faces.push([n * 4, n * 4 + 1, n * 4 + 2, n * 4 + 3])
    refs.push(mid[n - 1])
    solid(fin, verts, faces, refs)
  }

  /** revolve a closed profile loop [[r, h], ...] around +Y through c */
  function revolve(fin, c, prof, n = 14) {
    const P = (r, h, a) => [c[0] + r * Math.cos(a), c[1] + h, c[2] + r * Math.sin(a)]
    let cr = 0
    let ch = 0
    for (const p of prof) {
      cr += p[0] / prof.length
      ch += p[1] / prof.length
    }
    const m = prof.length
    const verts = []
    for (let i = 0; i < n; i++) for (const p of prof) verts.push(P(p[0], p[1], (i / n) * Math.PI * 2))
    const faces = []
    const refs = []
    for (let i = 0; i < n; i++) {
      const i1 = (i + 1) % n
      const ref = P(cr * Math.cos(Math.PI / n), ch, ((i + 0.5) / n) * Math.PI * 2)
      for (let j = 0; j < m; j++) {
        const j1 = (j + 1) % m
        faces.push([i * m + j, i1 * m + j, i1 * m + j1, i * m + j1])
        refs.push(ref)
      }
    }
    solid(fin, verts, faces, refs)
  }

  // ================================================================== spitter
  // Hunched thorax: smooth carapace, a forward-pointing V of rim blades
  // framing one long glowing dorsal slit. The acid sac covers the rear.
  {
    part('spitter')
    const H = 0.56
    ell('flesh', [0, H - 0.02, 0.08], [0.25, 0.17, 0.33], 4, 6)
    ell('shell', [0, H + 0.08, 0.08], [0.29, 0.13, 0.36], 5, 10, 0.7)
    both((s) => {
      loft(
        'rim',
        [
          [0.21 * s, H + 0.15, -0.12, 0.025, 0.03],
          [0.16 * s, H + 0.24, 0.02, 0.035, 0.08],
          [0.1 * s, H + 0.25, 0.16, 0.03, 0.07],
          [0.05 * s, H + 0.2, 0.3, 0.02, 0.03],
        ],
        6,
        0,
        0.6,
      )
      // shoulder spurs
      horn('shell', [0.2 * s, H + 0.1, 0.22], [0.8 * s, 0.3, 0.45], 0.2, 0.045, undefined, 1)
      // hip pads
      ell('shell', [0.24 * s, H + 0.02, 0.22], [0.09, 0.06, 0.09], 4, 6)
      ell('shell', [0.22 * s, H + 0.01, -0.16], [0.1, 0.06, 0.1], 4, 6)
    })
    ell('core', [0, H + 0.2, 0.1], [0.07, 0.04, 0.17], 5, 6)
    // neck collar
    ell('basalt', [0, H + 0.12, 0.32], [0.14, 0.1, 0.08], 4, 6)
  }

  // =================================================================== mortar
  // Squat tortoise dome over a flared basalt skirt, ringed chimney collar,
  // a heavy brow ridge and one broad glowing crescent ahead of the chimney.
  {
    part('mortar')
    const H = 0.6
    ell('flesh', [0, H - 0.06, 0], [0.5, 0.2, 0.6], 4, 6)
    ell('basalt', [0, H + 0.02, -0.02], [0.7, 0.06, 0.78], 5, 12)
    ell('shell', [0, H + 0.08, -0.02], [0.6, 0.3, 0.68], 6, 12)
    revolve(
      'rim',
      [0, H + 0.34, -0.06],
      [
        [0.2, -0.08],
        [0.31, -0.06],
        [0.3, 0.04],
        [0.21, 0.06],
      ],
      12,
    )
    arch('basalt', [0, H + 0.08, 0.45], 0.41, 0.2, 0.07, -1.3, 1.3, 0.05, 8)
    ell('core', [0, H + 0.33, 0.28], [0.17, 0.04, 0.09], 4, 8)
    // skirt spikes
    both((s) => {
      for (const a of [0.7, 1.6, 2.4]) {
        const d = [Math.sin(a) * s, -0.05, Math.cos(a)]
        horn('shell', [d[0] * 0.58, H + 0.02, d[2] * 0.64], d, 0.22, 0.055, undefined, 1)
      }
    })
  }

  // =================================================================== sniper
  // Lean armoured body with twin swept-back fins rising into a tail spine,
  // a single long glowing stripe running between them.
  {
    part('sniper')
    const H = 0.78
    ell('flesh', [0, H, -0.02], [0.2, 0.13, 0.27], 4, 6)
    ell('shell', [0, H + 0.06, -0.04], [0.23, 0.1, 0.3], 5, 8, 0.7)
    both((s) => {
      loft(
        'rim',
        [
          [0.13 * s, H + 0.34, -0.44, 0.015, 0.03],
          [0.12 * s, H + 0.25, -0.3, 0.025, 0.07],
          [0.09 * s, H + 0.15, -0.12, 0.025, 0.06],
          [0.07 * s, H + 0.1, 0, 0.02, 0.03],
        ],
        6,
        0,
        0.6,
      )
      for (const z of [0.14, -0.14]) ell('basalt', [0.16 * s, H - 0.04, z], [0.07, 0.06, 0.07], 4, 6)
    })
    ell('core', [0, H + 0.14, -0.08], [0.06, 0.035, 0.14], 5, 6)
    horn('shell', [0, H + 0.04, -0.26], [0, -0.25, -1], 0.42, 0.05, [0, 0.15, 0], 3, 5)
    ell('basalt', [0, H + 0.1, 0.2], [0.09, 0.06, 0.07], 4, 6)
  }

  // ===================================================================== wisp
  // Plasma nucleus in a five-bar cage, capped top and bottom, crowned by a
  // swept pinwheel of blades that reads as a spinning star from above.
  {
    part('wisp')
    ell('core', [0, 0, 0], [0.15, 0.15, 0.15], 6, 10)
    ell('shell', [0, -0.17, 0], [0.11, 0.05, 0.11], 4, 8)
    ell('shell', [0, 0.18, 0], [0.1, 0.05, 0.1], 4, 8)
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      const [sx, cz] = [Math.sin(a), Math.cos(a)]
      const mid = [sx * 0.19, 0, cz * 0.19]
      rod('basalt', [sx * 0.07, -0.17, cz * 0.07], mid, 0.022, 0.026, 4)
      rod('basalt', mid, [sx * 0.07, 0.18, cz * 0.07], 0.026, 0.022, 4)
      const b = a + Math.PI / 5
      const d = [Math.sin(b), -0.35, Math.cos(b)]
      horn('rim', [d[0] * 0.05, 0.2, d[2] * 0.05], d, 0.32, 0.04, [
        Math.cos(b) * 0.5,
        0.15,
        -Math.sin(b) * 0.5,
      ])
    }
  }
}
