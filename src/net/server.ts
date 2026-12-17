// Production server: serves the built game from `dist` and hosts co-op on
// the same port. Run with `node src/net/server.ts` after `pnpm build`
// (PORT and HOST environment variables, default 8080 on every interface).
import { createReadStream, existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCoop } from './coop.ts'
import type { Coop, CoopOptions } from './coop.ts'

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

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
}

export function createServer(options: ServerOptions): GameServer {
  const root = resolve(options.root)
  const coop = createCoop(options)
  const server = createHttpServer((request, response) => {
    serve(root, request, response).catch(() => {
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

async function serve(root: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' })
    return void response.end()
  }
  const file = await locate(root, request.url ?? '/')
  if (file === undefined) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    return void response.end('Non trovato')
  }
  const immutable = relative(root, file.path).startsWith(`assets${sep}`)
  response.writeHead(200, {
    'Content-Type': types[extname(file.path).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': file.size,
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  if (request.method === 'HEAD') return void response.end()
  const stream = createReadStream(file.path)
  stream.on('error', () => response.destroy())
  stream.pipe(response)
}

/** Maps a URL to a file inside `root`; extension-less routes fall back to index.html. */
async function locate(root: string, url: string): Promise<{ path: string; size: number } | undefined> {
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(url, 'http://localhost').pathname)
  } catch {
    return undefined
  }
  if (pathname.includes('\0')) return undefined
  const target = resolve(root, `.${pathname}`)
  if (target !== root && !target.startsWith(root + sep)) return undefined
  const found = await file(target)
  if (found) return found
  const index = await file(join(target, 'index.html'))
  if (index) return index
  return extname(pathname) === '' ? file(join(root, 'index.html')) : undefined
}

async function file(path: string): Promise<{ path: string; size: number } | undefined> {
  try {
    const info = await stat(path)
    return info.isFile() ? { path, size: info.size } : undefined
  } catch {
    return undefined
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
