import * as THREE from 'three'

const _origin = new THREE.Vector3()
const _ray = new THREE.Vector3()

/**
 * World x/z rectangle of everything that can matter on screen this frame: the
 * ground the camera sees, plus the strip towards the sun where something up to
 * `height` metres tall can still cast a shadow into view. Objects outside it can
 * skip posing, uploads and both render passes.
 */
export class ViewBounds {
  minX = -Infinity
  maxX = Infinity
  minZ = -Infinity
  maxZ = Infinity
  /** Bound once, so callers can hand it around without allocating. */
  readonly contains = (x: number, z: number, radius: number) =>
    x + radius >= this.minX && x - radius <= this.maxX && z + radius >= this.minZ && z - radius <= this.maxZ

  /**
   * @param toLight direction towards the shadow-casting sun, if shadows are on
   * @param height tallest object to keep (top of the visible slab and of casters)
   */
  update(camera: THREE.PerspectiveCamera, toLight: THREE.Vector3 | null, height = 8) {
    _origin.setFromMatrixPosition(camera.matrixWorld)
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity
    for (let corner = 0; corner < 4; corner++) {
      _ray
        .set(corner & 1 ? 1 : -1, corner & 2 ? 1 : -1, 0.5)
        .unproject(camera)
        .sub(_origin)
        .normalize()
      // Ground and the top of the slab: a tall object near the top edge still shows.
      for (let k = 0; k < 2; k++) {
        const t = ((k ? height : 0) - _origin.y) / _ray.y
        if (!(t > 0) || t > camera.far) {
          this.minX = this.minZ = -Infinity
          this.maxX = this.maxZ = Infinity
          return
        }
        const x = _origin.x + _ray.x * t,
          z = _origin.z + _ray.z * t
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minZ = Math.min(minZ, z)
        maxZ = Math.max(maxZ, z)
      }
    }
    if (toLight && toLight.y > 0.05) {
      // A caster `height` tall shades the ground up to this far from its foot, away from the sun.
      const sx = (toLight.x / toLight.y) * height,
        sz = (toLight.z / toLight.y) * height
      if (sx > 0) maxX += sx
      else minX += sx
      if (sz > 0) maxZ += sz
      else minZ += sz
    }
    this.minX = minX
    this.maxX = maxX
    this.minZ = minZ
    this.maxZ = maxZ
  }
}
