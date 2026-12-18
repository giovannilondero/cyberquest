// Cyberquest weapon set: eight original hard-surface industrial weapons.
// Weapon space: origin at the pistol grip centre, +Y up, +Z along the bore.
// Muzzle and grip anchors match WEAPONS in src/render/mech/weapons.ts.
export default function build(kit) {
  const { part, box, cylinder, loft, rod, mesh } = kit
  const T = 0.26 // pistol grip rake
  const B = 0.006 // standard hard-edge bevel

  // Hollow tube along Z (true recessed bore): outer/inner walls + end rings.
  function tube(f, x, y, zFront, ro, ri, len, seg = 12) {
    const v = []
    const zb = zFront - len
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2
      const c = Math.cos(a)
      const s = Math.sin(a)
      v.push([x + c * ro, y + s * ro, zb], [x + c * ro, y + s * ro, zFront])
      v.push([x + c * ri, y + s * ri, zb], [x + c * ri, y + s * ri, zFront])
    }
    const f4 = []
    for (let i = 0; i < seg; i++) {
      const a = i * 4
      const b = ((i + 1) % seg) * 4
      f4.push([a, b, b + 1, a + 1]) // outer
      f4.push([a + 2, a + 3, b + 3, b + 2]) // inner (faces axis)
      f4.push([a + 1, b + 1, b + 3, a + 3]) // front ring
      f4.push([a, a + 2, b + 2, b]) // rear ring
    }
    mesh(f, v, f4, 0)
  }
  // Muzzle: hollow sleeve plus dark core recessed `depth` behind the face.
  function bore(f, x, y, z, ro, ri, len, depth = 0.03, seg = 12) {
    if (depth <= 0 || depth >= len || ri <= 0 || ri >= ro) throw new RangeError('Invalid bore')
    tube(f, x, y, z, ro, ri, len, seg)
    cylinder('black', [x, y, z - depth - (len - depth) / 2], ri * 1.01, len - depth, 'z', seg)
  }
  function pistolGrip(fin = 'gun') {
    box(fin, [0, -0.012, -0.012], [0.044, 0.15, 0.062], 0.01, [T, 0, 0])
    for (let i = 0; i < 3; i++)
      box('rubber', [0, -0.05 + i * 0.03, -0.004 + i * 0.008], [0.048, 0.016, 0.05], 0.003, [T, 0, 0])
    box('dsteel', [0, -0.085, -0.035], [0.05, 0.018, 0.072], 0.004, [T, 0, 0]) // heel plate
    rod('gun', [0, 0.0, 0.035], [0, -0.035, 0.085], 0.006)
    rod('gun', [0, -0.035, 0.085], [0, 0.03, 0.11], 0.006)
    box('steel', [0, 0.026, 0.06], [0.01, 0.068, 0.012], 0.002, [0.35, 0, 0])
  }
  // Support-hand bar centred on the left grip, hung from the body by struts.
  function foregrip(y, z, len, top, fin = 'gun') {
    box(fin, [0, y, z], [0.05, 0.042, len], 0.01)
    for (let i = 0; i < 4; i++)
      box('rubber', [0, y, z - len * 0.3 + i * len * 0.2], [0.054, 0.034, 0.016], 0.003)
    if (top > y + 0.025)
      for (const dz of [-len * 0.36, len * 0.36])
        box('frame', [0, (y + top) / 2, z + dz], [0.03, top - y, 0.026], 0.004)
  }
  function optic(y, z0, z1, w = 0.03) {
    const zc = (z0 + z1) / 2
    box('frame', [0, y - 0.038, zc], [0.03, 0.049, (z1 - z0) * 0.7], 0.004)
    loft(
      'dgrey',
      [
        [0, y, z0, w * 0.8, w * 0.7],
        [0, y + 0.004, z0 + 0.02, w, w * 0.85],
        [0, y + 0.004, z1 - 0.02, w * 1.05, w * 0.9],
        [0, y + 0.002, z1, w * 0.95, w * 0.8],
      ],
      10,
      0.004,
      0.35,
    )
    cylinder('amber', [0, y + 0.003, z1 + 0.002], w * 0.7, 0.006, 'z', 12)
    cylinder('lens', [0, y + 0.002, z0 - 0.002], w * 0.55, 0.006, 'z', 10)
  }
  function strip(x, y, z, len, axis = 'z') {
    const s = axis === 'z' ? [0.004, 0.006, len] : axis === 'x' ? [len, 0.006, 0.004] : [0.004, len, 0.004]
    box('glow', [x, y, z], s, 0)
  }
  const mirror = (fn) => {
    fn(1)
    fn(-1)
  }

  // ── 0  "Lancet" marksman rifle: long knife-edge profile ──────────────
  part('weapon0')
  pistolGrip()
  loft(
    'gun',
    [
      [0, 0.095, -0.14, 0.036, 0.055],
      [0, 0.1, -0.08, 0.044, 0.064],
      [0, 0.102, 0.18, 0.045, 0.066],
      [0, 0.104, 0.32, 0.04, 0.056],
    ],
    10,
    B,
    0.3,
  )
  loft(
    'white2',
    [
      [0, 0.155, -0.12, 0.032, 0.014],
      [0, 0.168, -0.04, 0.04, 0.02],
      [0, 0.168, 0.28, 0.04, 0.02],
      [0, 0.158, 0.36, 0.03, 0.012],
    ],
    10,
    B,
    0.3,
  )
  loft(
    'white',
    [
      [0, 0.1, 0.3, 0.046, 0.058],
      [0, 0.1, 0.38, 0.048, 0.06],
      [0, 0.1, 0.7, 0.04, 0.05],
      [0, 0.102, 0.8, 0.028, 0.036],
    ],
    8,
    B,
    0.3,
  )
  mirror((s) => {
    box('dgrey', [s * 0.047, 0.1, 0.06], [0.006, 0.05, 0.2], 0.002)
    for (let i = 0; i < 4; i++)
      box('black', [s * (0.047 - i * 0.001), 0.1, 0.42 + i * 0.07], [0.009, 0.02, 0.04], 0.002)
    strip(s * 0.049, 0.12, 0.06, 0.12)
  })
  box('frame', [0, 0.04, 0.47], [0.046, 0.026, 0.24], 0.006) // underguard the hand wraps
  cylinder('dsteel', [0, 0.1, 0.9], 0.017, 0.2, 'z', 12)
  box('frame', [0, 0.112, 0.78], [0.04, 0.05, 0.04], B)
  bore('dsteel', 0, 0.1, 1.05, 0.03, 0.012, 0.11, 0.035)
  mirror((s) => {
    for (let i = 0; i < 3; i++) box('black', [s * 0.028, 0.1, 0.965 + i * 0.03], [0.008, 0.034, 0.012], 0.002)
  })
  box('dsteel', [-0.05, 0.135, -0.03], [0.02, 0.018, 0.04], 0.003) // charging handle
  // magazine
  box('dgrey', [0, -0.04, 0.18], [0.05, 0.18, 0.09], 0.008, [0.16, 0, 0])
  box('accent', [0, -0.065, 0.176], [0.054, 0.024, 0.094], 0.003, [0.16, 0, 0])
  box('frame', [0, 0.03, 0.18], [0.064, 0.05, 0.12], B)
  // skeletal stock
  rod('frame', [0, 0.13, -0.14], [0, 0.11, -0.38], 0.012)
  rod('frame', [0, 0.06, -0.12], [0, 0.0, -0.36], 0.011)
  loft(
    'white2',
    [
      [0, 0.1, -0.4, 0.024, 0.09],
      [0, 0.08, -0.37, 0.03, 0.1],
      [0, 0.075, -0.34, 0.026, 0.085],
    ],
    8,
    0.004,
    0.3,
  )
  box('rubber', [0, 0.075, -0.408], [0.05, 0.18, 0.02], 0.004)
  optic(0.235, 0.0, 0.2, 0.028)

  // ── 1  "Breacher" pump shotgun: short, deep, slab-sided ──────────────
  part('weapon1')
  pistolGrip()
  loft(
    'dgrey',
    [
      [0, 0.1, -0.12, 0.05, 0.07],
      [0, 0.102, -0.06, 0.058, 0.082],
      [0, 0.104, 0.24, 0.058, 0.08],
      [0, 0.108, 0.3, 0.05, 0.068],
    ],
    8,
    B,
    0.25,
  )
  loft(
    'white',
    [
      [0, 0.135, -0.08, 0.06, 0.04],
      [0, 0.142, 0.0, 0.062, 0.044],
      [0, 0.14, 0.22, 0.062, 0.044],
    ],
    8,
    B,
    0.25,
  )
  loft(
    'white2',
    [
      [0, 0.118, 0.26, 0.05, 0.05],
      [0, 0.118, 0.3, 0.052, 0.052],
      [0, 0.117, 0.62, 0.05, 0.05],
      [0, 0.116, 0.66, 0.044, 0.044],
    ],
    8,
    B,
    0.3,
  )
  mirror((s) => {
    for (let i = 0; i < 5; i++) box('black', [s * 0.051, 0.12, 0.33 + i * 0.06], [0.006, 0.05, 0.03], 0.002)
    for (let i = 0; i < 4; i++) cylinder('brass', [s * 0.062, 0.09, -0.04 + i * 0.05], 0.011, 0.028, 'y', 10)
    box('dsteel', [s * 0.06, 0.07, 0.035], [0.012, 0.012, 0.2], 0.002)
    strip(s * 0.059, 0.155, 0.08, 0.14)
  })
  bore('chrome', 0, 0.115, 0.72, 0.042, 0.026, 0.09, 0.04, 14)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4
    box('dsteel', [Math.cos(a) * 0.04, 0.115 + Math.sin(a) * 0.04, 0.73], [0.016, 0.016, 0.03], 0.003, [
      0,
      0,
      a,
    ])
  }
  cylinder('dsteel', [0, 0.05, 0.36], 0.022, 0.5, 'z', 10) // mag tube
  loft(
    'gun',
    [
      [0, 0.045, 0.33, 0.034, 0.03],
      [0, 0.042, 0.36, 0.04, 0.034],
      [0, 0.042, 0.48, 0.04, 0.034],
      [0, 0.045, 0.51, 0.034, 0.03],
    ],
    8,
    B,
    0.3,
  )
  for (let i = 0; i < 4; i++) box('rubber', [0, 0.042, 0.37 + i * 0.03], [0.084, 0.06, 0.012], 0.002)
  box('accent', [0, 0.05, 0.618], [0.05, 0.04, 0.02], 0.003)
  // folded wedge stock
  loft(
    'white2',
    [
      [0, 0.07, -0.34, 0.03, 0.1],
      [0, 0.08, -0.3, 0.034, 0.09],
      [0, 0.1, -0.112, 0.04, 0.06],
    ],
    8,
    B,
    0.25,
  )
  box('rubber', [0, 0.07, -0.35], [0.064, 0.2, 0.024], 0.004)
  box('black', [0, 0.09, -0.24], [0.072, 0.04, 0.07], 0.003)
  box('frame', [0, 0.178, 0.12], [0.024, 0.012, 0.32], 0.003)
  box('dgrey', [0, 0.2, 0.1], [0.04, 0.03, 0.06], B)
  cylinder('amber', [0, 0.2, 0.132], 0.012, 0.005, 'z', 10)

  // ── 2  "Meridian" railgun: twin exposed rails, capacitor spine ───────
  part('weapon2')
  pistolGrip()
  loft(
    'white',
    [
      [0, 0.1, -0.32, 0.036, 0.05],
      [0, 0.11, -0.24, 0.05, 0.075],
      [0, 0.112, 0.1, 0.056, 0.082],
      [0, 0.108, 0.26, 0.05, 0.07],
      [0, 0.105, 0.34, 0.04, 0.056],
    ],
    10,
    B,
    0.3,
  )
  loft(
    'dgrey',
    [
      [0, 0.06, -0.06, 0.04, 0.03],
      [0, 0.05, 0.0, 0.046, 0.04],
      [0, 0.05, 0.3, 0.046, 0.04],
      [0, 0.055, 0.36, 0.038, 0.03],
    ],
    8,
    B,
    0.3,
  )
  foregrip(0.0, 0.34, 0.14, 0.04)
  // capacitor cells across the spine
  for (let i = 0; i < 5; i++) {
    box('dsteel', [0, 0.19, -0.18 + i * 0.07], [0.07, 0.018, 0.05], 0.004)
    box('glow', [0, 0.2, -0.18 + i * 0.07], [0.04, 0.003, 0.004], 0)
  }
  mirror((s) => {
    box('accent', [s * 0.056, 0.13, -0.05], [0.006, 0.012, 0.3], 0.002)
    box('black', [s * 0.054, 0.08, 0.05], [0.008, 0.04, 0.14], 0.002)
  })
  // rails
  for (const dy of [0.04, -0.04]) {
    box('chrome', [0, 0.105 + dy, 0.65], [0.034, 0.016, 0.65], 0.004)
    box('dgrey', [0, 0.105 + dy * 1.36, 0.636], [0.046, 0.018, 0.61], 0.004)
  }
  for (let i = 0; i < 5; i++) {
    const z = 0.4 + i * 0.13
    mirror((s) => box('frame', [s * 0.026, 0.105, z], [0.014, 0.15, 0.024], 0.003))
  }
  box('amber', [0, 0.105, 0.6], [0.006, 0.066, 0.5], 0) // arc gap
  bore('dsteel', 0, 0.105, 1.0, 0.024, 0.012, 0.06, 0.025, 10)
  box('frame', [0, 0.105, 0.97], [0.07, 0.12, 0.024], B)
  optic(0.235, 0.02, 0.2, 0.024)

  // ── 3  "Halo" plasma caster: compact, glazed reaction chamber ───────
  part('weapon3')
  pistolGrip()
  loft(
    'dgrey',
    [
      [0, 0.1, -0.22, 0.04, 0.05],
      [0, 0.105, -0.16, 0.052, 0.07],
      [0, 0.105, 0.1, 0.055, 0.074],
      [0, 0.1, 0.2, 0.05, 0.064],
    ],
    10,
    B,
    0.3,
  )
  loft(
    'white',
    [
      [0, 0.1, 0.18, 0.06, 0.07],
      [0, 0.1, 0.24, 0.07, 0.084],
      [0, 0.1, 0.48, 0.07, 0.084],
      [0, 0.1, 0.58, 0.048, 0.056],
    ],
    12,
    B,
    0.45,
  )
  // glazed chamber windows
  mirror((s) => {
    box('amber', [s * 0.07, 0.1, 0.36], [0.006, 0.05, 0.16], 0)
    box('frame', [s * 0.072, 0.1, 0.36], [0.006, 0.006, 0.17], 0.001)
    box('white2', [s * 0.06, 0.1, -0.03], [0.012, 0.06, 0.18], B)
    strip(s * 0.067, 0.12, -0.03, 0.12)
  })
  box('frame', [0, 0.01, 0.36], [0.05, 0.04, 0.2], 0.006)
  for (const dz of [-0.07, 0.07]) box('frame', [0, 0.04, 0.36 + dz], [0.03, 0.04, 0.024], 0.004)
  for (let i = 0; i < 3; i++) box('rubber', [0, 0.01, 0.31 + i * 0.05], [0.054, 0.034, 0.014], 0.002)
  // emitter: three converging prongs around a recessed bore
  bore('chrome', 0, 0.1, 0.72, 0.03, 0.018, 0.15, 0.04, 12)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    rod('dsteel', [c * 0.06, 0.1 + s * 0.06, 0.56], [c * 0.036, 0.1 + s * 0.036, 0.71], 0.009, 0.005, 6)
    box('glow', [c * 0.034, 0.1 + s * 0.034, 0.712], [0.005, 0.005, 0.005], 0)
  }
  box('dsteel', [0, 0.196, 0.36], [0.03, 0.039, 0.18], B) // top heat spine
  for (let i = 0; i < 5; i++) box('dsteel', [0, 0.19, 0.28 + i * 0.04], [0.1, 0.006, 0.014], 0.001)
  loft(
    'white2',
    [
      [0, 0.08, -0.34, 0.026, 0.07],
      [0, 0.09, -0.3, 0.03, 0.06],
      [0, 0.1, -0.2, 0.034, 0.04],
    ],
    8,
    B,
    0.3,
  )
  box('dgrey', [0, 0.03, 0.08], [0.06, 0.06, 0.1], B)
  box('accent', [0, 0.0, 0.08], [0.062, 0.012, 0.1], 0.002)

  // ── 4  "Grinder" rotary cannon: six-barrel cluster, armoured gearbox ─
  part('weapon4')
  pistolGrip()
  loft(
    'dgrey',
    [
      [0, 0.1, -0.16, 0.05, 0.06],
      [0, 0.105, -0.1, 0.068, 0.082],
      [0, 0.105, 0.14, 0.068, 0.082],
      [0, 0.1, 0.2, 0.058, 0.07],
    ],
    8,
    B,
    0.22,
  )
  loft(
    'white',
    [
      [0, 0.17, -0.12, 0.05, 0.02],
      [0, 0.185, -0.06, 0.058, 0.028],
      [0, 0.185, 0.14, 0.058, 0.028],
      [0, 0.17, 0.2, 0.045, 0.018],
    ],
    8,
    B,
    0.3,
  )
  cylinder('dsteel', [0, 0.1, 0.25], 0.06, 0.1, 'z', 12, B)
  cylinder('accent', [0, 0.1, 0.305], 0.062, 0.012, 'z', 12)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const x = Math.cos(a) * 0.036
    const y = 0.1 + Math.sin(a) * 0.036
    cylinder('dsteel', [x, y, 0.624], 0.012, 0.66, 'z', 8)
    bore('steel', x, y, 0.985, 0.015, 0.008, 0.05, 0.02, 8)
  }
  cylinder('gun', [0, 0.1, 0.96], 0.016, 0.08, 'z', 8) // shaft attached to the front collar
  for (const z of [0.5, 0.78, 0.94]) cylinder('frame', [0, 0.1, z], 0.054, 0.024, 'z', 12, 0.004)
  // The support bracket clamps around the barrels, below the rotation axis.
  box('frame', [0, 0.049, 0.419], [0.06, 0.024, 0.19], 0.005)
  foregrip(-0.005, 0.42, 0.16, 0.05)
  // ammo cassette + feed chute
  box('white2', [0.1, 0.06, 0.02], [0.07, 0.13, 0.2], B)
  box('accent', [0.136, 0.06, 0.02], [0.004, 0.02, 0.16], 0)
  box('black', [0.137, 0.11, 0.02], [0.004, 0.02, 0.12], 0)
  rod('gun', [0.08, 0.13, 0.08], [0.05, 0.16, 0.16], 0.018, 0.014, 8)
  mirror((s) => {
    for (let i = 0; i < 4; i++) box('black', [s * 0.068, 0.1, -0.08 + i * 0.05], [0.006, 0.07, 0.016], 0.002)
  })
  strip(-0.067, 0.13, 0.02, 0.18)
  box('frame', [0, 0.235, 0.04], [0.06, 0.06, 0.035], B) // carry handle
  rod('frame', [0, 0.25, 0.02], [0, 0.25, 0.22], 0.01)
  rod('frame', [0, 0.25, 0.22], [0, 0.19, 0.24], 0.01)
  box('rubber', [0, 0.1, -0.172], [0.1, 0.12, 0.032], 0.006)

  // ── 5  "Rime" cryocannon: twin coolant flasks, fin stack, bell nozzle ─
  part('weapon5')
  pistolGrip()
  loft(
    'white',
    [
      [0, 0.1, -0.24, 0.04, 0.05],
      [0, 0.105, -0.18, 0.056, 0.072],
      [0, 0.105, 0.24, 0.058, 0.074],
      [0, 0.1, 0.3, 0.046, 0.06],
    ],
    10,
    B,
    0.3,
  )
  mirror((s) => {
    cylinder('white2', [s * 0.078, 0.13, -0.02], 0.03, 0.24, 'z', 12, B)
    cylinder('dsteel', [s * 0.078, 0.13, 0.11], 0.022, 0.03, 'z', 10)
    cylinder('dsteel', [s * 0.078, 0.13, -0.15], 0.022, 0.03, 'z', 10)
    box('amber', [s * 0.106, 0.13, -0.02], [0.004, 0.016, 0.1], 0)
    rod('chrome', [s * 0.07, 0.13, 0.13], [s * 0.03, 0.1, 0.3], 0.007)
  })
  // heat-exchanger fin stack above the support hand
  cylinder('dsteel', [0, 0.1, 0.48], 0.03, 0.4, 'z', 12)
  for (let i = 0; i < 7; i++) box('frame', [0, 0.1, 0.33 + i * 0.044], [0.13, 0.12, 0.012], 0.002)
  box('gun', [0, 0.17, 0.46], [0.03, 0.024, 0.32], 0.004)
  foregrip(0.0, 0.36, 0.13, 0.04)
  loft(
    'white2',
    [
      [0, 0.1, 0.66, 0.036, 0.036],
      [0, 0.1, 0.7, 0.044, 0.044],
      [0, 0.1, 0.76, 0.058, 0.058],
    ],
    12,
    0.003,
    1,
  )
  bore('dsteel', 0, 0.1, 0.79, 0.064, 0.042, 0.04, 0.024, 14)
  cylinder('cyan', [0, 0.1, 0.767], 0.02, 0.01, 'z', 10)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2
    box('accent', [Math.cos(a) * 0.066, 0.1 + Math.sin(a) * 0.066, 0.77], [0.012, 0.012, 0.03], 0.002, [
      0,
      0,
      a,
    ])
  }
  box('dgrey', [0, 0.18, -0.08], [0.04, 0.03, 0.14], B)
  cylinder('amber', [0, 0.18, -0.008], 0.011, 0.005, 'z', 10)
  loft(
    'dgrey',
    [
      [0, 0.08, -0.38, 0.03, 0.08],
      [0, 0.09, -0.34, 0.034, 0.07],
      [0, 0.1, -0.24, 0.036, 0.045],
    ],
    8,
    B,
    0.3,
  )

  // ── 6  "Coilhound" arc rifle: open coil stack, converging electrodes ─
  part('weapon6')
  pistolGrip()
  loft(
    'dgrey',
    [
      [0, 0.098, -0.26, 0.034, 0.05],
      [0, 0.102, -0.18, 0.046, 0.068],
      [0, 0.104, 0.16, 0.046, 0.068],
      [0, 0.1, 0.24, 0.038, 0.054],
    ],
    10,
    B,
    0.3,
  )
  loft(
    'white',
    [
      [0, 0.155, -0.2, 0.036, 0.016],
      [0, 0.17, -0.1, 0.044, 0.024],
      [0, 0.172, 0.18, 0.044, 0.024],
      [0, 0.16, 0.26, 0.034, 0.014],
    ],
    10,
    B,
    0.3,
  )
  cylinder('dsteel', [0, 0.1, 0.55], 0.018, 0.62, 'z', 10)
  for (let i = 0; i < 8; i++) {
    const z = 0.28 + i * 0.05
    cylinder(i % 2 ? 'brass' : 'chrome', [0, 0.1, z], 0.05 - i * 0.002, 0.022, 'z', 14, 0.002)
  }
  mirror((s) => {
    box('frame', [s * 0.054, 0.1, 0.44], [0.008, 0.08, 0.44], 0.003)
    box('white2', [s * 0.046, 0.1, 0.0], [0.006, 0.06, 0.24], 0.002)
    strip(s * 0.05, 0.08, 0.0, 0.16)
  })
  box('frame', [0, 0.01, 0.38], [0.046, 0.04, 0.16], 0.006)
  for (const dz of [-0.06, 0.06]) box('frame', [0, 0.035, 0.38 + dz], [0.026, 0.05, 0.022], 0.004)
  // three electrodes converge on the muzzle
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    rod('frame', [c * 0.05, 0.1 + s * 0.05, 0.66], [c * 0.026, 0.1 + s * 0.026, 0.9], 0.008, 0.004, 6)
    box('glow', [c * 0.024, 0.1 + s * 0.024, 0.9], [0.006, 0.006, 0.006], 0)
  }
  bore('dsteel', 0, 0.1, 0.86, 0.022, 0.01, 0.06, 0.02, 10)
  box('glow', [0, 0.1, 0.868], [0.006, 0.006, 0.064], 0)
  box('white2', [0, 0.1, 0.68], [0.08, 0.1, 0.03], B)
  // insulated battery + stock
  box('white2', [0, 0.02, 0.12], [0.06, 0.08, 0.12], B)
  box('amber', [0.031, 0.02, 0.12], [0.004, 0.03, 0.06], 0)
  rod('frame', [0, 0.14, -0.26], [0, 0.12, -0.4], 0.012)
  rod('frame', [0, 0.06, -0.24], [0, 0.04, -0.4], 0.012)
  box('rubber', [0, 0.08, -0.41], [0.05, 0.16, 0.024], 0.004)
  optic(0.225, -0.06, 0.12, 0.024)

  // ── 7  "Trebuchet" launcher: shouldered pod, one main tube, two flank ─
  part('weapon7')
  pistolGrip()
  const Y = 0.15
  loft(
    'white',
    [
      [0, Y, -0.16, 0.075, 0.075],
      [0, Y, -0.1, 0.09, 0.09],
      [0, Y, 0.44, 0.09, 0.09],
      [0, Y, 0.5, 0.082, 0.082],
    ],
    8,
    B,
    0.22,
  )
  bore('dsteel', 0, Y, 0.55, 0.062, 0.05, 0.08, 0.06, 14)
  loft(
    'white2',
    [
      [0, Y, 0.485, 0.046, 0.046],
      [0, Y, 0.508, 0.039, 0.039],
      [0, Y, 0.53, 0.016, 0.016],
    ],
    10,
    0,
    1,
  ) // missile nose seated inside
  cylinder('amber', [0, Y, 0.533], 0.014, 0.012, 'z', 8)
  mirror((s) => {
    bore('gun', s * 0.112, Y - 0.03, 0.5, 0.032, 0.024, 0.5, 0.05, 10)
    box('frame', [s * 0.088, Y - 0.03, 0.35], [0.03, 0.04, 0.04], 0.004)
    box('frame', [s * 0.088, Y - 0.03, 0.05], [0.03, 0.04, 0.04], 0.004)
    box('accent', [s * 0.091, Y + 0.03, 0.17], [0.004, 0.012, 0.5], 0)
    for (let i = 0; i < 3; i++)
      box('black', [s * 0.091, Y + 0.0, -0.02 + i * 0.04], [0.004, 0.04, 0.016], 0.001)
  })
  for (const z of [-0.08, 0.2, 0.42]) box('frame', [0, Y, z], [0.19, 0.19, 0.03], B)
  loft(
    'dgrey',
    [
      [0, Y, -0.24, 0.05, 0.05],
      [0, Y, -0.2, 0.068, 0.068],
      [0, Y, -0.15, 0.07, 0.07],
    ],
    8,
    B,
    0.3,
  ) // venturi collar
  bore('black', 0, Y, -0.24, 0.05, 0.035, 0.01, 0.005, 12)
  foregrip(0.01, 0.36, 0.14, Y - 0.085)
  box('dgrey', [0, 0.04, 0.03], [0.06, 0.07, 0.12], B)
  // side-mounted targeting module
  box('dgrey', [-0.12, Y + 0.07, 0.08], [0.05, 0.05, 0.14], B)
  cylinder('amber', [-0.12, Y + 0.07, 0.153], 0.016, 0.006, 'z', 12)
  strip(-0.095, Y + 0.09, 0.08, 0.1)
  box('frame', [-0.095, Y + 0.05, 0.08], [0.012, 0.03, 0.06], 0.003)
}
