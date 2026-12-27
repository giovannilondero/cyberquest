import { button, get, type Icon } from '../elements.ts'

/** A second finger can get pointer events without ever getting a click. */
export function combatButton(action: () => void, cls: string, glyph?: Icon) {
  const btn = button('', action, cls, glyph)
  const pressed = new Set<number>()
  let touch = false
  const changes = new MutationObserver(cancel)
  function cancel() {
    pressed.clear()
    changes.disconnect()
    window.removeEventListener('blur', cancel)
    document.removeEventListener('visibilitychange', cancel)
  }
  function forget(e: PointerEvent) {
    if (pressed.delete(e.pointerId) && !pressed.size) cancel()
  }
  // With capture the event target stays the button even outside its hit area.
  function over(e: PointerEvent) {
    return btn.contains(document.elementFromPoint(e.clientX, e.clientY))
  }
  btn.onpointerdown = (e) => {
    touch = e.pointerType === 'touch'
    if (!touch || btn.disabled) return
    btn.setPointerCapture(e.pointerId)
    if (!pressed.size) {
      // A panel can open and close again before the finger comes up.
      changes.observe(get('panel'), { attributeFilter: ['open'] })
      changes.observe(get('hud'), { attributeFilter: ['hidden'] })
      changes.observe(btn, { attributeFilter: ['hidden', 'disabled'] })
      window.addEventListener('blur', cancel)
      document.addEventListener('visibilitychange', cancel)
    }
    pressed.add(e.pointerId)
  }
  btn.onpointermove = (e) => {
    if (pressed.has(e.pointerId) && !over(e)) forget(e)
  }
  btn.onpointercancel = btn.onlostpointercapture = forget
  btn.onpointerup = (e) => {
    if (!pressed.has(e.pointerId)) return
    forget(e)
    if (btn.hasPointerCapture(e.pointerId) && !btn.disabled && over(e)) action()
  }
  // Filter by origin, independent of how many simulation ticks have elapsed.
  btn.addEventListener(
    'click',
    (e) => {
      // Older browsers send MouseEvent without pointerType. A real mouse
      // starts its own press, and keyboard and assistive clicks have detail 0.
      if (e.pointerType === 'touch' || (!e.pointerType && touch && e.detail > 0)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    true,
  )
  return btn
}
