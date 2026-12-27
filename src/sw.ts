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
//   the fallback offline, on a server error (5xx) or when the page is not whole after a timeout.
// - A CacheStorage that fails is a cache without the file: the network answers.
// - Once per visit an idle page (src/after-boot.ts) asks for a repair: precached files the
//   browser lost are fetched again, within a budget and only if they still are this build's.
// - Anything not in the build (the /coop WebSocket, queries, other origins) is untouched.

const sw = self as unknown as ServiceWorkerGlobalScope

interface Build {
  /** Every servable file of the build, path -> content revision (see `revision`). */
  files: Record<string, string>
  /** Paths to cache on install. */
  precache: string[]
}

declare const __CQ_BUILD__: Build
const build = __CQ_BUILD__
/** The only cache name released so far; a new one must stay in the `cyberquest-` namespace. */
const cacheName = 'cyberquest'
/** Caches of this game, any release. Others on the origin belong to someone else. */
const owned = (name: string) => name === 'cyberquest' || name.startsWith('cyberquest-')
const page = '/index.html'
/** How long a navigation waits for the whole page before the cached one is used. */
const navigationTimeout = 4000
/** A repair starts no further file after this many bytes; the next visit goes on. */
const repairBytes = 2 << 20
/** And it gives up after this long, in milliseconds. */
const repairTime = 20_000

/** Cache key of a path in this build, undefined for unknown paths. */
function key(path: string): string | undefined {
  const revision = build.files[path]
  if (revision === undefined) return undefined
  // Hashed file names already change with their content.
  return path.startsWith('/assets/') ? path : `${path}?rev=${revision}`
}

/** The cached file of a path, undefined when it is missing or the storage fails. */
async function lookup(path: string): Promise<Response | undefined> {
  try {
    return await (await caches.open(cacheName)).match(key(path)!)
  } catch {
    return undefined
  }
}

async function store(cache: Cache, path: string, response: Response): Promise<void> {
  const k = key(path)
  if (k && response.status === 200 && response.type === 'basic') await cache.put(k, response)
}

/** Fetches a file for the cache; unhashed ones are revalidated so the bytes are current. */
function download(path: string, init?: RequestInit): Promise<Response> {
  return fetch(path, { ...init, cache: path.startsWith('/assets/') ? 'default' : 'no-cache' })
}

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await Promise.all(
        build.precache.map(async (path) => {
          if (await cache.match(key(path) ?? path)) return
          const response = await download(path)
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
      for (const name of await caches.keys()) if (owned(name) && name !== cacheName) await caches.delete(name)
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

let repairing: Promise<void> | undefined

sw.addEventListener('message', (event) => {
  if (event.data !== 'repair') return
  // Tabs that ask together share one repair. A failure waits for the next visit.
  repairing ??= repair()
    .catch(() => undefined)
    .finally(() => (repairing = undefined))
  event.waitUntil(repairing)
})

/** Restores the precached files missing from the cache, the page first and one at a time. */
async function repair(): Promise<void> {
  const cache = await caches.open(cacheName)
  const held = new Set((await cache.keys()).map((request) => request.url))
  const missing = build.precache
    .filter((path) => !held.has(new URL(key(path)!, sw.location.origin).href))
    .sort((a, b) => Number(b === page) - Number(a === page))
  if (!missing.length) return
  const signal = AbortSignal.timeout(repairTime)
  let bytes = 0
  for (const path of missing) {
    if (bytes >= repairBytes) return
    const response = await download(path, { priority: 'low', signal })
    if (response.status >= 500) return
    if (response.status !== 200 || response.type !== 'basic') continue
    const data = await response.arrayBuffer()
    bytes += data.byteLength
    // After a deploy the same path can hold the next build's file.
    if ((await revision(data)) !== build.files[path]) continue
    await cache.put(key(path)!, new Response(data, { headers: response.headers }))
  }
}

/** Content revision of a file, computed like src/build/delivery.ts does. */
async function revision(data: ArrayBuffer): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return btoa(String.fromCharCode(...hash))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .slice(0, 12)
}

async function navigate(event: FetchEvent): Promise<Response> {
  const network = (async () =>
    ((await event.preloadResponse) as Response | undefined) ?? fetch(event.request))()
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  /** The answer once it can be shown: read to its end, unless it is a redirect or a 4xx. */
  const whole = network.then(async (response) => {
    if (response.status >= 500) throw new Error(`HTTP ${response.status}`)
    if (!response.ok) return response
    // The page is small. Reading a copy keeps the original, with its URL and headers, to return.
    reader = response.clone().body?.getReader()
    while (reader && !(await reader.read()).done);
    return response
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), navigationTimeout)
  })
  const response = await Promise.race([whole, late]).catch(() => undefined)
  clearTimeout(timer)
  if (response) return response

  const hit = await lookup(page)
  // Nothing better to show: the server's own error, or what is still arriving.
  if (!hit) return network.catch(() => Response.error())
  // Both copies have to go for the browser to stop the download.
  const cancel = (response: Response) => Promise.all([response.body?.cancel(), reader?.cancel()])
  network.then(cancel).catch(() => undefined)
  // Hosts that redirect /index.html to / leave a redirected response in the cache, which
  // browsers refuse as the answer to a navigation.
  if (!hit.redirected) return hit
  return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers: hit.headers })
}

async function cached(event: FetchEvent, path: string, request: Request): Promise<Response> {
  const hit = await lookup(path)
  if (hit) return hit
  const response = await fetch(request)
  const copy = response.clone()
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => store(cache, path, copy))
      .catch(() => undefined),
  )
  return response
}
