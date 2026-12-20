import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { acts, artworks, chapters, chapter, duration } from '../src/story.ts'
import { missions } from '../src/campaign.ts'

test('each mission has two unique sequences with valid artwork and time to read before co-op starts', () => {
  assert.equal(chapters.length, missions.length)
  assert.equal(acts.length * 5, missions.length)
  const lines = new Set<string>()
  const used = new Set<string>()
  for (const mission of missions) {
    const { intro, victory } = chapter(mission.id)
    assert.ok(intro.reduce((n, beat) => n + duration(beat), 0) <= 22000)
    for (const scene of [intro, victory]) {
      assert.ok(scene.length >= 2)
      for (const beat of scene) {
        const [art, voice, words] = beat
        assert.ok(voice && words.trim().length && words.length <= 125)
        assert.ok(!lines.has(words), words)
        assert.ok(duration(beat) >= 3000)
        lines.add(words)
        used.add(art)
        const sheet = Math.floor(artworks.indexOf(art) / 4)
        assert.ok(existsSync(new URL('../public/story/' + sheet + '.webp', import.meta.url)))
      }
    }
  }
  assert.deepEqual(used, new Set(artworks))
  assert.throws(() => chapter(0), RangeError)
  assert.throws(() => chapter(31), RangeError)
})

test('a vault in any mission unlocks its act’s recording exactly once, in any order', async () => {
  const { recordings, recoverRecording } = await import('../src/recordings.ts')
  const album: number[] = []
  for (let id = 30; id >= 1; id--) {
    assert.equal(recoverRecording(album, id), id % 5 === 0)
  }
  assert.deepEqual(album, [6, 5, 4, 3, 2, 1])
  assert.equal(new Set(recordings.map((track) => track.title)).size, 6)
  assert.equal(recoverRecording(album, 31), false)
  assert.equal(recoverRecording(album, 0), false)
})
