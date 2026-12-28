import { Mesh } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { groups, knownFinish, type Models, type Family, type Surface } from './baku.ts'

export type ModelSource = 'bloodshot' | 'baku'

// The original Baku URLs are part of the production benchmark and trailer.
export function modelPath(family: Family, source: ModelSource = 'bloodshot') {
  return (source === 'baku' ? '/models/' : '/models/bloodshot/') + family + '.glb'
}

export async function decodeModels(family: Family, data: ArrayBuffer): Promise<Models> {
  const { scene } = await new GLTFLoader().parseAsync(data, '')
  const parts = new Map<string, Surface[]>()
  scene.updateMatrixWorld(true)
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return
    const [part, finish] = node.name.split('__')
    if (!part || !finish || !groups[family].includes(part) || !knownFinish(family, finish))
      throw new Error('Invalid GLB mesh ' + node.name)
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld)
    if (!geometry.index || !geometry.hasAttribute('normal') || !geometry.getAttribute('position').count)
      throw new Error('Invalid GLB geometry ' + node.name)
    const surfaces = parts.get(part) ?? []
    surfaces.push({ geometry, finish })
    parts.set(part, surfaces)
    node.geometry.dispose()
    node.material.dispose()
  })
  for (const name of groups[family]) if (!parts.has(name)) throw new Error('Missing GLB mesh ' + name)
  return parts
}

export async function loadModels(
  families: readonly Family[] = Object.keys(groups) as Family[],
  source: ModelSource = 'bloodshot',
): Promise<Models> {
  const files = await Promise.all(
    families.map(async (family) => {
      // Low priority: the title screen's script, fonts and cover come first.
      const response = await fetch(modelPath(family, source), {
        signal: AbortSignal.timeout(12000),
        priority: 'low',
      })
      if (!response.ok) throw new Error(family + ' HTTP ' + response.status)
      return decodeModels(family, await response.arrayBuffer())
    }),
  )
  return new Map(files.flatMap((parts) => [...parts]))
}
