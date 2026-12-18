// Run from any directory. Each build has an isolated session and staging path.
import { spawnSync } from 'node:child_process'
import { chmodSync, readFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const bundled = join(root, '.local/bin/ba')
const cli = process.env.BAKU_CLI || (existsSync(bundled) ? bundled : 'ba')
const families = ['cyborg', 'weapons', 'bosses', 'enemies']
const check = process.argv.includes('--check')
const requested = process.argv.slice(2).filter((arg) => arg !== '--check')
const out = join(root, 'public/models')
mkdirSync(out, { recursive: true })
for (const family of requested.length ? requested : families) {
  if (!families.includes(family)) throw new Error('Unknown asset ' + family)
  const dir = mkdtempSync(join(out, '.build-'))
  const session = 'cq-' + family + '-' + process.pid
  function run(args, input) {
    const r = spawnSync(cli, ['--session', session, ...args], {
      cwd: root,
      encoding: 'utf8',
      input,
      maxBuffer: 16000000,
    })
    if (r.error) throw r.error
    if (r.status !== 0) throw new Error(r.stderr + r.stdout)
    return JSON.parse(r.stdout)
  }
  const file = family + '.glb'
  try {
    const result = run(
      ['script', '--root', dir, '--module_paths', join(root, 'model-source'), '-'],
      `
     import {generate} from './kit.js'
     import build from './${family}.js'
     await ba.session.reset({})
     generate(build)
     return await ba.export.glb({path:'${file}',apply_modifiers:true})
   `,
    )
    const stats = result.result
    if (!stats?.triangles || stats.non_manifold_edges || stats.degenerate_tris || result.problems?.errors)
      throw new Error(JSON.stringify({ stats, problems: result.problems }))
    chmodSync(join(dir, file), 0o644)
    if (check) {
      if (!readFileSync(join(dir, file)).equals(readFileSync(join(out, file))))
        throw new Error('Baku output differs for ' + file)
    } else renameSync(join(dir, file), join(out, file))
    console.log(
      family,
      stats.triangles,
      'triangles,',
      stats.bytes,
      'bytes,',
      stats.non_manifold_edges,
      'non-manifold edges',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
    spawnSync(cli, ['--session', session, 'session.shutdown'])
  }
}
