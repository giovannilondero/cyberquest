// Upper body + biped legs. Each builder writes into a Kit in the local space of
// the group that animates it. Limb builders take `side` (+1 = mech's left, +X).
import * as THREE from 'three'
import {
  bellows,
  bolts,
  cbox,
  ccyl,
  cyl,
  decal,
  dome,
  hull,
  hazard,
  link,
  sphere,
  stripe,
  torus,
  tube,
  vent,
  type Kit,
  type V3,
} from './kit.ts'
import { C, RIG, accentColor, clothColor, glowColor, type Config } from './rig.ts'

const PI = Math.PI

/** Runs `fn` mirrored for the right side (side = -1). */
function sided(kit: Kit, side: 1 | -1, fn: () => void): void {
  kit.at({ s: [side, 1, 1] }, fn)
}

/** Folded fabric collar: a lathe band whose radius ripples into soft folds. */
function cowl(rBottom: number, rTop: number, h: number, folds: number, depth: number): THREE.BufferGeometry {
  const prof: Array<readonly [number, number]> = []
  const n = 6
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const bulge = Math.sin(t * PI) * 0.018
    prof.push([rBottom + (rTop - rBottom) * t + bulge, t * h])
  }
  for (let i = n; i >= 0; i--) {
    const t = i / n
    prof.push([(rBottom + (rTop - rBottom) * t) * 0.86, t * h])
  }
  prof.push([rBottom * 0.86 + 0.0001, 0])
  const g = new THREE.LatheGeometry(
    prof.map(([r, y]) => new THREE.Vector2(r, y)),
    40,
  )
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const a = Math.atan2(z, x)
    const k =
      1 + depth * (0.6 * Math.sin(a * folds + y * 30) + 0.4 * Math.sin(a * (folds * 2 + 1) - y * 50)) * 0.5
    pos.setXYZ(i, x * k, y + Math.sin(a * 3) * 0.008, z * k)
  }
  g.computeVertexNormals()
  return g
}

// ───────────────────────────── pelvis & waist ─────────────────────────────

export function pelvis(kit: Kit, cfg: Config): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  kit.add(cbox(0.3, 0.16, 0.24, { c: 0.03 }), 'metal', C.frame, { p: [0, -0.01, 0] })
  // Belt
  kit.add(cbox(0.42, 0.075, 0.31, { c: 0.015, top: [0.96, 0.96] }), 'paint', C.dgrey, { p: [0, 0.075, 0] })
  bolts(
    kit,
    [
      [-0.16, 0.075],
      [-0.08, 0.075],
      [0.08, 0.075],
      [0.16, 0.075],
    ],
    0.155,
    0.007,
  )
  // Codpiece and rear plate
  kit.at({ p: [0, -0.02, 0.15], r: [-0.14, 0, 0] }, () => {
    kit.add(cbox(0.19 * A, 0.18, 0.05 * A, { c: 0.014, top: [1.3, 1], front: [0.85, 0.9] }), 'paint', C.white)
    stripe(kit, 0.026, 0.15, { p: [0, -0.005, 0.025 * A] }, acc)
    decal(kit, 'arrow', 0.035, 0.035, { p: [0.05, -0.04, 0.025 * A], r: [0, 0, PI] }, C.black)
  })
  kit.add(cbox(0.24, 0.14, 0.05, { c: 0.014, top: [1.2, 1] }), 'paint', C.grey, {
    p: [0, 0, -0.15],
    r: [0.18, 0, 0],
  })
  vent(kit, 0.1, 0.06, 4, { p: [0, 0.005, -0.178], r: [0.18, PI, 0] }, C.frame, C.dsteel)
  kit.mirrorX(() => {
    if (cfg.legs === 'biped') {
      kit.add(ccyl(0.078, 0.1, 'x'), 'metal', C.dsteel, { p: [0.165, -0.045, 0] })
      kit.add(ccyl(0.05, 0.03, 'x'), 'metal', C.steel, { p: [0.22, -0.045, 0] })
    }
    // Tassets (side skirts)
    const big = cfg.armor === 'heavy'
    if (cfg.legs === 'biped')
      kit.at({ p: [0.27, -0.06, 0.01], r: [0, 0, 0.24] }, () => {
        kit.add(
          cbox(0.05 * A, (big ? 0.27 : 0.21) * A, 0.21 * A, {
            c: 0.012,
            top: [0.85, 0.85],
            front: [1, 0.85],
          }),
          'paint',
          C.white,
        )
        kit.at({ p: [0.026 * A, 0, 0], r: [0, PI / 2, 0] }, () => {
          stripe(kit, 0.12 * A, 0.02, { p: [0, -0.06 * A, 0] }, acc)
          decal(kit, 'code', 0.11, 0.055, { p: [0, 0.02, 0] }, C.black)
        })
        if (big)
          kit.add(cbox(0.04, 0.12, 0.17, { c: 0.01 }), 'paint', C.white2, {
            p: [0.03, -0.12, 0],
            r: [0, 0, 0.12],
          })
      })
    // Pouches
    kit.add(cbox(0.085, 0.095, 0.06, { c: 0.01 }), 'paint', C.dgrey, { p: [0.19, 0.02, -0.17] })
    kit.add(cbox(0.09, 0.035, 0.065, { c: 0.008 }), 'paint', C.grey, { p: [0.19, 0.075, -0.17] })
    decal(kit, 'dots', 0.05, 0.012, { p: [0.19, 0.02, -0.2], r: [0, PI, 0] }, acc)
  })
}

export function waist(kit: Kit, _cfg: Config): void {
  kit.add(ccyl(0.055, 0.24), 'metal', C.dsteel, { p: [0, 0.06, -0.02] })
  kit.add(bellows(0.11, 0.16, 5, 0.15), 'metal', C.rubber, { p: [0, -0.03, 0.0], s: [1.25, 1, 0.95] })
  for (let i = 0; i < 3; i++) {
    const y = -0.01 + i * 0.055
    kit.add(cbox(0.13 - i * 0.008, 0.042, 0.04, { c: 0.01, front: [0.9, 0.9] }), 'paint', C.white2, {
      p: [0, y, 0.12],
      r: [0.08, 0, 0],
    })
  }
  kit.mirrorX(() => {
    kit.add(
      tube(
        [
          [0.12, -0.05, 0.05],
          [0.15, 0.04, 0.07],
          [0.15, 0.12, 0.06],
          [0.13, 0.2, 0.04],
        ],
        0.012,
      ),
      'metal',
      C.rubber,
    )
    kit.add(cbox(0.07, 0.15, 0.16, { c: 0.015 }), 'metal', C.frame, { p: [0.13, 0.06, -0.04] })
  })
}

// ───────────────────────────── chest ─────────────────────────────

export function chest(kit: Kit, cfg: Config): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const glow = glowColor(cfg)
  const heavy = cfg.armor === 'heavy'
  const light = cfg.armor === 'light'
  // Inner frame
  kit.add(cbox(0.5, 0.44, 0.33, { c: 0.04 }), 'metal', C.frame, { p: [0, 0.22, -0.01] })
  // Collar yoke
  kit.add(cbox(0.58 * A, 0.09, 0.32 * A, { c: 0.02, top: [0.82, 0.85] }), 'paint', C.white, {
    p: [0, 0.455, -0.01],
  })
  hazard(kit, 0.14, 0.025, 4, { p: [0.15, 0.465, 0.15 * A + 0.004], r: [-0.25, 0, 0] }, acc)
  // Lower chest band
  kit.add(cbox(0.47, 0.1, 0.31, { c: 0.018, top: [1.08, 1.06] }), 'paint', C.dgrey, { p: [0, 0.04, 0.0] })
  bolts(
    kit,
    [
      [-0.18, 0.04],
      [-0.06, 0.04],
      [0.06, 0.04],
      [0.18, 0.04],
    ],
    0.157,
    0.008,
  )
  // Keel between pectorals
  kit.add(cbox(0.07, 0.3, 0.07, { c: 0.012, front: [0.7, 1] }), 'metal', C.gun, { p: [0, 0.26, 0.17] })
  for (let i = 0; i < 3; i++)
    kit.add(cbox(0.012, 0.012, 0.006), 'glow', glow, { p: [0, 0.18 + i * 0.03, 0.209] }, { jitter: 0 })
  kit.mirrorX((side) => {
    // Pectoral plates
    kit.at({ p: [0.145, 0.27, 0.165], r: [-0.07, 0.3, 0.04] }, () => {
      const d = (light ? 0.065 : 0.085) * A
      kit.add(cbox(0.3, 0.3, d, { c: 0.02, top: [1.04, 1], front: [0.9, 0.9] }), 'paint', C.white)
      bolts(
        kit,
        [
          [-0.11, 0.115],
          [0.11, 0.115],
          [-0.11, -0.115],
          [0.11, -0.115],
        ],
        d / 2 - 0.003,
        0.0075,
      )
      if (side === 1) {
        stripe(kit, 0.05, 0.25, { p: [0.035, -0.005, d / 2], r: [0, 0, 0.12] }, acc)
        decal(kit, 'code', 0.11, 0.055, { p: [-0.07, 0.07, d / 2 + 0.001] }, C.black)
      } else {
        decal(kit, 'number', 0.12, 0.12, { p: [0.02, 0.02, d / 2] }, C.black)
        decal(kit, 'barcode', 0.08, 0.04, { p: [0.02, -0.09, d / 2] }, C.dgrey)
      }
      if (heavy) {
        kit.add(cbox(0.24, 0.16, 0.035, { c: 0.012, front: [0.92, 0.85] }), 'paint', C.white2, {
          p: [0.01, -0.06, d / 2 + 0.017],
        })
        bolts(
          kit,
          [
            [-0.1, -0.06],
            [0.1, -0.06],
          ],
          d / 2 + 0.035,
          0.007,
        )
      }
    })
    // Side ribs
    kit.add(cbox(0.07 * A, 0.27, 0.3, { c: 0.015, top: [0.8, 0.9] }), 'paint', C.white2, {
      p: [0.27, 0.2, -0.02],
      r: [0, 0, -0.08],
    })
    kit.at({ p: [0.27 + 0.036 * A, 0.2, -0.02], r: [0, PI / 2, 0] }, () => {
      vent(kit, 0.16, 0.08, 5, { p: [0, 0.03, 0] }, C.frame, C.dsteel)
      decal(kit, 'warning', 0.04, 0.04, { p: [-0.03, -0.08, 0.004] }, acc)
    })
    // Collar vents
    vent(kit, 0.1, 0.05, 4, { p: [0.16, 0.405, 0.18 * A], r: [-0.35, 0.3, 0] }, C.frame, C.dsteel)
    // Shoulder sockets
    kit.add(ccyl(0.088, 0.09, 'x'), 'metal', C.dsteel, { p: [0.32, RIG.shoulder[1], RIG.shoulder[2]] })
    kit.add(cyl(0.035, 0.12, 'x'), 'metal', C.steel, { p: [0.28, RIG.shoulder[1], RIG.shoulder[2]] })
    // Trapezius pistons housing
    kit.add(cbox(0.11, 0.08, 0.16, { c: 0.02, top: [0.8, 0.8] }), 'paint', C.grey, {
      p: [0.2, 0.47, -0.04],
      r: [0, 0, -0.25],
    })
  })
  // ── Back pack ──
  kit.at({ p: [0, 0.25, -0.24] }, () => {
    kit.add(cbox(0.44 * A, 0.38, 0.17, { c: 0.025, top: [0.9, 0.86] }), 'paint', C.grey, { p: [0, 0, -0.04] })
    kit.mirrorX(() => {
      kit.add(cbox(0.05, 0.36, 0.2, { c: 0.015, top: [0.9, 0.8] }), 'paint', C.white, {
        p: [0.22 * A, -0.01, -0.03],
      })
      kit.add(ccyl(0.048, 0.18, 'y'), 'metal', C.dsteel, { p: [0.12, 0.17, -0.12], r: [-0.4, 0, 0] })
      kit.add(cyl(0.034, 0.02, 'y'), 'metal', C.black, { p: [0.12, 0.26, -0.155], r: [-0.4, 0, 0] })
    })
    vent(kit, 0.24, 0.13, 6, { p: [0, -0.04, -0.127], r: [0, PI, 0] }, C.frame, C.dsteel)
    decal(kit, 'text', 0.16, 0.08, { p: [0, 0.12, -0.127], r: [0, PI, 0] }, C.black)
    hazard(kit, 0.2, 0.025, 6, { p: [0, -0.16, -0.127], r: [0, PI, 0] }, acc)
    // Antenna masts
    kit.add(cbox(0.05, 0.06, 0.05, { c: 0.01 }), 'metal', C.frame, { p: [-0.17, 0.2, -0.06] })
    kit.add(cyl(0.006, 0.6, 'y', 6, 0.003), 'metal', C.steel, { p: [-0.17, 0.52, -0.06] })
    kit.add(cyl(0.012, 0.05, 'y', 8), 'metal', C.dsteel, { p: [-0.17, 0.25, -0.06] })
    kit.add(sphere(0.007, 8), 'glow', glow, { p: [-0.17, 0.82, -0.06] }, { jitter: 0 })
    kit.add(cyl(0.005, 0.32, 'y', 6, 0.003), 'metal', C.steel, { p: [-0.12, 0.38, -0.07] })
  })
  // ── Neck base, cables, collar cloth ──
  kit.add(ccyl(0.08, 0.05), 'metal', C.dsteel, { p: [0, 0.505, 0.02] })
  kit.mirrorX(() => {
    kit.add(
      tube(
        [
          [0.1, 0.44, -0.08],
          [0.12, 0.52, -0.06],
          [0.07, 0.58, -0.02],
        ],
        0.011,
      ),
      'metal',
      C.rubber,
    )
  })
  collar(kit, cfg)
}

export function collar(kit: Kit, cfg: Config): void {
  const cloth = clothColor(cfg)
  // Scarf wrapped around the neck as a folded cowl, knotted at the back right.
  kit.add(cowl(0.15, 0.105, 0.11, 9, 0.11), 'cloth', cloth, { p: [0, 0.47, 0.005], r: [0.06, 0, 0.03] })
  kit.add(cowl(0.13, 0.1, 0.05, 7, 0.08), 'cloth', cloth, { p: [0.0, 0.545, -0.005], r: [0.16, 0.5, -0.05] })
  kit.add(sphere(0.05, 10), 'cloth', cloth, {
    p: [-0.1, 0.53, -0.1],
    s: [1.1, 0.75, 0.9],
    r: [0.3, 0.5, 0.2],
  })
  kit.add(sphere(0.04, 10), 'cloth', cloth, { p: [-0.12, 0.5, -0.08], s: [0.8, 1.15, 1], r: [0.5, 0, 0.3] })
}

// ───────────────────────────── head ─────────────────────────────

export function head(kit: Kit, cfg: Config): void {
  const acc = accentColor(cfg)
  const glow = glowColor(cfg, 2.4)
  // Neck
  kit.add(bellows(0.052, 0.1, 4, 0.18), 'metal', C.rubber, { p: [0, -0.03, 0] })
  kit.add(ccyl(0.04, 0.09), 'metal', C.dsteel, { p: [0, 0.06, 0] })
  kit.mirrorX(() => {
    kit.add(
      tube(
        [
          [0.04, -0.02, -0.04],
          [0.06, 0.05, -0.06],
          [0.06, 0.1, -0.05],
        ],
        0.009,
      ),
      'metal',
      C.rubber,
    )
  })
  kit.at({ p: [0, 0.165, 0.01] }, () => {
    // Inner skull
    kit.add(dome(0.1, 0.1, 0.115, { floor: -0.6, seg: 10 }), 'metal', C.frame, { p: [0, -0.01, 0] })
    // Crown shell: sloped, faceted, swept forward into a pointed visor peak.
    const crown: Array<readonly [number, number, number]> = [
      [0.095, -0.03, -0.12],
      [0, -0.04, -0.14],
      [0.072, 0.092, -0.1],
      [0, 0.112, -0.095],
      [0.088, 0.108, 0.0],
      [0, 0.128, 0.005],
      [0.078, 0.064, 0.11],
      [0, 0.078, 0.14],
      [0.084, 0.03, 0.118],
      [0.03, 0.03, 0.15],
      [0, 0.032, 0.168],
      [0.112, 0.045, -0.02],
      [0.112, -0.005, -0.07],
    ]
    const pts: THREE.Vector3[] = []
    for (const [x, y, z] of crown) {
      pts.push(new THREE.Vector3(x, y, z), new THREE.Vector3(-x, y, z))
    }
    kit.add(hull(pts, 0.3), 'paint', C.white)
    // Centre ridge
    kit.add(cbox(0.022, 0.026, 0.22, { c: 0.006, top: [0.5, 0.9] }), 'paint', C.white2, {
      p: [0, 0.128, -0.01],
      r: [0.1, 0, 0],
    })
    stripe(kit, 0.012, 0.16, { p: [0, 0.1415, -0.005], r: [-PI / 2 + 0.1, 0, 0] }, acc)
    // Visor glass and glowing V slit
    kit.add(cbox(0.16, 0.044, 0.06, { c: 0.008, front: [0.72, 0.75] }), 'metal', C.lens, {
      p: [0, -0.002, 0.098],
      r: [0.08, 0, 0],
    })
    kit.add(
      cbox(0.032, 0.011, 0.008, { c: 0.002 }),
      'glow',
      glow.clone().multiplyScalar(2.2),
      { p: [0, -0.007, 0.131] },
      { jitter: 0 },
    )
    kit.mirrorX(() => {
      kit.add(
        cbox(0.07, 0.015, 0.01, { c: 0.003 }),
        'glow',
        glow,
        { p: [0.036, -0.001, 0.126], r: [0, 0.22, 0.13] },
        { jitter: 0 },
      )
      kit.add(
        cbox(0.03, 0.01, 0.008, { c: 0.002 }),
        'glow',
        glow,
        { p: [0.074, 0.007, 0.108], r: [0, 0.75, 0.13] },
        { jitter: 0 },
      )
      // Side plates
      kit.add(cbox(0.03, 0.13, 0.21, { c: 0.01, front: [1, 0.62], top: [1, 0.8] }), 'paint', C.white2, {
        p: [0.104, 0.008, -0.015],
        r: [0, -0.1, 0.06],
      })
      // Cheek guards sweeping back from the chin
      kit.add(cbox(0.026, 0.07, 0.11, { c: 0.008, front: [1, 0.6] }), 'paint', C.white, {
        p: [0.082, -0.05, 0.06],
        r: [0.1, -0.32, 0.12],
      })
      vent(kit, 0.04, 0.03, 3, { p: [0.088, -0.03, 0.02], r: [0, PI / 2 - 0.1, 0] }, C.frame, C.dsteel)
      // Ear sensor pods
      kit.add(ccyl(0.052, 0.05, 'x', 20), 'metal', C.dsteel, { p: [0.128, 0.005, -0.03] })
      kit.add(torus(0.042, 0.008, 'x', 18), 'metal', C.steel, { p: [0.153, 0.005, -0.03] })
      kit.add(torus(0.024, 0.005, 'x', 14), 'metal', C.dsteel, { p: [0.156, 0.005, -0.03] })
      kit.add(cyl(0.03, 0.012, 'x', 16), 'metal', C.lens, { p: [0.154, 0.005, -0.03] })
      kit.add(sphere(0.007, 8), 'glow', glow, { p: [0.16, 0.005, -0.03] }, { jitter: 0 })
    })
    // Angular chin plate
    const jaw: Array<readonly [number, number, number]> = [
      [0.07, -0.025, 0.1],
      [0.065, -0.03, 0.02],
      [0.05, -0.1, 0.05],
      [0.04, -0.1, -0.01],
      [0.012, -0.118, 0.11],
      [0.02, -0.04, 0.142],
    ]
    const jp: THREE.Vector3[] = []
    for (const [x, y, z] of jaw) jp.push(new THREE.Vector3(x, y, z), new THREE.Vector3(-x, y, z))
    kit.add(hull(jp, 0.3), 'paint', C.dgrey)
    kit.add(cbox(0.11, 0.04, 0.12, { c: 0.01 }), 'metal', C.frame, { p: [0, -0.1, -0.01] })
    // Rear plate
    kit.add(cbox(0.18, 0.12, 0.05, { c: 0.012, top: [0.9, 1] }), 'paint', C.grey, {
      p: [0, 0.0, -0.125],
      r: [0.22, 0, 0],
    })
    // Side antennas (right side, as in the key art)
    kit.add(cbox(0.03, 0.05, 0.04, { c: 0.008 }), 'metal', C.frame, { p: [-0.14, 0.06, -0.06] })
    kit.add(cyl(0.005, 0.24, 'y', 6, 0.0025), 'metal', C.steel, {
      p: [-0.145, 0.2, -0.065],
      r: [-0.1, 0, 0.06],
    })
    kit.add(cyl(0.004, 0.14, 'y', 6, 0.002), 'metal', C.steel, {
      p: [-0.125, 0.15, -0.075],
      r: [-0.15, 0, 0.1],
    })
  })
}

// ───────────────────────────── arms ─────────────────────────────

export function pauldron(kit: Kit, cfg: Config, side: 1 | -1): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const heavy = cfg.armor === 'heavy'
  // Pauldrons are the widest part of the silhouette (~1.4–1.55 m across).
  sided(kit, side, () =>
    kit.at({ s: 1.18 }, () => {
      kit.add(ccyl(0.06, 0.05, 'x'), 'metal', C.steel, { p: [0.055, 0, 0] })
      kit.at({ p: [0.075, 0.03, 0], r: [0, 0, -0.38] }, () => {
        kit.add(dome(0.175 * A, 0.15 * A, 0.2 * A, { floor: -0.62, seg: 7, crease: 0.25 }), 'paint', C.white)
        // Raised spine ridge and rolled lips
        kit.add(cbox(0.05, 0.03, 0.26 * A, { c: 0.01, top: [0.7, 0.8] }), 'paint', C.white2, {
          p: [0.0, 0.138 * A, 0],
        })
        kit.add(cbox(0.17 * A, 0.04, 0.03, { c: 0.008 }), 'paint', C.white2, {
          p: [0.02, -0.03, 0.2 * A],
          r: [0.25, 0, 0],
        })
        kit.add(cbox(0.17 * A, 0.04, 0.03, { c: 0.008 }), 'paint', C.white2, {
          p: [0.02, -0.03, -0.2 * A],
          r: [-0.25, 0, 0],
        })
        bolts(
          kit,
          [
            [-0.05, 0.02],
            [0.05, 0.02],
            [0.1, -0.02],
          ],
          0.21 * A,
          0.007,
        )
      })
      // Outer flank plate with hazard stripes and unit number
      kit.at({ p: [0.235 * A, -0.1, 0], r: [0, 0, -0.14] }, () => {
        kit.add(
          cbox(0.045, 0.19 * A, 0.34 * A, { c: 0.014, front: [1, 0.85], top: [1, 0.9] }),
          'paint',
          C.white,
        )
        kit.at({ p: [0.023, 0, 0], r: [0, PI / 2, 0] }, () => {
          hazard(kit, 0.28 * A, 0.04, 6, { p: [0, -0.06 * A, 0] }, acc)
          decal(kit, 'number', 0.09, 0.09, { p: [0.06, 0.03, 0] }, C.black)
          decal(kit, 'warning', 0.04, 0.04, { p: [-0.08, 0.035, 0] }, C.black)
        })
        if (heavy)
          kit.add(cbox(0.04, 0.12, 0.3, { c: 0.012 }), 'paint', C.white2, {
            p: [0.025, -0.15, 0],
            r: [0, 0, 0.12],
          })
      })
      kit.add(cbox(0.08, 0.07, 0.18, { c: 0.012 }), 'metal', C.frame, { p: [0.15, -0.08, 0] })
    }),
  )
}

export function upperArm(kit: Kit, cfg: Config, side: 1 | -1): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const L = RIG.upperArm
  sided(kit, side, () => {
    kit.add(sphere(0.082, 16), 'metal', C.dsteel)
    kit.add(ccyl(0.05, L * 0.8), 'metal', C.frame, { p: [0, -L * 0.5, 0] })
    kit.add(cbox(0.15 * A, 0.22, 0.16 * A, { c: 0.02, top: [1.08, 1.06] }), 'paint', C.white, {
      p: [0.012, -0.19, -0.005],
    })
    kit.at({ p: [0.012 + 0.075 * A, -0.19, -0.005], r: [0, PI / 2, 0] }, () => {
      stripe(kit, 0.025, 0.18, { p: [0.03, 0, 0] }, acc)
      stripe(kit, 0.012, 0.18, { p: [-0.005, 0, 0] }, acc)
    })
    kit.add(
      tube(
        [
          [-0.03, -0.05, -0.07],
          [-0.04, -0.2, -0.09],
          [-0.02, -0.36, -0.07],
        ],
        0.01,
      ),
      'metal',
      C.rubber,
    )
    // Elbow
    kit.add(ccyl(0.068, 0.16, 'x'), 'metal', C.dsteel, { p: [0, -L, 0] })
    kit.mirrorX(() => kit.add(cyl(0.04, 0.012, 'x', 12), 'metal', C.steel, { p: [0.085, -L, 0] }))
    kit.add(cbox(0.13, 0.09, 0.06, { c: 0.012 }), 'paint', C.white2, {
      p: [0, -L + 0.01, -0.07],
      r: [0.3, 0, 0],
    })
  })
}

export function forearm(kit: Kit, cfg: Config, side: 1 | -1): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const L = RIG.forearm
  sided(kit, side, () => {
    kit.add(ccyl(0.048, L * 0.85), 'metal', C.frame, { p: [0, -L * 0.5, 0] })
    kit.at({ p: [0.008, -0.16, -0.012] }, () => {
      kit.add(
        cbox(0.175 * A, 0.27, 0.18 * A, { c: 0.022, top: [1.12, 1.12], front: [0.92, 1] }),
        'paint',
        C.white,
      )
      kit.add(cbox(0.12 * A, 0.2, 0.03, { c: 0.008 }), 'paint', C.dgrey, { p: [0, -0.01, 0.09 * A + 0.008] })
      kit.at({ p: [0.088 * A + 0.003, 0, 0], r: [0, PI / 2, -0.03] }, () => {
        stripe(kit, 0.03, 0.2, { p: [-0.03, 0, 0] }, acc)
        bolts(
          kit,
          [
            [0.05, -0.1],
            [-0.06, -0.1],
            [0.05, 0.11],
            [-0.06, 0.11],
          ],
          0,
          0.006,
        )
      })
    })
    kit.add(ccyl(0.056, 0.05), 'metal', C.dsteel, { p: [0, -L + 0.02, 0] })
  })
}

/** Articulated finger chain (static grip pose) from `base`, curling towards +Z. */
function finger(kit: Kit, base: V3, lens: readonly number[], curls: readonly number[], w: number): void {
  let y = base[1]
  let z = base[2]
  let ang = 0
  for (let i = 0; i < lens.length; i++) {
    ang += curls[i] ?? 0
    const len = lens[i] ?? 0
    const ny = y - Math.cos(ang) * len
    const nz = z + Math.sin(ang) * len
    const a: V3 = [base[0], y, z]
    const b: V3 = [base[0], ny, nz]
    kit.add(cyl(w * 0.45, w * 1.05, 'x', 8), 'metal', C.dsteel, { p: a })
    link(kit, a, b, (l) => cbox(w, l * 0.95, w * 1.1, { c: w * 0.2 }), 'metal', C.frame)
    if (i < 2) {
      // Armoured cap on the back of the segment (opposite to the curl).
      const back: V3 = [
        base[0],
        (y + ny) / 2 - Math.sin(ang) * w * 0.55,
        (z + nz) / 2 - Math.cos(ang) * w * 0.55,
      ]
      kit.add(cbox(w * 1.05, len * 0.8, w * 0.45, { c: w * 0.15 }), 'paint', C.white, {
        p: back,
        r: [-ang, 0, 0],
      })
    }
    y = ny
    z = nz
  }
}

export function hand(kit: Kit, cfg: Config, side: 1 | -1): void {
  void cfg
  sided(kit, side, () => {
    kit.add(sphere(0.042, 12), 'metal', C.dsteel)
    kit.add(cbox(0.1, 0.085, 0.05, { c: 0.012 }), 'metal', C.frame, { p: [0, -0.055, 0.008] })
    kit.add(cbox(0.106, 0.08, 0.026, { c: 0.008, top: [0.9, 1] }), 'paint', C.white, {
      p: [0, -0.052, -0.026],
    })
    const xs = [-0.036, -0.012, 0.012, 0.036]
    for (let i = 0; i < 4; i++) {
      const x = xs[i] ?? 0
      const k = 1 - Math.abs(i - 1.5) * 0.06
      finger(kit, [x, -0.1, 0.01], [0.045 * k, 0.034 * k, 0.026 * k], [1.0, 1.3, 0.9], 0.02)
    }
    // Thumb wraps from the -X side (mirrored for the left hand) over the bar.
    const t0: V3 = [-0.052, -0.045, 0.03]
    const t1: V3 = [-0.045, -0.075, 0.075]
    const t2: V3 = [-0.02, -0.095, 0.09]
    const t3: V3 = [0.004, -0.105, 0.085]
    kit.add(sphere(0.016, 8), 'metal', C.dsteel, { p: t0 })
    link(kit, t0, t1, (l) => cbox(0.024, l, 0.026, { c: 0.005 }), 'paint', C.white)
    link(kit, t1, t2, (l) => cbox(0.021, l, 0.022, { c: 0.005 }), 'metal', C.frame)
    link(kit, t2, t3, (l) => cbox(0.019, l, 0.02, { c: 0.005 }), 'metal', C.frame)
  })
}

// ───────────────────────────── biped legs ─────────────────────────────

export function thigh(kit: Kit, cfg: Config, side: 1 | -1): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const L = RIG.thigh
  sided(kit, side, () => {
    kit.add(sphere(0.075, 14), 'metal', C.dsteel)
    kit.add(ccyl(0.058, L * 0.85), 'metal', C.frame, { p: [0, -L * 0.5, 0] })
    kit.add(cbox(0.11, 0.3, 0.07, { c: 0.015 }), 'metal', C.dsteel, { p: [0, -0.24, -0.07] })
    kit.at({ p: [0, -0.2, 0.04] }, () => {
      kit.add(
        cbox(0.205 * A, 0.32, 0.14 * A, { c: 0.024, top: [1.12, 1.0], front: [0.84, 1] }),
        'paint',
        C.white,
      )
      if (cfg.armor === 'heavy')
        kit.add(cbox(0.16, 0.18, 0.03, { c: 0.01, front: [0.9, 0.9] }), 'paint', C.white2, {
          p: [0, 0.03, 0.08 * A],
        })
      bolts(
        kit,
        [
          [-0.07, 0.13],
          [0.07, 0.13],
        ],
        0.07 * A,
        0.007,
      )
    })
    kit.at({ p: [0.112 * A, -0.21, -0.005], r: [0, 0, 0.04] }, () => {
      kit.add(cbox(0.045, 0.26, 0.19 * A, { c: 0.012, front: [1, 0.9] }), 'paint', C.white2)
      kit.at({ p: [0.023, 0, 0], r: [0, PI / 2, 0] }, () => {
        stripe(kit, 0.16 * A, 0.03, { p: [0, -0.07, 0] }, acc)
        decal(kit, 'text', 0.12, 0.06, { p: [0, 0.04, 0] }, C.black)
      })
    })
    kit.add(
      tube(
        [
          [-0.06, -0.05, -0.04],
          [-0.07, -0.25, -0.08],
          [-0.05, -0.44, -0.06],
        ],
        0.011,
      ),
      'metal',
      C.rubber,
    )
  })
}

export function shin(kit: Kit, cfg: Config, side: 1 | -1): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const L = RIG.shin
  sided(kit, side, () => {
    kit.add(ccyl(0.072, 0.17, 'x'), 'metal', C.dsteel)
    kit.mirrorX(() => kit.add(cyl(0.045, 0.012, 'x', 12), 'metal', C.steel, { p: [0.09, 0, 0] }))
    kit.add(ccyl(0.05, L * 0.85), 'metal', C.frame, { p: [0, -L * 0.52, -0.01] })
    // Knee cap with status light
    kit.at({ p: [0, 0.0, 0.085], r: [0.25, 0, 0] }, () => {
      kit.add(cbox(0.13, 0.15, 0.07, { c: 0.016, front: [0.75, 0.85] }), 'paint', C.white)
      kit.add(cbox(0.05, 0.012, 0.006), 'metal', C.black, { p: [0, -0.02, 0.036] }, { jitter: 0 })
    })
    // Shin guard
    kit.at({ p: [0, -0.24, 0.07] }, () => {
      kit.add(
        cbox(0.17 * A, 0.32, 0.085 * A, { c: 0.02, top: [1.2, 1.15], front: [0.84, 1] }),
        'paint',
        C.white,
      )
      stripe(kit, 0.024, 0.2, { p: [0, -0.02, 0.0375 * A] }, acc)
      hazard(kit, 0.1, 0.02, 3, { p: [0, 0.12, 0.0425 * A] }, C.dgrey)
    })
    // Calf
    kit.add(cbox(0.155 * A, 0.28, 0.12 * A, { c: 0.02, top: [1.1, 1.3] }), 'paint', C.dgrey, {
      p: [0, -0.17, -0.055],
    })
    vent(kit, 0.07, 0.1, 4, { p: [0, -0.17, -0.11 * A - 0.002], r: [0, PI, 0] }, C.frame, C.dsteel)
    // Ankle
    kit.add(ccyl(0.058, 0.14, 'x'), 'metal', C.dsteel, { p: [0, -L, 0] })
  })
}

export function foot(kit: Kit, cfg: Config, side: 1 | -1): void {
  const A = cfg.A
  const acc = accentColor(cfg)
  const g = -RIG.ankle
  sided(kit, side, () => {
    kit.add(sphere(0.05, 12), 'metal', C.dsteel)
    kit.add(cbox(0.16 * A, 0.07, 0.12, { c: 0.015 }), 'paint', C.dgrey, { p: [0, -0.01, -0.005] })
    // Sole
    kit.add(cbox(0.17, 0.035, 0.36, { c: 0.01 }), 'metal', C.rubber, { p: [0, g + 0.0175, 0.05] })
    for (let i = 0; i < 5; i++)
      kit.add(cbox(0.168, 0.01, 0.018), 'metal', C.black, { p: [0, g + 0.003, -0.08 + i * 0.065] })
    // Instep and toe plates
    kit.add(
      cbox(0.155 * A, 0.07, 0.22, { c: 0.016, top: [0.8, 0.72], front: [0.92, 0.7] }),
      'paint',
      C.white,
      { p: [0, g + 0.07, 0.06] },
    )
    kit.at({ p: [0, g + 0.05, 0.19], r: [0.18, 0, 0] }, () => {
      kit.add(cbox(0.165, 0.05, 0.1, { c: 0.014, front: [0.88, 0.7] }), 'paint', C.white2)
      stripe(kit, 0.12, 0.012, { p: [0, 0.0, 0.05] }, acc)
    })
    // Heel
    kit.add(cbox(0.12, 0.08, 0.08, { c: 0.014 }), 'metal', C.dsteel, { p: [0, g + 0.05, -0.1] })
    kit.add(cbox(0.07, 0.03, 0.06, { c: 0.008 }), 'paint', C.grey, {
      p: [0, g + 0.09, -0.13],
      r: [-0.4, 0, 0],
    })
    kit.mirrorX(() => kit.add(cyl(0.02, 0.012, 'x', 10), 'metal', C.steel, { p: [0.083, g + 0.05, -0.1] }))
  })
}
