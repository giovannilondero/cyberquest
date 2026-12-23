import type { CDPSession } from '@playwright/test'

/** No request in flight for this long counts as "network idle". */
export const IDLE_MS = 1000

/** Streams stay open as long as they play: they never count as "in flight". */
const longLived = new Set(['Media', 'WebSocket', 'EventSource'])

/**
 * A request still open after this long without any network event is treated as
 * finished: CDP occasionally never reports the end of a request (seen with an
 * image answered from the memory cache on a reload).
 */
const STUCK_MS = 10_000

/** Counts requests in flight through CDP, to know when the network has gone quiet. */
export function inflight(cdp: CDPSession, quietMs = IDLE_MS) {
  const open = new Map<string, { url: string; since: number }>()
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
    if (!longLived.has(type ?? '')) open.set(requestId, { url: request.url, since: Date.now() })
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
      const active = () => [...open.values()].filter((r) => Date.now() - r.since < STUCK_MS)
      while (active().length || Date.now() - lastChange < quietMs) {
        if (Date.now() > until)
          throw new Error(
            `network not idle after ${timeoutMs} ms: ${active()
              .map((r) => r.url)
              .join(', ')}`,
          )
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    },
  }
}
