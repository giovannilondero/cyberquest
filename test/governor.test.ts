import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Governor, LADDER, type QualityStep } from '../src/render/governor.ts'

/** Frame work of a device at a quality step, in ms. */
type Device = (step: QualityStep, at: number) => number

/** A GPU whose cost follows the pixel count, plus shadows and a fixed part. */
const gpu =
  (fixed: number, fill: number, shadow = 4): Device =>
  (step) =>
    fixed +
    fill * step.scale * step.scale +
    { full: shadow, 'half-rate': shadow / 2, coarse: shadow / 3, off: 0 }[step.shadows]

/** Frames the display shows: work rounded up to whole refresh intervals (vsync). */
function run(governor: Governor, device: Device, seconds: number, hz = 60, from = 0) {
  const refresh = 1000 / hz
  const frames: { at: number; ms: number; level: number }[] = []
  const changes: number[] = []
  for (let at = from; at < from + seconds * 1000;) {
    const ms = Math.ceil(device(governor.step, at) / refresh - 1e-9) * refresh
    at += ms
    if (governor.frame(ms)) changes.push(at)
    frames.push({ at, ms, level: governor.level })
  }
  return { frames, changes, end: from + seconds * 1000 }
}

const fps = (frames: { ms: number }[]) => (1000 * frames.length) / frames.reduce((s, f) => s + f.ms, 0)

test('a device with headroom keeps full quality and never changes', () => {
  const g = new Governor()
  const { changes } = run(g, gpu(4, 8), 120)
  assert.equal(changes.length, 0)
  assert.equal(g.level, 0)
})

test('an overloaded GPU trades resolution and shadows for at least 50 fps, then holds still', () => {
  const g = new Governor()
  const { frames, changes } = run(g, gpu(3, 24), 120)
  assert.ok(g.level > 0)
  const settled = frames.filter((f) => f.at > 20_000)
  assert.ok(fps(settled) >= 50, `fps ${fps(settled).toFixed(1)}`)
  // A failed try up undoes itself and waits twice as long each time: rare, brief changes.
  const late = changes.filter((at) => at > 20_000)
  assert.ok(late.length <= 8, `${late.length} changes after settling`)
  // Shadows went first: never full shadows at a reduced scale when it settles.
  const step = LADDER[g.level]!
  assert.notEqual(step.shadows, 'full')
})

test('quality comes back when the load goes away', () => {
  const g = new Governor()
  const heavy = run(g, gpu(3, 30), 30)
  assert.ok(g.level >= 6)
  run(g, gpu(3, 6, 1), 60, 60, heavy.end)
  assert.equal(g.level, 0)
})

test('a display capped at 30 Hz tries stepping down once, undoes it and stays at full quality', () => {
  const g = new Governor()
  const { changes } = run(g, gpu(4, 8), 120, 30)
  // a step down, the lowest step as a probe, and back
  assert.equal(changes.length, 3)
  assert.equal(g.level, 0)
  // A cap lifted later: quality still free to drop if frames really get slow.
  run(g, gpu(4, 8), 2, 60)
  run(g, gpu(3, 24), 10, 60)
  assert.ok(g.level > 0)
})

test('a very slow device reaches the lowest step within a few frames', () => {
  const g = new Governor()
  const { frames } = run(g, gpu(20, 300, 40), 20, 1000)
  const first = frames.findIndex((f) => f.level === LADDER.length - 1)
  assert.ok(first >= 0 && first <= 6, `lowest step after ${first} frames`)
})

test('isolated stutters and long pauses do not degrade quality', () => {
  const g = new Governor()
  for (let i = 0; i < 30; i++) {
    g.frame(98)
    g.frame(100)
    g.frame(5000)
    for (let k = 0; k < 19; k++) g.frame(1000 / 60)
  }
  assert.equal(g.level, 0)
})
