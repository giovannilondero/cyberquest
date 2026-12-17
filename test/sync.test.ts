import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { connect, type Connection } from '../src/net/client.ts'
import { createServer } from '../src/net/server.ts'
import { createSimulation } from '../src/sim/index.ts'
import { neutral, standard, type Simulation, type View } from '../src/game.ts'

// Use the same WebSocket interface and decoder as the browser. The real server
// is the oracle, including the exact tick at which a disconnected seat leaves.
test('four pilots stay in sync through combat and a host disconnect', { timeout: 15000 }, async (t) => {
  const expected = new Map<number, View>()
  const server = createServer({
    root: 'dist',
    createSimulation(run) {
      const sim = createSimulation(run)
      return {
        ...sim,
        step(commands) {
          const result = sim.step(commands)
          expected.set(result.tick, result)
          return result
        },
      }
    },
  })
  const clients: Connection[] = []
  t.after(async () => {
    for (const c of clients) c.close()
    await server.close()
  })
  server.server.listen(0, '127.0.0.1')
  await once(server.server, 'listening')
  const address = server.server.address()
  assert(address && typeof address !== 'string')
  const url = 'ws://127.0.0.1:' + address.port + '/coop'
  const length = Number(process.env.SYNC_TICKS || 210)
  let peers = 0
  const done = new Set<number>()
  await new Promise<void>((resolve, reject) => {
    function join(code: string, index: number) {
      let sim: Simulation
      const c = connect(
        { code, name: 'Pilot ' + index, loadout: standard, map: 'rain' },
        {
          error: (message) => reject(new Error(message)),
          lobby(lobby) {
            if (index !== 0) return
            if (!code) {
              code = lobby.code
              for (let i = 1; i < 4; i++) join(code, i)
            }
            if (lobby.pilots.length === 4) c.start()
          },
          start(run) {
            peers++
            sim = createSimulation(run)
            c.send({ ...neutral, weapon: index, yaw: index * 1.6, fire: true, x: index % 2 ? 1 : -1 })
          },
          frame(commands, removed) {
            try {
              for (const id of removed) sim.remove(id)
              const view = sim.step(commands)
              assert.deepEqual(view, expected.get(view.tick))
              if (index === 0 && view.tick === 90) c.close()
              if (view.tick === 100)
                c.send({ ...neutral, fire: true, yaw: 3, weapon: index, hack: true, dash: true })
              if (view.tick === length) {
                assert.equal(view.players.length, 3)
                done.add(index)
                if (done.size === 3) resolve()
              }
              return view
            } catch (error) {
              reject(error)
            }
          },
        },
        { url },
      )
      clients.push(c)
    }
    join('', 0)
  })
  assert.equal(peers, 4)
  assert(expected.get(100)?.events !== undefined)
  assert(Array.from(expected.values()).some((v) => v.events.some((e) => e.kind === 'hack')))
})
