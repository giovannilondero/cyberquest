import { execFileSync, execSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rm, symlink } from 'node:fs/promises'
import { extname, join, relative, resolve, sep } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import type { Sample } from './stats.ts'

export const repo = resolve(import.meta.dirname, '../..')
/** Everything the suite writes lives here (git-ignored), never in `dist/`. */
export const workDir = join(repo, '.local/bench')

function run(command: string, args: string[], cwd = repo) {
  return new Promise<void>((done, fail) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'inherit', 'inherit'] })
    child.once('error', fail)
    child.once('exit', (code) =>
      code ? fail(new Error(`${command} ${args.join(' ')} exited ${code}`)) : done(),
    )
  })
}

/** Production bundle of the game in `root` (this checkout by default), with its real `vite.config.ts`. */
export async function buildGame(outDir: string, root = repo) {
  await run(
    join(repo, 'node_modules/.bin/vite'),
    ['build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'],
    root,
  )
}

/**
 * The gameplay lab: a separate bundle that never ships. No config file, so the
 * game's inputs (index.html, models.html) stay out; `public/` is copied for the models.
 * The page is served at `/bench/lab/index.html`.
 */
export async function buildLab(outDir: string, root = repo) {
  const { build } = await import('vite')
  await build({
    configFile: false,
    root,
    logLevel: 'warn',
    build: {
      outDir,
      emptyOutDir: true,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 4096,
      rolldownOptions: { input: { lab: join(root, 'bench/lab/index.html') } },
    },
  })
}

async function files(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name))
}

const groupOf = (path: string) => {
  if (path.split(sep).includes('story')) return 'story'
  const ext = extname(path).toLowerCase()
  if (ext === '.js' || ext === '.mjs') return 'js'
  if (ext === '.css') return 'css'
  if (['.woff', '.woff2', '.ttf', '.otf'].includes(ext)) return 'fonts'
  if (['.svg', '.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.ico'].includes(ext)) return 'images'
  if (['.glb', '.gltf', '.bin'].includes(ext)) return 'models'
  if (['.mp3', '.ogg', '.webm', '.m4a', '.wav'].includes(ext)) return 'audio'
  if (ext === '.html') return 'html'
  return 'other'
}

/** Raw, gzip (level 9) and brotli (quality 11) bytes per file group of a build. Deterministic. */
export async function buildSizes(dir: string) {
  const groups: Record<string, { files: number; raw: number; gzip: number; brotli: number }> = {}
  const largest: { file: string; raw: number; gzip: number }[] = []
  for (const file of await files(dir)) {
    if (file.endsWith('.map')) continue
    const data = await readFile(file)
    const group = (groups[groupOf(relative(dir, file))] ??= { files: 0, raw: 0, gzip: 0, brotli: 0 })
    const gzip = gzipSync(data, { level: 9 }).length
    group.files++
    group.raw += data.length
    group.gzip += gzip
    group.brotli += brotliCompressSync(data, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length },
    }).length
    largest.push({ file: relative(dir, file), raw: data.length, gzip })
  }
  const metrics: Sample = {}
  let raw = 0,
    gzip = 0,
    brotli = 0
  for (const [name, g] of Object.entries(groups).sort()) {
    metrics[`build.${name}.raw`] = g.raw
    metrics[`build.${name}.gzip`] = g.gzip
    metrics[`build.${name}.brotli`] = g.brotli
    raw += g.raw
    gzip += g.gzip
    brotli += g.brotli
  }
  metrics['build.total.raw'] = raw
  metrics['build.total.gzip'] = gzip
  metrics['build.total.brotli'] = brotli
  return { metrics, groups, largest: largest.sort((a, b) => b.raw - a.raw).slice(0, 12) }
}

/**
 * A copy of the game at `ref` for a paired comparison: the files of that commit,
 * with this checkout's `bench/` (so both sides use the same lab and scenarios) and
 * its `node_modules`. Lives in `.local/bench/against/<sha>`.
 */
export async function checkoutRef(ref: string) {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  const sha = git('rev-parse', '--verify', `${ref}^{commit}`)
  const root = join(workDir, 'against', sha.slice(0, 12))
  if (!existsSync(join(root, 'package.json'))) {
    await rm(root, { recursive: true, force: true })
    await mkdir(root, { recursive: true })
    execSync(`git archive ${sha} | tar -x -C ${JSON.stringify(root)}`, { cwd: repo })
  }
  await rm(join(root, 'bench'), { recursive: true, force: true })
  await cp(join(repo, 'bench'), join(root, 'bench'), { recursive: true })
  if (!existsSync(join(root, 'node_modules')))
    await symlink(join(repo, 'node_modules'), join(root, 'node_modules'))
  const lockChanged = git('diff', '--name-only', sha, '--', 'pnpm-lock.yaml') !== ''
  return { sha, root, lockChanged }
}
