// Precision mouse reticle: follows the pointer on every move (no frame delay) and
// follows a projected point along the shot direction when aiming with a stick.
const ns = 'http://www.w3.org/2000/svg'
function shape(parent: SVGElement, tag: string, attrs: Record<string, string>) {
  const node = document.createElementNS(ns, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  parent.append(node)
  return node
}
/** Where the reticle is, read by the HUD to place its readiness arcs and fade panels. */
export const sight = { x: 0, y: 0, shown: false, svg: undefined as SVGSVGElement | undefined }
const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
const burstFrames: Keyframe[] = [
  { opacity: 0.95, transform: 'scale(0.7)' },
  { opacity: 0, transform: 'scale(1.75)' },
]
const burstFade: Keyframe[] = [{ opacity: 0.95 }, { opacity: 0 }]
const burstTiming = { duration: 300, easing: 'cubic-bezier(.2,.7,.3,1)' }
const markFrames: Keyframe[] = [
  { opacity: 1, transform: 'scale(1.35)' },
  { opacity: 1, transform: 'scale(1)', offset: 0.45 },
  { opacity: 0, transform: 'scale(1)' },
]
const markFade: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }]
const hitTiming = { duration: 110 }
const killTiming = { duration: 260 }
export function reticle(parent: HTMLElement) {
  const svg = document.createElementNS(ns, 'svg')
  // Wider than the sight itself: the HUD's readiness arcs sit at radius 31-33.
  svg.setAttribute('viewBox', '-44 -44 88 88')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'reticle')
  // Ring broken in four arcs, four ticks pointing inwards and a centre dot:
  // every piece is drawn twice, a thick black under-stroke first, then the colour.
  const arcs =
    'M-6.1 -16.9A18 18 0 0 1 6.1 -16.9M16.9 -6.1A18 18 0 0 1 16.9 6.1M6.1 16.9A18 18 0 0 1 -6.1 16.9M-16.9 6.1A18 18 0 0 1 -16.9 -6.1'
  const ticks = 'M0 -27V-12M0 27V12M-27 0H-12M27 0H12'
  for (const layer of ['under', 'over']) {
    const g = shape(svg, 'g', { class: layer })
    shape(g, 'circle', { class: 'ring', r: '18' })
    shape(g, 'path', { class: 'arcs', d: arcs })
    shape(g, 'path', { class: 'ticks', d: ticks })
    shape(g, 'circle', { class: 'dot', r: '2.4' })
  }
  const feedback = shape(svg, 'g', { class: 'hit-marker' })
  for (const layer of ['under', 'over']) {
    shape(feedback, 'path', { class: layer, d: 'M-6 -6L-12 -12M6 -6L12 -12M-6 6L-12 12M6 6L12 12' })
  }
  // Kill confirmation: a ring that bursts outwards from the sight.
  const burst = shape(svg, 'circle', { class: 'burst', r: '16' })
  let flash: Animation | undefined
  let ring: Animation | undefined
  svg.style.display = 'none'
  parent.append(svg)
  sight.svg = svg
  sight.shown = false
  let shown = false
  return {
    move(x: number, y: number) {
      sight.x = x
      sight.y = y
      svg.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    },
    show(visible: boolean) {
      if (visible === shown) return
      shown = sight.shown = visible
      svg.style.display = visible ? '' : 'none'
    },
    firing(on: boolean) {
      svg.classList.toggle('firing', on)
    },
    confirm(kill: boolean) {
      if (!shown || (!kill && flash?.playState === 'running')) return
      flash?.cancel()
      feedback.classList.toggle('fatal', kill)
      const still = !!reduced?.matches
      flash = feedback.animate(still || !kill ? markFade : markFrames, kill ? killTiming : hitTiming)
      if (!kill) return
      ring?.cancel()
      ring = burst.animate(still ? burstFade : burstFrames, burstTiming)
    },
    dispose() {
      flash?.cancel()
      ring?.cancel()
      svg.remove()
      if (sight.svg === svg) {
        sight.svg = undefined
        sight.shown = false
      }
    },
  }
}
