import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import type { RawData } from 'ws'

import { path } from './protocol.ts'
import { createHub } from './hub.ts'
import type { CoopOptions, CoopStats } from './hub.ts'
export type { CoopOptions, CoopStats } from './hub.ts'
export interface Coop {
  /** Takes over upgrades for the co-op path and returns true; returns false and leaves any other request alone. */
  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean
  stats(): CoopStats
  /** Disconnects everyone and stops all timers. */
  close(): Promise<void>
}

export function createCoop(options: CoopOptions): Coop {
  const hub = createHub(options)
  const server = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: options.maxMessageBytes ?? 4096,
  })
  const maxBufferedBytes = options.maxBufferedBytes ?? 1 << 20

  function handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (pathname(request.url) !== path) return false
    const address = request.socket.remoteAddress ?? 'unknown'
    if (!hub.available(address)) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      return true
    }

    server.handleUpgrade(request, socket, head, (ws) => {
      const session = hub.accept(
        {
          send(data) {
            if (ws.readyState !== WebSocket.OPEN) return
            if (ws.bufferedAmount > maxBufferedBytes) return ws.terminate()
            ws.send(data)
          },
          close(code) {
            ws.close(code)
            setTimeout(() => ws.terminate(), 2000).unref()
          },
          ping() {
            if (ws.readyState === WebSocket.OPEN) ws.ping()
          },
        },
        address,
      )
      ws.on('message', (data, binary) => session.message(binary ? undefined : text(data)))
      ws.on('pong', session.pong)
      ws.on('error', () => ws.terminate())
      ws.on('close', session.close)
    })
    return true
  }
  async function close() {
    hub.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  return { handleUpgrade, stats: hub.stats, close }
}

function pathname(url: string | undefined): string | undefined {
  try {
    return new URL(url ?? '/', 'http://localhost').pathname
  } catch {
    return undefined
  }
}

function text(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8')
  return (Buffer.isBuffer(data) ? data : Buffer.from(data)).toString('utf8')
}
