// Psychoscript. Keep all geometry in rig coordinates until writing Blender meshes.
import bpy from 'bpy'

const colors = {
  white: 0xd6d7d3,
  white2: 0xc3c5c2,
  grey: 0x80858a,
  dgrey: 0x41464c,
  black: 0x131416,
  frame: 0x2a2e33,
  steel: 0x9ea4aa,
  dsteel: 0x565c63,
  chrome: 0xe4e8ec,
  gun: 0x2f3337,
  rubber: 0x18191b,
  brass: 0xa8874f,
  lens: 0x07090c,
  accent: 0xff561c,
  glow: 0xff7632,
  blue: 0x656aff,
  amber: 0xffad33,
  cyan: 0x23eaff,
  cloth: 0x8c210f,
  basalt: 0x321f18,
  shell: 0x415a67,
  flesh: 0x581637,
  vein: 0xfc4a09,
  core: 0xffab2e,
  rim: 0xcd5312,
}
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a]
const unit = (v) => v.map((t) => t / Math.hypot(...v))
function place([x, y, z], p, [a, b, c] = [0, 0, 0]) {
  const { sin, cos } = Math
  const u = x * cos(c) - y * sin(c),
    v = x * sin(c) + y * cos(c)
  const w = z * cos(b) - u * sin(b)
  return [p[0] + u * cos(b) + z * sin(b), p[1] + v * cos(a) - w * sin(a), p[2] + v * sin(a) + w * cos(a)]
}
function skin(rings) {
  const n = rings[0].length
  const cap = Array.from({ length: n }, (_, i) => i)
  const faces = [cap.slice().reverse(), cap.map((i) => i + (rings.length - 1) * n)]
  for (let j = 1; j < rings.length; j++)
    for (let i = 0; i < n; i++) {
      const a = (j - 1) * n + i,
        b = (j - 1) * n + ((i + 1) % n)
      faces.push([a, b, b + n, a + n])
    }
  return faces
}
export function generate(build) {
  const groups = new Map(),
    materials = new Map()
  let name
  function mesh(finish, verts, faces, bevel = 0) {
    if (!name || !(finish in colors) || !(bevel >= 0))
      throw new Error('Invalid surface ' + name + ' ' + finish)
    const key = name + '__' + finish + '__' + bevel
    if (!groups.has(key)) groups.set(key, { name, finish, bevel, v: [], f: [] })
    const { v, f } = groups.get(key)
    const offset = v.length
    for (const [x, y, z] of verts) {
      if (!Number.isFinite(x + y + z)) throw new Error('Bad vertex in ' + key)
      v.push([x, -z, y])
    }
    for (const face of faces) f.push(face.map((i) => i + offset))
  }
  function solid(finish, rings, bevel) {
    mesh(finish, rings.flat(), skin(rings), bevel)
  }
  function box(f, p, [w, h, d], bevel = 0, rot) {
    solid(
      f,
      [-1, 1].map((s) =>
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([x, y]) => place([(x * w) / 2, (y * h) / 2, (s * d) / 2], p, rot)),
      ),
      bevel,
    )
  }
  function rod(f, a, b, r, t = r, n = 8, bevel = 0) {
    const axis = unit(b.map((v, i) => v - a[i]))
    const u = unit(cross(Math.abs(axis[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], axis)),
      v = cross(axis, u)
    solid(
      f,
      [a, b].map((p, j) =>
        Array.from({ length: n }, (_, i) => {
          const phi = (i * 2 * Math.PI) / n
          return p.map((c, k) => c + (j ? t : r) * (Math.cos(phi) * u[k] + Math.sin(phi) * v[k]))
        }),
      ),
      bevel,
    )
  }
  function cylinder(f, p, r, d, axis = 'z', n = 12, bevel = 0, rot) {
    const end = (l) =>
      place(
        ['x', 'y', 'z'].map((k) => (axis === k ? l : 0)),
        p,
        rot,
      )
    rod(f, end(-d / 2), end(d / 2), r, r, n, bevel)
  }
  function loft(f, sections, n = 10, bevel = 0, power = 1) {
    const shape = (t) => Math.sign(t) * Math.pow(Math.abs(t) < 1e-10 ? 0 : Math.abs(t), power)
    solid(
      f,
      sections.map(([x, y, z, rx, ry]) =>
        Array.from({ length: n }, (_, i) => {
          const a = (i * 2 * Math.PI) / n
          return [x + rx * shape(Math.cos(a)), y + ry * shape(Math.sin(a)), z]
        }),
      ),
      bevel,
    )
  }
  build({
    part: (id) => {
      name = id
    },
    box,
    cylinder,
    rod,
    loft,
    mesh,
  })
  let i = 0
  for (const { name, finish, bevel, v, f } of groups.values()) {
    const id = name + '__' + finish + '__' + i++
    const geo = bpy.data.meshes.new(id)
    geo.from_pydata(v, [], f)
    geo.update()
    if (['shell', 'vein', 'flesh', 'core', 'rim', 'basalt'].includes(finish)) {
      geo.polygons.foreach_set('use_smooth', Array(f.length).fill(true))
      geo.set_sharp_from_angle({ angle: 1.04 })
    }
    const obj = bpy.data.objects.new(id, geo)
    bpy.context.collection.objects.link(obj)
    if (!materials.has(finish)) {
      const mat = bpy.data.materials.new(finish)
      const rgb = [16, 8, 0].map((n) => Math.pow(((colors[finish] >> n) & 255) / 255, 2.2))
      mat.diffuse_color = [...rgb, 1]
      mat.metallic = ['steel', 'gun', 'chrome', 'brass', 'dsteel'].includes(finish) ? 0.87 : 0.28
      mat.roughness = 0.38
      materials.set(finish, mat)
    }
    geo.materials.append(materials.get(finish))
    if (bevel > 0) {
      const edge = obj.modifiers.new('Chamfer', 'BEVEL')
      edge.width = bevel
      edge.segments = 1
      edge.limit_method = 'ANGLE'
      edge.angle_limit = 0.62
    }
  }
  bpy.context.view_layer.update()
}
