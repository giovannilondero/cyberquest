import * as THREE from 'three'

/**
 * Ground-detail baker: many small hand-placed pieces merged into ONE static mesh
 * (one draw call + one shadow call). Every vertex carries a colour `aCol` and an `aux`
 * vec4 (local u, local v, kind id, per-piece seed) so a single patched material
 * can shade stones, leaves, bolts or shells differently.
 */
export class Bake {
  private readonly pos: number[] = []
  private readonly nor: number[] = []
  private readonly col: number[] = []
  private readonly aux: number[] = []
  private readonly m = new THREE.Matrix4()
  private readonly nm = new THREE.Matrix3()
  private readonly v = new THREE.Vector3()
  private readonly o = new THREE.Object3D()
  private readonly cache = new Map<THREE.BufferGeometry, THREE.BufferGeometry>()

  /** Add `g` (template, reused) transformed by position / euler / scale. */
  add(
    g: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    o: {
      ry?: number
      rx?: number
      rz?: number
      s?: number | THREE.Vector3
      c?: THREE.Color
      kind?: number
      seed?: number
    },
  ): void {
    let src = this.cache.get(g)
    if (!src) {
      src = g.index ? g.toNonIndexed() : g
      if (!src.attributes['normal']) src.computeVertexNormals()
      this.cache.set(g, src)
    }
    this.o.position.set(x, y, z)
    this.o.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')
    if (o.s === undefined) this.o.scale.setScalar(1)
    else if (typeof o.s === 'number') this.o.scale.setScalar(o.s)
    else this.o.scale.copy(o.s)
    this.o.updateMatrix()
    this.m.copy(this.o.matrix)
    this.nm.getNormalMatrix(this.m)
    const p = src.attributes['position'] as THREE.BufferAttribute
    const n = src.attributes['normal'] as THREE.BufferAttribute
    const uv = src.attributes['uv'] as THREE.BufferAttribute | undefined
    const c = o.c ?? WHITE
    const kind = o.kind ?? 0
    const seed = o.seed ?? 0
    const plain = (a: THREE.BufferAttribute | undefined, size: number) =>
      !a ||
      (!(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute &&
        !a.normalized &&
        a.itemSize === size)
    if (!plain(p, 3) || !plain(n, 3) || !plain(uv, 2)) {
      for (let i = 0; i < p.count; i++) {
        this.v.fromBufferAttribute(p, i).applyMatrix4(this.m)
        this.pos.push(this.v.x, this.v.y, this.v.z)
        this.v.fromBufferAttribute(n, i).applyMatrix3(this.nm).normalize()
        this.nor.push(this.v.x, this.v.y, this.v.z)
        this.col.push(c.r, c.g, c.b)
        this.aux.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0, kind, seed)
      }
      return
    }
    // Same arithmetic as Vector3.applyMatrix4 / applyMatrix3 / normalize, inlined.
    const e = this.m.elements
    const q = this.nm.elements
    const pa = p.array
    const na = n.array
    const ua = uv?.array
    const { pos, nor, col, aux } = this
    for (let i = 0; i < p.count; i++) {
      const x = pa[i * 3]!,
        y = pa[i * 3 + 1]!,
        z = pa[i * 3 + 2]!
      const w = 1 / (e[3]! * x + e[7]! * y + e[11]! * z + e[15]!)
      pos.push(
        (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) * w,
        (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) * w,
        (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) * w,
      )
      const a = na[i * 3]!,
        b = na[i * 3 + 1]!,
        d = na[i * 3 + 2]!
      const nx = q[0]! * a + q[3]! * b + q[6]! * d
      const ny = q[1]! * a + q[4]! * b + q[7]! * d
      const nz = q[2]! * a + q[5]! * b + q[8]! * d
      const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
      nor.push(nx * inv, ny * inv, nz * inv)
      col.push(c.r, c.g, c.b)
      aux.push(ua ? ua[i * 2]! : 0, ua ? ua[i * 2 + 1]! : 0, kind, seed)
    }
  }

  get vertexCount(): number {
    return this.pos.length / 3
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('aux', new THREE.Float32BufferAttribute(this.aux, 4))
    g.computeBoundingSphere()
    for (const [tpl, src] of this.cache) {
      if (src !== tpl) src.dispose()
      tpl.dispose()
    }
    this.cache.clear()
    return g
  }
}

const WHITE = new THREE.Color(1, 1, 1)

/** Patch fragments wiring `aux` / `aCol` through as `vAux` / `vCol` (absolute albedo, set in `pre`). */
export const AUX_VERT_HEAD = 'attribute vec4 aux; attribute vec3 aCol; varying vec4 vAux; varying vec3 vCol;'
export const AUX_VERT = 'vAux = aux; vCol = aCol;'
export const AUX_FRAG_HEAD = 'varying vec4 vAux; varying vec3 vCol;'

/** Points clumped around a centre (natural groupings), denser in the middle. */
export function clump(
  rng: () => number,
  cx: number,
  cz: number,
  n: number,
  radius: number,
): Array<[number, number]> {
  const out: Array<[number, number]> = []
  const sx = 0.6 + rng() * 0.8
  const rot = rng() * Math.PI
  const ca = Math.cos(rot)
  const sa = Math.sin(rot)
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2
    const d = Math.pow(rng(), 1.6) * radius
    const lx = Math.cos(a) * d * sx
    const lz = (Math.sin(a) * d) / sx
    out.push([cx + lx * ca - lz * sa, cz + lx * sa + lz * ca])
  }
  return out
}

/** A small irregular flattened pebble / stone template. */
export function pebble(seed: number, detail = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail)
  const p = g.attributes['position'] as THREE.BufferAttribute
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const k =
      1 +
      0.22 * Math.sin(v.x * 3.1 + seed) * Math.cos(v.z * 2.7 + seed * 1.7) +
      0.12 * Math.sin(v.y * 5 + seed * 3)
    v.multiplyScalar(k)
    // flatten the base so it sits on the ground
    if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.2
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  return g
}

/** Flat slab: an irregular polygon prism (broken plates, flagstones). */
export function slab(rng: () => number, sides: number, h: number, bevel = 0.12): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = []
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + (rng() - 0.5) * (Math.PI / sides)
    const r = 0.65 + rng() * 0.35
    pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r))
  }
  const shape = new THREE.Shape(pts)
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, h - bevel * 2 * h),
    bevelEnabled: true,
    bevelThickness: bevel * h,
    bevelSize: bevel * 0.5,
    bevelSegments: 1,
    curveSegments: 1,
  })
  g.rotateX(-Math.PI / 2)
  g.translate(0, bevel * h, 0)
  g.deleteAttribute('uv')
  return g
}

/** Build a non-indexed geometry from raw triangles (positions + uvs); normals computed. */
export function tris(pos: number[], uv: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.computeVertexNormals()
  return g
}
