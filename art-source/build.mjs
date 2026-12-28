// The Bloodshot checkout and compiler are build tools only. Runtime and atlas
// layout come from the game, so rearranging chapters can't reorder the cells.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { maps } from '../src/game.ts'
import { artworks } from '../src/story.ts'
import { groups } from '../src/render/baku.ts'
import { decodeModels } from '../src/render/load-models.ts'
import { loosePieces } from '../test/model-solids.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const work = join(root, '.local/bloodshot-cq')
const engine = join(work, 'engine')
const revision = '51df0d87bc2123727d9e7be124d0c8d7b7351699'
const customWgpu = process.env.WGPU_HOME || process.env.WGPU_NATIVE_DIR
const wgpu = resolve(customWgpu || join(work, 'wgpu'))
const bin = './target/cyberquest'
const args = process.argv.slice(2)
const check = args.includes('--check')
const modes = args.filter((arg) => arg !== '--check')
const mode = modes[0] ?? 'models'
if (
  modes.length > 1 ||
  !['all', 'models', 'illustrations', 'setup'].includes(mode) ||
  (check && mode !== 'models')
) {
  throw new Error('Usage: pnpm art:setup | pnpm art:build [models [--check] | illustrations | all]')
}

function run(cmd, params, cwd = engine) {
  execFileSync(cmd, params, { cwd, env: { ...process.env, WGPU_HOME: wgpu }, stdio: 'inherit' })
}

function setup() {
  // wgpu-native publishes both the C headers and the static Vulkan library.
  if (
    process.platform === 'linux' &&
    process.arch === 'x64' &&
    !customWgpu &&
    (!existsSync(join(wgpu, 'lib/libwgpu_native.a')) || !existsSync(join(wgpu, 'include/webgpu/webgpu.h')))
  ) {
    const zip = join(work, 'wgpu.zip')
    const url =
      'https://github.com/gfx-rs/wgpu-native/releases/download/v29.0.1.1/wgpu-linux-x86_64-release.zip'
    run('curl', ['-fL', '--retry', '3', '-o', zip, url])
    const sha = createHash('sha256').update(readFileSync(zip)).digest('hex')
    if (sha !== '95a4d90c071005a98d03eab348beaa6b07e16eb00d1dcdb9f8348f75eb97ec5a')
      throw new Error('wgpu-native checksum mismatch')
    run('unzip', ['-oq', zip, 'include/webgpu/*', 'lib/libwgpu_native.a', '-d', wgpu])
    rmSync(zip)
  }
  run('./scripts/bloodshot', ['setup'])
}

function compile() {
  const sources = join(root, 'art-source/cyberquest')
  const example = join(engine, 'src/examples/flagship/cyberquest')
  mkdirSync(example, { recursive: true })
  const files = readdirSync(sources).filter((file) => file.endsWith('.blood'))
  for (const file of readdirSync(example)) {
    if (file.endsWith('.blood') && !files.includes(file))
      throw new Error('Unexpected Bloodshot source in cache: ' + join(example, file))
  }
  for (const file of files) copyFileSync(join(sources, file), join(example, file))
  run('./scripts/bloodshot', ['build', 'cyberquest'])
  run(bin, ['--lint'])
}

async function models(dir) {
  const glbs = join(dir, 'models/bloodshot')
  mkdirSync(glbs, { recursive: true })
  run(bin, ['--models', glbs])
  for (const family of Object.keys(groups)) {
    const data = readFileSync(join(glbs, family + '.glb'))
    const pack = await decodeModels(family, Uint8Array.from(data).buffer)
    for (const [part, surfaces] of pack) {
      if (loosePieces(surfaces).length) throw new Error('Loose component in ' + part)
    }
    console.log(family, pack.size, 'parts,', data.length, 'bytes')
  }
}

function illustrations(dir) {
  const plates = join(dir, 'plates')
  const sheets = join(dir, 'sheets')
  const pictures = ['cover', ...maps, ...artworks]
  mkdirSync(plates)
  mkdirSync(join(sheets, 'story'), { recursive: true })
  run(bin, ['--size', '2560x1440', '--scale', '1', '--stills', plates, '--at', 'f0,f1,f2,f3', '--json'])
  for (const name of pictures) {
    console.log('Bloodshot · ' + name)
    run(bin, ['--print', plates, name])
  }
  run('magick', [join(plates, 'cover.png'), '-resize', '1920x1080', '-strip', join(sheets, 'cover.png')])
  function atlas(file, names) {
    if (names.length !== 4) throw new Error('A sheet must have four cells: ' + file)
    run('magick', [
      'montage',
      ...names.map((name) => join(plates, name + '.png')),
      '-tile',
      '2x2',
      '-geometry',
      '1024x576+0+0',
      '-strip',
      join(sheets, file + '.png'),
    ])
  }
  atlas('sectors', maps)
  for (let i = 0; i < artworks.length; i += 4) atlas('story/' + i / 4, artworks.slice(i, i + 4))
  run('sh', [join(root, 'scripts/encode-images.sh'), sheets])
  // Keep the optional painted edition separate from the game's realistic artwork.
  const masters = join(work, 'masters')
  mkdirSync(masters, { recursive: true })
  for (const name of pictures) {
    const file = name + '.png'
    renameSync(join(plates, file), join(masters, file))
  }
  console.log('PNG ·', masters)
}

// Stage the whole set before replacing any shipped file. GLBs are byte-stable.
// The ray tracer can differ between GPU drivers, so --check targets GLBs only.
function publish(from, to) {
  for (const item of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, item.name)
    const target = join(to, item.name)
    if (item.isDirectory()) publish(source, target)
    else if (/\.(glb|webp|avif)$/.test(item.name)) {
      if (check) {
        if (!readFileSync(source).equals(readFileSync(target))) throw new Error('Changed model: ' + target)
      } else {
        mkdirSync(to, { recursive: true })
        chmodSync(source, 0o644)
        renameSync(source, target)
      }
    }
  }
}

if (mode === 'setup' && !existsSync(engine)) {
  mkdirSync(work, { recursive: true })
  const tmp = mkdtempSync(join(work, 'checkout-'))
  try {
    run('git', ['init', '--quiet'], tmp)
    run('git', ['fetch', '--depth=1', 'https://github.com/anomalyco/bloodshot.git', revision], tmp)
    run('git', ['checkout', '--detach', 'FETCH_HEAD'], tmp)
    renameSync(tmp, engine)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
if (!existsSync(join(engine, '.git'))) throw new Error('Run pnpm art:setup first.')
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: engine, encoding: 'utf8' }).trim()
if (head !== revision) throw new Error('Expected Bloodshot ' + revision + ' in ' + engine)
if (mode === 'setup') setup()
else {
  compile()
  const dir = mkdtempSync(join(work, 'build-'))
  try {
    if (mode !== 'illustrations') await models(dir)
    if (mode !== 'models') illustrations(dir)
    if (mode !== 'illustrations') publish(join(dir, 'models'), join(root, 'public/models'))
    if (mode !== 'models') {
      const previews = join(work, 'illustrations')
      publish(join(dir, 'sheets'), previews)
      console.log('AVIF / WebP ·', previews)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
