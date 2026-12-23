// Build-time delivery for the production bundle (vite.config.ts):
// - woff2 only: every supported browser takes the first source of the Fontsource faces;
// - preload the two title-screen faces from index.html;
// - write Brotli and gzip variants next to compressible files (src/net/static.ts serves them);
// - build the service worker (src/sw.ts) with this build's file list and precache set.
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'
import { transformWithOxc, type Plugin } from 'vite'
import { compressible } from '../net/static.ts'

/** Faces the title screen paints with (menu rows and the primary action). */
const criticalFonts = /barlow-condensed-latin-(700|800)-normal-[\w-]+\.woff2$/
/** Public files cached on install besides the app shell: what the title, hangar and a mission need. */
const precachePublic = [
  /^\/index\.html$/,
  /^\/manifest\.webmanifest$/,
  /^\/(mark|title)\.svg$/,
  /^\/icons\//,
  /^\/cover(-portrait)?\.avif$/,
  /^\/models\/\w+\.glb$/,
]
const toBrotli = promisify(brotliCompress)
const toGzip = promisify(gzip)

export function delivery(): Plugin[] {
  return [woff2Only(), bundle()]
}

function woff2Only(): Plugin {
  return {
    name: 'cyberquest:woff2-only',
    apply: 'build',
    enforce: 'pre',
    transform: {
      filter: { id: /@fontsource[\\/].*\.css$/ },
      handler(code) {
        return { code: code.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, ''), map: null }
      },
    },
  }
}

function bundle(): Plugin {
  let outDir = ''
  let root = ''
  /** Files reachable from index.html (the lab page models.html stays out of the precache). */
  const game = new Set<string>()
  return {
    name: 'cyberquest:delivery',
    apply: 'build',
    configResolved(config) {
      root = config.root
      outDir = resolve(config.root, config.build.outDir)
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle || !ctx.filename.endsWith(`${sep}index.html`)) return
        return Object.keys(ctx.bundle)
          .filter((file) => criticalFonts.test(file))
          .map((file) => ({
            tag: 'link',
            attrs: { rel: 'preload', href: '/' + file, as: 'font', type: 'font/woff2', crossorigin: '' },
            injectTo: 'head' as const,
          }))
      },
    },
    generateBundle(_options, bundle) {
      const entry = Object.values(bundle).find(
        (chunk) => chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith(`${sep}index.html`),
      )
      const visit = (file: string) => {
        const chunk = bundle[file]
        if (!chunk || game.has(file)) return
        game.add(file)
        if (chunk.type !== 'chunk') return
        for (const next of [...chunk.imports, ...chunk.dynamicImports]) visit(next)
        for (const asset of [...chunk.viteMetadata!.importedCss, ...chunk.viteMetadata!.importedAssets])
          visit(asset)
      }
      if (entry) visit(entry.fileName)
    },
    async closeBundle() {
      const files: Record<string, string> = {}
      const all = await list(outDir)
      for (const path of all) {
        if (
          /\.(br|gz)$/.test(path) ||
          path === '/sw.js' ||
          /^\/(_headers|_redirects|\.assetsignore)$/.test(path)
        )
          continue
        files[path] = createHash('sha256')
          .update(await readFile(join(outDir, path)))
          .digest('base64url')
          .slice(0, 12)
      }
      const precache = Object.keys(files).filter(
        (path) =>
          (path.startsWith('/assets/') && game.has(path.slice(1))) ||
          precachePublic.some((p) => p.test(path)),
      )
      const source = await readFile(join(root, 'src/sw.ts'), 'utf8')
      const { code } = await transformWithOxc(source, 'sw.ts', { lang: 'ts' })
      const worker = code.replace(/= __CQ_BUILD__\b/, () => '= ' + JSON.stringify({ files, precache }))
      if (worker === code) throw new Error('sw.ts: missing __CQ_BUILD__')
      await writeFile(join(outDir, 'sw.js'), worker)
      await Promise.all([...Object.keys(files), '/sw.js'].map((path) => precompress(join(outDir, path))))
    },
  }
}

/** Every file below `dir` as a URL path. */
async function list(dir: string, base = dir): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await list(path, base)))
    else out.push('/' + relative(base, path).split(sep).join('/'))
  }
  return out.sort()
}

/** Writes `.br` and `.gz` siblings when they save at least a tenth of the bytes. */
async function precompress(path: string): Promise<void> {
  if (!compressible.has(extname(path).toLowerCase())) return
  const data = await readFile(path)
  if (data.length < 512) return
  const [br, gz] = await Promise.all([
    toBrotli(data, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
        [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
      },
    }),
    toGzip(data, { level: 9 }),
  ])
  if (br.length < data.length * 0.9) await writeFile(path + '.br', br)
  if (gz.length < data.length * 0.9) await writeFile(path + '.gz', gz)
}
