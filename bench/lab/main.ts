// Benchmark lab: replays a deterministic game through the real session, in the
// co-op code path. The lab plays the network layer: it calls `session.advance`
// with commands from the campaign autopilot, one tick per animation frame.
// Driven from Node through `window.__lab` (see bench/scenarios/play.ts).
import { frames, type FrameRecord } from './frames.ts'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/barlow-condensed/latin-800.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '../../src/ui/base.css'
import '../../src/ui/panel.css'
import '../../src/ui/hud.css'
// Loaded by the menus before any game starts, so they are on the real page too.
import '../../src/ui/campaign.css'
import '../../src/ui/armory.css'
import '../../src/ui/chips.css'
import { startSession } from '../../src/session.ts'
import { readProfile } from '../../src/profile.ts'
import { loadModels } from '../../src/render/load-models.ts'
import { getMission } from '../../src/campaign.ts'
import { checksum } from '../../src/net/checksum.ts'
import { createSimulation } from '../../src/sim/index.ts'
import { botLoadout, expeditionBot, type Bot } from '../../test/expedition-bot.ts'
import type { Biome, Command, View } from '../../src/game.ts'
import type { Connection } from '../../src/net/client.ts'
import type { createAudio } from '../../src/audio/index.ts'

export interface PlaySpec {
  map: Biome
  mission?: number
  pilots: number
  seed: number
  quality: 'auto' | 'high' | 'low'
  /** First measured tick, or with `afterBoss`, ticks after the boss first appears. */
  start: number
  afterBoss?: boolean
  /** Measured frames (one tick each). */
  ticks: number
  /** Unmeasured frames drawn right before the window. */
  warmup: number
  /** Virtual frame interval handed to the game (ms); 0 keeps real timestamps. */
  virtualInterval: number
}

export interface PlayResult {
  firstFrameMs: number
  prepareMs: number
  bossTick: number | null
  firstTick: number
  lastTick: number
  checksum: number
  gpuTimer: boolean
  gpuDisjoint: number
  linksBeforeWindow: number
  linksInWindow: number
  heapBefore: number | null
  heapAfter: number | null
  longTasks: number[]
  botMs: number
  peakBullets: number
  peakEnemies: number
  frames: {
    js: number[]
    interval: number[]
    gpu: (number | null)[]
    draws: number[]
    triangles: number[]
    hud: number[]
  }
}

// Sound is out of scope: the audio API becomes a no-op.
const silent = new Proxy({}, { get: () => () => undefined }) as ReturnType<typeof createAudio>
const heap = () =>
  (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null
const longTasks = () =>
  (window as unknown as { __bench?: { long: { start: number; ms: number }[] } }).__bench?.long ?? []

const models = loadModels()

let current:
  | {
      spec: PlaySpec
      session: ReturnType<typeof startSession>
      view: View
      bots: Bot[]
      /** Shader links counted when the session started. */
      linksAtStart: number
      prepared: Omit<
        PlayResult,
        | 'linksBeforeWindow'
        | 'frames'
        | 'longTasks'
        | 'heapBefore'
        | 'heapAfter'
        | 'linksInWindow'
        | 'lastTick'
        | 'checksum'
        | 'gpuTimer'
        | 'gpuDisjoint'
        | 'botMs'
        | 'peakBullets'
        | 'peakEnemies'
      >
    }
  | undefined

function step(commands: Command[]) {
  const next = current!.session.advance(commands, [])
  if (!next) throw new Error(`the game ended at tick ${current!.view.tick}, before the end of the window`)
  if (next.phase === 'won' || next.phase === 'lost')
    throw new Error(`the game reached "${next.phase}" at tick ${next.tick}: choose an earlier window`)
  current!.view = next
}
const autopilot = () => current!.bots.map((bot, i) => bot(current!.view, i + 1))

/** Starts the session and fast-forwards (without drawing) to the warm-up before the window. */
async function prepare(spec: PlaySpec) {
  const pack = await models
  const profile = readProfile()
  Object.assign(profile, {
    quality: spec.quality,
    scenes: false,
    shake: false,
    muted: true,
    runs: 30,
    wins: 30,
  })
  const mission = spec.mission ? getMission(spec.mission) : undefined
  const run = {
    map: mission?.map ?? spec.map,
    ...(mission ? { mission: mission.id } : {}),
    seed: spec.seed,
    pilots: Array.from({ length: spec.pilots }, (_, i) => ({
      id: i + 1,
      name: 'Bot ' + (i + 1),
      loadout: botLoadout,
    })),
  }
  // The autopilot needs a mission grid. In the classic arena it has no objectives, so it only
  // aims at enemies, with line of sight from mission 1's grid: inexact, but just as deterministic.
  const bots = Array.from({ length: spec.pilots }, () => expeditionBot(mission ?? getMission(1)))
  let loaded: () => void = () => {}
  const first = new Promise<void>((resolve) => (loaded = resolve))
  const online: Connection = {
    start() {},
    edit() {},
    equip() {},
    loaded() {
      frames.hold(true)
      loaded()
    },
    send() {},
    rematch() {},
    close() {},
  }
  const started = performance.now()
  const linksAtStart = frames.totalLinks
  const session = startSession({
    models: pack,
    run,
    id: 1,
    profile,
    audio: silent,
    online,
    changed() {},
    next() {},
    retry() {},
    exit() {},
  })
  current = {
    spec,
    session,
    view: undefined as unknown as View,
    bots,
    linksAtStart,
    prepared: { firstFrameMs: 0, prepareMs: 0, bossTick: null, firstTick: 0 },
  }
  await first
  const firstFrameMs = performance.now() - started
  // The session's view before tick 1: the simulation's initial view, computed on a private copy.
  current.view = createSimulation(run).view()
  let bossTick: number | null = null
  const findBoss = () => {
    if (bossTick === null && current!.view.enemies.some((e) => e.kind === 'boss'))
      bossTick = current!.view.tick
  }
  const target = () =>
    (spec.afterBoss ? (bossTick === null ? Infinity : bossTick + spec.start) : spec.start) - spec.warmup - 1
  let chunk = 0
  while (current.view.tick < target()) {
    step(autopilot())
    findBoss()
    if (spec.afterBoss && bossTick === null && current.view.tick > 60 * 60 * 20)
      throw new Error('no boss within 20 minutes')
    if (++chunk % 500 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  current.prepared = {
    firstFrameMs,
    prepareMs: performance.now() - started,
    bossTick,
    firstTick: current.view.tick + spec.warmup + 1,
  }
}

/** Draws `count` frames, one tick each, then holds. Every frame record goes to `record`. */
function playFrames(
  count: number,
  record: (r: FrameRecord) => void,
  plan: (botMs: number) => void,
): Promise<void> {
  const state = current
  if (!state) throw new Error('prepare() first')
  let commands: Command[] = []
  let drawn = 0
  return new Promise<void>((resolve, reject) => {
    let failed = false
    const stop = () => {
      frames.drive(undefined)
      frames.observe(undefined)
      frames.hold(true)
    }
    frames.observe((r) => {
      if (failed) return
      record(r)
      if (++drawn === count) {
        stop()
        resolve()
      }
    })
    frames.drive({
      plan() {
        const t = performance.now()
        commands = autopilot()
        plan(performance.now() - t)
      },
      tick() {
        if (failed) return
        try {
          step(commands)
        } catch (error) {
          failed = true
          stop()
          reject(error)
        }
      },
    })
    frames.hold(false)
  })
}

/** Draws the unmeasured warm-up frames right before the window. */
async function warmup() {
  const state = current
  if (!state) throw new Error('prepare() first')
  frames.clock(state.spec.virtualInterval || undefined)
  await playFrames(
    state.spec.warmup,
    () => {},
    () => {},
  )
}

/** Draws the measured window, one tick per frame, then stops. */
async function measure(): Promise<PlayResult> {
  const state = current
  if (!state) throw new Error('prepare() first')
  const { spec } = state
  const records: FrameRecord[] = []
  const gpuTimer = frames.timeGpu(true)
  const linksBefore = frames.totalLinks
  const heapBefore = heap()
  let botMs = 0
  let peakBullets = 0
  let peakEnemies = 0
  const windowStart = performance.now()
  await playFrames(
    spec.ticks,
    (r) => {
      records.push(r)
      peakBullets = Math.max(peakBullets, state.view.bullets.length)
      peakEnemies = Math.max(peakEnemies, state.view.enemies.length)
    },
    // Time of the autopilot itself: excluded from `js`, reported for reference.
    (ms) => (botMs += ms),
  )
  const windowEnd = performance.now()
  const heapAfter = heap()
  const { times, disjoint } = await frames.gpuResults()
  frames.timeGpu(false)
  return {
    ...state.prepared,
    linksBeforeWindow: linksBefore - state.linksAtStart,
    linksInWindow: frames.totalLinks - linksBefore,
    lastTick: state.view.tick,
    checksum: checksum(state.view),
    gpuTimer,
    gpuDisjoint: disjoint,
    heapBefore,
    heapAfter,
    longTasks: longTasks()
      .filter((t) => t.start >= windowStart && t.start < windowEnd)
      .map((t) => t.ms),
    botMs: botMs / records.length,
    peakBullets,
    peakEnemies,
    frames: {
      js: records.map((r) => r.js),
      // The first frame after a hold has no previous frame.
      interval: records.slice(1).map((r) => r.interval),
      gpu: records.map((r) => times.get(r.index) ?? null),
      draws: records.map((r) => r.draws),
      triangles: records.map((r) => r.triangles),
      hud: records.map((r) => r.hud),
    },
  }
}

Object.assign(window, {
  __lab: {
    ready: models.then(() => true),
    prepare,
    warmup,
    measure,
    /** For future scenarios (e.g. render pacing at 120/144/240 Hz): see bench/README.md. */
    frames,
  },
})
