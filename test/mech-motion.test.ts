import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, Vector3 } from 'three'
import { createMech, type MechLegs } from '../src/render/mech.ts'
import { RIG } from '../src/render/mech/rig.ts'

const FPS = 60
const HZ = 30

interface Sample {
  readonly time: number
  readonly feet: Vector3[]
}

/**
 * Drives a mech like the world renderer does: the position advances per
 * simulation tick (30 Hz) while frames run at 60 Hz.
 */
function drive(
  legs: MechLegs,
  seconds: number,
  velocity: (t: number) => readonly [number, number],
  yaw: (t: number) => number,
  dodging: (t: number) => boolean = () => false,
): { samples: Sample[]; mech: ReturnType<typeof createMech> } {
  const mech = createMech(legs, 'medium', 0xff561c)
  const feet: Object3D[] = []
  const tips: Vector3[] = []
  mech.root.traverse((o) => {
    if (legs === 'biped' && /^foot[LR]$/.test(o.name)) {
      feet.push(o)
      tips.push(new Vector3())
    }
    if (legs === 'spider' && o.name === 'tibia') {
      feet.push(o)
      tips.push(new Vector3(0, -RIG.tibia, 0))
    }
  })
  let x = 0
  let z = 0
  const samples: Sample[] = []
  let tick = 0
  for (let i = 0; i <= seconds * FPS; i++) {
    const t = i / FPS
    while (tick / HZ <= t) {
      const [vx, vz] = velocity(tick / HZ)
      x += vx / HZ
      z += vz / HZ
      tick++
    }
    const y = yaw(t)
    mech.root.position.set(x, 0, z)
    mech.root.rotation.set(0, y, 0, 'YXZ')
    mech.update(t, 1, 0, 0, { x, z, yaw: y, dodging: dodging(t) })
    mech.root.updateMatrixWorld(true)
    samples.push({ time: t, feet: feet.map((f, k) => f.localToWorld(tips[k]!.clone())) })
  }
  return { samples, mech }
}

/** Largest horizontal slip of a foot between two frames while it is on the ground. */
function slip(samples: Sample[], ground: number): number {
  let worst = 0
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!
    const b = samples[i]!
    b.feet.forEach((p, k) => {
      const q = a.feet[k]!
      if (p.y < ground && q.y < ground) worst = Math.max(worst, Math.hypot(p.x - q.x, p.z - q.z))
    })
  }
  return worst
}

for (const [name, heading] of [
  ['forward', 0],
  ['strafing', Math.PI / 2],
  ['backwards', Math.PI],
  ['diagonally', -2.3],
] as const) {
  test(`biped plants its feet while moving ${name} and aiming ahead`, () => {
    const speed = 7
    const { samples, mech } = drive(
      'biped',
      4,
      (t) => (t < 0.4 ? [0, 0] : [Math.sin(heading) * speed, Math.cos(heading) * speed]),
      () => 0,
    )
    try {
      const run = samples.filter((s) => s.time > 1)
      for (const s of run) for (const f of s.feet) assert.ok(Number.isFinite(f.x + f.y + f.z))
      // Feet touch the ground and do not skate while they are down.
      assert.ok(
        run.some((s) => s.feet.some((f) => f.y < RIG.ankle + 0.004)),
        'touches down',
      )
      assert.ok(slip(run, RIG.ankle + 0.004) < 0.02, `slip ${slip(run, RIG.ankle + 0.004)}`)
      // Both feet take turns in the air.
      for (let k = 0; k < 2; k++)
        assert.ok(
          run.some((s) => s.feet[k]!.y > RIG.ankle + 0.06),
          `foot ${k} lifts`,
        )
    } finally {
      mech.dispose()
    }
  })
}

test('spider walks on an alternating tripod in any direction', () => {
  const { samples, mech } = drive(
    'spider',
    4,
    (t) => [Math.sin(t * 0.8) * 7, Math.cos(t * 0.8) * 7],
    (t) => 0.3 * Math.sin(t),
  )
  try {
    const run = samples.filter((s) => s.time > 0.8)
    assert.equal(run[0]!.feet.length, 6)
    const down = (s: Sample): boolean[] => s.feet.map((f) => f.y < 0.02)
    for (const s of run) {
      const d = down(s)
      // At least one full tripod supports the body every frame.
      const a = d[0]! && d[2]! && d[4]!
      const b = d[1]! && d[3]! && d[5]!
      assert.ok(a || b, `support at ${s.time.toFixed(2)}: ${d.join(',')}`)
    }
    assert.ok(slip(run, 0.004) < 0.03, `slip ${slip(run, 0.004)}`)
  } finally {
    mech.dispose()
  }
})

test('feet settle back under the body after turning on the spot', () => {
  for (const legs of ['biped', 'spider'] as const) {
    const { samples, mech } = drive(
      legs,
      4,
      () => [0, 0],
      (t) => (t < 0.5 ? 0 : Math.min(1, (t - 0.5) / 0.6) * 2.4),
    )
    try {
      const end = samples.at(-1)!
      const ground = legs === 'biped' ? RIG.ankle + 0.004 : 0.004
      for (const f of end.feet) assert.ok(f.y < ground, `${legs} foot down after turning`)
      // The feet followed the turn: the stance faces the new aim.
      const lateral = end.feet.map((f) => f.x * Math.cos(2.4) - f.z * Math.sin(2.4))
      assert.ok(lateral.some((x) => x > 0.1) && lateral.some((x) => x < -0.1), `${legs} stance turned`)
      // And then stood still.
      const settled = samples.filter((s) => s.time > 3.5)
      for (let i = 1; i < settled.length; i++)
        settled[i]!.feet.forEach((f, k) => assert.ok(f.distanceTo(settled[i - 1]!.feet[k]!) < 1e-6))
    } finally {
      mech.dispose()
    }
  }
})

test('every chassis survives dashes, respawns and missing motion', () => {
  const muzzle = new Vector3()
  for (const legs of ['biped', 'spider', 'tracks'] as const) {
    const { samples, mech } = drive(
      legs,
      2,
      (t) => (t > 0.5 && t < 0.68 ? [24, 0] : t > 1.2 && t < 1.25 ? [3000, 0] : [0, 5]),
      (t) => t * 3,
      (t) => t > 0.5 && t < 0.68,
    )
    try {
      for (const s of samples) for (const f of s.feet) assert.ok(Number.isFinite(f.x + f.y + f.z), legs)
      // Falling back to the old four-argument call keeps working.
      for (let i = 0; i < 30; i++) mech.update(3 + i / 60, i % 2, 0, 1)
      mech.root.updateMatrixWorld(true)
      mech.muzzle.getWorldPosition(muzzle)
      assert.ok(Number.isFinite(muzzle.length()), legs)
    } finally {
      mech.dispose()
    }
  }
})

test('tracked hull steers along the motion while the turret keeps the aim', () => {
  const { mech } = drive(
    'tracks',
    3,
    () => [6, 0],
    () => 0,
  )
  try {
    const base = mech.root.getObjectByName('base')!
    const forward = new Vector3(0, 0, 1).applyQuaternion(base.getWorldQuaternion(base.quaternion.clone()))
    // Driving along +X with the turret aimed at +Z: the hull points along ±X.
    assert.ok(Math.abs(forward.x) > 0.95, `hull ${forward.x.toFixed(2)}`)
  } finally {
    mech.dispose()
  }
})
