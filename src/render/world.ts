import type { Models } from './baku.ts'
import * as T from 'three'
import { getMission } from '../campaign.ts'
import { renderSize } from './resolution.ts'
import { Governor } from './governor.ts'
import { blastOffset, type Finale } from './finale.ts'
import { pitch, cameraScale } from './framing.ts'
import { defaultGuns } from '../game.ts'
import { createWeaponLoot } from './weapon-loot.ts'
import { createSalvage } from './salvage.ts'
import { createObjects } from './objects.ts'
import { createTerrain } from './terrain.ts'
import { createArena } from './arena.ts'
import { createEffects } from './fx.ts'
import { createMonsters } from './monsters.ts'
import { createMech } from './mech.ts'
import { environment } from './studio.ts'
import { showEmpty, steadyPrograms } from './programs.ts'
import { seeShadowProxies } from './shadow-proxy.ts'
import { ShadowFit } from './shadow-fit.ts'
import { ViewBounds } from './view-bounds.ts'
import { looks, postprocess, react } from './post/index.ts'
import type { Run, View, Player } from '../game.ts'
import type { Profile } from '../profile.ts'

const accents = [0xff561c, 0x33dfff, 0x91fd42, 0xc17aff]
export function createWorld(
  canvas: HTMLCanvasElement,
  run: Run,
  id: number,
  profile: Profile,
  models?: Models,
) {
  const auto = profile.quality === 'auto'
  // `auto` builds the full scene on desktops and lets the governor trade resolution
  // and shadows for frame rate from measured frame times; touch devices stay light.
  const high = profile.quality === 'high' || (auto && !matchMedia('(pointer:coarse)').matches)
  const renderer = new T.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: !high })
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = looks[run.map].exposure
  renderer.shadowMap.enabled = high
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(32, 1, 0.4, 145)
  const disposeEnv = environment(renderer, scene, high)
  const mission = run.mission ? getMission(run.mission) : undefined
  const arena = mission ? createTerrain(scene, mission, high) : createArena(scene, run.map, high)
  const salvage = mission ? createSalvage(scene, run.map, high) : undefined
  const objects = mission ? createObjects(scene, high) : undefined
  scene.environmentIntensity = looks[run.map].environment
  if (run.map === 'rain' && !mission) scene.add(new T.HemisphereLight(0xa9c5ff, 0x6a7bb1, 0.42))
  const loot = createWeaponLoot(scene, models)
  const monsters = createMonsters(scene, run.map, models, run.mission)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const falls = new Map<number, number>()
  const mechs = new Map<number, ReturnType<typeof createMech>>()
  for (const [i, p] of run.pilots.entries()) {
    const m = createMech(p.loadout.legs, p.loadout.armor, accents[i] ?? 0xff561c, models)
    m.equip(p.loadout.guns ?? defaultGuns)
    scene.add(m.root)
    mechs.set(p.id, m)
  }
  seeShadowProxies(scene)
  steadyPrograms(scene)
  const suns: ShadowFit[] = []
  if (high)
    scene.traverse((o) => {
      if (o instanceof T.DirectionalLight && o.castShadow) suns.push(new ShadowFit(o))
    })
  const bounds = new ViewBounds()
  const post = high ? postprocess(renderer, scene, camera, run.map, reduced) : null
  const composer = post?.composer
  const gl = renderer.getContext()
  const limit = Math.min(
    renderer.capabilities.maxTextureSize,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
  )
  const governor = auto ? new Governor() : null
  const sunStrength = suns.map((sun) => sun.light.shadow.intensity)
  let shadowFade = 1
  let lastFrame = 0
  let frames = 0
  let density = devicePixelRatio
  let distance = 34,
    framing = 1
  function resize() {
    density = devicePixelRatio
    governor?.reset()
    sizeBuffers()
  }
  function sizeBuffers() {
    const w = Math.max(1, innerWidth),
      h = Math.max(1, innerHeight)
    const size = renderSize(w, h, density, high, governor?.step.scale ?? 1, limit)
    renderer.setSize(size.width, size.height, false)
    composer?.setSize(size.width, size.height)
    camera.aspect = w / h
    distance = Math.max(22.7, Math.min(35, 29 / camera.aspect)) / (2 * Math.tan((camera.fov * Math.PI) / 360))
    camera.updateProjectionMatrix()
  }
  resize()
  window.addEventListener('resize', resize)
  const ray = new T.Raycaster()
  const plane = new T.Plane(new T.Vector3(0, 1, 0), -0.85)
  const target = new T.Vector3()
  const pointer = new T.Vector2()
  let cx = 0,
    cz = 0,
    shake = 0,
    time = 0
  const fx = createEffects(
    scene,
    high,
    (e) => {
      mechs.get(e.playerId)?.fire(e.value)
      if (profile.shake && e.playerId === id && (e.value === 2 || e.value === 7))
        shake = Math.max(shake, 0.045)
    },
    run.map,
  )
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
  position()
  // Link every program the scene can use now, hidden objects included, rather than
  // when each first shows up during play: into the target the scene renders to, whose
  // tone mapping and colour space are part of each program.
  renderer.setRenderTarget(composer?.readBuffer ?? null)
  renderer.compile(scene, camera)
  renderer.setRenderTarget(null)
  return {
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
      fx.emit(view, id)
      if (post) react(post.grade, view, id)
      if (
        profile.shake &&
        view.events.some((e) => e.playerId === id && (e.kind === 'hurt' || e.kind === 'hack'))
      )
        shake = 0.23
    },
    draw(view: View, p: Player, dt: number, ending?: Finale) {
      // Real frame intervals: `dt` is clamped for the simulation's sake.
      const now = performance.now()
      const interval = lastFrame ? now - lastFrame : 0
      lastFrame = now
      if (density !== devicePixelRatio) resize()
      else if (governor && frames > 30 && !document.hidden && view.phase === 'fight') {
        const scale = governor.step.scale
        if (governor.frame(interval) && governor.step.scale !== scale) sizeBuffers()
      }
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
      const shadows = governor?.step.shadows ?? 'full'
      for (const sun of suns) sun.fit(camera, shadows === 'coarse' ? 0.5 : 1)
      if (suns.length) {
        // Shadows fade out rather than vanish, and the map stops rendering once they are
        // gone; they return more slowly, so a step up the governor undoes barely shows.
        shadowFade = T.MathUtils.clamp(shadowFade + (shadows === 'off' ? -2 * dt : dt), 0, 1)
        suns.forEach((sun, i) => (sun.light.shadow.intensity = (sunStrength[i] ?? 1) * shadowFade))
        renderer.shadowMap.autoUpdate = false
        renderer.shadowMap.needsUpdate = shadowFade > 0 && (shadows === 'full' || (frames & 1) === 0)
      }
      bounds.update(camera, suns[0]?.toLight ?? null)
      arena.cull?.(bounds.contains)
      salvage?.update(view.expedition, time, bounds.contains)
      loot.update(ending ? [] : (p.weaponDrops ?? []), time)
      if (view.expedition) objects?.update(view.expedition, time, p, !!ending, bounds.contains)
      for (const [key, mech] of mechs) {
        let player: Player | undefined
        for (const v of view.players) if (v.id === key) player = v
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
      monsters.update(enemies, time, view.players, bounds.contains)
      fx.update(view, dt, id)
      if (post) {
        post.grade.vitals(ending ? 1 : p.hp / p.maxHp)
        post.grade.update(dt, camera)
      }
      // The first frame also links the programs of what is still hidden.
      const hide = frames === 0 ? showEmpty(scene) : undefined
      if (composer) composer.render(dt)
      else renderer.render(scene, camera)
      hide?.()
      frames++
    },
    dispose() {
      window.removeEventListener('resize', resize)
      for (const mech of mechs.values()) mech.dispose()
      fx.dispose()
      monsters.dispose()
      objects?.dispose()
      salvage?.dispose()
      loot.dispose()
      arena.dispose()
      disposeEnv()
      for (const pass of composer?.passes ?? []) pass.dispose()
      composer?.dispose()
      renderer.dispose()
    },
  }
}
export type World = ReturnType<typeof createWorld>
