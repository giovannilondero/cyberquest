import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSimulation } from '../src/sim/index.ts'
import { checkFolder, decode, readManifest, readTape, replay } from './tape.ts'

// Fixed expected results: a change that alters the simulation on the server and
// on every client alike passes the synchronization tests, but not these.
const folder = join(import.meta.dirname, 'tapes')
const entries = readManifest(folder)
const entryOf = (name: string) => entries.find((entry) => entry.name === name)!
const shortest = entryOf('lost-28.tape')

test('the folder holds exactly the eleven listed tapes', () => checkFolder(folder))

for (const entry of entries)
  test(`${entry.name} replays its ${entry.ticks} ticks bit for bit`, () => {
    const played = replay(entry.name, readTape(folder, entry), createSimulation)
    assert.deepEqual(played, {
      ticks: Number(entry.ticks),
      outcome: entry.outcome,
      checksum: Number(entry.checksum),
    })
  })

const copy = (t: TestContext) => {
  const target = mkdtempSync(join(tmpdir(), 'cq-tapes-'))
  t.after(() => rmSync(target, { recursive: true, force: true }))
  cpSync(folder, target, { recursive: true })
  return target
}

test('missing, extra and unlisted tapes are refused', (t) => {
  const target = copy(t)
  checkFolder(target)
  const path = join(target, shortest.name)
  rmSync(path)
  assert.throws(() => checkFolder(target), /missing from .*: lost-28\.tape/)
  assert.throws(() => readTape(target, shortest), /ENOENT.*lost-28\.tape/)
  cpSync(join(folder, shortest.name), path)
  cpSync(path, join(target, 'extra.tape'))
  assert.throws(() => checkFolder(target), /not listed in index\.txt: extra\.tape/)
  rmSync(join(target, 'extra.tape'))

  // Dropping a tape together with its line is not a way out either.
  const index = join(target, 'index.txt')
  const lines = readFileSync(index, 'utf8').split('\n')
  writeFileSync(index, lines.filter((line) => !line.includes(shortest.name)).join('\n'))
  rmSync(path)
  assert.throws(() => checkFolder(target), /10 tapes instead of 11/)
  writeFileSync(index, '')
  assert.throws(() => checkFolder(target), /not listed in index\.txt/)
})

test('empty, truncated and altered tapes are refused', (t) => {
  const target = copy(t)
  const path = join(target, shortest.name)
  const data = readFileSync(path)
  for (const size of [data.length - 1, data.length >> 1, 30, 10, 4]) {
    truncateSync(path, size)
    assert.throws(() => readTape(target, shortest), /lost-28\.tape: truncated: .*index\.txt says 14976/)
  }
  truncateSync(path, 0)
  assert.throws(() => readTape(target, shortest), /lost-28\.tape: empty file/)
  writeFileSync(path, Buffer.concat([data, Buffer.alloc(1)]))
  assert.throws(() => readTape(target, shortest), /lost-28\.tape: 1 bytes after the trailer/)

  const noTicks = Buffer.from(data)
  noTicks.writeUInt32LE(0, 8)
  assert.throws(() => decode(noTicks), /no ticks/)
  // The initial generator state is not replayed, only the digest sees it.
  const altered = Buffer.from(data)
  altered[24]! ^= 1
  writeFileSync(path, altered)
  assert.throws(() => readTape(target, shortest), /lost-28\.tape: not the listed tape: digest \w+, index/)
  // A whole, valid tape under the name of another one.
  cpSync(join(folder, 'arena-rain.tape'), path)
  assert.throws(() => readTape(target, shortest), /lost-28\.tape: not the listed tape: ticks 5045/)
})

test('a mismatch names the tape, the first tick, the difference and the inputs', () => {
  const lost = readTape(folder, shortest)
  lost.ticks[299]!.checksum ^= 1
  lost.ticks[400]!.checksum ^= 1
  assert.throws(
    () => replay(shortest.name, lost, createSimulation),
    /^Error: lost-28\.tape: tick 300 of 708 is the first to differ: checksum \d+, recorded -?\d+\n {2}leaves: \[\]\n {2}commands: \[ ?\{ id: \d+, x: /,
  )

  const hurt = readTape(folder, shortest)
  hurt.ticks[599]!.sanity!.players[0]!.hp += 1
  assert.throws(
    () => replay(shortest.name, hurt, createSimulation),
    /tick 600 of 708 is the first to differ: players .* recorded /,
  )

  hurt.checksum ^= 1
  assert.throws(() => replay(shortest.name, hurt, createSimulation), /tick 0 of 708, before the first step/)

  const left = readTape(folder, entryOf('leave-04.tape'))
  const at = left.ticks.findIndex(({ leaves }) => leaves.length)
  const { leaves } = left.ticks[at]!
  left.ticks[at]!.checksum ^= 1
  assert.throws(
    () => replay('leave-04.tape', left, createSimulation),
    (error: Error) =>
      error.message.includes(`tick ${at + 1} of 5890`) &&
      error.message.includes(`leaves: [ ${leaves.join(', ')} ]`),
  )
})
