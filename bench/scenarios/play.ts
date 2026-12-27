import { launch, open, throttle, fullHd, type Gpu, type Viewport } from '../lib/browser.ts'
import { collect, repeat } from '../lib/repeat.ts'
import { distribution, mean, type Sample } from '../lib/stats.ts'
import type { PlayResult, PlaySpec } from '../lab/main.ts'
import type { Scenario } from './types.ts'

/** One simulation tick per frame, and the game sees exactly 1/60 s between frames. */
const VIRTUAL_60HZ = 1000 / 60
const WARMUP = 60

type Window = Omit<PlaySpec, 'quality' | 'warmup' | 'virtualInterval'>
/**
 * Fixed gameplay slices with seed 7 and the campaign autopilot. Mission 1 is won
 * ~800 ticks after its boss appears and the arena pilot dies near tick 1340, so
 * the windows end before that (the lab fails loudly if a game ends inside one).
 */
export const windows: Record<string, Window> = {
  // Exploration: objectives, a few enemies, light effects.
  'm1-explore': { map: 'rain', mission: 1, pilots: 1, seed: 7, start: 300, ticks: 1200 },
  // Boss fight, up to ~175 bullets.
  'm1-boss': { map: 'rain', mission: 1, pilots: 1, seed: 7, start: 150, afterBoss: true, ticks: 600 },
  // Four pilots against the final boss: ~600–1000 draw calls, up to ~190 bullets.
  'm30-squad-boss': {
    map: 'abyss',
    mission: 30,
    pilots: 4,
    seed: 7,
    start: 250,
    afterBoss: true,
    ticks: 600,
  },
  // Classic arena on the lava map: the heaviest terrain (shadow pass doubles it).
  'arena-lava': { map: 'lava', pilots: 1, seed: 7, start: 240, ticks: 900 },
}

interface Config {
  quality: 'auto' | 'high' | 'low'
  cpu: number
}
export const configs: Record<string, Config> = {
  'high-x1': { quality: 'high', cpu: 1 },
  'high-x6': { quality: 'high', cpu: 6 },
  'low-x6': { quality: 'low', cpu: 6 },
}

/** Frames measured at most in a throttled window. */
const THROTTLED_TICKS = 400

/** [window, config] pairs. Every window at native speed; the representative ones throttled. */
const fullCases: [string, string][] = [
  ...Object.keys(windows).map((w): [string, string] => [w, 'high-x1']),
  ['m1-explore', 'high-x6'],
  ['m1-boss', 'high-x6'],
  ['m30-squad-boss', 'high-x6'],
  ['m1-explore', 'low-x6'],
  ['m1-boss', 'low-x6'],
]
const quickCases: [string, string][] = [
  ['m1-boss', 'high-x1'],
  ['m30-squad-boss', 'high-x1'],
  ['m1-boss', 'high-x6'],
]

export interface PlayRun {
  window: Window
  quality: Config['quality']
  cpu: number
  gpu?: Gpu
  viewport?: Viewport
  virtualInterval?: number
  ticks?: number
}

/** Fresh browser, lab page, fast-forward unthrottled, then the throttled, measured window. */
export async function playOnce(labUrl: string, options: PlayRun): Promise<PlayResult> {
  const browser = await launch(options.gpu, { unlocked: true })
  try {
    const guarded = await open(browser, { viewport: options.viewport ?? fullHd })
    const { page, cdp } = guarded
    await page.goto(labUrl)
    await page.evaluate(() => (window as unknown as { __lab: { ready: Promise<boolean> } }).__lab.ready)
    const spec: PlaySpec = {
      ...options.window,
      ...(options.ticks ? { ticks: options.ticks } : {}),
      quality: options.quality,
      warmup: WARMUP,
      virtualInterval: options.virtualInterval ?? VIRTUAL_60HZ,
    }
    await page.evaluate((s) => (window as unknown as Lab).__lab.prepare(s), spec)
    await page.evaluate(() => (window as unknown as Lab).__lab.warmup())
    if (options.cpu !== 1) await throttle(cdp, options.cpu)
    const result = await page.evaluate(() => (window as unknown as Lab).__lab.measure())
    guarded.check()
    return result
  } finally {
    await browser.close()
  }
}
interface Lab {
  __lab: { prepare(spec: PlaySpec): Promise<void>; warmup(): Promise<void>; measure(): Promise<PlayResult> }
}

/** Flat metrics of one measured window. */
export function summarize(r: PlayResult): Sample {
  const f = r.frames
  const gpu = f.gpu.filter((v): v is number => v !== null)
  // Fewer than 90% timed frames (disjoint GPU clock, missing extension): report nothing.
  const timed = gpu.length >= f.gpu.length * 0.9
  return {
    // Single worst frames are left to the counts below: a max is too noisy to compare.
    ...distribution('jsMs', f.js, ['p50', 'p95', 'p99', 'mean']),
    ...distribution('frameMs', f.interval, ['p50', 'p95', 'p99', 'mean']),
    ...(timed
      ? distribution('gpuMs', gpu, ['p50', 'p95', 'mean'])
      : { 'gpuMs.p50': null, 'gpuMs.p95': null, 'gpuMs.mean': null }),
    'frames.over25ms': f.interval.filter((v) => v > 25).length,
    'frames.over50ms': f.interval.filter((v) => v > 50).length,
    longTasks: r.longTasks.length,
    'drawCalls.mean': Math.round(mean(f.draws)),
    'drawCalls.max': Math.max(...f.draws),
    'triangles.mean': Math.round(mean(f.triangles)),
    'triangles.max': Math.max(...f.triangles),
    'shaderLinks.warmup': r.linksBeforeWindow,
    'shaderLinks.window': r.linksInWindow,
    'hudMutations.perFrame': Number(mean(f.hud).toFixed(2)),
    'heap.deltaMB':
      r.heapBefore !== null && r.heapAfter !== null
        ? Number(((r.heapAfter - r.heapBefore) / 2 ** 20).toFixed(2))
        : null,
    firstFrameMs: Math.round(r.firstFrameMs),
  }
}

export const play: Scenario = {
  name: 'play',
  description: 'Deterministic gameplay replay through the real session (bench/lab), one tick per frame',
  default: true,
  async run(context) {
    const reps = context.reps ?? (context.quick ? 2 : 3)
    const cases = (context.quick ? quickCases : fullCases).map(([window, config]) => ({
      name: `${window}/${config}`,
      window,
      config,
    }))
    const notes = context.variants.map(() => ({}) as Record<string, Record<string, unknown>>)
    const checks = context.variants.map(() => new Map<string, Set<number>>())
    const results = await repeat(
      context,
      cases,
      reps,
      async (variant, c) => {
        const config = configs[c.config]!
        const window = windows[c.window]!
        // Throttled windows are capped: the per-frame cost is what matters, not the length.
        const ticks = config.cpu > 1 ? Math.min(window.ticks, THROTTLED_TICKS) : window.ticks
        const result = await playOnce(variant.labUrl, { window, ...config, ticks })
        const i = context.variants.indexOf(variant)
        checks[i]!.set(c.name, (checks[i]!.get(c.name) ?? new Set()).add(result.checksum))
        notes[i]![c.name] = {
          ticks: [result.firstTick, result.lastTick],
          bossTick: result.bossTick,
          peakBullets: result.peakBullets,
          peakEnemies: result.peakEnemies,
          botMsPerFrame: Number(result.botMs.toFixed(3)),
          gpuTimer: result.gpuTimer,
          gpuDisjointSamples: result.gpuDisjoint,
          checksum: result.checksum,
        }
        return summarize(result)
      },
      (s) =>
        `js mean ${s['jsMs.mean']} p95 ${s['jsMs.p95']} ms, frame p95 ${s['frameMs.p95']} ms, gpu p50 ${s['gpuMs.p50']} ms, links ${s['shaderLinks.window']}`,
    )
    // Same seed, same bot, same code: every repetition must replay the same game.
    for (const [i, variant] of context.variants.entries())
      for (const [name, sums] of checks[i]!)
        if (sums.size > 1)
          throw new Error(`play ${name} [${variant.name}]: the replay is not deterministic (${[...sums]})`)
    return results.map((samples, i) => ({
      metrics: collect(samples),
      // JS p99 stays in the metrics: one burst of outside load moves it by half (paired A/A test).
      headline: cases.flatMap((c) =>
        [
          'jsMs.mean',
          'frameMs.p95',
          'gpuMs.p50',
          'frames.over25ms',
          'shaderLinks.window',
          'drawCalls.mean',
        ].map((m) => `${c.name}/${m}`),
      ),
      info: {
        reps,
        warmupFrames: WARMUP,
        virtualFrameMs: VIRTUAL_60HZ,
        viewport: fullHd,
        windows,
        configs,
        cases: cases.map((c) => c.name),
        throttledTicks: THROTTLED_TICKS,
        runs: notes[i],
      },
    }))
  },
}
