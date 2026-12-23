// Contextual transparency: a HUD panel fades back while the local cyborg or
// the reticle is underneath it. Panel boxes are measured only after a resize
// (ResizeObserver), never during a frame's writes, so there is no layout thrash.

const MARGIN = 28

export function veil(panels: readonly HTMLElement[]) {
  const boxes = new Float32Array(panels.length * 4)
  const state = new Uint8Array(panels.length)
  let stale = true
  const observer = new ResizeObserver(() => {
    stale = true
  })
  for (const panel of panels) observer.observe(panel)
  let width = 0,
    height = 0
  return {
    /** Read layout. Call before this frame's DOM writes. */
    measure() {
      // Corner-anchored panels move with the viewport even when their size holds.
      if (!stale && width === innerWidth && height === innerHeight) return
      stale = false
      width = innerWidth
      height = innerHeight
      for (let i = 0; i < panels.length; i++) {
        const r = panels[i]!.getBoundingClientRect()
        boxes[i * 4] = r.left - MARGIN
        boxes[i * 4 + 1] = r.top - MARGIN
        boxes[i * 4 + 2] = r.right + MARGIN
        boxes[i * 4 + 3] = r.bottom + MARGIN
      }
    },
    /** Points are (x, y) pairs; NaN skips one. */
    update(ax: number, ay: number, bx: number, by: number) {
      for (let i = 0; i < panels.length; i++) {
        const l = boxes[i * 4]!,
          t = boxes[i * 4 + 1]!,
          r = boxes[i * 4 + 2]!,
          b = boxes[i * 4 + 3]!
        // An empty box (hidden panel) never veils.
        const under =
          r - l > 2 * MARGIN &&
          ((ax >= l && ax <= r && ay >= t && ay <= b) || (bx >= l && bx <= r && by >= t && by <= b))
        const next = under ? 1 : 0
        if (next === state[i]) continue
        state[i] = next
        panels[i]!.classList.toggle('veiled', under)
      }
    },
    /** Measure again on the next frame, e.g. once an entrance transform settles. */
    invalidate() {
      stale = true
    },
    dispose() {
      observer.disconnect()
    },
  }
}
