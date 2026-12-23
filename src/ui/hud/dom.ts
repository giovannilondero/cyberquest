// Write-only-on-change DOM helpers for per-frame HUD updates. Every setter
// remembers the last value it wrote, so a steady frame touches nothing, and
// the strings it writes come from precomputed tables instead of formatting.

const STEPS = 200
const scales = Array.from({ length: STEPS + 1 }, (_, i) => 'scaleX(' + i / STEPS + ')')

/**
 * Continuous gauges (reload sweeps, bars, arcs) only write on "meter frames",
 * 20 per second of game time. Any style write costs a style recalculation for the
 * whole frame, so batching them removes two thirds of those recalculations
 * during combat, and a 3 px bar moving at 20 Hz reads the same. Discrete changes (classes,
 * text) are never gated.
 */
export const meters = { open: true, last: -Infinity }
/** Game ticks, not wall time: 20 Hz whatever the frame rate. */
export function meterFrame(tick: number) {
  meters.open = tick - meters.last >= 3 || tick < meters.last
  if (meters.open) meters.last = tick
}

/** A transform-only horizontal fill (0..1), quantised to half a percent. */
export function fraction(node: HTMLElement | SVGElement, gated = true) {
  let last = -1
  return (value: number) => {
    if (gated && !meters.open && last >= 0) return
    const step = Math.round(Math.min(1, Math.max(0, value)) * STEPS)
    if (step === last) return
    last = step
    node.style.transform = scales[step]!
  }
}

/**
 * Changes a label's text in place. Editing the existing Text node's data only
 * relays out the line, where assigning textContent swaps the node and also
 * restyles it.
 */
export function text(node: HTMLElement, value: string) {
  const first = node.firstChild
  if (first && first === node.lastChild && first.nodeType === Node.TEXT_NODE) {
    const label = first as Text
    if (label.data !== value) label.data = value
  } else if (node.textContent !== value) node.textContent = value
}

/** classList.toggle that skips the call entirely when nothing changes. */
export function flag(node: Element, name: string) {
  let last: boolean | undefined
  return (on: boolean) => {
    if (on === last) return
    last = on
    node.classList.toggle(name, on)
  }
}

export function hide(node: HTMLElement) {
  let last: boolean | undefined
  return (hidden: boolean) => {
    if (hidden === last) return
    last = hidden
    node.hidden = hidden
  }
}

/** Replays a one-shot CSS animation by swapping two classes that share keyframes. */
export function pulse(node: Element, a: string, b: string) {
  let flip = false
  return () => {
    flip = !flip
    node.classList.toggle(a, flip)
    node.classList.toggle(b, !flip)
  }
}

/**
 * Damage trail: a lighter bar that holds where the value was, then drains
 * down to it. Driven by time instead of a CSS transition, which would restart
 * (and allocate a new transition) on every frame of sustained fire.
 */
export function ghostTrail(node: HTMLElement, hold = 380, drain = 0.9) {
  const set = fraction(node)
  let shown = -1,
    target = 0,
    since = 0,
    last = 0
  return (value: number, now: number, still: boolean) => {
    if (shown < 0 || value >= shown || still) {
      shown = target = value
      since = now
    } else if (value < target) {
      // Fresh damage restarts the hold only if the trail had already caught up.
      if (shown <= target + 0.0005) since = now
      target = value
    }
    if (shown > target && now - since > hold) shown = Math.max(target, shown - ((now - last) / 1000) * drain)
    last = now
    set(shown)
  }
}
