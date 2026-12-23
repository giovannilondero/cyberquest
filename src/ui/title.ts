import './title.css'
import { embers } from './atmosphere.ts'
import { reducedMotion } from './motion.ts'

/** A rain tile as inline SVG: no download, no canvas, rasterised once by the compositor. */
function rainTile(size: number, drops: number, width: number, seed: number) {
  let s = seed
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
  let lines = ''
  for (let i = 0; i < drops; i++) {
    const x = (rand() * size).toFixed(1)
    const y = rand() * size
    const len = 10 + rand() * size * 0.16
    const alpha = (0.1 + rand() * 0.32).toFixed(2)
    // Draw drops that cross the edge twice so the tile wraps seamlessly.
    for (const dy of [0, -size])
      lines += `<line x1="${x}" y1="${(y + dy).toFixed(1)}" x2="${x}" y2="${(y + dy + len).toFixed(1)}" stroke-opacity="${alpha}"/>`
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><g stroke="#cfe0ff" stroke-width="${width}" stroke-linecap="round">${lines}</g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

/**
 * The living title: pointer/tilt parallax across painted layers, two rain
 * planes, rare lightning that relights the cover, embers and a slow push-in.
 * Every continuous motion is a compositor animation (transform/opacity); the
 * only main-thread work is the 30 fps ember canvas and pointer bookkeeping.
 * Everything stops while a dialog covers the title, the tab is hidden or a
 * mission runs.
 */
export function livingTitle(cover: HTMLElement) {
  const layers = [...cover.querySelectorAll<HTMLElement>('[data-depth]')]
  const flash = cover.querySelector<HTMLElement>('.flash')
  const canvas = cover.querySelector<HTMLCanvasElement>('canvas')
  const sparks = canvas ? embers(canvas) : () => {}
  cover.style.setProperty('--rain-far', rainTile(220, 34, 1, 7))
  cover.style.setProperty('--rain-near', rainTile(420, 16, 1.8, 11))

  let shown = false,
    covered = false,
    running = false
  let storm: number | undefined
  let tx = 0,
    ty = 0,
    queued = 0

  function place() {
    queued = 0
    for (const layer of layers) {
      const depth = Number(layer.dataset.depth)
      layer.style.translate = `${(tx * depth).toFixed(1)}px ${(ty * depth).toFixed(1)}px`
    }
  }
  function aim(x: number, y: number) {
    if (reducedMotion.matches) return
    tx = Math.max(-1, Math.min(1, x))
    ty = Math.max(-1, Math.min(1, y))
    if (running && !queued) queued = requestAnimationFrame(place)
  }
  const pointer = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || e.pointerType === 'pen')
      aim((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1)
  }
  // Tilt is free on Android; iOS asks for permission, which a title screen must not do.
  const tilt = (e: DeviceOrientationEvent) => {
    if (e.gamma === null || e.beta === null) return
    aim(e.gamma / 25, (e.beta - 45) / 25)
  }
  const askTilt =
    typeof DeviceOrientationEvent !== 'undefined' &&
    typeof (DeviceOrientationEvent as unknown as { requestPermission?: unknown }).requestPermission ===
      'function'

  function strike() {
    storm = undefined
    if (!running) return
    if (flash) {
      flash.animate(
        [
          { opacity: 0 },
          { opacity: 0.85, offset: 0.05 },
          { opacity: 0.12, offset: 0.14 },
          { opacity: 0.6, offset: 0.22 },
          { opacity: 0.05, offset: 0.5 },
          { opacity: 0 },
        ],
        { duration: 1100, easing: 'ease-out' },
      )
      // The rain catches the light for a moment.
      for (const rain of cover.querySelectorAll('.rain'))
        rain.animate([{ opacity: 1, offset: 0.06 }, {}], { duration: 900, easing: 'ease-out' })
    }
    schedule()
  }
  function schedule(delay = 7000 + Math.random() * 11000) {
    clearTimeout(storm)
    storm = window.setTimeout(strike, delay)
  }

  function update() {
    const next = shown && !covered && document.visibilityState === 'visible'
    if (next === running) return
    running = next
    cover.classList.toggle('still', !running)
    sparks(running)
    if (running) {
      addEventListener('pointermove', pointer, { passive: true })
      if (!askTilt) addEventListener('deviceorientation', tilt, { passive: true })
      if (!reducedMotion.matches) schedule(3500 + Math.random() * 4000)
    } else {
      removeEventListener('pointermove', pointer)
      removeEventListener('deviceorientation', tilt)
      clearTimeout(storm)
      storm = undefined
      cancelAnimationFrame(queued)
      queued = 0
    }
  }
  document.addEventListener('visibilitychange', update)
  reducedMotion.addEventListener('change', () => {
    running = !running
    update()
  })
  // Any open dialog (menus, story archive) covers the title completely.
  const watch = new MutationObserver(() => {
    const open = !!document.querySelector('dialog[open]')
    if (open === covered) return
    covered = open
    update()
  })
  watch.observe(document.body, { subtree: true, attributeFilter: ['open'] })

  // Screenshot scripts can ask for a strike instead of waiting for the storm.
  cover.addEventListener('strike', strike)
  return {
    /** The title is on screen (not during a mission). */
    active(on: boolean) {
      shown = on
      update()
    },
  }
}
