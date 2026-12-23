// Torn scarf tails: a small Verlet ribbon simulated in the mech's root space,
// pinned to the collar, blown back by motion and fluttering in the wind.
import * as THREE from 'three'

interface Tail {
  readonly anchor: THREE.Vector3 // chest space
  readonly nodes: THREE.Vector3[]
  readonly prev: THREE.Vector3[]
  readonly seg: number
  readonly width: number
  readonly offset: number // vertex offset
  readonly phase: number
}

const N = 14
const COLS = 3
const STEP = 1 / 120

const _g = new THREE.Vector3()
const _t = new THREE.Vector3()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _side = new THREE.Vector3()
const _wind = new THREE.Vector3()
const _q = new THREE.Quaternion()

export interface Collider {
  readonly center: THREE.Vector3 // chest space
  readonly radius: number
}

export class Scarf {
  readonly mesh: THREE.Mesh
  private readonly geometry: THREE.BufferGeometry
  private readonly tails: Tail[] = []
  private acc = 0
  private initialised = false
  private readonly colliders: ReadonlyArray<Collider>
  private readonly worldColliders: THREE.Vector3[]
  private readonly chest = new THREE.Matrix4()

  constructor(material: THREE.Material, color: THREE.Color, colliders: ReadonlyArray<Collider>) {
    this.colliders = colliders
    this.worldColliders = colliders.map(() => new THREE.Vector3())
    const specs = [
      { anchor: new THREE.Vector3(-0.1, 0.53, -0.13), length: 0.95, width: 0.17, phase: 0 },
      { anchor: new THREE.Vector3(-0.02, 0.55, -0.14), length: 0.68, width: 0.13, phase: 1.7 },
    ]
    const verts = specs.length * (N + 1) * COLS
    const pos = new Float32Array(verts * 3)
    const uv = new Float32Array(verts * 2)
    const col = new Float32Array(verts * 3)
    const index: number[] = []
    let offset = 0
    for (const s of specs) {
      const nodes: THREE.Vector3[] = []
      const prev: THREE.Vector3[] = []
      for (let i = 0; i <= N; i++) {
        nodes.push(new THREE.Vector3())
        prev.push(new THREE.Vector3())
        for (let j = 0; j < COLS; j++) {
          const k = offset + i * COLS + j
          uv[k * 2] = j / (COLS - 1)
          uv[k * 2 + 1] = i / N
          const shade = 0.9 + 0.1 * Math.sin(i * 1.3 + s.phase)
          col[k * 3] = color.r * shade
          col[k * 3 + 1] = color.g * shade
          col[k * 3 + 2] = color.b * shade
          if (i < N && j < COLS - 1) {
            const a = k
            const b = k + 1
            const c = k + COLS
            const d = k + COLS + 1
            index.push(a, c, b, b, c, d)
          }
        }
      }
      this.tails.push({
        anchor: s.anchor,
        nodes,
        prev,
        seg: s.length / N,
        width: s.width,
        offset,
        phase: s.phase,
      })
      offset += (N + 1) * COLS
    }
    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
    this.geometry.setAttribute(
      'normal',
      new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage),
    )
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    this.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3))
    this.geometry.setIndex(index)
    this.mesh = new THREE.Mesh(this.geometry, material)
    this.mesh.name = 'mech/scarf'
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
  }

  /**
   * `chest` is the chest matrix relative to the root; `speed` in m/s along +Z.
   */
  update(dt: number, time: number, chest: THREE.Matrix4, speed: number): void {
    this.chest.copy(chest)
    _q.setFromRotationMatrix(chest)
    _side.set(1, 0, 0).applyQuaternion(_q)
    for (let c = 0; c < this.colliders.length; c++) {
      const col = this.colliders[c]
      const w = this.worldColliders[c]
      if (col && w) w.copy(col.center).applyMatrix4(chest)
    }
    if (!this.initialised) {
      this.initialised = true
      for (const t of this.tails) {
        _a.copy(t.anchor).applyMatrix4(chest)
        for (let i = 0; i <= N; i++) {
          const n = t.nodes[i]
          const p = t.prev[i]
          if (!n || !p) continue
          n.set(_a.x - 0.03 * i * t.seg, _a.y - 0.45 * i * t.seg, _a.z - 0.85 * i * t.seg)
          p.copy(n)
        }
      }
      dt = 0.5
    }
    this.acc = Math.min(this.acc + dt, 0.6)
    while (this.acc >= STEP) {
      this.acc -= STEP
      this.step(time, speed)
    }
    this.write(time)
  }

  private step(time: number, speed: number): void {
    const dt2 = STEP * STEP
    for (const t of this.tails) {
      _a.copy(t.anchor).applyMatrix4(this.chest)
      const first = t.nodes[0]
      const firstPrev = t.prev[0]
      if (first && firstPrev) {
        firstPrev.copy(first)
        first.copy(_a)
      }
      for (let i = 1; i <= N; i++) {
        const n = t.nodes[i]
        const p = t.prev[i]
        if (!n || !p) continue
        const f = i / N
        // Wind: steady breeze from the front-left, gusting, plus motion drag.
        const gust = 0.6 + 0.4 * Math.sin(time * 0.7 + t.phase) * Math.sin(time * 1.9 + 0.3)
        _wind.set(-0.9 - 0.5 * gust, 0.55 + 0.3 * gust, -2.2 * gust - 0.8 - speed * 1.8)
        // Flutter: travelling wave perpendicular to the tail.
        const flutter = Math.sin(time * (9 + speed * 3) - i * 0.9 + t.phase) * (1.6 + speed * 2.5) * f
        _g.set(0, -9.8, 0)
          .add(_wind.multiplyScalar(4.6))
          .addScaledVector(_side, flutter * 2)
        _g.y += flutter * 1.5
        _t.subVectors(n, p).multiplyScalar(0.965)
        p.copy(n)
        n.add(_t).addScaledVector(_g, dt2)
      }
      for (let it = 0; it < 4; it++) {
        for (let i = 1; i <= N; i++) {
          const a = t.nodes[i - 1]
          const b = t.nodes[i]
          if (!a || !b) continue
          _b.subVectors(b, a)
          const d = _b.length() || 1e-6
          const diff = (d - t.seg) / d
          if (i === 1) b.addScaledVector(_b, -diff)
          else {
            a.addScaledVector(_b, diff * 0.5)
            b.addScaledVector(_b, -diff * 0.5)
          }
        }
        for (let i = 1; i <= N; i++) {
          const n = t.nodes[i]
          if (!n) continue
          for (let c = 0; c < this.colliders.length; c++) {
            const col = this.colliders[c]
            const w = this.worldColliders[c]
            if (!col || !w) continue
            _b.subVectors(n, w)
            const d = _b.length()
            if (d < col.radius) n.addScaledVector(_b, (col.radius - d) / (d || 1e-6))
          }
          if (n.y < 0.02) n.y = 0.02
        }
      }
    }
  }

  private write(time: number): void {
    const pos = this.geometry.getAttribute('position') as THREE.BufferAttribute
    for (const t of this.tails) {
      for (let i = 0; i <= N; i++) {
        const n = t.nodes[i]
        if (!n) continue
        const a = t.nodes[Math.max(0, i - 1)] ?? n
        const b = t.nodes[Math.min(N, i + 1)] ?? n
        _t.subVectors(b, a).normalize()
        // Ribbon cross direction: chest X projected off the tangent, with twist.
        _a.copy(_side).addScaledVector(_t, -_side.dot(_t)).normalize()
        const f = i / N
        const twist = Math.sin(time * 2.3 + i * 0.45 + t.phase) * 0.7 * f
        _a.applyAxisAngle(_t, twist)
        const w = t.width * (1 - 0.35 * f)
        // Slight cupping across the width.
        _b.crossVectors(_t, _a).normalize()
        for (let j = 0; j < COLS; j++) {
          const s = j / (COLS - 1) - 0.5
          const cup = (0.25 - s * s) * w * 0.35
          const k = t.offset + i * COLS + j
          pos.setXYZ(
            k,
            n.x + _a.x * s * w + _b.x * cup,
            n.y + _a.y * s * w + _b.y * cup,
            n.z + _a.z * s * w + _b.z * cup,
          )
        }
      }
    }
    pos.needsUpdate = true
    this.normals()
  }

  /**
   * `computeVertexNormals` with the same arithmetic in the same order, straight on the
   * arrays and without its per-call vectors: area-weighted face normals summed per vertex.
   */
  private normals(): void {
    const p = (this.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array
    const attribute = this.geometry.getAttribute('normal') as THREE.BufferAttribute
    const n = attribute.array as Float32Array
    const index = this.geometry.index!.array
    n.fill(0)
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]! * 3,
        b = index[i + 1]! * 3,
        c = index[i + 2]! * 3
      const cbx = p[c]! - p[b]!,
        cby = p[c + 1]! - p[b + 1]!,
        cbz = p[c + 2]! - p[b + 2]!
      const abx = p[a]! - p[b]!,
        aby = p[a + 1]! - p[b + 1]!,
        abz = p[a + 2]! - p[b + 2]!
      const x = cby * abz - cbz * aby,
        y = cbz * abx - cbx * abz,
        z = cbx * aby - cby * abx
      n[a] = n[a]! + x
      n[a + 1] = n[a + 1]! + y
      n[a + 2] = n[a + 2]! + z
      n[b] = n[b]! + x
      n[b + 1] = n[b + 1]! + y
      n[b + 2] = n[b + 2]! + z
      n[c] = n[c]! + x
      n[c + 1] = n[c + 1]! + y
      n[c + 2] = n[c + 2]! + z
    }
    for (let i = 0; i < n.length; i += 3) {
      const x = n[i]!,
        y = n[i + 1]!,
        z = n[i + 2]!
      const s = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
      n[i] = x * s
      n[i + 1] = y * s
      n[i + 2] = z * s
    }
    attribute.needsUpdate = true
  }

  dispose(): void {
    this.geometry.dispose()
  }
}
