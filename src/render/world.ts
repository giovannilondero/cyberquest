import type { Models } from './baku.ts'
import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { getMission, missions } from '../campaign.ts'
import { AutoResolution, renderSize } from './resolution.ts'
import { blastOffset, type Finale } from './finale.ts'
import { pitch, cameraScale } from './framing.ts'
import { defaultGuns } from '../game.ts'
import { createWeaponLoot, type WeaponLoot } from './weapon-loot.ts'
import { createSalvage, type Salvage } from './salvage.ts'
import { createObjects, type Objects } from './objects.ts'
import { terrainJob, type Terrain } from './terrain.ts'
import { arenaJob, type Arena } from './arena.ts'
import { createEffects, type Effects } from './fx.ts'
import { createMonsters, monsterRigs, type Monsters } from './monsters.ts'
import { createMech, prepareMech, type Mech } from './mech.ts'
import { prepareMaterials } from './mech/materials.ts'
import { sharedEnvironment } from './studio.ts'
import { warmJob, type Warmed } from './warm.ts'
import { Cancelled, finish, run as runJob, type Job, type Pace } from './slice.ts'
import type { Run, View, Player, GameEvent } from '../game.ts'
import type { Profile } from '../profile.ts'

const accents = [0xff561c, 0x33dfff, 0x91fd42, 0xc17aff]
function postprocess(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
  // The scene is drawn into the composer, not the canvas. Request samples
  // on the actual HDR target and respect the driver's per-format limit.
  const gl = renderer.getContext() as WebGL2RenderingContext
  if (
    !renderer.extensions.has('EXT_color_buffer_float') &&
    !renderer.extensions.has('EXT_color_buffer_half_float')
  )
    return null
  const supported: Int32Array = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) ?? []
  const samples = Math.max(0, ...Array.from(supported).filter((n) => n <= 4))
  const composer = new EffectComposer(
    renderer,
    new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples }),
  )
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(new UnrealBloomPass(new T.Vector2(1, 1), 0.168, 0.18, 1.22))
  // Bloom composites in place and the final pass writes straight to the
  // screen. Reuse the same multisampled buffer instead of alternating two.
  const output = new OutputPass()
  output.needsSwap = false
  composer.addPass(output)
  return composer
}

/** Steps of the preparation, in order, for a loading screen. */
export type Phase = 'models' | 'textures' | 'terrain' | 'shaders' | 'frame'
export type Progress = (fraction: number, phase: Phase) => void

// One renderer per canvas for the whole page. Its WebGL context, compiled
// programs and prefiltered environment survive from one session to the next.
const renderers = new WeakMap<HTMLCanvasElement, T.WebGLRenderer>()
function rendererFor(canvas: HTMLCanvasElement, high: boolean) {
  let renderer = renderers.get(canvas)
  if (!renderer) {
    renderer = new T.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: !high })
    // Programs are linked off the main thread and checked once in warm.ts;
    // production builds skip the synchronous info-log queries.
    renderer.debug.checkShaderErrors = !!import.meta.env?.DEV
    renderers.set(canvas, renderer)
  }
  return renderer
}

/** Renderer state that selects program variants: set before compiling and again before drawing. */
function configure(renderer: T.WebGLRenderer, map: Run['map'], high: boolean) {
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = map === 'forest' ? 0.78 : map === 'abyss' ? 0.95 : 1.13
  renderer.shadowMap.enabled = high
  renderer.shadowMap.type = T.PCFShadowMap
}

export function highQuality(profile: Pick<Profile, 'quality'>) {
  return (
    profile.quality === 'high' ||
    (profile.quality === 'auto' &&
      navigator.hardwareConcurrency >= 6 &&
      !matchMedia('(pointer:coarse)').matches)
  )
}

interface Parts {
  renderer: T.WebGLRenderer
  arena: Terrain | Arena
  salvage: Salvage | undefined
  objects: Objects | undefined
  loot: WeaponLoot
  monsters: Monsters
  mechs: Mech[]
  fx: Effects
  composer: ReturnType<typeof postprocess>
  warmed: Warmed | undefined
}

function release(parts: Partial<Parts>) {
  for (const mech of parts.mechs ?? []) mech.dispose()
  parts.fx?.dispose()
  parts.monsters?.dispose()
  parts.objects?.dispose()
  parts.salvage?.dispose()
  parts.loot?.dispose()
  parts.arena?.dispose()
  for (const pass of parts.composer?.passes ?? []) pass.dispose()
  parts.composer?.dispose()
  parts.warmed?.dispose()
  parts.renderer?.renderLists.dispose()
}

type Plan = Pick<Run, 'map' | 'mission' | 'pilots'>
/** What the scene depends on, apart from the mechs. */
const place = (run: Plan, high: boolean) => JSON.stringify([run.map, run.mission ?? 0, high])
const crew = (run: Plan) => JSON.stringify(run.pilots.map((p) => [p.loadout.legs, p.loadout.armor]))
const signature = (run: Plan, high: boolean) => place(run, high) + crew(run)

function addMechs(scene: T.Scene, run: Plan, models: Models | undefined, from = 0) {
  return run.pilots.slice(from).map((p, j) => {
    const m = createMech(p.loadout.legs, p.loadout.armor, accents[from + j] ?? 0xff561c, models)
    m.equip(p.loadout.guns ?? defaultGuns)
    scene.add(m.root)
    return m
  })
}

/**
 * A world under construction (or built and waiting to be shown). The prewarm
 * stages one while the player chooses a mission; `createWorld` claims it when
 * the mission starts, or stages its own.
 */
export interface Stage {
  readonly key: string
  readonly canvas: HTMLCanvasElement
  readonly run: Pick<Run, 'map' | 'mission' | 'pilots'>
  readonly high: boolean
  readonly models: Models | undefined
  readonly scene: T.Scene
  readonly camera: T.PerspectiveCamera
  readonly parts: Partial<Parts>
  readonly built: Promise<Parts>
  /** Mech gun recoil and camera shake, wired by the session that claims the stage. */
  fire: (event: GameEvent) => void
  pace: Pace
  claimed: boolean
  cancelled: boolean
  fraction: number
  phase: Phase
  readonly listeners: Set<Progress>
  cancel(): void
}

const BACKGROUND: Pace = { budget: 6, priority: 'background' }
const FOREGROUND: Pace = { budget: 12, priority: 'user-blocking' }

function* buildJob(stage: Stage, sync: boolean): Job<Parts> {
  const { scene, camera, run, high, models, parts } = stage
  const report = (fraction: number, phase: Phase) => {
    stage.fraction = Math.max(stage.fraction, fraction)
    stage.phase = phase
    for (const listener of stage.listeners) listener(stage.fraction, phase)
  }
  let complete = false
  try {
    // Texture pixels are painted in a Worker while the terrain is built.
    const pixels = sync ? undefined : prepareMaterials()
    report(0.02, 'textures')
    yield
    const renderer = (parts.renderer = rendererFor(stage.canvas, high))
    configure(renderer, run.map, high)
    yield
    sharedEnvironment(renderer, scene, high)
    report(0.08, 'terrain')
    yield
    const mission = run.mission ? getMission(run.mission) : undefined
    parts.arena = mission ? yield* terrainJob(scene, mission, high) : yield* arenaJob(scene, run.map, high)
    report(0.45, 'models')
    yield
    parts.salvage = mission ? createSalvage(scene, run.map, high) : undefined
    yield
    parts.objects = mission ? createObjects(scene, high) : undefined
    if (run.map === 'rain') {
      if (!mission) scene.add(new T.HemisphereLight(0xc9e5ff, 0x899bd1, 0.64))
      scene.environmentIntensity = 0.48
    }
    if (run.map === 'forest') {
      scene.environmentIntensity = 0.15
      if (!mission && scene.fog instanceof T.FogExp2) scene.fog.color.setRGB(0.1, 0.18, 0.15)
    }
    yield
    parts.loot = createWeaponLoot(scene, models)
    yield
    const rigs = yield* monsterRigs(run.map, models, run.mission)
    parts.monsters = createMonsters(scene, run.map, models, run.mission, rigs)
    report(0.55, 'models')
    yield
    if (pixels) yield pixels
    parts.mechs = []
    for (let i = 0; i < run.pilots.length; i++) {
      const { legs, armor } = run.pilots[i]!.loadout
      yield* prepareMech(legs, armor, accents[i] ?? 0xff561c, models)
      parts.mechs.push(...addMechs(scene, { ...run, pilots: run.pilots.slice(0, i + 1) }, models, i))
      yield
    }
    parts.fx = createEffects(scene, high, (e) => stage.fire(e), run.map)
    yield
    parts.composer = high ? postprocess(renderer, scene, camera) : null
    {
      // Allocate the buffers at the expected size now, so the first frame does not
      // (the canvas only when no running session is drawing to it).
      const gl = renderer.getContext()
      const limit = Math.min(
        renderer.capabilities.maxTextureSize,
        gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
      )
      const size = renderSize(
        Math.max(1, innerWidth),
        Math.max(1, innerHeight),
        devicePixelRatio,
        high,
        new AutoResolution().scale,
        limit,
      )
      if (live?.canvas !== stage.canvas) renderer.setSize(size.width, size.height, false)
      parts.composer?.setSize(size.width, size.height)
    }
    report(0.65, 'shaders')
    yield
    if (!sync)
      parts.warmed = yield* warmJob(
        renderer,
        scene,
        camera,
        parts.composer,
        (f) => report(0.65 + 0.33 * f, 'shaders'),
        () => (stage.pace === FOREGROUND ? Infinity : 8),
      )
    complete = true
    return parts as Parts
  } finally {
    if (!complete) release(parts)
  }
}

/** Starts building a world. `sync` builds it before returning (no Worker, no asynchronous compile). */
export function stageWorld(
  canvas: HTMLCanvasElement,
  run: Pick<Run, 'map' | 'mission' | 'pilots'>,
  high: boolean,
  models: Models | undefined,
  sync = false,
): Stage {
  const stage: Stage = {
    key: signature(run, high),
    canvas,
    // A snapshot: the profile's loadout object may change while the stage waits.
    run: {
      map: run.map,
      ...(run.mission ? { mission: run.mission } : {}),
      pilots: run.pilots.map((p) => ({ ...p, loadout: { ...p.loadout } })),
    },
    high,
    models,
    scene: new T.Scene(),
    camera: new T.PerspectiveCamera(32, 1, 0.4, 145),
    parts: {},
    built: Promise.resolve() as unknown as Promise<Parts>,
    fire: () => {},
    pace: BACKGROUND,
    claimed: false,
    cancelled: false,
    fraction: 0,
    phase: 'textures',
    listeners: new Set(),
    cancel() {
      if (stage.cancelled) return
      stage.cancelled = true
      // A finished build is released here; an unfinished one by its job.
      if (settled) release(stage.parts)
    },
  }
  let settled = false
  const job = buildJob(stage, sync)
  if (sync) {
    const parts = finish(job)
    settled = true
    ;(stage as { built: Promise<Parts> }).built = Promise.resolve(parts)
  } else {
    const built = runJob(
      job,
      () => stage.pace,
      () => stage.cancelled,
    ).then((parts) => {
      settled = true
      if (stage.cancelled) release(parts)
      return parts
    })
    // Cancellation is expected: nobody waits on a cancelled stage.
    built.catch((e: unknown) => {
      if (!(e instanceof Cancelled)) console.error(e)
    })
    ;(stage as { built: Promise<Parts> }).built = built
  }
  return stage
}

// The one world staged ahead of time (see prewarm.ts). It is released if
// nobody claims it for a while, so an abandoned menu does not hold GPU memory.
let staged: Stage | undefined
/** The world of the running session. */
let live: Stage | undefined
let expiry: ReturnType<typeof setTimeout> | undefined
const STAGED_FOR_MS = 180_000

/** Builds a world in the background for a mission the player is likely to start. Replaces a different one. */
export function prewarmWorld(
  canvas: HTMLCanvasElement,
  run: Pick<Run, 'map' | 'mission' | 'pilots'>,
  high: boolean,
  models: Models | undefined,
  again = false,
): Stage {
  const key = signature(run, high)
  if (staged && !staged.claimed && !staged.cancelled && staged.key === key && staged.models === models)
    return staged
  // The menu may ask again for the world that is already playing (the start click bubbles).
  if (!again && live && !live.cancelled && live.key === key && live.models === models) return live
  staged?.cancel()
  const stage = (staged = stageWorld(canvas, run, high, models))
  clearTimeout(expiry)
  expiry = setTimeout(() => {
    if (staged === stage) cancelPrewarm()
  }, STAGED_FOR_MS)
  return stage
}

export function cancelPrewarm() {
  if (staged && !staged.claimed) staged.cancel()
  staged = undefined
}

function claim(canvas: HTMLCanvasElement, run: Run, high: boolean, models: Models | undefined) {
  const stage = staged
  staged = undefined
  if (!stage) return undefined
  // A different crew (co-op) only needs other mechs: see `adopt`.
  if (
    stage.cancelled ||
    stage.canvas !== canvas ||
    stage.models !== models ||
    place(stage.run, high) !== place(run, high)
  ) {
    stage.cancel()
    return undefined
  }
  return stage
}

export interface WorldOptions {
  /** Build before returning, without Workers or asynchronous compilation (tools and tests). */
  readonly sync?: boolean
  /** Preparation progress, for a loading screen. Called with 1 and 'frame' when ready. */
  readonly onProgress?: Progress
}

export function createWorld(
  canvas: HTMLCanvasElement,
  run: Run,
  id: number,
  profile: Profile,
  models?: Models,
  options: WorldOptions = {},
) {
  const auto = profile.quality === 'auto'
  const high = highQuality(profile)
  const stage =
    (!options.sync && claim(canvas, run, high, models)) || stageWorld(canvas, run, high, models, options.sync)
  stage.claimed = true
  stage.pace = FOREGROUND
  live = stage
  if (options.onProgress) {
    stage.listeners.add(options.onProgress)
    options.onProgress(stage.fraction, stage.phase)
  }
  const { scene, camera } = stage
  const mission = run.mission ? getMission(run.mission) : undefined
  let prepared = false
  let renderer!: T.WebGLRenderer
  let arena!: Terrain | Arena
  let salvage: Salvage | undefined
  let objects: Objects | undefined
  let loot!: WeaponLoot
  let monsters!: Monsters
  let fx!: Effects
  let composer: ReturnType<typeof postprocess> = null
  let disposed = false
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const falls = new Map<number, number>()
  const mechs = new Map<number, Mech>()
  let limit = 1
  let resolution = new AutoResolution()
  let frames = 0
  let density = devicePixelRatio
  let distance = 34,
    framing = 1
  function resize() {
    if (!prepared) return
    density = devicePixelRatio
    resolution = new AutoResolution()
    sizeBuffers()
  }
  function sizeBuffers() {
    const w = Math.max(1, innerWidth),
      h = Math.max(1, innerHeight)
    const size = renderSize(w, h, density, high, resolution.scale, limit)
    renderer.setSize(size.width, size.height, false)
    composer?.setSize(size.width, size.height)
    camera.aspect = w / h
    distance = Math.max(22.7, Math.min(35, 29 / camera.aspect)) / (2 * Math.tan((camera.fov * Math.PI) / 360))
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  const ray = new T.Raycaster()
  const plane = new T.Plane(new T.Vector3(0, 1, 0), -0.85)
  const target = new T.Vector3()
  const pointer = new T.Vector2()
  let cx = 0,
    cz = 0,
    shake = 0,
    time = 0
  stage.fire = (e) => {
    mechs.get(e.playerId)?.fire(e.value)
    if (profile.shake && e.playerId === id && (e.value === 2 || e.value === 7)) shake = Math.max(shake, 0.045)
  }
  function position() {
    const a = shake * Math.sin(time * 157),
      b = shake * Math.cos(time * 109)
    camera.position.set(
      cx + a,
      distance * framing * Math.sin(pitch),
      cz + b + distance * framing * Math.cos(pitch),
    )
    camera.lookAt(cx + a, 0, cz + b)
    camera.updateMatrixWorld()
  }
  /** Adopts the built parts. Runs once, before the first frame. */
  function adopt(parts: Parts) {
    ;({ renderer, arena, salvage, objects, loot, monsters, fx, composer } = parts)
    if (crew(stage.run) !== crew(run)) {
      // Build the new mechs first: the shared materials (and their programs) stay referenced.
      const old = parts.mechs
      parts.mechs = addMechs(scene, run, models)
      for (const m of old) {
        scene.remove(m.root)
        m.dispose()
      }
    }
    for (const [i, p] of run.pilots.entries()) mechs.set(p.id, parts.mechs[i]!)
    configure(renderer, run.map, high)
    const gl = renderer.getContext()
    limit = Math.min(
      renderer.capabilities.maxTextureSize,
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
    )
    prepared = true
    resize()
    position()
    stage.listeners.forEach((l) => l(1, 'frame'))
    stage.listeners.clear()
  }
  let restaged = false
  /**
   * When the mission ends, stage the world the player most likely enters next:
   * the next campaign mission after a solo win (the menu selects it), otherwise
   * a retry of this one.
   */
  function restage(won: boolean) {
    if (restaged || options.sync) return
    restaged = true
    setTimeout(() => {
      if (disposed) return
      const next =
        won && run.mission && run.pilots.length === 1 && run.mission < missions.length ? run.mission + 1 : 0
      const plan = next ? { map: getMission(next).map, mission: next, pilots: run.pilots } : run
      prewarmWorld(canvas, plan, high, models, true)
    }, 800)
  }
  const ready: Promise<void> = stage.built.then((parts) => {
    if (!disposed) adopt(parts)
  })
  position()
  return {
    /** Resolves when the world can draw its first frame without stalling. */
    ready,
    /** True once `ready` has resolved: `draw` and `emit` do nothing before. */
    get prepared() {
      return prepared
    },
    aim(x: number, y: number, p: Player) {
      pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2)
      ray.setFromCamera(pointer, camera)
      ray.ray.intersectPlane(plane, target)
      return Math.atan2(target.x - p.x, target.z - p.z)
    },
    project(x: number, y: number, z: number) {
      // Projecting a point behind a perspective camera flips edge arrows.
      // Keep the true screen direction beyond the near plane.
      target.set(x, y, z).applyMatrix4(camera.matrixWorldInverse)
      target.z = Math.min(-camera.near, target.z)
      target.applyMatrix4(camera.projectionMatrix)
      return { x: ((1 + target.x) * innerWidth) / 2, y: ((1 - target.y) * innerHeight) / 2 }
    },
    emit(view: View) {
      if (!prepared) return
      fx.emit(view, id)
      if (
        profile.shake &&
        view.events.some((e) => e.playerId === id && (e.kind === 'hurt' || e.kind === 'hack'))
      )
        shake = 0.23
    },
    draw(view: View, p: Player, dt: number, ending?: Finale) {
      if (!prepared) return
      if (ending) restage(ending.won)
      if (density !== devicePixelRatio) resize()
      else if (auto && frames > 30 && !document.hidden && view.phase === 'fight' && resolution.update(dt))
        sizeBuffers()
      time += dt
      shake *= Math.exp(-dt * 12)
      const ease = frames ? 1 - Math.exp(-9 * dt) : 1
      if (ending) {
        const { won, x, z, elapsed } = ending
        shake = 0
        // Ease in on the wreck. Cut directly if the last survivor was offscreen.
        const cut = ending.reduced || Math.abs(cx - x) > camera.aspect * 12 || Math.abs(cz - z) > 11
        const follow = cut ? 1 : 1 - Math.exp(-5 * dt)
        cx += (x - cx) * follow
        cz += (z - cz) * follow
        if (!ending.reduced) framing += ((won ? 0.68 : 0.49) - framing) * (1 - Math.exp(-2.2 * dt))
        fx.finale(won, x, z, elapsed, ending.reduced)
      } else {
        // During a boss fight leave room to read the origin of each volley.
        // Limit the offset so the pilot stays in view, even on a narrow phone.
        const boss = view.enemies.find((enemy) => enemy.kind === 'boss')
        const limitX = Math.min(7, camera.aspect * 6)
        const focusX = boss ? p.x + T.MathUtils.clamp((boss.x - p.x) * 0.45, -limitX, limitX) : p.x
        const focusZ = boss ? p.z + T.MathUtils.clamp((boss.z - p.z) * 0.46, -5.5, 5.5) : p.z
        // Preserve the full boss pattern even at the closest exploration zoom.
        const targetFraming = cameraScale(profile.zoom, !!boss)
        framing += (targetFraming - framing) * (frames ? 1 - Math.exp(-3 * dt) : 1)
        cx += ((mission ? focusX : T.MathUtils.clamp(focusX, -16, 16)) - cx) * ease
        cz += ((mission ? focusZ : T.MathUtils.clamp(focusZ, -12, 12)) - cz) * ease
      }
      position()
      arena.update(time, ending?.x ?? p.x, ending?.z ?? p.z)
      salvage?.update(view.expedition, time)
      loot.update(ending ? [] : (p.weaponDrops ?? []), time)
      if (view.expedition) objects?.update(view.expedition, time, p, !!ending)
      for (const [key, mech] of mechs) {
        const player = view.players.find((v) => v.id === key)
        mech.root.visible = !!player
        if (!player) continue
        // Tip about the feet, hit the ground and rebound. A revive rights the rig.
        const down = player.hp <= 0
        const previous = falls.get(key) ?? 0
        const tilt = reduced.matches
          ? Number(down)
          : T.MathUtils.clamp(previous + dt * (down ? 1.55 : -3.2), 0, 1)
        falls.set(key, tilt)
        const impact = tilt < 0.8 ? (tilt / 0.8) ** 2 : 1 - 0.07 * Math.sin((tilt - 0.8) * 5 * Math.PI)
        mech.root.position.set(player.x, 0.31 * impact ** 3, player.z)
        mech.root.rotation.set(0, player.yaw, impact * 1.54, 'YXZ')
        const guns = player.loadout.guns ?? defaultGuns
        mech.equip(guns)
        mech.update(time, 0, player.recoil, guns[0]!, player)
      }
      const enemies = ending && !ending.won ? view.enemies.map((e) => blastOffset(e, ending)) : view.enemies
      monsters.update(enemies, time, view.players)
      fx.update(view, dt, id)
      if (composer) composer.render(dt)
      else renderer.render(scene, camera)
      frames++
    },
    dispose() {
      if (disposed) return
      disposed = true
      window.removeEventListener('resize', resize)
      // The page-wide renderer stays: only this world's resources are freed.
      if (live === stage) live = undefined
      stage.cancel()
    },
  }
}
export type World = ReturnType<typeof createWorld>
