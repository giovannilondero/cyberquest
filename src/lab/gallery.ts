import { pitch as gameplayPitch } from '../render/framing.ts'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './gallery.css'
import { mobNames, type Models } from '../render/baku.ts'
import { arsenal, modules, sectors } from '../ui/labels.ts'
import { loadModels, type ModelSource } from '../render/load-models.ts'
import { exhibit, lights, maps, type Spec } from './scene.ts'
import type { MechLegs, MechArmor } from '../render/mech.ts'

const canvas = document.querySelector('canvas')!
const status = document.querySelector('p')!
const outputs = document.querySelectorAll('output')
const compare = document.querySelector<HTMLSelectElement>('#compare')!
const captions = document.querySelectorAll('h2 span')
const play = document.querySelector<HTMLAnchorElement>('#play')!
const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!
const action = button('action'),
  pause = button('pause'),
  top = button('top'),
  reset = button('reset')
function select(id: string, values: Record<string, string>) {
  const select = document.querySelector<HTMLSelectElement>('#' + id)!
  for (const [key, value] of Object.entries(values)) select.add(new Option(value, key))
  return select
}
const guns = Object.fromEntries(arsenal.map((name, i) => ['gun' + i, name]))
const enemyLabels = {
  crawler: 'Predatore',
  spitter: 'Sputatore',
  brute: 'Colosso',
  wisp: 'Fuoco fatuo',
  reaper: 'Mietitore',
  mortar: 'Mortaio',
  sniper: 'Cecchino',
  swarm: 'Sciame',
}
const target = select('target', {
  cyborg: 'Cyborg',
  ...guns,
  rack: 'Arsenale',
  ...Object.fromEntries(maps.map((id, i) => ['boss' + i, sectors[id].boss])),
  ...Object.fromEntries(mobNames.map((id, i) => ['mob' + i, enemyLabels[id]])),
  horde: 'Orda',
  squad: 'Squadra',
})
const chassis = select('chassis', modules.legs)
const armor = select('armor', modules.armor)
armor.value = 'medium'
const gun = select('gun', guns)
function toggle(b: HTMLButtonElement) {
  b.ariaPressed = String(b.ariaPressed !== 'true')
}
async function init() {
  const url = new URL(location.href)
  const requested = url.searchParams.get('compare')
  if (requested === 'baku' || requested === 'legacy') compare.value = requested
  // Fetch only the requested packs. Share the decoded templates across swaps.
  const packs = new Map<ModelSource, Promise<Models>>()
  function pack(source: ModelSource) {
    const cached = packs.get(source)
    if (cached) return cached
    const request = loadModels(undefined, source).catch((error) => {
      packs.delete(source)
      throw error
    })
    packs.set(source, request)
    return request
  }
  let selection = compare.value
  let sides: [Models | undefined, Models] | undefined
  async function loadSelection() {
    compare.disabled = true
    status.textContent = 'Caricamento modelli…'
    status.hidden = false
    const next = compare.value
    const legacy = next === 'legacy'
    try {
      // Commit the pair together, keeping the previous view on a failed request.
      sides = await Promise.all([
        next === 'baku' ? pack('baku') : undefined,
        pack(legacy ? 'baku' : 'bloodshot'),
      ])
    } catch (error) {
      compare.value = selection
      status.textContent = 'Confronto non disponibile. Scegli un’altra coppia.'
      console.warn(error)
      return
    } finally {
      compare.disabled = false
    }
    selection = next
    captions[0]!.textContent = sides[0] ? 'Baku' : 'Originale'
    captions[1]!.textContent = legacy ? 'Baku' : 'Bloodshot'
    play.textContent = legacy ? 'Gioca con Baku ↗' : 'Gioca con Bloodshot ↗'
    play.href = legacy ? '/?models=baku' : '/?models=bloodshot'
    if (next === 'original') url.searchParams.delete('compare')
    else url.searchParams.set('compare', next)
    history.replaceState(null, '', url)
    status.hidden = true
    rebuild()
  }
  const { renderer, env } = lights(canvas, true)
  let pair: ReturnType<typeof exhibit>[] = []
  let yaw = 0,
    pitch = 0,
    zoom = 1,
    time = 2
  let poseDirty = true,
    cameraDirty = true
  function resetView() {
    cameraDirty = true
    const value = target.value
    const overhead = value === 'squad' || value === 'horde'
    yaw = value.startsWith('gun') ? 0.24 : value === 'rack' || overhead ? 0 : -0.48
    pitch = overhead ? gameplayPitch : value.startsWith('boss') || value.startsWith('mob') ? 0.63 : 0.19
    zoom = 1
    top.ariaPressed = String(overhead)
  }
  function rebuild() {
    if (!sides) return
    const value = target.value
    const kind = value.replace(/\d/g, '') as Spec['kind']
    const index = Number((kind === 'cyborg' ? gun.value : value).match(/\d/)?.[0] ?? 0)
    chassis.hidden = armor.hidden = gun.hidden = kind !== 'cyborg'
    action.hidden = kind === 'rack' || kind === 'gun'
    const spec: Spec = {
      kind,
      index,
      ...(kind === 'cyborg' ? { legs: chassis.value as MechLegs, armor: armor.value as MechArmor } : {}),
    }
    pair.forEach((item) => item.dispose())
    pair = sides.map((models) => exhibit(spec, models, env))
    poseDirty = true
  }
  compare.onchange = loadSelection
  for (const item of [target, chassis, armor, gun])
    item.onchange = () => {
      time = 2
      rebuild()
      if (item === target) resetView()
    }
  action.onclick = () => {
    toggle(action)
    poseDirty = true
  }
  pause.onclick = () => {
    toggle(pause)
    pause.textContent = pause.ariaPressed === 'true' ? 'Riprendi' : 'Pausa'
  }
  reset.onclick = resetView
  top.onclick = () => {
    cameraDirty = true
    toggle(top)
    pitch = top.ariaPressed === 'true' ? gameplayPitch : 0.2
  }
  canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId)
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    cameraDirty = true
    yaw -= e.movementX * 0.01
    pitch = Math.max(-0.06, Math.min(1.54, pitch + e.movementY * 0.01))
    top.ariaPressed = 'false'
  }
  canvas.onwheel = (e) => {
    cameraDirty = true
    e.preventDefault()
    zoom = Math.max(0.6, Math.min(3, zoom * Math.exp(-e.deltaY * 0.001)))
  }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  new ResizeObserver(() => {
    cameraDirty = true
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
  }).observe(canvas)
  renderer.setScissorTest(true)
  let last = performance.now()
  function draw(now: number) {
    requestAnimationFrame(draw)
    if (pause.ariaPressed !== 'true') {
      time += Math.min(0.05, (now - last) / 1000)
      poseDirty = true
    }
    last = now
    if (!cameraDirty && !poseDirty) return
    const rows = matchMedia('(max-width:730px)').matches
    const w = canvas.clientWidth / (rows ? 1 : 2),
      h = canvas.clientHeight / (rows ? 2 : 1)
    pair.forEach((item, i) => {
      if (poseDirty) item.update(time, action.ariaPressed === 'true')
      item.frame(w / h, yaw, pitch, zoom)
      renderer.setViewport(rows ? 0 : i * w, rows ? (1 - i) * h : 0, w, h)
      renderer.setScissor(rows ? 0 : i * w, rows ? (1 - i) * h : 0, w, h)
      renderer.render(item.scene, item.camera)
      const { triangles, calls } = renderer.info.render
      const caption = triangles.toLocaleString('it-IT') + ' triangoli · ' + calls + ' draw call'
      if (outputs[i]!.textContent !== caption) outputs[i]!.textContent = caption
    })
    poseDirty = cameraDirty = false
  }
  await loadSelection()
  resetView()
  requestAnimationFrame(draw)
}
void init().catch((error) => {
  status.hidden = false
  status.textContent = 'Impossibile caricare i modelli 3D.'
  console.error(error)
})
