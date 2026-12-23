import * as THREE from 'three'

/**
 * Splits a static geometry into square tiles of `cell` metres (by triangle centroid on
 * x/z). Every attribute is copied, normals included, so the tiles join exactly like
 * the original: only frustum culling changes. Geometry groups are not supported.
 */
export function splitTiles(geometry: THREE.BufferGeometry, cell: number): THREE.BufferGeometry[] {
  const position = geometry.getAttribute('position')
  const index = geometry.index
  const corners = index ? index.count : position.count
  const at = (i: number) => (index ? index.getX(i) : i)
  const cells = new Map<string, number[]>()
  for (let t = 0; t < corners; t += 3) {
    const a = at(t),
      b = at(t + 1),
      c = at(t + 2)
    const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3
    const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3
    const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`
    let list = cells.get(key)
    if (!list) cells.set(key, (list = []))
    list.push(a, b, c)
  }
  const out: THREE.BufferGeometry[] = []
  for (const list of cells.values()) {
    const remap = new Map<number, number>()
    const order: number[] = []
    const indices = new Uint32Array(list.length)
    for (let i = 0; i < list.length; i++) {
      const v = list[i]!
      let n = remap.get(v)
      if (n === undefined) {
        n = order.length
        remap.set(v, n)
        order.push(v)
      }
      indices[i] = n
    }
    const g = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const source = attribute as THREE.BufferAttribute
      const size = source.itemSize
      const array = new (source.array.constructor as Float32ArrayConstructor)(order.length * size)
      for (let i = 0; i < order.length; i++)
        for (let k = 0; k < size; k++) array[i * size + k] = source.array[order[i]! * size + k]!
      g.setAttribute(name, new THREE.BufferAttribute(array, size, source.normalized))
    }
    g.setIndex(new THREE.BufferAttribute(order.length > 65535 ? indices : Uint16Array.from(indices), 1))
    g.computeBoundingSphere()
    out.push(g)
  }
  return out
}

/**
 * Replaces a static mesh with frustum-culled tiles (same material, shadow flags, name
 * and draw order), so neither the camera nor the shadow pass draws what is out of view.
 * `pad` widens each tile's bounding sphere for vertex animation (sway, ripples).
 */
export function tileMesh(mesh: THREE.Mesh, cell = 24, pad = 0.5): THREE.Group {
  const group = new THREE.Group()
  group.name = mesh.name
  for (const g of splitTiles(mesh.geometry, cell)) {
    if (g.boundingSphere) g.boundingSphere.radius += pad
    const tile = new THREE.Mesh(g, mesh.material)
    tile.name = mesh.name
    tile.castShadow = mesh.castShadow
    tile.receiveShadow = mesh.receiveShadow
    tile.renderOrder = mesh.renderOrder
    tile.layers.mask = mesh.layers.mask
    group.add(tile)
  }
  group.position.copy(mesh.position)
  group.quaternion.copy(mesh.quaternion)
  group.scale.copy(mesh.scale)
  mesh.parent?.add(group)
  mesh.removeFromParent()
  mesh.geometry.dispose()
  return group
}
