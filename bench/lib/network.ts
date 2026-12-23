import type { CDPSession } from '@playwright/test'

/** No request in flight for this long counts as "network idle". */
export const IDLE_MS = 1000

/** Streams stay open as long as they play: they never count as "in flight". */
const longLived = new Set(['Media', 'WebSocket', 'EventSource'])

/** Counts requests in flight through CDP, to know when the network has gone quiet. */
export function inflight(cdp: CDPSession, quietMs = IDLE_MS) {
  const open = new Map<string, string>()
  let lastChange = Date.now()
  const begin = ({
    requestId,
    type,
    request,
  }: {
    requestId: string
    type?: string
    request: { url: string }
  }) => {
    if (!longLived.has(type ?? '')) open.set(requestId, request.url)
    lastChange = Date.now()
  }
  const end = ({ requestId }: { requestId: string }) => {
    open.delete(requestId)
    lastChange = Date.now()
  }
  cdp.on('Network.requestWillBeSent', begin)
  cdp.on('Network.loadingFinished', end)
  cdp.on('Network.loadingFailed', end)
  return {
    /** Forget requests of the previous document (call right before a navigation). */
    reset() {
      open.clear()
      lastChange = Date.now()
    },
    async idle(timeoutMs = 90_000) {
      const until = Date.now() + timeoutMs
      while (open.size || Date.now() - lastChange < quietMs) {
        if (Date.now() > until)
          throw new Error(`network not idle after ${timeoutMs} ms: ${[...open.values()].join(', ')}`)
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    },
  }
}
