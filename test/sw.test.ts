// The service worker (src/sw.ts) in a sandbox: the real file, built like src/build/delivery.ts
// does, with a fake network, CacheStorage and clock. e2e/offline.spec.ts runs it in a browser.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { transformWithOxc } from 'vite'

const origin = 'https://game.test'
const { code } = await transformWithOxc(
  await readFile(new URL('../src/sw.ts', import.meta.url), 'utf8'),
  'sw.ts',
  { lang: 'ts' },
)
const revision = (body: string) => createHash('sha256').update(body).digest('base64url').slice(0, 12)

const shell: Record<string, string> = {
  '/assets/lobby-1.js': 'lobby',
  '/index.html': '<title>cached build</title>',
  '/models/bosses.glb': 'bosses',
}
const files = Object.fromEntries(Object.entries(shell).map(([path, body]) => [path, revision(body)]))
const keyOf = (path: string) =>
  origin + (path.startsWith('/assets/') ? path : `${path}?rev=${files[path] ?? 'unknown'}`)

class FakeCache {
  entries = new Map<string, Response>()
  async match(key: string) {
    return this.entries.get(new URL(key, origin).href)?.clone()
  }
  async put(key: string, response: Response) {
    this.entries.set(new URL(key, origin).href, response)
  }
  async delete(request: { url: string }) {
    return this.entries.delete(request.url)
  }
  async keys() {
    return [...this.entries.keys()].map((url) => ({ url }))
  }
}

/** A response as the network gives it: same-origin, so `basic`. */
function basic(body: BodyInit | null, init?: ResponseInit): Response {
  return Object.defineProperty(new Response(body, init), 'type', { value: 'basic' })
}

function stream(start: (controller: ReadableStreamDefaultController<Uint8Array>) => void, cancel = () => {}) {
  return new ReadableStream<Uint8Array>({ start, cancel })
}

type Fetch = (path: string, init?: RequestInit) => Response | Promise<Response>

function worker(network: Fetch, options: { broken?: 'open' | 'match'; preload?: boolean } = {}) {
  const cache = new FakeCache()
  for (const [path, body] of Object.entries(shell)) cache.entries.set(keyOf(path), new Response(body))
  if (options.broken === 'match') cache.match = () => Promise.reject(new Error('cache broken'))
  const stores = new Map([['cyberquest', cache]])
  const caches = {
    async open(name: string) {
      if (options.broken === 'open') throw new Error('storage unavailable')
      if (!stores.has(name)) stores.set(name, new FakeCache())
      return stores.get(name)!
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  }
  const requests: string[] = []
  const load = async (input: string | { url: string }, init?: RequestInit) => {
    const { pathname } = new URL(typeof input === 'string' ? input : input.url, origin)
    requests.push(pathname)
    return network(pathname, init)
  }
  const listeners = new Map<string, (event: unknown) => void>()
  const self = {
    addEventListener: (type: string, run: (event: unknown) => void) => listeners.set(type, run),
    location: { origin },
    registration: {},
    clients: { claim: async () => undefined },
  }
  // The clock runs 40 times faster: the four seconds of a navigation last 100 ms.
  const timer = (run: () => void, ms: number) => setTimeout(run, ms / 40)
  new Function('self', 'caches', 'fetch', 'setTimeout', '__CQ_BUILD__', code)(self, caches, load, timer, {
    files,
    precache: Object.keys(files),
  })
  /** Dispatches an event; resolves with its response after the work it extended. */
  const dispatch = async (type: string, event: object = {}) => {
    const work: Promise<unknown>[] = []
    let response: Promise<Response> | undefined
    listeners.get(type)?.({
      ...event,
      waitUntil: (promise: Promise<unknown>) => work.push(promise),
      respondWith: (promise: Promise<Response>) => (response = promise),
    })
    const result = await response
    await Promise.all(work)
    return result
  }
  const request = (path: string, mode: string) => {
    const get = { method: 'GET', url: origin + path, mode, headers: new Headers() }
    const preloadResponse = mode === 'navigate' && options.preload ? load(get) : Promise.resolve(undefined)
    preloadResponse.catch(() => undefined)
    return dispatch('fetch', { request: get, preloadResponse }) as Promise<Response>
  }
  return {
    cache,
    stores,
    requests,
    dispatch,
    navigate: (path = '/') => request(path, 'navigate'),
    load: (path: string) => request(path, 'cors'),
    repair: () => dispatch('message', { data: 'repair' }),
  }
}

for (const preload of [true, false]) {
  const name = (text: string) => `${text} (preload ${preload ? 'on' : 'off'})`

  test(name('a good answer reaches the page with its status and headers'), async () => {
    const sw = worker(() => basic('today', { status: 200, headers: { 'X-Build': 'today' } }), { preload })
    const response = await sw.navigate()
    assert.equal(response.headers.get('X-Build'), 'today')
    assert.equal(await response.text(), 'today')
    assert.deepEqual(sw.requests, ['/'])
  })

  test(name('a server error gives the cached page, or itself without one'), async () => {
    const sw = worker(() => basic('down', { status: 503, headers: { 'Retry-After': '9' } }), { preload })
    assert.equal(await (await sw.navigate()).text(), shell['/index.html'])
    sw.cache.entries.clear()
    const response = await sw.navigate()
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('Retry-After'), '9')
    assert.equal(await response.text(), 'down')
  })

  test(name('a missing page stays missing'), async () => {
    const sw = worker(() => basic('missing', { status: 404 }), { preload })
    assert.equal((await sw.navigate('/nowhere')).status, 404)
  })

  test(name('a refused connection gives the cached page, or a network error'), async () => {
    const sw = worker(() => Promise.reject(new TypeError('refused')), { preload })
    assert.equal(await (await sw.navigate()).text(), shell['/index.html'])
    sw.cache.entries.clear()
    assert.equal((await sw.navigate()).type, 'error')
  })

  test(name('a body that stalls or breaks gives the cached page and is cancelled'), async () => {
    let cancelled = false
    const half = new TextEncoder().encode('<title>today')
    const stalled = () =>
      stream(
        (c) => c.enqueue(half),
        () => (cancelled = true),
      )
    const sw = worker(() => basic(stalled()), { preload })
    const response = await sw.navigate()
    assert.equal(
      await Promise.race([response.text(), new Promise((r) => setTimeout(r, 500, 'stalled'))]),
      shell['/index.html'],
    )
    assert.equal(cancelled, true)

    const broken = worker(
      () =>
        basic(
          stream((c) => {
            c.enqueue(half)
            setTimeout(() => c.error(new Error('reset')), 5)
          }),
        ),
      { preload },
    )
    assert.equal(await (await broken.navigate()).text(), shell['/index.html'])
  })
}

test('headers that stall give the cached page; without one the network is awaited', async () => {
  const slow = () => new Promise<Response>((done) => setTimeout(() => done(basic('late')), 200))
  const sw = worker(slow)
  assert.equal(await (await sw.navigate()).text(), shell['/index.html'])
  sw.cache.entries.clear()
  assert.equal(await (await sw.navigate()).text(), 'late')
})

test('a slow body without a cached page still arrives whole', async () => {
  const encode = (text: string) => new TextEncoder().encode(text)
  const sw = worker(() =>
    basic(
      stream((c) => {
        c.enqueue(encode('first '))
        setTimeout(() => (c.enqueue(encode('second')), c.close()), 200)
      }),
    ),
  )
  sw.cache.entries.clear()
  assert.equal(await (await sw.navigate()).text(), 'first second')
})

for (const broken of ['open', 'match'] as const)
  test(`a CacheStorage that rejects ${broken} is a miss for pages and assets`, async () => {
    const sw = worker((path) => basic(`network ${path}`, { status: path === '/' ? 503 : 200 }), { broken })
    const page = await sw.navigate()
    assert.equal(page.status, 503)
    assert.equal(await page.text(), 'network /')
    assert.equal(await (await sw.load('/assets/lobby-1.js')).text(), 'network /assets/lobby-1.js')
  })

test('a cached page that was stored through a redirect can answer a navigation', async () => {
  const sw = worker(() => Promise.reject(new TypeError('offline')))
  const redirected = (body: string): Response => {
    const response = Object.defineProperty(new Response(body), 'redirected', { value: true })
    return Object.defineProperty(response, 'clone', { value: () => redirected(body) })
  }
  sw.cache.entries.set(keyOf('/index.html'), redirected('page'))
  const response = await sw.navigate()
  assert.equal(response.redirected, false)
  assert.equal(await response.text(), 'page')
})

test('activation deletes old game caches and entries, and no one else’s cache', async () => {
  const sw = worker(() => basic(''))
  for (const name of ['cyberquest-v1', 'cyberquest/other-scope/', 'cyberquesting', 'sentinel'])
    sw.stores.set(name, new FakeCache())
  sw.cache.entries.set(`${origin}/index.html?rev=yesterday`, new Response('old'))
  await sw.dispatch('activate')
  assert.deepEqual(
    [...sw.stores.keys()],
    ['cyberquest', 'cyberquest/other-scope/', 'cyberquesting', 'sentinel'],
  )
  assert.deepEqual([...sw.cache.entries.keys()].sort(), Object.keys(shell).map(keyOf).sort())
})

test('repair fetches only what is missing, the page first', async () => {
  const sw = worker((path) => basic(shell[path]!))
  await sw.repair()
  assert.deepEqual(sw.requests, [])
  sw.cache.entries.delete(keyOf('/assets/lobby-1.js'))
  sw.cache.entries.delete(keyOf('/index.html'))
  await Promise.all([sw.repair(), sw.repair()])
  assert.deepEqual(sw.requests, ['/index.html', '/assets/lobby-1.js'])
  assert.equal(await sw.cache.entries.get(keyOf('/index.html'))!.text(), shell['/index.html'])
})

test('repair never stores bytes of another revision, errors or foreign responses', async () => {
  const answers: Record<string, () => Response> = {
    '/index.html': () => basic('<title>tomorrow</title>'),
    '/assets/lobby-1.js': () => basic(shell['/assets/lobby-1.js']!, { status: 404 }),
    '/models/bosses.glb': () => new Response(shell['/models/bosses.glb']),
  }
  const sw = worker((path) => answers[path]!())
  sw.cache.entries.clear()
  await sw.repair()
  assert.equal(sw.requests.length, 3)
  assert.deepEqual([...sw.cache.entries.keys()], [])
})

test('repair stops at its byte budget, at a failing server and offline', async () => {
  const large = worker(() => basic('x'.repeat(3 << 20)))
  large.cache.entries.clear()
  await large.repair()
  assert.deepEqual(large.requests, ['/index.html'])
  for (const failure of [() => basic('', { status: 503 }), () => Promise.reject(new TypeError('offline'))]) {
    const sw = worker(failure)
    sw.cache.entries.clear()
    await sw.repair()
    assert.deepEqual(sw.requests, ['/index.html'])
  }
})
