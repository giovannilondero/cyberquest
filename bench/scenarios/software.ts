import { collect, repeat } from '../lib/repeat.ts'
import { playOnce, summarize, windows } from './play.ts'
import type { Scenario } from './types.ts'

/**
 * Proxy for a weak GPU: the m1 boss window drawn by ANGLE SwiftShader (CPU
 * rasterizer) at 1280×720 with the `auto` quality profile, which adapts its
 * resolution to the frame rate, so the game sees real frame timestamps here.
 */
/** SwiftShader draws about three of these frames per second: keep the window short. */
const SOFTWARE_TICKS = 120

export const software: Scenario = {
  name: 'software',
  description: 'm1-boss (120 ticks) on SwiftShader at 1280×720, quality auto (only with --only=software)',
  default: false,
  async run(context) {
    const reps = context.reps ?? (context.quick ? 1 : 3)
    const results = await repeat(
      context,
      [{ name: 'm1-boss' }],
      reps,
      async (variant) => {
        const result = await playOnce(variant.labUrl, {
          window: windows['m1-boss']!,
          quality: 'auto',
          cpu: 1,
          gpu: 'software',
          viewport: { width: 1280, height: 720 },
          virtualInterval: 0,
          ticks: SOFTWARE_TICKS,
        })
        const s = summarize(result)
        // Frame time instead of fps, so lower is better like every other metric.
        return {
          'frameMs.mean': s['frameMs.mean']!,
          'frameMs.p95': s['frameMs.p95']!,
          'jsMs.mean': s['jsMs.mean']!,
          firstFrameMs: s.firstFrameMs!,
        }
      },
      (s) => `${(1000 / s['frameMs.mean']!).toFixed(1)} fps`,
    )
    return results.map((samples) => {
      const metrics = collect(samples)
      const frame = metrics['m1-boss/frameMs.mean']?.median
      return {
        metrics,
        headline: ['m1-boss/frameMs.mean'],
        info: {
          reps,
          meanFps: frame ? Number((1000 / frame).toFixed(1)) : null,
          viewport: '1280x720',
          ticks: SOFTWARE_TICKS,
        },
      }
    })
  },
}
