import { DurableObject } from 'cloudflare:workers'
import { createHub } from '../src/net/hub.ts'
import { path } from '../src/net/protocol.ts'
import { createSimulation } from '../src/sim/index.ts'

interface Env {
  ROOMS: DurableObjectNamespace<Rooms>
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

export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname !== path) return new Response('Not found', { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 })
    }
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) return new Response('Forbidden', { status: 403 })
    return env.ROOMS.getByName('cyberquest-weur', { locationHint: 'weur' }).fetch(request)
  },
} satisfies ExportedHandler<Env>
