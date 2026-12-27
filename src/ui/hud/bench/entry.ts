// Browser half of the HUD micro-benchmark (see run.mjs). It mounts the real
// `hud()` with a stub camera and replays recorded views, one per animation
// frame, timing every `display` call. Imports only what `hud()` needs, so the
// same file also measures older commits of the HUD.
import '../../base.css'
import '../../hud.css'
import { hud } from '../../hud.ts'
import { navigation } from '../../navigation.ts'
import { getMission } from '../../../campaign.ts'
import type { Run, View } from '../../../game.ts'
import type { Input } from '../../../input.ts'
import type { World } from '../../../render/world.ts'

interface Sample {
  /** Style work already pending before the call (running CSS animations). */
  ambient: number
  display: number
  layout: number
  mutations: number
  cleared: number
}

/** A fixed top-down camera looking at the local pilot, tilted like the game's. */
function camera(focus: { x: number; z: number }) {
  return {
    benchProject(x: number, y: number, z: number) {
      const scale = Math.min(innerWidth, innerHeight) / 26
      return {
        x: innerWidth / 2 + (x - focus.x) * scale,
        y: innerHeight / 2 + (z - focus.z) * scale * 0.86 - y * scale * 0.55,
      }
    },
  }
}

function frame() {
  return new Promise<number>((resolve) => requestAnimationFrame(resolve))
}

async function replay(run: Run, views: View[], id: number, passes: number, all = false, verbose = false) {
  document.body.replaceChildren()
  const root = document.createElement('div')
  root.id = 'hud'
  document.body.append(root)
  const focus = { x: 0, z: 0 }
  const cam = camera(focus)
  const world = { project: cam.benchProject } as unknown as World
  const controls = {
    activity: { device: 'keyboard', moved: true, fired: true },
    weapon() {},
    dash() {},
    hack() {},
    gear() {},
    confirmHit() {},
  } as unknown as Input
  const nav = run.mission ? navigation(getMission(run.mission)) : undefined
  const noop = () => {}
  const display = hud(root, world, controls, run.map, noop, run.pilots.length > 1, noop, false, nav, noop)
  let cleared = 0
  const proto = CanvasRenderingContext2D.prototype
  const clear = proto.clearRect
  proto.clearRect = function (x: number, y: number, w: number, h: number) {
    // Only the full-screen overlay: the minimap is constant-sized in both versions.
    if (this.canvas.parentElement === root) cleared += Math.abs(w * h)
    return clear.call(this, x, y, w, h)
  }
  const observer = new MutationObserver(noop)
  observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
  const samples: Sample[] = []
  const slow = new Map<string, { n: number; ms: number }>()
  const running = new Map<string, number>()
  // Which nodes and attributes change, to hunt redundant writes.
  const kinds = new Map<string, number>()
  const describe = (r: MutationRecord) => {
    const node = r.target instanceof Element ? r.target : r.target.parentElement
    const name = node
      ? node.tagName.toLowerCase() + '.' + (node.getAttribute('class') ?? '').split(' ')[0]
      : '?'
    return name + ' ' + r.type + (r.attributeName ? ':' + r.attributeName : '')
  }
  for (let pass = 0; pass < passes; pass++) {
    for (const view of views) {
      await frame()
      const p = view.players.find((pilot) => pilot.id === id)!
      focus.x = p.x
      focus.z = p.z
      observer.takeRecords()
      cleared = 0
      const before = performance.now()
      void document.body.offsetWidth
      // User-timing marks carry the thread clock in a trace: CPU time immune to preemption.
      const marked = pass > 0 || all
      if (marked) performance.mark('hud-a')
      const t0 = performance.now()
      display(view, p)
      const t1 = performance.now()
      // Force the style and layout work the call queued, so deferred DOM cost is counted too.
      void document.body.offsetWidth
      const t2 = performance.now()
      if (marked) performance.mark('hud-b')
      // The first pass warms caches, the JIT and the layout tree.
      const records = observer.takeRecords()
      if (pass > 0 || all) {
        if (verbose) {
          for (const a of document.getAnimations()) {
            const effect = a.effect as KeyframeEffect | null
            const el = effect?.target
            const name = (a as CSSAnimation).animationName ?? 'waapi'
            const key = 'anim ' + name + ' on ' + (el ? el.tagName + '.' + el.getAttribute('class') : '?')
            running.set(key, (running.get(key) ?? 0) + 1)
          }
          for (const r of records) kinds.set(describe(r), (kinds.get(describe(r)) ?? 0) + 1)
          // Which combinations of writes make the forced style and layout expensive.
          const key = records.length ? [...new Set(records.map(describe))].sort().join(' + ') : '(none)'
          const slot = slow.get(key) ?? { n: 0, ms: 0 }
          slot.n++
          slot.ms += t2 - t1
          slow.set(key, slot)
        }
        samples.push({
          ambient: t0 - before,
          display: t1 - t0,
          layout: t2 - t1,
          mutations: records.length,
          cleared,
        })
      }
    }
  }
  observer.disconnect()
  proto.clearRect = clear
  if (verbose) {
    for (const [k, v] of [...slow].sort((a, b) => b[1].ms - a[1].ms).slice(0, 12))
      console.log('layout', v.ms.toFixed(1), 'ms over', v.n, 'frames, avg', (v.ms / v.n).toFixed(3), '|', k)
    console.log(JSON.stringify([...kinds].sort((a, b) => b[1] - a[1]).slice(0, 14)))
    for (const [k, v] of [...running].sort((a, b) => b[1] - a[1]).slice(0, 12))
      console.log('frames with', k, v)
  }
  return samples
}

declare global {
  interface Window {
    HudBench: { replay: typeof replay }
  }
}
window.HudBench = { replay }
