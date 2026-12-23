// Cyberquest performance benchmark. See bench/README.md and docs/prestazioni.md.
//
//   pnpm bench [--label=<name>] [--only=load,entry,play] [--quick] [--out=<path>]
//              [--against=<git ref>] [--no-build]
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { compare, type Result } from './compare.ts'
import { buildGame, buildLab, checkoutRef, repo, workDir } from './lib/build.ts'
import { gpuInfo, launch } from './lib/browser.ts'
import { environment, refEnvironment } from './lib/env.ts'
import { acquireLock } from './lib/lock.ts'
import { serve } from './lib/serve.ts'
import { scenarios } from './scenarios/index.ts'
import type { ScenarioResult, Variant } from './scenarios/types.ts'

const { values } = parseArgs({
  options: {
    label: { type: 'string' },
    only: { type: 'string' },
    quick: { type: 'boolean', default: false },
    out: { type: 'string' },
    against: { type: 'string' },
    reps: { type: 'string' },
    'no-build': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

if (values.help) {
  console.log(`pnpm bench [options]
  --label=<name>   result name: .local/bench/<name>.json (default: short commit SHA)
  --only=<list>    comma-separated scenarios: ${scenarios.map((s) => s.name + (s.default ? '' : '*')).join(', ')}
                   (* not part of a default run)
  --quick          fewer repetitions and cases (about a minute and a half)
  --out=<path>     write the JSON result here instead
  --against=<ref>  paired comparison: also build <ref> (e.g. main) and measure both builds
                   alternately in one session; writes <label>.json, <label>.base.json and
                   <label>.compare.md
  --reps=<n>       repetitions of every case (default: 3 for load and play, 5 for entry)
  --no-build       reuse the last build in .local/bench (only for iterating on the bench itself)`)
  process.exit(0)
}

const selected = values.only
  ? values.only.split(',').map((name) => {
      const scenario = scenarios.find((s) => s.name === name.trim())
      if (!scenario)
        throw new Error(`unknown scenario "${name}" (known: ${scenarios.map((s) => s.name).join(', ')})`)
      return scenario
    })
  : scenarios.filter((s) => s.default)

const reps = values.reps === undefined ? undefined : Number(values.reps)
if (reps !== undefined && !(Number.isInteger(reps) && reps >= 1))
  throw new Error('--reps must be a positive integer')

const started = Date.now()
const elapsed = () => `${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s`
const log = (message: string) => console.log(`[${elapsed()}] ${message}`)

const env = environment()
const label = values.label ?? env.shortCommit + (env.dirty ? '-dirty' : '')
const out = resolve(values.out ?? join(workDir, `${label}.json`))

interface Build {
  name: string
  root: string
  gameDir: string
  labDir: string
}
const builds: Build[] = [
  { name: 'head', root: repo, gameDir: join(workDir, 'dist'), labDir: join(workDir, 'lab') },
]
let base: Awaited<ReturnType<typeof checkoutRef>> | undefined
if (values.against) {
  base = await checkoutRef(values.against)
  log(
    `paired comparison against ${values.against} (${base.sha.slice(0, 12)}) in ${relative(repo, base.root)}`,
  )
  if (base.lockChanged)
    console.warn(
      'warning: pnpm-lock.yaml differs from the reference; both builds use this checkout’s node_modules',
    )
  const dir = join(workDir, 'against', base.sha.slice(0, 12))
  builds.unshift({
    name: 'base',
    root: base.root,
    gameDir: join(dir, '.out/dist'),
    labDir: join(dir, '.out/lab'),
  })
}

if (!values['no-build'])
  for (const build of builds) {
    log(`building ${build.name}: the game and the lab (production)…`)
    await buildGame(build.gameDir, build.root)
    await buildLab(build.labDir, build.root)
  }

const lock = await acquireLock()
const servers: Awaited<ReturnType<typeof serve>>[] = []
try {
  const variants: Variant[] = []
  for (const build of builds) {
    const game = await serve(build.gameDir)
    const lab = await serve(build.labDir, { isolated: true })
    servers.push(game, lab)
    variants.push({
      name: build.name,
      gameUrl: game.url + '/',
      gameDir: build.gameDir,
      labUrl: lab.url + '/bench/lab/index.html',
    })
  }
  const probe = await launch()
  const gpu = await gpuInfo(probe).finally(() => probe.close())
  log(`${gpu.renderer} · ${gpu.browser} · load average ${os.loadavg()[0]!.toFixed(1)}`)
  if (/swiftshader|llvmpipe|software/i.test(gpu.renderer))
    console.warn('warning: no hardware GPU, GPU-bound numbers are not comparable with the baseline')
  if (os.loadavg()[0]! > os.availableParallelism() / 2)
    console.warn('warning: the machine is busy; timings will be noisy (see docs/prestazioni.md)')

  const results = variants.map(() => ({}) as Record<string, ScenarioResult>)
  for (const scenario of selected) {
    log(`scenario ${scenario.name}: ${scenario.description}`)
    const perVariant = await scenario.run({ variants, quick: values.quick, ...(reps ? { reps } : {}), log })
    perVariant.forEach((result, i) => (results[i]![scenario.name] = result))
  }

  const runId = randomUUID()
  const common = {
    gpu: gpu.renderer,
    browser: gpu.browser,
    loadAverageEnd: Number(os.loadavg()[0]!.toFixed(2)),
    lockWaitMs: lock.waitedMs,
    durationS: Math.round((Date.now() - started) / 1000),
  }
  const options = {
    quick: values.quick,
    only: selected.map((s) => s.name),
    against: values.against ?? null,
    reps: reps ?? null,
  }
  const written: { path: string; result: Result & { scenarios: Record<string, ScenarioResult> } }[] = []
  for (const [i, variant] of variants.entries()) {
    const isBase = variant.name === 'base'
    const result = {
      version: 1,
      label: isBase ? `${label}.base` : label,
      env: {
        ...(isBase && base ? refEnvironment(env, base.sha) : env),
        ...common,
        runId: isBase ? `${runId}-base` : runId,
        ...(base ? { pairedWith: isBase ? runId : `${runId}-base` } : {}),
      },
      options,
      scenarios: results[i]!,
    }
    const path = isBase ? out.replace(/\.json$/, '') + '.base.json' : out
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, JSON.stringify(result, null, 1) + '\n')
    written.push({ path, result })
  }

  const head = written.at(-1)!.result
  console.log('\nheadline (median [min–max]):')
  for (const [name, r] of Object.entries(head.scenarios))
    for (const key of r.headline) {
      const s = r.metrics[key]
      if (s) console.log(`  ${name} ${key}: ${s.median} [${s.min}–${s.max}]`)
    }
  if (written.length === 2) {
    const report = compare(written[0]!.result, head, {})
    const path = out.replace(/\.json$/, '') + '.compare.md'
    await writeFile(path, report + '\n')
    console.log('\n' + compare(written[0]!.result, head, { headline: true }))
    log(`full table: ${relative(repo, path)}`)
  }
  for (const { path } of written) log(`wrote ${relative(repo, path)}`)
} finally {
  await Promise.allSettled(servers.map((s) => s.close()))
  await lock.release()
}
