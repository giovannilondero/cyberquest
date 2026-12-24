// Renderer-only lab for the cinematic grade: replays recorded simulation views
// through the real `createWorld`, times each frame on the GPU (timer queries)
// and the CPU, and grabs stills. `model-source/cinema.mjs` bundles this file
// from two source trees (base and head) into one page so both renderers see
// the exact same frames, interleaved, under the same machine load.
import { createWorld, releaseRenderer } from '../render/world.ts'
import { readProfile } from '../profile.ts'
import { decodeModels } from '../render/load-models.ts'
import { groups, type Family, type Models, type Surface } from '../render/baku.ts'
import type { Run, View } from '../game.ts'

export async function models(): Promise<Models> {
  const out = new Map<string, readonly Surface[]>()
  for (const family of Object.keys(groups) as Family[]) {
    const source = await (await fetch('/models/' + family + '.glb')).arrayBuffer()
    for (const [id, pieces] of await decodeModels(family, source)) out.set(id, pieces)
  }
  return out
}

export function make(run: Run, high: boolean, pack?: Models) {
  const canvas = document.createElement('canvas')
  const profile = readProfile()
  profile.quality = high ? 'high' : 'low'
  const world = createWorld(canvas, run, run.pilots[0]!.id, profile, pack, { sync: true })
  const gl = canvas.getContext('webgl2')!
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const pending: WebGLQuery[] = []
  const gpu: number[] = []
  const cpu: number[] = []
  const random = Math.random
  return {
    canvas,
    frame(view: View, record: boolean, dt = 1 / 60) {
      // Same pseudo-random FX on this tick in every context.
      let seed = view.tick
      Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
      const q = record && ext ? gl.createQuery() : null
      try {
        if (q) gl.beginQuery(ext!.TIME_ELAPSED_EXT, q)
        const start = performance.now()
        if (view.events.length) world.emit(view)
        world.draw(view, view.players[0]!, dt)
        if (record) cpu.push(performance.now() - start)
        if (q) {
          gl.endQuery(ext!.TIME_ELAPSED_EXT)
          pending.push(q)
        }
      } finally {
        Math.random = random
      }
    },
    /** Must run in the same task as the frame it captures. */
    still(quality = 0.92) {
      return canvas.toDataURL('image/jpeg', quality)
    },
    async drain() {
      gl.flush()
      const started = performance.now()
      while (pending.length) {
        await new Promise((resolve) => setTimeout(resolve, 1))
        if (performance.now() - started > 10000) throw new Error('GPU timer timeout')
        while (pending.length && gl.getQueryParameter(pending[0]!, gl.QUERY_RESULT_AVAILABLE)) {
          const q = pending.shift()!
          const disjoint = gl.getParameter(ext!.GPU_DISJOINT_EXT)
          const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
          if (!disjoint && ms > 0 && Number.isFinite(ms)) gpu.push(ms)
          gl.deleteQuery(q)
        }
      }
    },
    result() {
      return { gpu: gpu.slice(), cpu: cpu.slice(), width: canvas.width, height: canvas.height }
    },
    dispose() {
      world.dispose()
      releaseRenderer(canvas)
    },
  }
}
