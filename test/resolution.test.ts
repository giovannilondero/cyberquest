import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderSize } from '../src/render/resolution.ts'

test('backing buffers share whole pixels and respect display and hardware limits', () => {
  assert.deepEqual(renderSize(1536, 864, 1.25, true, 1, 8192), { width: 1920, height: 1080 })
  assert.deepEqual(renderSize(1365, 767, 1.5, true, 1, 8192), { width: 2048, height: 1151 })
  assert.deepEqual(renderSize(1920, 1080, 1, false, 1, 4096), { width: 1920, height: 1080 })
  assert.deepEqual(renderSize(3840, 2160, 1, true, 1, 8192), { width: 3200, height: 1800 })
  assert.equal(renderSize(4096, 1024, 2, true, 1, 2048).width, 2048)
})
