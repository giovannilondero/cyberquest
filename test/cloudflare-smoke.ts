// Exercise the deployed Worker or the local workerd runtime via the actual client.
// Keep this separate from 'pnpm test' so unit tests never contact a live service.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { neutral, standard } from '../src/game.ts'
import type { Simulation } from '../src/game.ts'
import { connect } from '../src/net/client.ts'
import type { Connection } from '../src/net/client.ts'
import { path, checksumInterval, maxPilots } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'

const site = new URL(process.argv[2] ?? 'http://localhost:1337')
const url = new URL(path, site)
const response = await fetch(site, { signal: AbortSignal.timeout(10000) })
assert.equal(response.status, 200)
const html = await response.text()
assert.match(html, /id="solo"/)
if (process.argv.includes('--check-build')) {
  const built = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8')
  const entry = built.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1]
  assert.ok(entry, 'Missing game entry in dist/index.html')
  assert.ok(html.includes(entry), 'Expected the deployed page to load ' + entry)
  const script = await fetch(new URL(entry, site), { signal: AbortSignal.timeout(10000) })
  assert.equal(script.status, 200)
  assert.match(script.headers.get('content-type') ?? '', /javascript/)
}
assert.equal((await fetch(url, { signal: AbortSignal.timeout(10000) })).status, 426)
url.protocol = site.protocol === 'https:' ? 'wss:' : 'ws:'

const peers: Connection[] = []
const ticks = Array<number>(maxPilots).fill(0)
const done = new Promise<void>((resolve, reject) => {
  setTimeout(() => reject(new Error('Timed out at frames ' + ticks.join(', '))), 20000).unref()
  function join(index: number, code: string) {
    let sim: Simulation
    const peer = connect(
      { name: 'Check' + index, code, mission: 1, map: 'rain', loadout: { ...standard, guns: [index] } },
      {
        lobby(lobby) {
          if (index !== 0) return
          if (peers.length === 1) {
            for (let i = 1; i < maxPilots; i++) join(i, lobby.code)
          }
          if (lobby.ready === maxPilots) peer.start()
        },
        start(run) {
          assert.equal(run.pilots.length, maxPilots)
          assert.equal(run.mission, 1)
          sim = createSimulation(run)
          peer.loaded()
          peer.send({ ...neutral, fire: true, yaw: index })
        },
        frame(commands, removed) {
          assert.deepEqual(removed, [])
          const view = sim.step(commands)
          ticks[index] = view.tick
          if (ticks.every((n) => n > checksumInterval * 4)) resolve()
          return view
        },
        error: (message) => reject(new Error(message)),
      },
      { url: url.href },
    )
    peers.push(peer)
  }
  join(0, '')
})
try {
  await done
  console.log(site.origin, 'OK; synchronized pilot ticks', ticks)
} finally {
  for (const peer of peers) peer.close()
}
