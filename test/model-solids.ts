import { Box3, Ray, Triangle, Vector3 } from 'three'
import type { Surface } from '../src/render/baku.ts'

interface Solid {
  triangles: Triangle[]
  bounds: Box3
  finish: string
}

// GLB splits vertices at hard normals. Weld identical coordinates within
// a surface, then recover the individual solids batched by the exporter.
function solids({ geometry, finish }: Surface): Solid[] {
  const position = geometry.getAttribute('position')
  const points = new Map<string, Vector3>()
  const byVertex = new Map<Vector3, Triangle[]>()
  function vertex(index: number) {
    const p = new Vector3().fromBufferAttribute(position, index)
    const key = p.toArray().join(',')
    const known = points.get(key)
    if (known) return known
    points.set(key, p)
    byVertex.set(p, [])
    return p
  }
  const indices = geometry.index!
  for (let i = 0; i < indices.count; i += 3) {
    const t = new Triangle(vertex(indices.getX(i)), vertex(indices.getX(i + 1)), vertex(indices.getX(i + 2)))
    for (const p of [t.a, t.b, t.c]) byVertex.get(p)!.push(t)
  }
  const result: Solid[] = []
  for (const start of byVertex.keys()) {
    const vertices = new Set([start])
    const faces = new Set<Triangle>()
    const bounds = new Box3()
    for (const p of vertices) {
      bounds.expandByPoint(p)
      for (const t of byVertex.get(p)!) {
        faces.add(t)
        vertices.add(t.a).add(t.b).add(t.c)
      }
      byVertex.delete(p)
    }
    result.push({ triangles: [...faces], bounds, finish })
  }
  return result
}

const hit = new Vector3()
const direction = new Vector3(0.813, 0.117, 0.259).normalize()
const ray = new Ray()

function crosses(a: Solid, b: Solid) {
  for (const t of a.triangles) {
    if (!b.bounds.intersectsTriangle(t)) continue
    for (const [p, q] of [
      [t.a, t.b],
      [t.b, t.c],
      [t.c, t.a],
    ] as const) {
      ray.origin.copy(p)
      ray.direction.subVectors(q, p).normalize()
      for (const f of b.triangles) {
        if (
          ray.intersectTriangle(f.a, f.b, f.c, false, hit) &&
          hit.distanceToSquared(p) <= p.distanceToSquared(q) + 1e-12
        )
          return true
      }
    }
  }
  // With no surface crossing, one solid can still be nested inside another.
  const point = a.triangles[0]!.a
  if (!b.bounds.containsPoint(point)) return false
  ray.set(point, direction)
  let hits = 0
  for (const t of b.triangles) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit)) hits++
  return hits % 2 === 1
}

export function loosePieces(surfaces: readonly Surface[]) {
  const pieces = surfaces
    .flatMap(solids)
    .sort((a, b) => b.bounds.getSize(new Vector3()).lengthSq() - a.bounds.getSize(new Vector3()).lengthSq())
  const remaining = new Set(pieces.slice(1))
  const attached = new Set([pieces[0]!])
  for (const a of attached) {
    for (const b of remaining) {
      if (!a.bounds.intersectsBox(b.bounds)) continue
      if (crosses(a, b) || crosses(b, a)) {
        attached.add(b)
        remaining.delete(b)
      }
    }
  }
  return [...remaining].map((s) => [s.finish, ...s.bounds.getCenter(new Vector3()).toArray()])
}
