// Static file serving for the production server: long-lived caching for
// content-hashed files, revalidation (ETag / Last-Modified) for the rest, and
// Brotli or gzip variants written next to each file at build time
// (`file.js.br`, `file.js.gz`, see src/build/delivery.ts) chosen by Accept-Encoding.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, relative, resolve, sep } from 'node:path'

export const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
}

/** Extensions that may have precompressed `.br` / `.gz` siblings. */
export const compressible = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.map',
  '.txt',
  '.svg',
  '.wasm',
  '.glb',
  '.gltf',
])

/** Cloudflare's asset configuration files, never served. */
const hidden = new Set(['_headers', '_redirects', '.assetsignore'])

interface Found {
  path: string
  size: number
  mtime: Date
}

export async function serveStatic(
  root: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' })
    return void response.end()
  }
  const found = await locate(root, request.url ?? '/')
  if (found === undefined) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    return void response.end('Non trovato')
  }
  const ext = extname(found.path).toLowerCase()
  const headers: Record<string, string | number> = {
    'Content-Type': types[ext] ?? 'application/octet-stream',
    // Vite content-hashes everything under assets/; the rest keeps its URL and is revalidated.
    'Cache-Control': relative(root, found.path).startsWith(`assets${sep}`)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  }
  let file = found
  let tag = ''
  if (compressible.has(ext)) {
    headers['Vary'] = 'Accept-Encoding'
    for (const encoding of accepted(request.headers['accept-encoding'])) {
      const variant = await stats(`${found.path}.${encoding === 'br' ? 'br' : 'gz'}`)
      if (!variant) continue
      file = variant
      tag = '-' + encoding
      headers['Content-Encoding'] = encoding
      break
    }
  }
  // A hash of the source identifies its content across rebuilds; the encoding picks the bytes.
  const etag = `"${await digest(found)}${tag}"`
  headers['ETag'] = etag
  headers['Last-Modified'] = found.mtime.toUTCString()
  if (fresh(request, etag, found.mtime)) {
    delete headers['Content-Type']
    delete headers['Content-Encoding']
    response.writeHead(304, headers)
    return void response.end()
  }
  headers['Content-Length'] = file.size
  response.writeHead(200, headers)
  if (request.method === 'HEAD') return void response.end()
  const stream = createReadStream(file.path)
  stream.on('error', () => response.destroy())
  stream.pipe(response)
}

/** Encodings with precompressed files the client accepts, best first. */
export function accepted(header: string | string[] | undefined): ('br' | 'gzip')[] {
  const q = new Map<string, number>()
  for (const part of String(header ?? '').split(',')) {
    const [name = '', ...params] = part.trim().toLowerCase().split(';')
    const weight = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
    q.set(name.trim(), weight ? Number(weight.slice(2)) || 0 : 1)
  }
  const wildcard = q.get('*')
  const quality = (name: string) => q.get(name) ?? wildcard ?? 0
  return (['br', 'gzip'] as const).filter((name) => quality(name) > 0).sort((a, b) => quality(b) - quality(a))
}

const digests = new Map<string, { size: number; mtime: number; hash: Promise<string> }>()

/** Content hash of a file, cached until its size or modification time changes. */
function digest(file: Found): Promise<string> {
  const known = digests.get(file.path)
  if (known && known.size === file.size && known.mtime === file.mtime.getTime()) return known.hash
  const hash = new Promise<string>((done, fail) => {
    const sha = createHash('sha256')
    createReadStream(file.path)
      .on('data', (chunk) => sha.update(chunk))
      .on('end', () => done(sha.digest('base64url').slice(0, 22)))
      .on('error', fail)
  })
  hash.catch(() => digests.delete(file.path))
  digests.set(file.path, { size: file.size, mtime: file.mtime.getTime(), hash })
  return hash
}

function fresh(request: IncomingMessage, etag: string, mtime: Date): boolean {
  const match = request.headers['if-none-match']
  if (match !== undefined) {
    const weak = (tag: string) => tag.trim().replace(/^W\//, '')
    return match.split(',').some((tag) => tag.trim() === '*' || weak(tag) === etag)
  }
  const since = Date.parse(request.headers['if-modified-since'] ?? '')
  return Number.isFinite(since) && Math.floor(mtime.getTime() / 1000) * 1000 <= since
}

/** Maps a URL to a file inside `root`; extension-less routes fall back to index.html. */
async function locate(root: string, url: string): Promise<Found | undefined> {
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(url, 'http://localhost').pathname)
  } catch {
    return undefined
  }
  if (pathname.includes('\0')) return undefined
  const target = resolve(root, `.${pathname}`)
  if (target !== root && !target.startsWith(root + sep)) return undefined
  if (hidden.has(relative(root, target))) return undefined
  const found = await stats(target)
  if (found) return found
  const index = await stats(join(target, 'index.html'))
  if (index) return index
  return extname(pathname) === '' ? stats(join(root, 'index.html')) : undefined
}

async function stats(path: string): Promise<Found | undefined> {
  try {
    const info = await stat(path)
    return info.isFile() ? { path, size: info.size, mtime: info.mtime } : undefined
  } catch {
    return undefined
  }
}
