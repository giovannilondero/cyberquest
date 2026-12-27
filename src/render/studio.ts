import type { Models } from './baku.ts'
import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { createMech } from './mech.ts'
import { SHADOW_PROXY_LAYER } from './shadow-proxy.ts'
import { defaultGuns, type Loadout } from '../game.ts'

function prefilter(renderer: T.WebGLRenderer, high: boolean) {
  const pmrem = new T.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const env = pmrem.fromScene(room, high ? 0.04 : 0, 0.1, 100, { size: high ? 256 : 64 })
  room.dispose()
  pmrem.dispose()
  return env
}

export function environment(renderer: T.WebGLRenderer, scene: T.Scene, high: boolean) {
  const env = prefilter(renderer, high)
  scene.environment = env.texture
  scene.environmentIntensity = 0.35
  return () => env.dispose()
}

// One prefiltered room per long-lived renderer and quality: the in-game renderer
// outlives sessions, so the PMREM pass runs once per page instead of per mission.
const shared = new WeakMap<T.WebGLRenderer, { high: boolean; env: T.WebGLRenderTarget }>()

/** Like `environment`, but cached on the renderer; the texture is never disposed by the caller. */
export function sharedEnvironment(renderer: T.WebGLRenderer, scene: T.Scene, high: boolean) {
  let entry = shared.get(renderer)
  if (entry?.high !== high) {
    entry?.env.dispose()
    entry = { high, env: prefilter(renderer, high) }
    shared.set(renderer, entry)
  }
  scene.environment = entry.env.texture
  scene.environmentIntensity = 0.35
}

export function studio(canvas: HTMLCanvasElement, high: boolean, models?: Models) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: high, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.92
  renderer.shadowMap.enabled = high
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  const disposeEnv = environment(renderer, scene, high)
  scene.environmentIntensity = 0.37
  const camera = new T.PerspectiveCamera(29, 1, 0.1, 80)
  function light(color: number, power: number, x: number, y: number, z: number) {
    const key = new T.DirectionalLight(color, power)
    key.position.set(x, y, z)
    scene.add(key)
    return key
  }
  const key = light(0xfff6e8, 2, -4, 6, 3)
  key.castShadow = true
  key.shadow.camera.layers.enable(SHADOW_PROXY_LAYER)
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2.6, bottom: -2, near: 3, far: 14 })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias = 0.007
  key.shadow.bias = -0.0002
  light(0x77c8ff, 3.2, 1, 2, -4)
  light(0xff6420, 3, 3, 1, -0.4)
  const base = new T.Mesh(
    new T.CylinderGeometry(1.7, 1.8, 0.18, 64),
    new T.MeshStandardMaterial({ color: 0x15212d, metalness: 0.32, roughness: 0.77, envMapIntensity: 0.12 }),
  )
  base.receiveShadow = true
  base.position.y = -0.095
  const ring = new T.Mesh(new T.RingGeometry(1.52, 1.54, 96), new T.MeshBasicMaterial({ color: 0xff6833 }))
  ring.rotation.x = -Math.PI / 2
  const marks = new T.InstancedMesh(
    new T.BoxGeometry(0.012, 0.006, 0.09),
    new T.MeshBasicMaterial({ color: 0xafbdca }),
    120,
  )
  const matrix = new T.Matrix4()
  for (let i = 0; i < 120; i++) {
    const a = (i / 60) * Math.PI
    matrix
      .makeRotationY(a)
      .scale(new T.Vector3(1, 1, i % 10 === 0 ? 2 : 0.6))
      .setPosition(Math.sin(a) * 1.32, 0.002, Math.cos(a) * 1.32)
    marks.setMatrixAt(i, matrix)
  }
  scene.add(base, ring, marks)
  // A local flare keeps the visor legible without a full-screen bloom pass.
  const visor = new T.Mesh(
    new T.PlaneGeometry(0.39, 0.145),
    new T.ShaderMaterial({
      depthWrite: false,
      transparent: true,
      blending: T.AdditiveBlending,
      vertexShader: `
        varying vec2 coord;
        void main(){
          coord = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
        }`,
      fragmentShader: `
        varying vec2 coord;
        void main(){
          vec2 pos = abs(coord);
          float halo = exp(-5.0 * dot(pos,pos));
          float beam = exp(-90.0 * pos.y * pos.y) * (1.0 - smoothstep(.3,1.0,pos.x));
          gl_FragColor = vec4(mix(vec3(1.0,.24,.035), vec3(1.0,.44,.12), beam), min(.9,.58 * halo + .75 * beam));
        }`,
    }),
  )
  visor.position.set(0, 0.165, 0.153)
  let mech: ReturnType<typeof createMech> | undefined
  let angle = -0.5,
    drag = false,
    prev = 0,
    frame = 0
  canvas.onpointerdown = (e) => {
    drag = true
    prev = e.clientX
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onlostpointercapture = () => {
    drag = false
  }
  canvas.onpointermove = (e) => {
    if (drag) {
      angle += (e.clientX - prev) * 0.015
      prev = e.clientX
    }
  }
  const observer = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    camera.aspect = w / h
    camera.position.set(0, 1.86, Math.max(6.15, 4.95 / camera.aspect))
    camera.lookAt(0, 1.19, 0)
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
  })
  observer.observe(canvas)
  let active = 0,
    model = ''
  function draw(ms: number) {
    if (!mech) return
    const t = ms / 1000
    mech.root.rotation.y = angle + 0.13 * Math.sin(0.63 * t)
    mech.update(t, 0, 0, active)
    renderer.render(scene, camera)
    frame = requestAnimationFrame(draw)
  }
  return {
    change({ armor, legs, guns = [...defaultGuns] }: Loadout) {
      active = guns[0]!
      if (model === armor + legs) {
        mech?.equip(guns)
        return
      }
      model = armor + legs
      const next = createMech(legs, armor, 0xff561c, models)
      if (mech) {
        scene.remove(mech.root)
        mech.dispose()
      }
      next.equip(guns)
      next.root.getObjectByName('head')?.add(visor)
      mech = next
      scene.add(mech.root)
      if (!frame) frame = requestAnimationFrame(draw)
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      mech?.dispose()
      key.shadow.dispose()
      marks.dispose()
      for (const obj of [ring, base, marks, visor]) {
        obj.geometry.dispose()
        obj.material.dispose()
      }
      disposeEnv()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
