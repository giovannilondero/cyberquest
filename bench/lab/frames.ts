// Frame dispatcher and WebGL counters for the lab. Import this module before
// anything that touches requestAnimationFrame or creates a WebGL context.
//
// Every requestAnimationFrame callback of one browser frame runs inside a
// single native callback, so the lab can:
// - run its own hooks first (untimed bots, then one timed simulation tick), then the game's callbacks;
// - time the JavaScript of the whole frame and bracket it with a GPU timer query;
// - hold frames entirely (fast-forward without drawing);
// - hand the game a virtual timestamp (fixed synthetic frame interval) instead of the real one;
// - finish each frame's GPU work before the next one. Frames are not tied to vsync in the
//   bench browser, and without this the command queue fills up and its back-pressure shows
//   up as a sawtooth in the JavaScript time of later frames.

type Callback = FrameRequestCallback

export interface FrameRecord {
  /** Index of the frame since `record` started. */
  index: number
  /** Real time between this frame's start and the previous one's (ms). */
  interval: number
  /** JavaScript time of the frame: the lab's tick plus every rAF callback (ms). */
  js: number
  draws: number
  triangles: number
  links: number
  /** Mutation records under `#hud` produced during the frame. */
  hud: number
}

const nativeRaf = window.requestAnimationFrame.bind(window)
const nativeCancel = window.cancelAnimationFrame.bind(window)

let queue: { id: number; callback: Callback }[] = []
let nextId = 1
let scheduled = 0
let held = false
let virtual: { start: number; interval: number; frames: number } | undefined
/** `plan` runs untimed at the start of a frame (the lab's bots), `tick` timed right before the game's callbacks. */
export interface Driver {
  plan?: () => void
  tick?: (timestamp: number) => void
}
let driver: Driver | undefined
let after: ((record: FrameRecord) => void) | undefined
let lastStart = 0
let serialize = true
let frameIndex = 0

// GL counters, reset every frame. Patched on the prototype so three.js picks them up.
const counters = { draws: 0, triangles: 0, links: 0, totalLinks: 0 }
const gl2 = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>
const TRIANGLES = 4
function countDraw(name: string, countArg: number, instanceArg: number | undefined) {
  const original = gl2[name]!
  gl2[name] = function (this: unknown, ...args: unknown[]) {
    counters.draws++
    if (args[0] === TRIANGLES)
      counters.triangles +=
        ((args[countArg] as number) / 3) * (instanceArg === undefined ? 1 : (args[instanceArg] as number))
    return original.apply(this, args)
  }
}
countDraw('drawArrays', 2, undefined)
countDraw('drawElements', 1, undefined)
countDraw('drawArraysInstanced', 2, 3)
countDraw('drawElementsInstanced', 1, 4)
countDraw('drawRangeElements', 3, undefined)
const link = gl2.linkProgram!
gl2.linkProgram = function (this: unknown, ...args: unknown[]) {
  counters.links++
  counters.totalLinks++
  return link.apply(this, args)
}

// The game's WebGL2 context, captured when three.js creates it.
let gl: WebGL2RenderingContext | undefined
const getContext = HTMLCanvasElement.prototype.getContext as (
  this: HTMLCanvasElement,
  ...a: unknown[]
) => unknown
HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
  const context = getContext.apply(this, args)
  if (args[0] === 'webgl2' && this.id === 'world' && context) gl = context as WebGL2RenderingContext
  return context
} as typeof HTMLCanvasElement.prototype.getContext

/** GPU time per frame through EXT_disjoint_timer_query_webgl2; `undefined` when unsupported. */
interface Timer {
  ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }
  pending: { index: number; query: WebGLQuery }[]
  results: Map<number, number>
  disjoint: number
}
let timer: Timer | undefined
let timing = false
function gpuTimer(): Timer | undefined {
  if (timer || !gl) return timer
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as Timer['ext'] | null
  if (!ext) return undefined
  gl.getParameter(ext.GPU_DISJOINT_EXT)
  return (timer = { ext, pending: [], results: new Map(), disjoint: 0 })
}
function pollGpu() {
  if (!timer || !gl) return
  // A disjoint event invalidates every query in flight.
  if (gl.getParameter(timer.ext.GPU_DISJOINT_EXT)) {
    timer.disjoint += timer.pending.length
    for (const { query } of timer.pending) gl.deleteQuery(query)
    timer.pending = []
    return
  }
  while (timer.pending.length && gl.getQueryParameter(timer.pending[0]!.query, gl.QUERY_RESULT_AVAILABLE)) {
    const { index, query } = timer.pending.shift()!
    const ns = gl.getQueryParameter(query, gl.QUERY_RESULT) as number
    if (ns > 0) timer.results.set(index, ns / 1e6)
    gl.deleteQuery(query)
  }
}

let hudObserver: MutationObserver | undefined
function hudRecords() {
  const hud = document.getElementById('hud')
  if (!hudObserver && hud) {
    hudObserver = new MutationObserver(() => {})
    hudObserver.observe(hud, { subtree: true, childList: true, attributes: true, characterData: true })
  }
  return hudObserver?.takeRecords().length ?? 0
}

function dispatch(now: number) {
  scheduled = 0
  if (held) return
  const start = performance.now()
  const interval = lastStart ? start - lastStart : 0
  lastStart = start
  const timestamp = virtual ? virtual.start + virtual.interval * ++virtual.frames : now
  const batch = queue
  queue = []
  counters.draws = counters.triangles = counters.links = 0
  hudRecords()
  // The lab's own work (bots) happens before the clock starts.
  driver?.plan?.()
  const t0 = performance.now()
  let query: WebGLQuery | null = null
  const gpu = timing ? gpuTimer() : undefined
  if (gpu && gl) {
    pollGpu()
    query = gl.createQuery()
    if (query) gl.beginQuery(gpu.ext.TIME_ELAPSED_EXT, query)
  }
  try {
    driver?.tick?.(timestamp)
    for (const { callback } of batch) callback(timestamp)
  } finally {
    if (query && gpu && gl) {
      gl.endQuery(gpu.ext.TIME_ELAPSED_EXT)
      gpu.pending.push({ index: frameIndex, query })
    }
    const js = performance.now() - t0
    // Wait for the GPU before the next frame (untimed): no queue builds up across frames.
    if (serialize && gl) gl.finish()
    after?.({
      index: frameIndex++,
      interval,
      js,
      draws: counters.draws,
      triangles: counters.triangles,
      links: counters.links,
      hud: hudRecords(),
    })
    schedule()
  }
}

function schedule() {
  if (!scheduled && !held && (queue.length || driver)) scheduled = nativeRaf(dispatch)
}

window.requestAnimationFrame = (callback: Callback) => {
  const id = nextId++
  queue.push({ id, callback })
  schedule()
  return id
}
window.cancelAnimationFrame = (id: number) => {
  queue = queue.filter((entry) => entry.id !== id)
}

export const frames = {
  /** Finish the GPU work of every frame before starting the next one (default on). */
  serialize(on: boolean) {
    serialize = on
  },
  /** Stop dispatching frames (callbacks stay queued) or resume. */
  hold(on: boolean) {
    held = on
    if (on && scheduled) {
      nativeCancel(scheduled)
      scheduled = 0
    }
    if (!on) {
      lastStart = 0
      schedule()
    }
  },
  /**
   * Hand callbacks a virtual timestamp advancing by `intervalMs` per frame, or the
   * real one (`undefined`). Frames still run as fast as the browser presents them.
   */
  clock(intervalMs: number | undefined) {
    virtual = intervalMs ? { start: performance.now(), interval: intervalMs, frames: 0 } : undefined
  },
  /** Runs the lab's hooks in every frame, before the game's callbacks (and keeps frames coming). */
  drive(hooks: Driver | undefined) {
    driver = hooks
    schedule()
  },
  /** Receives one record per dispatched frame. */
  observe(hook: ((record: FrameRecord) => void) | undefined) {
    frameIndex = 0
    after = hook
    if (hook && timer && gl) {
      for (const { query } of timer.pending) gl.deleteQuery(query)
      timer.pending = []
      timer.results = new Map()
    }
  },
  /** Enable GPU timer queries around each frame. Returns false if the extension is missing. */
  timeGpu(on: boolean) {
    timing = on
    return !on || !!gpuTimer()
  },
  /** Waits (up to `ms`) for outstanding GPU timer results and returns them by frame index. */
  async gpuResults(ms = 3000) {
    const until = performance.now() + ms
    while (timer?.pending.length && performance.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      pollGpu()
    }
    return { times: timer?.results ?? new Map<number, number>(), disjoint: timer?.disjoint ?? 0 }
  },
  get totalLinks() {
    return counters.totalLinks
  },
}
