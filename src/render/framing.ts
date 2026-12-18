export function cameraScale(zoom: number, boss: boolean) {
  return boss ? 1.19 : 100 / zoom
}
/** Shared between gameplay and the top-down model inspection camera. */
export const pitch = (65 * Math.PI) / 180
