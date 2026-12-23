import * as THREE from 'three'

/**
 * Layer of shadow-only proxies: cheap merged or low-detail stand-ins that only the
 * shadow pass draws, while the detailed meshes they stand for skip casting.
 * three.js renders a shadow map with the layers of the light's shadow camera when
 * any layer other than 0 is enabled there, so the main camera (layer 0 only)
 * never draws a proxy.
 */
export const SHADOW_PROXY_LAYER = 1

/** Lets every shadow-casting light under `root` draw shadow proxies. Call after adding lights. */
export function seeShadowProxies(root: THREE.Object3D) {
  root.traverse((o) => {
    const light = o as THREE.DirectionalLight
    if (light.isLight && light.castShadow && light.shadow)
      light.shadow.camera.layers.enable(SHADOW_PROXY_LAYER)
  })
}

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _n = new THREE.Vector3()
const _e1 = new THREE.Vector3()
const _e2 = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _toLight = new THREE.Vector3()
const _target = new THREE.Vector3()
/** Proxies render back faces into the shadow map, like every front-sided material. */
const proxyMaterial = new THREE.MeshBasicMaterial({ name: 'shadow-proxy', colorWrite: false })

/**
 * Replaces the static shadow casters under `root` with merged, position-only proxies
 * that keep only the triangles the shadow map actually rasterises.
 *
 * With PCF shadows three.js draws the back faces of a front-sided material (front
 * faces of a back-sided one). For a directional light the shadow camera is
 * orthographic, so whether a triangle is culled depends only on its world normal
 * and the light direction, which is fixed for a sun. Triangles the GPU would cull
 * are dropped here instead, the rest are kept in world space, oriented so a
 * front-sided proxy draws them, and bucketed in square cells of `cell` metres for
 * culling. The shadow map is the same; the shadow pass submits far fewer triangles
 * and draws.
 *
 * Only meshes whose shadow does not depend on their material are merged: no alpha
 * test, alpha or displacement map, clipping or custom depth material. Their depth
 * is never displaced by the vertex shader patches of the main pass either: the
 * shadow pass uses its own depth material. `skip` excludes meshes that move after
 * this call (spinning landmarks). Instanced meshes are baked with their current
 * instance matrices.
 */
export function bakeStaticShadows(
  root: THREE.Object3D,
  skip: (o: THREE.Object3D) => boolean = () => false,
  cell = 16,
): THREE.Object3D | null {
  root.updateMatrixWorld(true)
  let sun: THREE.DirectionalLight | undefined
  root.traverse((o) => {
    if (!sun && o instanceof THREE.DirectionalLight && o.castShadow) sun = o
  })
  if (!sun) return null
  sun.target.updateMatrixWorld()
  _toLight.setFromMatrixPosition(sun.matrixWorld).sub(_target.setFromMatrixPosition(sun.target.matrixWorld))
  _toLight.normalize()
  const cells = new Map<string, number[]>()
  const baked: THREE.Mesh[] = []
  const add = (matrix: THREE.Matrix4, mesh: THREE.Mesh, side: THREE.Side) => {
    const geometry = mesh.geometry
    const position = geometry.getAttribute('position')
    const index = geometry.index
    const start = geometry.drawRange.start
    const end = Math.min(index ? index.count : position.count, start + geometry.drawRange.count)
    const flip = matrix.determinant() < 0
    for (let t = start; t + 2 < end; t += 3) {
      const ia = index ? index.getX(t) : t,
        ib = index ? index.getX(t + 1) : t + 1,
        ic = index ? index.getX(t + 2) : t + 2
      _a.fromBufferAttribute(position, ia).applyMatrix4(matrix)
      _b.fromBufferAttribute(position, ib).applyMatrix4(matrix)
      _c.fromBufferAttribute(position, ic).applyMatrix4(matrix)
      // Geometric normal of the triangle as the GPU sees its winding.
      _n.crossVectors(_e1.subVectors(_b, _a), _e2.subVectors(_c, _a))
      let facing = _n.dot(_toLight)
      if (flip) facing = -facing
      if (facing === 0) continue
      // Drawn by the original: back faces (facing < 0) for BackSide culling, front faces for FrontSide.
      const drawn = side === THREE.DoubleSide || (side === THREE.BackSide ? facing < 0 : facing > 0)
      if (!drawn) continue
      // Store every kept triangle as a back face (towards the light's far side) for the proxy.
      const reverse = facing > 0 !== flip
      const x = (_a.x + _b.x + _c.x) / 3,
        z = (_a.z + _b.z + _c.z) / 3
      const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`
      let list = cells.get(key)
      if (!list) cells.set(key, (list = []))
      if (reverse) list.push(_a.x, _a.y, _a.z, _c.x, _c.y, _c.z, _b.x, _b.y, _b.z)
      else list.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z)
    }
  }
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.castShadow || (mesh as THREE.SkinnedMesh).isSkinnedMesh || skip(mesh)) return
    if (mesh.layers.mask !== 1 || mesh.customDepthMaterial || mesh.morphTargetInfluences) return
    const material = mesh.material
    if (Array.isArray(material) || !material.visible) return
    const m = material as THREE.MeshStandardMaterial
    if (m.alphaTest > 0 || m.alphaMap || m.displacementMap || m.clippingPlanes?.length) return
    for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (!p.visible) return
    // The face the shadow pass rasterises (see WebGLShadowMap).
    const side =
      material.shadowSide ??
      (material.side === THREE.FrontSide
        ? THREE.BackSide
        : material.side === THREE.BackSide
          ? THREE.FrontSide
          : THREE.DoubleSide)
    if (mesh instanceof THREE.InstancedMesh) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, _m)
        add(_m.premultiply(mesh.matrixWorld), mesh, side)
      }
    } else add(mesh.matrixWorld, mesh, side)
    baked.push(mesh)
  })
  if (!baked.length) return null
  const group = new THREE.Group()
  group.name = 'shadow-proxies'
  for (const list of cells.values()) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(list), 3))
    g.computeBoundingSphere()
    const proxy = new THREE.Mesh(g, proxyMaterial)
    proxy.name = 'shadow-proxy'
    proxy.castShadow = true
    proxy.receiveShadow = false
    proxy.layers.set(SHADOW_PROXY_LAYER)
    proxy.matrixAutoUpdate = false
    group.add(proxy)
  }
  for (const mesh of baked) mesh.castShadow = false
  root.add(group)
  seeShadowProxies(root)
  return group
}
