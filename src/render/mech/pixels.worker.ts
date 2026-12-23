// Generates every mech texture off the main thread and hands the buffers back without copying.
import {
  clothData,
  decalData,
  flashData,
  metalData,
  paintData,
  pixelBuffers,
  type MechPixels,
} from './paint.ts'

self.onmessage = () => {
  const pixels: MechPixels = {
    paint: paintData(),
    metal: metalData(),
    cloth: clothData(),
    decal: decalData(),
    flash: flashData(),
  }
  self.postMessage(pixels, { transfer: pixelBuffers(pixels) })
}
