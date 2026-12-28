import { DurableObject } from 'cloudflare:workers'
import { accepted } from '../src/net/encoding.ts'
import { createHub } from '../src/net/hub.ts'
import { path } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'

interface Env {
  ROOMS: DurableObjectNamespace<Rooms>
  ASSETS: Fetcher
}

const encoder = new TextEncoder()
const maxBytes = 4096
const maxBuffered = 1 << 20

// One volatile directory keeps short room codes unique. No storage writes on
// the 60 Hz simulation path. The hub stops its timers after the last disconnect.
export class Rooms extends DurableObject<Env> {
  private readonly hub = createHub({
    createSimulation,
    loadTimeoutMs: 30_000,
    maxConnections: 128,
    maxRooms: 64,
  })

  override async fetch(request: Request): Promise<Response> {
    const address = request.headers.get('CF-Connecting-IP') ?? 'local'
    if (!this.hub.available(address)) return new Response('Busy', { status: 429 })

    const { 0: client, 1: socket } = new WebSocketPair()
    socket.accept()
    const drop = (code: number) => {
      session.close()
      if (socket.readyState === WebSocket.OPEN) socket.close(code)
    }
    const session = this.hub.accept(
      {
        send(text) {
          if (socket.readyState !== WebSocket.OPEN) return
          if (socket.bufferedAmount > maxBuffered) return drop(4001)
          try {
            socket.send(text)
          } catch {
            drop(4001)
          }
        },
        close: drop,
      },
      address,
    )

    socket.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string' || data.length > maxBytes || encoder.encode(data).length > maxBytes) {
        return drop(4002)
      }
      session.message(data)
    })
    socket.addEventListener('close', session.close)
    socket.addEventListener('error', () => drop(4001))
    return new Response(null, { status: 101, webSocket: client })
  }
}

/**
 * Cloudflare does not compress `model/gltf-binary` on the fly: serve the Brotli file the
 * build writes next to each model, or the plain one.
 */
async function model(
  request: Request<unknown, IncomingRequestCfProperties>,
  env: Env,
  url: URL,
): Promise<Response> {
  // Cloudflare rewrites Accept-Encoding to "br, gzip" even for identity-only clients.
  const accept = request.cf?.clientAcceptEncoding ?? request.headers.get('Accept-Encoding') ?? ''
  if (accepted(accept).includes('br')) {
    const response = await env.ASSETS.fetch(new Request(new URL(url.pathname + '.br', url), request))
    if (response.status === 200 || response.status === 304) {
      const headers = new Headers(response.headers)
      headers.set('Content-Type', 'model/gltf-binary')
      headers.set('Vary', 'Accept-Encoding')
      if (response.status === 200) headers.set('Content-Encoding', 'br')
      return new Response(response.body, { status: response.status, headers, encodeBody: 'manual' })
    }
  }
  const response = await env.ASSETS.fetch(request)
  const headers = new Headers(response.headers)
  headers.set('Vary', 'Accept-Encoding')
  return new Response(response.body, { status: response.status, headers })
}

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/models/') && url.pathname.endsWith('.glb')) return model(request, env, url)
    if (url.pathname !== path) return new Response('Not found', { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 })
    }
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) return new Response('Forbidden', { status: 403 })
    return env.ROOMS.getByName('cyberquest-weur', { locationHint: 'weur' }).fetch(request)
  },
} satisfies ExportedHandler<Env>
