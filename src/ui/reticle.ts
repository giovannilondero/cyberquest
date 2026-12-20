// Precision mouse reticle: follows the pointer on every move (no frame delay) and
// follows a projected point along the shot direction when aiming with a stick.
const ns = 'http://www.w3.org/2000/svg'
function shape(parent: SVGElement, tag: string, attrs: Record<string, string>) {
  const node = document.createElementNS(ns, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  parent.append(node)
  return node
}
export function reticle(parent: HTMLElement) {
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '-32 -32 64 64')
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
  let flash: Animation | undefined
  svg.style.display = 'none'
  parent.append(svg)
  let shown = false
  return {
    move(x: number, y: number) {
      svg.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    },
    show(visible: boolean) {
      if (visible === shown) return
      shown = visible
      svg.style.display = visible ? '' : 'none'
    },
    firing(on: boolean) {
      svg.classList.toggle('firing', on)
    },
    confirm(kill: boolean) {
      if (!shown || (!kill && flash?.playState === 'running')) return
      flash?.cancel()
      feedback.classList.toggle('fatal', kill)
      flash = feedback.animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], {
        duration: kill ? 230 : 110,
      })
    },
    dispose() {
      flash?.cancel()
      svg.remove()
    },
  }
}
