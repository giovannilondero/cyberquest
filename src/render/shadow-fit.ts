import * as THREE from 'three'

/** Highest point that can receive a visible shadow: tall props, cyborgs, the boss. */
const TOP = 6
/** Shadow-map sizes move in steps of this many texels, so the target is rarely reallocated. */
const STEP = 128

const _eye = new THREE.Vector3()
const _target = new THREE.Vector3()
const _x = new THREE.Vector3()
const _y = new THREE.Vector3()
const _z = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _origin = new THREE.Vector3()
const _ray = new THREE.Vector3()
const _point = new THREE.Vector3()
const HEIGHTS = [0, TOP] as const

/**
 * Fits a directional light's shadow camera to what the main camera can see.
 *
 * The visible volume (the view frustum between the ground and `TOP`) is projected
 * along the light direction. Every caster that shades a visible point lies on the
 * light ray through it, so the projected rectangle loses no visible shadow, while
 * casters elsewhere are culled from the shadow pass and the map shrinks.
 *
 * The world size of a texel stays what the light was built with (times `scale`), so
 * shadows keep their sharpness and filtering; only the map's size in texels follows
 * the rectangle, in steps, never beyond the original map.
 */
export class ShadowFit {
  private readonly light: THREE.DirectionalLight
  /** World metres per texel at full quality. */
  private readonly texel: number
  private readonly maxSize: THREE.Vector2
  private readonly full: { left: number; right: number; top: number; bottom: number }
  /** Direction towards the light, as of the last `fit`. */
  readonly toLight = new THREE.Vector3()
  private width = 0
  private height = 0

  constructor(light: THREE.DirectionalLight) {
    this.light = light
    const cam = light.shadow.camera
    this.full = { left: cam.left, right: cam.right, top: cam.top, bottom: cam.bottom }
    this.maxSize = light.shadow.mapSize.clone()
    this.texel = (cam.right - cam.left) / light.shadow.mapSize.x
  }

  /** `scale` 1 keeps the built texel density; 0.5 halves it in each direction. */
  fit(camera: THREE.PerspectiveCamera, scale = 1) {
    const light = this.light
    light.getWorldPosition(_eye)
    light.target.getWorldPosition(_target)
    // The shadow camera's basis, as `lookAt` builds it.
    _z.subVectors(_eye, _target).normalize()
    this.toLight.copy(_z)
    _x.crossVectors(_up, _z).normalize()
    _y.crossVectors(_z, _x)
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity
    _origin.setFromMatrixPosition(camera.matrixWorld)
    for (let corner = 0; corner < 4; corner++) {
      _ray
        .set(corner & 1 ? 1 : -1, corner & 2 ? 1 : -1, 0.5)
        .unproject(camera)
        .sub(_origin)
        .normalize()
      for (const height of HEIGHTS) {
        // A corner ray that never reaches the slab: keep the whole original area.
        const t = (height - _origin.y) / _ray.y
        if (!(t > 0) || t > camera.far) return this.reset(scale)
        _point.copy(_ray).multiplyScalar(t).add(_origin).sub(_eye)
        const px = _point.dot(_x),
          py = _point.dot(_y)
        minX = Math.min(minX, px)
        maxX = Math.max(maxX, px)
        minY = Math.min(minY, py)
        maxY = Math.max(maxY, py)
      }
    }
    const texel = this.texel / scale
    // Filter footprint and normal bias at the edges.
    const margin = 1 + 4 * texel
    this.apply(minX - margin, maxX + margin, minY - margin, maxY + margin, texel)
  }

  private reset(scale: number) {
    const { left, right, top, bottom } = this.full
    this.apply(left, right, bottom, top, this.texel / scale)
  }

  private apply(minX: number, maxX: number, minY: number, maxY: number, texel: number) {
    const shadow = this.light.shadow
    const cam = shadow.camera
    const limitX = Math.floor(this.maxSize.x / STEP) * STEP
    const limitY = Math.floor(this.maxSize.y / STEP) * STEP
    const needX = Math.min(limitX, Math.ceil((maxX - minX) / texel / STEP) * STEP)
    const needY = Math.min(limitY, Math.ceil((maxY - minY) / texel / STEP) * STEP)
    // Grow at once; shrink only by two steps or more, so the map is not reallocated back and forth.
    if (needX > this.width || needX <= this.width - 2 * STEP) this.width = needX
    if (needY > this.height || needY <= this.height - 2 * STEP) this.height = needY
    const w = this.width * texel,
      h = this.height * texel
    // Centre the rectangle on the visible area, on the texel grid of the shadow camera.
    const left = Math.round(((minX + maxX) / 2 - w / 2) / texel) * texel
    const bottom = Math.round(((minY + maxY) / 2 - h / 2) / texel) * texel
    if (cam.left !== left || cam.bottom !== bottom || cam.right !== left + w || cam.top !== bottom + h) {
      cam.left = left
      cam.right = left + w
      cam.bottom = bottom
      cam.top = bottom + h
      cam.updateProjectionMatrix()
    }
    if (shadow.mapSize.x !== this.width || shadow.mapSize.y !== this.height)
      shadow.mapSize.set(this.width, this.height)
  }
}
