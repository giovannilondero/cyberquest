// Static file serving of the production server (src/net/static.ts).
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, request as httpRequest } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib'
import { accepted } from '../src/net/encoding.ts'
import { serveStatic } from '../src/net/static.ts'

const script = 'console.log("cyberquest")'.repeat(40)
const model = Buffer.alloc(4096, 7)
let root = ''
let port = 0
const server = createServer((request, response) => void serveStatic(root, request, response))

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'cyberquest-static-'))
  await mkdir(join(root, 'assets'))
  await mkdir(join(root, 'models'))
  await writeFile(join(root, 'index.html'), '<!doctype html><title>CyberQuest</title>')
  await writeFile(join(root, 'assets', 'game-abc.js'), script)
  await writeFile(join(root, 'assets', 'game-abc.js.br'), brotliCompressSync(script))
  await writeFile(join(root, 'assets', 'game-abc.js.gz'), gzipSync(script))
  await writeFile(join(root, 'models', 'cyborg.glb'), model)
  await writeFile(join(root, 'models', 'cyborg.glb.br'), brotliCompressSync(model))
  await writeFile(join(root, 'cover.avif'), Buffer.alloc(64, 1))
  await writeFile(join(root, 'manifest.webmanifest'), '{"name":"Cyberquest"}')
  await writeFile(join(root, '_headers'), '/assets/*\n  Cache-Control: immutable\n')
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})
after(async () => {
  await new Promise((resolve) => server.close(resolve))
  await rm(root, { recursive: true, force: true })
})

function get(path: string, headers: Record<string, string> = {}, method = 'GET') {
  return new Promise<{
    status: number
    headers: Record<string, string | string[] | undefined>
    body: Buffer
  }>((resolve, reject) => {
    const request = httpRequest({ host: '127.0.0.1', port, path, headers, method }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('end', () =>
        resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }),
      )
    })
    request.on('error', reject)
    request.end()
  })
}

test('Accept-Encoding picks the precompressed variant, best quality first', async () => {
  const br = await get('/assets/game-abc.js', { 'Accept-Encoding': 'gzip, deflate, br' })
  assert.equal(br.headers['content-encoding'], 'br')
  assert.equal(br.headers['vary'], 'Accept-Encoding')
  assert.match(String(br.headers['content-type']), /javascript/)
  assert.equal(Number(br.headers['content-length']), br.body.length)
  assert.equal(brotliDecompressSync(br.body).toString(), script)

  const gz = await get('/assets/game-abc.js', { 'Accept-Encoding': 'gzip;q=1, br;q=0.5' })
  assert.equal(gz.headers['content-encoding'], 'gzip')
  assert.equal(gunzipSync(gz.body).toString(), script)

  const plain = await get('/assets/game-abc.js', { 'Accept-Encoding': 'br;q=0, gzip;q=0' })
  assert.equal(plain.headers['content-encoding'], undefined)
  assert.equal(plain.body.toString(), script)
  assert.equal((await get('/assets/game-abc.js')).body.toString(), script, 'no header: identity')

  const glb = await get('/models/cyborg.glb', { 'Accept-Encoding': 'gzip, br' })
  assert.equal(glb.headers['content-encoding'], 'br', 'models have only a Brotli variant')
  assert.equal(glb.headers['content-type'], 'model/gltf-binary')
  assert.deepEqual(brotliDecompressSync(glb.body), model)
  assert.equal((await get('/models/cyborg.glb', { 'Accept-Encoding': 'gzip' })).body.length, model.length)

  const image = await get('/cover.avif', { 'Accept-Encoding': 'br' })
  assert.equal(image.headers['content-encoding'], undefined)
  assert.equal(image.headers['vary'], undefined, 'incompressible types do not vary')
})

test('hashed assets are immutable, other files revalidate with ETag and Last-Modified', async () => {
  const asset = await get('/assets/game-abc.js')
  assert.equal(asset.headers['cache-control'], 'public, max-age=31536000, immutable')
  const index = await get('/')
  assert.equal(index.headers['cache-control'], 'no-cache')
  assert.match(String(index.headers['content-type']), /text\/html/)
  assert.ok(index.headers['etag'])
  assert.ok(index.headers['last-modified'])
  const manifest = await get('/manifest.webmanifest')
  assert.match(String(manifest.headers['content-type']), /application\/manifest\+json/)

  const again = await get('/', { 'If-None-Match': String(index.headers['etag']) })
  assert.equal(again.status, 304)
  assert.equal(again.body.length, 0)
  assert.equal(again.headers['etag'], index.headers['etag'])
  assert.equal((await get('/', { 'If-None-Match': `W/${index.headers['etag']}, "other"` })).status, 304)
  assert.equal((await get('/', { 'If-None-Match': '"stale"' })).status, 200)
  const since = await get('/', { 'If-Modified-Since': String(index.headers['last-modified']) })
  assert.equal(since.status, 304)
  assert.equal((await get('/', { 'If-Modified-Since': new Date(0).toUTCString() })).status, 200)
})

test('each encoding has its own ETag, stable across requests', async () => {
  const br = await get('/assets/game-abc.js', { 'Accept-Encoding': 'br' })
  const gz = await get('/assets/game-abc.js', { 'Accept-Encoding': 'gzip' })
  const plain = await get('/assets/game-abc.js')
  const tags = new Set([br, gz, plain].map((r) => r.headers['etag']))
  assert.equal(tags.size, 3)
  assert.equal((await get('/assets/game-abc.js')).headers['etag'], plain.headers['etag'])
  const cached = await get('/assets/game-abc.js', {
    'Accept-Encoding': 'br',
    'If-None-Match': String(br.headers['etag']),
  })
  assert.equal(cached.status, 304)
  assert.equal(cached.headers['content-encoding'], undefined)
  const other = await get('/assets/game-abc.js', { 'If-None-Match': String(br.headers['etag']) })
  assert.equal(other.status, 200, 'a Brotli ETag does not validate the identity bytes')
})

test('HEAD, methods, hidden files and paths outside the root', async () => {
  const head = await get('/assets/game-abc.js', { 'Accept-Encoding': 'br' }, 'HEAD')
  assert.equal(head.status, 200)
  assert.equal(head.body.length, 0)
  assert.ok(Number(head.headers['content-length']) > 0)
  assert.equal((await get('/', {}, 'POST')).status, 405)
  assert.equal((await get('/_headers')).status, 404)
  assert.equal((await get('/missing.png')).status, 404)
  assert.equal((await get('/..%2f..%2fetc%2fpasswd')).status, 404)
  assert.match((await get('/play/again')).body.toString(), /CyberQuest/, 'routes fall back to index.html')
})

test('Accept-Encoding parsing', () => {
  assert.deepEqual(accepted('gzip, deflate, br, zstd'), ['br', 'gzip'])
  assert.deepEqual(accepted('gzip'), ['gzip'])
  assert.deepEqual(accepted('br;q=0.2, gzip;q=0.8'), ['gzip', 'br'])
  assert.deepEqual(accepted('*'), ['br', 'gzip'])
  assert.deepEqual(accepted('*;q=0, gzip'), ['gzip'])
  assert.deepEqual(accepted(undefined), [])
  assert.deepEqual(accepted('identity'), [])
  assert.deepEqual(accepted('gzip, br;q=0'), ['gzip'])
  assert.deepEqual(accepted('br;q=0, *'), ['gzip'])
})
