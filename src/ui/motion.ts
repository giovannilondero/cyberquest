import './motion.css'

/**
 * Screen continuity for the menus. `navigate()` runs a DOM update inside a
 * View Transition when the browser supports it, and synchronously otherwise.
 *
 * The update callback runs about one frame later than the call, after the
 * browser captured the old screen. Callers must keep state changes that have
 * to survive an immediate reload (saving the profile) outside `update`.
 */
export type Direction = 'forward' | 'back' | 'brief' | 'brief-back' | 'tab' | 'tab-back' | 'deploy'

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const root = document.documentElement
let active: ViewTransition | undefined
let serial = 0

export function canTransition() {
  return (
    'startViewTransition' in document &&
    !reducedMotion.matches &&
    document.visibilityState === 'visible' &&
    root.classList.contains('booted')
  )
}

/** Runs `update` inside a direction-aware View Transition (or right away). */
export function navigate(update: () => void, direction: Direction = 'forward') {
  if (!canTransition()) {
    update()
    return undefined
  }
  const id = ++serial
  // The attribute styles both the old and the new capture, so set it first.
  root.dataset.nav = direction
  let transition: ViewTransition
  try {
    transition = document.startViewTransition({
      update: () => {
        // A newer navigation may already have replaced the direction.
        if (id === serial) root.dataset.nav = direction
        update()
      },
      types: [direction],
    })
  } catch {
    // Older engines accept only a callback.
    transition = document.startViewTransition(update)
  }
  active = transition
  const clear = () => {
    if (id !== serial) return
    delete root.dataset.nav
    active = undefined
  }
  transition.finished.then(clear, clear)
  // An update that throws must still surface, like the synchronous path.
  transition.updateCallbackDone.catch((error: unknown) => console.error(error))
  transition.ready.catch(() => {})
  return transition
}

/** Resolves when the running menu transition (if any) has finished. */
export async function settled() {
  while (active) {
    const current = active
    await current.finished.catch(() => {})
    if (active === current) break
  }
}

/** Two frames: whatever was set before is now on screen. */
export function painted() {
  return new Promise<void>((resolve) => {
    // Background tabs get no frames: never hold a mission start on them.
    const timer = setTimeout(resolve, 250)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer)
        resolve()
      }),
    )
  })
}
