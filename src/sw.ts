/// <reference lib="webworker" />
// Cyberquest service worker: an installable game that starts offline in solo.
// Built by src/build/delivery.ts, which replaces __CQ_BUILD__ with this build's file list.
//
// - One cache whose entries are keyed by content revision: files unchanged between
//   deploys are kept, stale ones are dropped when a new worker activates.
// - Hashed files (/assets/*) and the public files of this build are served cache-first;
//   the shell and models are precached on install, audio and art when first used.
// - Navigations are network-first (with navigation preload), so an online player always gets the current page
//   (and a client that speaks the co-op server's protocol version); the cached page is
//   the fallback offline or after a timeout.
// - Anything not in the build (the /coop WebSocket, queries, other origins) is untouched.

const sw = self as unknown as ServiceWorkerGlobalScope

interface Build {
  /** Every servable file of the build, path -> content revision. */
  files: Record<string, string>
  /** Paths to cache on install. */
  precache: string[]
}

declare const __CQ_BUILD__: Build
const build = __CQ_BUILD__
const cacheName = 'cyberquest'
const page = '/index.html'
/** How long a navigation waits for the network before the cached page is used. */
const navigationTimeout = 4000

/** Cache key of a path in this build, undefined for unknown paths. */
function key(path: string): string | undefined {
  const revision = build.files[path]
  if (revision === undefined) return undefined
  // Hashed file names already change with their content.
  return path.startsWith('/assets/') ? path : `${path}?rev=${revision}`
}

async function store(cache: Cache, path: string, response: Response): Promise<void> {
  const k = key(path)
  if (k && response.status === 200 && response.type === 'basic') await cache.put(k, response)
}

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await Promise.all(
        build.precache.map(async (path) => {
          if (await cache.match(key(path) ?? path)) return
          // Revalidate unhashed files so the cached bytes match this build.
          const response = await fetch(path, { cache: path.startsWith('/assets/') ? 'default' : 'no-cache' })
          if (!response.ok) throw new Error(`precache ${path}: HTTP ${response.status}`)
          await store(cache, path, response)
        }),
      )
      await sw.skipWaiting()
    })(),
  )
})

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== cacheName) await caches.delete(name)
      const cache = await caches.open(cacheName)
      const current = new Set(
        Object.keys(build.files).map((path) => new URL(key(path)!, sw.location.origin).href),
      )
      for (const request of await cache.keys()) if (!current.has(request.url)) await cache.delete(request)
      // The page request starts while the worker boots instead of after.
      await sw.registration.navigationPreload?.enable()
      await sw.clients.claim()
    })(),
  )
})

sw.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || request.headers.has('range')) return
  const url = new URL(request.url)
  if (url.origin !== sw.location.origin) return
  if (request.mode === 'navigate') {
    if (url.pathname === '/' || url.pathname === page || !/\.[^/]*$/.test(url.pathname))
      event.respondWith(navigate(event))
    return
  }
  if (url.search || key(url.pathname) === undefined) return
  event.respondWith(cached(event, url.pathname, request))
})

async function navigate(event: FetchEvent): Promise<Response> {
  const network = (async () =>
    ((await event.preloadResponse) as Response | undefined) ?? fetch(event.request))()
  network.catch(() => undefined)
  const fallback = async () => (await caches.open(cacheName)).match(key(page)!)
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Response | undefined>((resolve) => {
    timer = setTimeout(() => resolve(fallback()), navigationTimeout)
  })
  try {
    const response = await Promise.race([network, late])
    if (response) return response
    return await network
  } catch {
    return (await fallback()) ?? Response.error()
  } finally {
    clearTimeout(timer)
  }
}

async function cached(event: FetchEvent, path: string, request: Request): Promise<Response> {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(key(path)!)
  if (hit) return hit
  const response = await fetch(request)
  event.waitUntil(store(cache, path, response.clone()).catch(() => undefined))
  return response
}
