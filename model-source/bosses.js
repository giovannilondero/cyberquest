// Boss body replacements (rig-local coordinates, +Y up, +Z forward).
//  rain0   — Tidecaller carapace, face and eye stalks         (parts[0])
//  lava0   — Magma Colossus torso, plates, head and tail       (parts[0])
//  forest0 — Brood Matriarch cephalothorax                     (parts[0])
//  forest1 — Brood Matriarch egg-sac abdomen, pivot-local      (parts[1])
//  abyss0  — Void Sovereign eye, faces +Z                      (parts[0])
//  abyss1  — Void Sovereign crown mantle, around +Y            (parts[1])
// Pivots and silhouettes follow src/render/monsters/bosses.ts so the
// original pose() animation drives these unchanged.

export default function build(kit) {
  const { part, box, cylinder, loft, rod, mesh } = kit

  // ---------------------------------------------------------------- helpers
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const both = (f) => {
    f(1)
    f(-1)
  }

  /** ellipsoid as a loft along Z */
  function ell(fin, c, r, n = 6, seg = 10, power = 1, bevel = 0) {
    const s = []
    for (let i = 0; i < n; i++) {
      const th = Math.PI - 0.14 - ((Math.PI - 0.28) * i) / (n - 1)
      const k = Math.sin(th)
      s.push([c[0], c[1], c[2] + r[2] * Math.cos(th), Math.max(0.004, r[0] * k), Math.max(0.004, r[1] * k)])
    }
    loft(fin, s, seg, bevel, power)
  }

  /** curved tapering horn: chain of conical rods */
  function horn(fin, p0, dir, len, r, bend = [0, 0, 0], n = 3, sides = 6, tip = 0.012) {
    let prev = p0
    for (let k = 1; k <= n; k++) {
      const t = k / n
      const p = [
        p0[0] + dir[0] * len * t + bend[0] * len * t * t,
        p0[1] + dir[1] * len * t + bend[1] * len * t * t,
        p0[2] + dir[2] * len * t + bend[2] * len * t * t,
      ]
      const r0 = Math.max(tip, r * (1 - (k - 1) / n))
      const r1 = Math.max(tip, r * (1 - t))
      rod(fin, prev, p, r0, r1, sides)
      prev = p
    }
  }

  /** closed mesh whose faces are oriented away from a per-face reference point */
  function solid(fin, verts, faces, refs, bevel = 0) {
    const out = faces.map((f, i) => {
      const a = verts[f[0]]
      const b = verts[f[1]]
      const c = verts[f[2]]
      const nrm = cross(sub(b, a), sub(c, a))
      let cx = [0, 0, 0]
      for (const j of f) cx = add(cx, verts[j])
      cx = cx.map((v) => v / f.length)
      return dot(nrm, sub(cx, refs[i])) < 0 ? f.slice().reverse() : f
    })
    mesh(fin, verts, out, bevel)
  }

  /**
   * Arched band: an elliptic arc of thickness t, extruded `hw` either side.
   * axis 'z': arc in XY (angle from +Y toward +X), extruded along Z.
   * axis 'x': arc in ZY (angle from +Y toward +Z), extruded along X.
   */
  function arch(fin, axis, c, rx, ry, t, a0, a1, hw, n = 8, bevel = 0) {
    const P = (a, r1, r2, w) => {
      const u = r1 * Math.sin(a)
      const v = r2 * Math.cos(a)
      return axis === 'z' ? [c[0] + u, c[1] + v, c[2] + w] : [c[0] + w, c[1] + v, c[2] + u]
    }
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
      const o = i * 4
      const q = o + 4
      const ref = mid[i].map((v, k) => (v + mid[i + 1][k]) / 2)
      for (let e = 0; e < 4; e++) {
        const e1 = (e + 1) % 4
        faces.push([o + e, o + e1, q + e1, q + e])
        refs.push(ref)
      }
    }
    faces.push([0, 1, 2, 3])
    refs.push(mid[1])
    const L = n * 4
    faces.push([L, L + 1, L + 2, L + 3])
    refs.push(mid[n - 1])
    solid(fin, verts, faces, refs, bevel)
  }

  /**
   * Revolve a closed profile loop [[r, h], ...] around an axis through c.
   * axis 'y' (default) or 'z'.
   */
  function revolve(fin, c, prof, n = 24, axis = 'y', twist = 0) {
    const P = (r, h, a) => {
      const x = r * Math.cos(a)
      const s = r * Math.sin(a)
      return axis === 'y' ? [c[0] + x, c[1] + h, c[2] + s] : [c[0] + x, c[1] + s, c[2] + h]
    }
    let cr = 0
    let ch = 0
    for (const p of prof) {
      cr += p[0] / prof.length
      ch += p[1] / prof.length
    }
    const m = prof.length
    const verts = []
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + twist
      for (const p of prof) verts.push(P(p[0], p[1], a))
    }
    const faces = []
    const refs = []
    for (let i = 0; i < n; i++) {
      const i1 = (i + 1) % n
      const am = ((i + 0.5) / n) * Math.PI * 2 + twist
      const ref = P(cr * Math.cos(Math.PI / n), ch, am)
      for (let j = 0; j < m; j++) {
        const j1 = (j + 1) % m
        faces.push([i * m + j, i1 * m + j, i1 * m + j1, i * m + j1])
        refs.push(ref)
      }
    }
    solid(fin, verts, faces, refs)
  }

  // ===================================================================== rain
  // Tidecaller: layered storm-crab carapace, serrated rim, stalked eyes.
  {
    part('rain0')
    const H = 1.25
    // soft underbody
    ell('flesh', [0, H - 0.12, -0.1], [1.6, 0.5, 1.25], 7, 14)
    // main carapace: a broad rounded slab, wide at the shoulders
    {
      const s = []
      const n = 9
      for (let i = 0; i < n; i++) {
        const th = Math.PI - 0.12 - ((Math.PI - 0.24) * i) / (n - 1)
        const k = Math.sin(th)
        const z = -0.1 + 1.55 * Math.cos(th)
        s.push([0, H + 0.24 + 0.05 * k, z, 2.0 * Math.pow(k, 0.7), 0.4 * Math.pow(k, 0.6)])
      }
      loft('shell', s, 18, 0.02, 0.75)
    }
    // terraced dorsal tiers, each a stepped ridge
    const tiers = [
      [1.45, 0.17, H + 0.52, -1.25, 1.05, 'shell'],
      [0.95, 0.13, H + 0.66, -1.0, 0.75, 'shell'],
      [0.48, 0.1, H + 0.78, -0.85, 0.55, 'rim'],
    ]
    for (const [w, h, y, z0, z1, fin] of tiers) {
      const s = []
      const n = 6
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1)
        const k = Math.sin(0.25 + u * (Math.PI - 0.5))
        s.push([0, y + 0.04 * k - 0.05 * (1 - u), z0 + (z1 - z0) * u, w * Math.pow(k, 0.6), h * k])
      }
      loft(fin, s, 14, 0.015, 0.55)
    }
    // spinal keel with growth notches
    for (let i = 0; i < 6; i++) {
      const z = 0.55 - i * 0.3
      box('shell', [0, H + 0.845 - Math.abs(i - 2) * 0.038, z], [0.12, 0.22, 0.22], 0.025, [-0.35, 0, 0])
    }
    // transverse ridges arching across the carapace
    for (let k = 0; k < 4; k++) {
      const z = 0.85 - k * 0.6
      const w = 1.85 - Math.abs(k - 1.3) * 0.25
      const pts = []
      for (let j = 0; j <= 4; j++) {
        const x = -w + (2 * w * j) / 4
        const yy = H + 0.28 + 0.38 * Math.sqrt(Math.max(0, 1 - (x / (w + 0.15)) ** 2))
        pts.push([x, yy, z - 0.06 * Math.abs(x)])
      }
      for (let j = 0; j < 4; j++) rod('shell', pts[j], pts[j + 1], 0.045, 0.045, 5)
    }
    // vent slits of exposed charged tissue
    both((s) => {
      for (const z of [0.2, -0.35]) ell('core', [0.92 * s, H + 0.6, z], [0.07, 0.035, 0.36], 5, 6)
    })
    ell('vein', [0, H + 0.82, -0.27], [0.4, 0.035, 0.06], 4, 6)
    // serrated rim
    for (let i = 0; i < 11; i++) {
      const a = -1.25 + (i / 10) * 2.5
      const l = 0.32 + 0.1 * (i % 2)
      const b = [Math.sin(a) * 1.85, H + 0.2, Math.cos(a) * 1.38 - 0.1]
      horn('shell', b, [Math.sin(a), -0.12, Math.cos(a)], l, 0.09, [0, -0.15, 0], 2, 5)
    }
    both((s) => {
      for (let i = 0; i < 4; i++) {
        const a = Math.PI - 0.3 - i * 0.2
        horn(
          'shell',
          [(0.45 + i * 0.18) * s, H + 0.17, -1.45 + i * 0.05],
          [Math.sin(a) * s, 0.05, Math.cos(a)],
          0.38,
          0.08,
          [0, 0.2, 0],
          2,
          5,
        )
      }
    })
    // coil sockets (the tesla coils mount here)
    both((s) => {
      for (const [x, y, z] of [
        [0.6, H + 0.66, 0.35],
        [1.05, H + 0.46, -0.25],
        [0.45, H + 0.66, -0.75],
      ])
        cylinder('rim', [x * s, y, z], 0.17, 0.14, 'y', 10, 0.02, [0, 0, -0.35 * s])
    })
    // face: brow ridge, mouth, mouthparts, mandibles
    loft(
      'shell',
      [
        [0, H + 0.3, 1.05, 0.7, 0.14],
        [0, H + 0.34, 1.3, 0.75, 0.16],
        [0, H + 0.28, 1.5, 0.6, 0.1],
      ],
      12,
      0.015,
      0.6,
    )
    ell('flesh', [0, H - 0.08, 1.25], [0.6, 0.28, 0.32], 6, 12)
    for (let i = 0; i < 4; i++) {
      const x = -0.27 + i * 0.18
      horn('shell', [x, H - 0.18, 1.42], [0, -0.6, 0.8], 0.3, 0.05, [0, -0.3, -0.1], 2, 5)
    }
    both((s) => {
      horn('shell', [0.34 * s, H + 0.12, 1.25], [0.15 * s, -0.75, 0.65], 0.6, 0.07, [0, 0, 0.3], 3, 6)
      // eye stalk + lensed eye with a dark pupil and armoured hood
      rod('shell', [0.36 * s, H + 0.3, 1.32], [0.45 * s, H + 0.56, 1.48], 0.07, 0.05, 6)
      ell('core', [0.45 * s, H + 0.62, 1.53], [0.1, 0.1, 0.1], 6, 10)
      ell('flesh', [0.45 * s, H + 0.62, 1.62], [0.025, 0.06, 0.03], 4, 6)
      box('shell', [0.45 * s, H + 0.72, 1.5], [0.24, 0.05, 0.2], 0.015, [0.35, 0, -0.2 * s])
      ell('core', [0.18 * s, H + 0.05, 1.55], [0.05, 0.05, 0.05], 5, 8)
    })
  }

  // ===================================================================== lava
  // Magma Colossus: obsidian scale-plates over a molten core, crowned head.
  {
    part('lava0')
    const H = 2.05
    // molten core (visible through plate gaps)
    ell('vein', [0, H - 0.05, 0], [1.25, 0.92, 1.7], 8, 14)
    // overlapping dorsal scale plates with keeled crests
    for (let i = 0; i < 5; i++) {
      const z = 1.05 - i * 0.52
      const y = H + 0.74 - Math.abs(i - 1.5) * 0.08
      const w = 1.08 - Math.abs(i - 1.5) * 0.08
      loft(
        'basalt',
        [
          [0, y - 0.16, z - 0.44, w * 0.9, 0.2],
          [0, y - 0.02, z - 0.2, w, 0.3],
          [0, y + 0.04, z + 0.12, w * 0.96, 0.28],
          [0, y, z + 0.34, w * 0.82, 0.18],
        ],
        14,
        0.03,
        0.55,
      )
      box('basalt', [0, y + 0.3, z - 0.02], [0.14, 0.16, 0.5], 0.03, [-0.2, 0, 0])
      // molten seam just behind each plate
      if (i > 0) rod('vein', [-w * 0.8, y + 0.12, z + 0.42], [w * 0.8, y + 0.12, z + 0.42], 0.035, 0.035, 5)
      both((s) => {
        // flank plate
        box('basalt', [1.08 * s, y - 0.5, z], [1.05, 0.34, 0.6], 0.05, [0.08, 0, -0.75 * s])
        box('basalt', [1.3 * s, y - 0.82, z - 0.08], [0.62, 0.22, 0.48], 0.04, [0.08, 0, -1.05 * s])
        // back spines curving rearward
        horn(
          'basalt',
          [0.42 * s, y + 0.18, z],
          [0.45 * s, 0.85, -0.25],
          0.55 + 0.12 * (i % 2),
          0.13,
          [0, -0.1, -0.35],
          3,
          6,
        )
      })
    }
    // shoulders
    both((s) => {
      loft(
        'basalt',
        [
          [1.05 * s, H + 0.1, 0.65, 0.45, 0.35],
          [1.12 * s, H + 0.28, 1.0, 0.55, 0.42],
          [1.08 * s, H + 0.2, 1.32, 0.42, 0.3],
        ],
        12,
        0.03,
        0.6,
      )
      horn('basalt', [1.3 * s, H + 0.5, 1.0], [0.6 * s, 0.7, 0.1], 0.5, 0.12, [0, 0.1, -0.3], 2, 6)
    })
    // head: heavy skull, layered brow, crown of swept horns, tusks
    ell('basalt', [0, H - 0.25, 1.85], [0.7, 0.52, 0.72], 7, 12, 1, 0)
    loft(
      'basalt',
      [
        [0, H + 0.02, 1.45, 0.7, 0.2],
        [0, H + 0.14, 1.85, 0.78, 0.24],
        [0, H + 0.08, 2.2, 0.62, 0.17],
        [0, H - 0.02, 2.42, 0.4, 0.1],
      ],
      14,
      0.025,
      0.55,
    )
    box('basalt', [0, H + 0.3, 1.9], [0.14, 0.14, 0.6], 0.03, [0.15, 0, 0])
    both((s) => {
      for (let i = 0; i < 4; i++) {
        const x = 0.2 + i * 0.17
        horn(
          'basalt',
          [x * s, H + 0.17, 1.95 - i * 0.12],
          [(0.35 + i * 0.15) * s, 0.75, -0.35],
          0.85 - i * 0.12,
          0.14 - i * 0.015,
          [0, -0.25, -0.5],
          3,
          6,
        )
      }
      horn('basalt', [0.45 * s, H - 0.38, 2.2], [0.2 * s, -0.05, 1], 0.9, 0.16, [0.1 * s, 0.55, 0], 3, 7)
      // eyes: narrow molten slits under the brow
      ell('core', [0.28 * s, H - 0.05, 2.43], [0.11, 0.04, 0.05], 5, 8)
      ell('core', [0.42 * s, H - 0.12, 2.3], [0.07, 0.03, 0.04], 4, 6)
    })
    ell('vein', [0, H - 0.5, 2.36], [0.34, 0.1, 0.2], 5, 10)
    box('basalt', [0, H - 0.68, 2.2], [0.6, 0.14, 0.42], 0.03, [0.2, 0, 0])
    // dragging tail
    {
      const s = []
      const n = 7
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1)
        const z = -3.3 + 1.9 * u
        const y = H - 1.55 + 1.4 * Math.pow(u, 0.8)
        s.push([0, y, z, 0.1 + 0.42 * u, 0.08 + 0.36 * u])
      }
      loft('basalt', s, 12, 0.02, 0.7)
      for (let i = 0; i < 5; i++) {
        const u = 0.15 + i * 0.18
        const z = -3.3 + 1.9 * u
        const y = H - 1.55 + 1.4 * Math.pow(u, 0.8) + (0.08 + 0.36 * u) * 0.9
        horn('basalt', [0, y, z], [0, 0.75, -0.65], 0.2 + 0.35 * u, 0.04 + 0.12 * u, [0, 0, -0.2], 2, 5)
        if (i % 2 === 0)
          rod('vein', [-(0.1 + 0.4 * u), y - 0.08, z], [0.1 + 0.4 * u, y - 0.08, z], 0.03, 0.03, 4)
      }
    }
  }

  // =================================================================== forest
  // Brood Matriarch: armoured cephalothorax and a banded, egg-laden abdomen.
  {
    part('forest0')
    const H = 1.55
    ell('flesh', [0, H, 0.2], [0.8, 0.48, 0.95], 7, 12)
    // carapace shield with radial ridges and a central fovea
    loft(
      'shell',
      [
        [0, H + 0.2, -0.65, 0.5, 0.12],
        [0, H + 0.3, -0.25, 0.85, 0.24],
        [0, H + 0.34, 0.3, 0.88, 0.28],
        [0, H + 0.3, 0.8, 0.7, 0.22],
        [0, H + 0.22, 1.1, 0.45, 0.14],
      ],
      16,
      0.02,
      0.7,
    )
    ell('vein', [0, H + 0.58, 0.15], [0.08, 0.03, 0.16], 4, 6)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8
      const p0 = [Math.sin(a) * 0.15, H + 0.535, 0.15 + Math.cos(a) * 0.2]
      const p1 = [Math.sin(a) * 0.78, H + 0.36, 0.25 + Math.cos(a) * 0.78]
      rod('shell', p0, p1, 0.045, 0.03, 5)
    }
    // dorsal spine rows
    both((s) => {
      for (let i = 0; i < 5; i++)
        horn(
          'shell',
          [0.26 * s, H + 0.52, 0.65 - i * 0.22],
          [0.35 * s, 0.7, -0.6],
          0.42 - i * 0.04,
          0.08,
          [0, -0.1, -0.2],
          2,
          5,
        )
    })
    // head capsule and crest
    ell('shell', [0, H - 0.1, 1.25], [0.54, 0.4, 0.55], 6, 12)
    loft(
      'shell',
      [
        [0, H + 0.14, 1.0, 0.5, 0.14],
        [0, H + 0.24, 1.28, 0.56, 0.18],
        [0, H + 0.18, 1.6, 0.42, 0.12],
      ],
      12,
      0.02,
      0.6,
    )
    // eight eyes in armoured sockets
    const eyes = [
      [0.17, H + 0.12, 1.72, 0.11],
      [0.38, H + 0.12, 1.55, 0.08],
      [0.11, H + 0.32, 1.6, 0.06],
      [0.3, H + 0.3, 1.45, 0.05],
    ]
    both((s) => {
      for (const [x, y, z, r] of eyes) {
        ell('shell', [x * s, y, z - r * 0.35], [r * 1.3, r * 1.3, r * 0.8], 4, 8)
        ell('core', [x * s, y, z], [r, r, r], 5, 8)
      }
      horn('shell', [0.28 * s, H + 0.35, 1.3], [0.35 * s, 0.65, -0.65], 0.6, 0.08, [0, 0.1, -0.3], 3, 6)
      // palps
      const a = [0.32 * s, H - 0.26, 1.49]
      const b = [0.5 * s, H - 0.5, 1.85]
      const c = [0.45 * s, H - 0.82, 2.0]
      rod('shell', a, b, 0.07, 0.055, 6)
      rod('shell', b, c, 0.055, 0.03, 6)
      horn('shell', c, [0, -0.3, 1], 0.2, 0.03, [0, 0, 0], 1, 5)
      // coxa sockets
      for (const [x, z] of [
        [0.62, 0.75],
        [0.72, 0.35],
        [0.72, -0.05],
        [0.62, -0.4],
      ])
        ell('shell', [x * s, H, z], [0.16, 0.14, 0.16], 4, 8)
    })
    // petiole
    ell('flesh', [0, H + 0.05, -0.75], [0.28, 0.24, 0.35], 5, 10)
    loft(
      'shell',
      [
        [0, H + 0.18, -1.0, 0.2, 0.1],
        [0, H + 0.24, -0.75, 0.26, 0.14],
        [0, H + 0.2, -0.5, 0.2, 0.1],
      ],
      10,
      0.015,
      0.6,
    )

    part('forest1')
    // egg sac (pivot-local: centre at 0, 0.2, -1.55)
    ell('flesh', [0, 0.2, -1.55], [1.32, 1.07, 1.7], 9, 16)
    // banded tergites arching over the top, flanks left open for the brood
    for (let i = 0; i < 7; i++) {
      const z = -0.3 - i * 0.4
      const u = (z + 1.55) / 1.7
      const k = Math.sqrt(Math.max(0.05, 1 - u * u))
      const rx = 1.32 * k + 0.02
      const ry = 0.9 * k + 0.02
      arch('shell', 'z', [0, 0.2 + 0.125 * k, z], rx, ry, 0.08, -1.25, 1.25, 0.17, 8, 0.015)
      // keel spike on each band
      if (i < 6)
        horn(
          'shell',
          [0, 0.2 + 0.125 * k + ry + 0.06, z],
          [0, 0.6, -0.8],
          0.22 + 0.06 * k,
          0.06,
          [0, 0, -0.1],
          2,
          5,
        )
      both((s) => {
        const a = 1.15
        const b = [s * (rx + 0.06) * Math.sin(a), 0.2 + 0.125 * k + (ry + 0.06) * Math.cos(a), z]
        horn('shell', b, [0.7 * s, -0.1, -0.7], 0.3, 0.05, [0, -0.2, 0], 2, 5)
      })
    }
    // vein lines between bands
    both((s) => {
      for (let i = 0; i < 3; i++) {
        const z0 = -0.6 - i * 0.8
        rod('vein', [1.1 * s, 0.1, z0], [1.05 * s, -0.05, z0 - 0.7], 0.025, 0.025, 4)
      }
    })
    // brood: glowing eggs bulging from the flanks
    both((s) => {
      for (let i = 0; i < 7; i++) {
        const a = 0.6 + i * 0.32
        const z = -0.7 - i * 0.24
        const r = 0.13 + 0.04 * (i % 3)
        ell('core', [s * Math.sin(a) * 1.22, 0.1 + Math.cos(a * 2.1) * 0.3, z], [r, r * 0.9, r * 1.1], 5, 8)
      }
    })
    // spinnerets
    ell('shell', [0, 0.05, -3.15], [0.26, 0.22, 0.18], 4, 10)
    both((s) => rod('shell', [0.08 * s, 0.05, -3.2], [0.12 * s, 0.0, -3.42], 0.06, 0.03, 5))
    ell('vein', [0, 0.05, -3.3], [0.06, 0.06, 0.06], 4, 6)
  }

  // ==================================================================== abyss
  // Void Sovereign: armoured eye and a bladed crown mantle.
  {
    part('abyss0')
    // eyeball, iris, pupil slit
    ell('vein', [0, 0, 0], [0.93, 0.93, 0.93], 11, 22)
    ell('core', [0, 0, 0.74], [0.6, 0.6, 0.24], 6, 24)
    revolve(
      'rim',
      [0, 0, 0.9],
      [
        [0.5, -0.18],
        [0.66, -0.18],
        [0.66, 0.03],
        [0.56, 0.03],
      ],
      24,
      'z',
    )
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      box('flesh', [Math.sin(a) * 0.36, Math.cos(a) * 0.36, 0.943], [0.035, 0.2, 0.063], 0, [0, 0, -a])
    }
    ell('flesh', [0, 0, 1.0], [0.08, 0.4, 0.05], 5, 8)
    // layered lid plates over top and bottom
    for (const sy of [1, -1]) {
      for (let k = 0; k < 3; k++) {
        const r = 0.899 + k * 0.06
        const a0 = sy > 0 ? -0.95 + k * 0.15 : Math.PI - 0.45 + k * 0.12
        const a1 = sy > 0 ? 0.62 - k * 0.22 : Math.PI + 0.95 - k * 0.15
        arch('shell', 'x', [0, 0, -0.05], r, r, 0.07, a0, a1, 0.9 - k * 0.17, 9, 0.012)
      }
    }
    // brow horns sweeping back
    both((s) => {
      horn('shell', [0.45 * s, 0.85, 0.35], [0.25 * s, 0.6, -0.75], 0.9, 0.12, [0.2 * s, 0, -0.2], 3, 6)
      horn('shell', [0.75 * s, 0.55, 0.2], [0.6 * s, 0.25, -0.75], 0.6, 0.09, [0.1 * s, -0.1, -0.2], 3, 6)
      horn('shell', [0.6 * s, -0.75, 0.25], [0.35 * s, -0.6, -0.7], 0.55, 0.08, [0, 0, -0.2], 2, 6)
    })

    part('abyss1')
    // ridged crown ring
    revolve(
      'shell',
      [0, 0, 0],
      [
        [1.08, -0.14],
        [1.36, -0.12],
        [1.46, -0.02],
        [1.4, 0.1],
        [1.24, 0.2],
        [1.12, 0.12],
      ],
      48,
    )
    revolve(
      'rim',
      [0, 0.2, 0],
      [
        [1.14, -0.04],
        [1.3, -0.04],
        [1.26, 0.06],
        [1.17, 0.06],
      ],
      36,
      'y',
      Math.PI / 36,
    )
    // thin inner light ring
    revolve(
      'core',
      [0, -0.12, 0],
      [
        [1.0, -0.03],
        [1.07, -0.03],
        [1.07, 0.03],
        [1.0, 0.03],
      ],
      30,
    )
    // radial blades and crest spikes
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const d = [Math.sin(a), 0, Math.cos(a)]
      const big = i % 2 === 0
      horn(
        'shell',
        [d[0] * 1.38, 0, d[2] * 1.38],
        [d[0], -0.08, d[2]],
        big ? 0.75 : 0.55,
        big ? 0.11 : 0.09,
        [0, big ? 0.35 : -0.2, 0],
        3,
        5,
      )
      const b = a + Math.PI / 12
      horn(
        'shell',
        [Math.sin(b) * 1.26, 0.22, Math.cos(b) * 1.26],
        [Math.sin(b) * 0.35, 1, Math.cos(b) * 0.35],
        0.32,
        0.06,
        [Math.sin(b) * 0.2, 0, Math.cos(b) * 0.2],
        2,
        5,
      )
    }
    // underside: veined bulb hung from ribs
    ell('vein', [0, -0.55, 0], [0.72, 0.38, 0.72], 7, 14)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      rod(
        'shell',
        [Math.sin(a) * 1.15, -0.12, Math.cos(a) * 1.15],
        [Math.sin(a) * 0.5, -0.62, Math.cos(a) * 0.5],
        0.06,
        0.04,
        5,
      )
    }
    ell('shell', [0, -0.92, 0], [0.22, 0.12, 0.22], 4, 10)
  }
}
