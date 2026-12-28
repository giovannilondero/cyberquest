import { pitch as gameplayPitch } from '../render/framing.ts'
import { createWorld, releaseRenderer } from '../render/world.ts'
import { readProfile } from '../profile.ts'
import type { Run, View } from '../game.ts'
import { decodeModels, modelPath, type ModelSource } from '../render/load-models.ts'
import { createMech } from '../render/mech.ts'
import { bossRig } from '../render/monsters/bosses.ts'
import { groups, type Family, type Models, type Surface } from '../render/baku.ts'
import { exhibit, lights, maps, type Spec } from './scene.ts'

const specs: Spec[] = [
  { kind: 'cyborg', index: 0 },
  { kind: 'rack', index: 0 },
  ...maps.map((_, index) => ({ kind: 'boss' as const, index })),
  { kind: 'horde', index: 0 },
  { kind: 'squad', index: 0 },
]
const warmup = 24
function distribution(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b)
  const pct = (n: number) => Number(sorted[Math.ceil(n * sorted.length) - 1]!.toFixed(4))
  return { p50: pct(0.5), p95: pct(0.95), p99: pct(0.99) }
}
async function assets(variant: ModelSource) {
  const models = new Map<string, readonly Surface[]>()
  const loads = []
  for (const family of Object.keys(groups) as Family[]) {
    const source = await (await fetch(modelPath(family, variant))).arrayBuffer()
    let firstMs = 0
    const parse = []
    for (let i = 0; i < 8; i++) {
      const start = performance.now()
      const result = await decodeModels(family, source)
      if (i) parse.push(performance.now() - start)
      else firstMs = performance.now() - start
      if (!i) for (const [id, pieces] of result) models.set(id, pieces)
    }
    loads.push({ family, bytes: source.byteLength, firstMs, parseMs: distribution(parse) })
  }
  return { models, loads }
}

// Release each blueprint before the next iteration. Textures stay warm.
// No network, shader compilation, GPU upload or GLB decoding in this timer.
function assembly(models: Models, source: ModelSource) {
  function measure(build: (variant: Models | undefined) => () => void) {
    const times = [[], []] as [number[], number[]]
    for (let i = 0; i < 24; i++) {
      for (const variant of i % 2 ? ([0, 1] as const) : ([1, 0] as const)) {
        const start = performance.now()
        const dispose = build(variant ? models : undefined)
        const elapsed = performance.now() - start
        dispose()
        if (i >= 4) times[variant].push(elapsed)
      }
    }
    return { original: distribution(times[0]), [source]: distribution(times[1]) }
  }
  return {
    pilot: measure((pack) => {
      const mech = createMech('biped', 'medium', 0xff561c, pack)
      return () => mech.dispose()
    }),
    guardians: measure((pack) => {
      const rigs = maps.map((id) => bossRig(id, pack))
      return () => {
        for (const rig of rigs) for (const part of rig.parts) part.geometry.dispose()
      }
    }),
  }
}

export async function benchmark(high: boolean, samples: number, source: ModelSource) {
  const { models, loads } = await assets(source)
  const { renderer, env, dispose } = lights(document.createElement('canvas'), high)
  const [width, height] = [1280, 720]
  renderer.setSize(width, height, false)
  const gl = renderer.getContext() as WebGL2RenderingContext
  const msaaSamples = gl.getParameter(gl.SAMPLES)
  if (high && !msaaSamples) throw new Error('MSAA unavailable for the high quality benchmark')
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'Unknown'
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  if (!ext) throw new Error('No EXT_disjoint_timer_query_webgl2 on ' + gpu)
  const rows = []
  try {
    for (const [n, spec] of [...specs, specs.at(-1)!].entries()) {
      const control = n === specs.length
      const label = control ? 'squad-AA' : spec.kind === 'boss' ? maps[spec.index]! : spec.kind
      // Only the armour changes in the first test. The squad uses the full set.
      const candidate =
        spec.kind === 'cyborg' ? new Map([...models].filter(([id]) => groups.cyborg.includes(id))) : models
      const make = (assets: Models | undefined) => {
        const view = exhibit(spec, assets, env)
        const overhead = spec.kind === 'squad' || spec.kind === 'horde'
        const pitch = overhead ? gameplayPitch : spec.kind === 'boss' ? 0.63 : 0.19
        view.frame(width / height, spec.kind === 'rack' || overhead ? 0 : -0.48, pitch, 1)
        return { view, ms: [] as number[], triangles: 0, calls: 0 }
      }
      const a = make(undefined),
        b = make(control ? undefined : candidate)
      type Sample = { item: typeof a; q: WebGLQuery }
      const pending: Sample[] = []
      async function drain() {
        gl.flush()
        const started = performance.now()
        while (pending.length) {
          await new Promise((resolve) => setTimeout(resolve, 1))
          if (gl.getParameter(ext.GPU_DISJOINT_EXT) || gl.isContextLost())
            throw new Error('GPU clock disjoint')
          if (performance.now() - started > 10000) throw new Error('GPU timer timeout')
          while (pending.length && gl.getQueryParameter(pending[0]!.q, gl.QUERY_RESULT_AVAILABLE)) {
            const { item, q } = pending.shift()!
            const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
            if (ms <= 0 || !Number.isFinite(ms)) throw new Error('Invalid GPU timing')
            item.ms.push(ms)
            gl.deleteQuery(q)
          }
        }
      }
      try {
        gl.getParameter(ext.GPU_DISJOINT_EXT)
        for (let i = 0; i < warmup + samples; i++) {
          for (const item of i % 2 ? [a, b] : [b, a]) {
            const { view } = item
            view.update(2 + i / 60, true)
            const q = i < warmup ? null : gl.createQuery()
            if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
            renderer.render(view.scene, view.camera)
            if (q) {
              gl.endQuery(ext.TIME_ELAPSED_EXT)
              pending.push({ item, q })
            }
            const { triangles, calls } = renderer.info.render
            item.triangles = triangles
            item.calls = calls
          }
          if (pending.length >= 32) await drain()
        }
        await drain()
        const result = ({ ms, triangles, calls }: typeof a) => {
          if (ms.length !== samples) throw new Error('Incomplete GPU timings')
          return { triangles, calls, gpuMs: distribution(ms), raw: ms }
        }
        rows.push({ label, original: result(a), [source]: result(b) })
      } finally {
        a.view.dispose()
        b.view.dispose()
      }
    }
    return {
      gpu,
      width,
      height,
      high,
      msaaSamples,
      samples,
      warmup,
      loads,
      rows,
      assemblyMs: high ? assembly(models, source) : undefined,
    }
  } finally {
    dispose()
  }
}

// Full game path. Reuse an identical slice of the real simulation in each
// renderer. The readback forces completion, so this measures latency including
// the browser/driver round trip, not the throughput of pipelined frames.
export async function replay(run: Run, views: View[], high: boolean, source: ModelSource) {
  const { models } = await assets(source)
  const profile = readProfile()
  profile.quality = high ? 'high' : 'low'
  const originalRandom = Math.random
  function make(pack?: Models) {
    const canvas = document.createElement('canvas')
    const world = createWorld(canvas, run, 1, profile, pack)
    const gl = canvas.getContext('webgl2')!
    const pixel = new Uint8Array(4)
    const ms: number[] = []
    return {
      ready: world.ready,
      get width() {
        return canvas.width
      },
      get height() {
        return canvas.height
      },
      draw(view: View, record: boolean) {
        // Match random FX and muzzle roll on this tick between isolated contexts.
        let seed = view.tick
        Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
        try {
          const start = performance.now()
          world.emit(view)
          world.draw(view, view.players[0]!, 1 / 60)
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
          if (record) ms.push(performance.now() - start)
        } finally {
          Math.random = originalRandom
        }
      },
      result() {
        if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw new Error('World replay failed')
        return { latencyMs: distribution(ms), raw: ms }
      },
      dispose() {
        world.dispose()
        releaseRenderer(canvas)
      },
    }
  }
  const a = make(undefined),
    b = make(models)
  try {
    await Promise.all([a.ready, b.ready])
    for (const [i, view] of views.entries()) {
      for (const world of i % 2 ? [a, b] : [b, a]) world.draw(view, i >= warmup)
    }
    return {
      high,
      width: a.width,
      height: a.height,
      firstTick: views[warmup]!.tick,
      lastTick: views.at(-1)!.tick,
      peakBullets: Math.max(...views.map((v) => v.bullets.length)),
      original: a.result(),
      [source]: b.result(),
    }
  } finally {
    a.dispose()
    b.dispose()
  }
}
