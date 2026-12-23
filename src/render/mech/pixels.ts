// Page-lifetime cache of the mech texture pixels. `mechPixels()` generates them in a
// Worker (started by the prewarm while the player picks a mission); `mechPixelsNow()`
// is the synchronous path for code that needs them immediately (hangar, Node tests).
import { clothData, decalData, flashData, metalData, paintData, type MechPixels } from './paint.ts'

let cached: MechPixels | undefined
let pending: Promise<MechPixels> | undefined

function generate(): MechPixels {
  return {
    paint: paintData(),
    metal: metalData(),
    cloth: clothData(),
    decal: decalData(),
    flash: flashData(),
  }
}

export function mechPixelsReady(): boolean {
  return !!cached
}

export function mechPixelsNow(): MechPixels {
  cached ??= generate()
  return cached
}

export function mechPixels(): Promise<MechPixels> {
  if (cached) return Promise.resolve(cached)
  pending ??= new Promise<MechPixels>((resolve) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./pixels.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      resolve(mechPixelsNow())
      return
    }
    const fallback = () => {
      worker.terminate()
      resolve(mechPixelsNow())
    }
    worker.onerror = fallback
    worker.onmessageerror = fallback
    worker.onmessage = (e: MessageEvent<MechPixels>) => {
      worker.terminate()
      // A synchronous caller may have generated them meanwhile: keep a single copy.
      cached ??= e.data
      resolve(cached)
    }
    worker.postMessage(0)
  })
  return pending
}
