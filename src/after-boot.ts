// Work that waits until the title screen is interactive, then runs when the page is idle:
// fetch and compile the game modules so the first mission or hangar opens sooner, and
// register the service worker (production builds) that makes repeat visits and solo
// play work without the network.

type Connection = { saveData?: boolean }

export function afterBoot(): void {
  const idle = (run: () => void) =>
    'requestIdleCallback' in window ? requestIdleCallback(run, { timeout: 4000 }) : setTimeout(run, 1500)
  idle(() => {
    if (import.meta.env.PROD && 'serviceWorker' in navigator)
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch((error: unknown) => console.warn('service worker:', error))
    if ((navigator as Navigator & { connection?: Connection }).connection?.saveData) return
    // A worker from an earlier visit restores the files its cache lost since (src/sw.ts).
    if (import.meta.env.PROD) navigator.serviceWorker?.controller?.postMessage('repair')
    // Errors surface again, with their own handling, when the player opens a scene.
    void import('./session.ts').catch(() => undefined)
    void import('./render/studio.ts').catch(() => undefined)
  })
}
