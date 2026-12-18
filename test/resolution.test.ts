import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AutoResolution, renderSize } from '../src/render/resolution.ts'

test('backing buffers share whole pixels and respect display and hardware limits', () => {
  assert.deepEqual(renderSize(1536, 864, 1.25, true, 1, 8192), { width: 1920, height: 1080 })
  assert.deepEqual(renderSize(1365, 767, 1.5, true, 1, 8192), { width: 2048, height: 1151 })
  assert.deepEqual(renderSize(1920, 1080, 1, false, 1, 4096), { width: 1920, height: 1080 })
  assert.deepEqual(renderSize(3840, 2160, 1, true, 1, 8192), { width: 3200, height: 1800 })
  assert.equal(renderSize(4096, 1024, 2, true, 1, 2048).width, 2048)
})

function play(auto: AutoResolution, fps: number, frames = 60) {
  let changes = 0
  for (let i = 0; i < frames; i++) if (auto.update(1 / fps)) changes++
  return changes
}

test('a frame rate cap only triggers one resolution trial and reverts it', () => {
  const auto = new AutoResolution()
  assert.equal(play(auto, 30, 900), 2)
  assert.equal(auto.scale, 1)
  play(auto, 60)
  assert.equal(play(auto, 30), 1)
})

test('sustained GPU pressure can reduce scale and fast frames restore it in stages', () => {
  const auto = new AutoResolution()
  play(auto, 18)
  play(auto, 25)
  play(auto, 36, 240)
  assert.equal(auto.scale, 0.75)
  play(auto, 60, 179)
  assert.equal(auto.scale, 0.75)
  play(auto, 60, 1)
  assert.equal(auto.scale, 0.875)
  play(auto, 60, 180)
  assert.equal(auto.scale, 1)
})

test('isolated stutters and long pauses do not degrade quality', () => {
  const auto = new AutoResolution()
  for (let i = 0; i < 30; i++) {
    auto.update(0.098)
    auto.update(0.1)
    play(auto, 60, 19)
  }
  assert.equal(auto.scale, 1)
})
