// Production server: serves the built game from `dist` and hosts co-op on
// the same port. Run with `node src/net/server.ts` after `pnpm build`
// (PORT and HOST environment variables, default 8080 on every interface).
import { existsSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import type { Server } from 'node:http'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCoop } from './coop.ts'
import type { Coop, CoopOptions } from './coop.ts'
import { serveStatic } from './static.ts'

export interface ServerOptions extends CoopOptions {
  /** Directory with the built game (index.html and assets). */
  root: string
}

export interface GameServer {
  server: Server
  coop: Coop
  /** Disconnects co-op players, then stops accepting HTTP requests. */
  close(): Promise<void>
}

export function createServer(options: ServerOptions): GameServer {
  const root = resolve(options.root)
  const coop = createCoop(options)
  const server = createHttpServer((request, response) => {
    serveStatic(root, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })
  server.on('upgrade', (request, socket, head) => {
    if (!coop.handleUpgrade(request, socket, head)) socket.destroy()
  })
  return {
    server,
    coop,
    async close() {
      await coop.close()
      await new Promise<void>((done) => {
        server.close(() => done())
        server.closeAllConnections()
      })
    },
  }
}

if (import.meta.main) {
  const root = fileURLToPath(new URL('../../dist', import.meta.url))
  if (!existsSync(join(root, 'index.html'))) {
    console.error(`Nessuna build in ${root}: esegui prima "pnpm build".`)
    process.exit(1)
  }
  const { createSimulation } = await import('../sim/index.ts')
  const port = Number(process.env['PORT'] ?? 8080)
  const host = process.env['HOST']
  const game = createServer({ root, createSimulation, loadTimeoutMs: 30_000 })
  game.server.listen(port, host, () => console.log(`CyberQuest su http://${host ?? 'localhost'}:${port}`))
  const shutdown = () => {
    game.close().then(
      () => process.exit(0),
      () => process.exit(1),
    )
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}
