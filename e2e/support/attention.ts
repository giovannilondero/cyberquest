import type { Page } from '@playwright/test'

export type Move = 'blur' | 'focus' | 'hide' | 'show'
declare global {
  interface Window {
    /** Applies the moves one after the other in the current task. */
    attention: (...moves: Move[]) => void
    /** Listeners for focus and visibility events now registered on the window and the document. */
    attentionListeners: () => number
  }
}

/**
 * Synthetic focus and visibility: each move changes what the document reports and fires
 * its event. A hidden page gets no animation frames. Call it before `page.goto`.
 */
export async function installAttention(page: Page) {
  await page.addInitScript(() => {
    let hidden = false
    let focused = true
    const parked: FrameRequestCallback[] = []
    const frame = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (draw) =>
      hidden ? parked.push(draw) : frame((now) => void (hidden ? parked.push(draw) : draw(now)))
    Object.defineProperty(document, 'hidden', { get: () => hidden })
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') })
    document.hasFocus = () => focused
    window.attention = (...moves) => {
      for (const move of moves) {
        if (move === 'blur' || move === 'focus') {
          focused = move === 'focus'
          window.dispatchEvent(new Event(move))
        } else {
          hidden = move === 'hide'
          document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
          if (!hidden) for (const draw of parked.splice(0)) window.requestAnimationFrame(draw)
        }
      }
    }

    const kinds = new Set(['blur', 'focus', 'visibilitychange', 'pagehide', 'pageshow'])
    const live = new Set<string>()
    const ids = new WeakMap<object, number>()
    let next = 0
    const id = (object: object) => {
      if (!ids.has(object)) ids.set(object, next++)
      return ids.get(object)
    }
    for (const target of [window, document]) {
      const add = target.addEventListener.bind(target)
      const remove = target.removeEventListener.bind(target)
      const key = (type: string, listener: object) => id(target) + type + id(listener)
      target.addEventListener = (
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ) => {
        if (kinds.has(type) && listener) {
          live.add(key(type, listener))
          if (typeof options === 'object')
            options.signal?.addEventListener('abort', () => live.delete(key(type, listener)))
        }
        add(type, listener, options)
      }
      target.removeEventListener = (
        type: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | EventListenerOptions,
      ) => {
        if (listener) live.delete(key(type, listener))
        remove(type, listener, options)
      }
    }
    window.attentionListeners = () => live.size
  })
  return (...moves: Move[]) => page.evaluate((moves) => window.attention(...moves), moves)
}
