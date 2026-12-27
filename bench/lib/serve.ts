import type { AddressInfo } from 'node:net'
import { createServer } from '../../src/net/server.ts'
import { createSimulation } from '../../src/sim/index.ts'

/**
 * Serves a build directory with the real game server on an ephemeral local port.
 * `isolated` adds cross-origin isolation headers, which raise the resolution of
 * `performance.now()` from 100 µs to 5 µs (used for the lab, never for the game).
 */
export async function serve(root: string, { isolated = false } = {}) {
  const game = createServer({ root, createSimulation, loadTimeoutMs: 30_000 })
  if (isolated)
    game.server.prependListener('request', (_, response) => {
      response.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
      response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
    })
  await new Promise<void>((resolve, reject) => {
    game.server.once('error', reject)
    game.server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = game.server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, close: () => game.close() }
}
