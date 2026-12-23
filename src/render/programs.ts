import * as THREE from 'three'

/*
 * three.js keeps one compiled program per material and looks it up again whenever a
 * material is drawn in a state that differs from its last draw. These helpers remove
 * the lookups that otherwise happen every frame without changing a single pixel.
 */

/**
 * Keeps the programs of the scene under `root` steady from frame to frame. Call once
 * after building the scene.
 */
export function steadyPrograms(root: THREE.Object3D) {
  splitDepthPrograms(root)
  singlePassAdditive(root)
}

/**
 * Draws additive, double-sided, transparent materials in one pass. three.js renders a
 * transparent double-sided material twice (back faces, then front faces) and flags it
 * for a program update before each half. Additive blending is order independent and
 * these materials never write depth, so one pass gives the same image.
 */
function singlePassAdditive(root: THREE.Object3D) {
  root.traverse((o) => {
    for (const m of [(o as THREE.Mesh).material ?? []].flat())
      if (
        m.transparent &&
        m.side === THREE.DoubleSide &&
        m.blending === THREE.AdditiveBlending &&
        !m.depthWrite
      )
        m.forceSinglePass = true
  })
}

const depthMaterials = new Map<string, THREE.MeshDepthMaterial>()

/**
 * Gives instanced, skinned and textured shadow casters under `root` their own depth
 * material, one per kind. three.js otherwise renders every caster with a single
 * shared depth material, whose program has to be looked up again each time the
 * next caster is of a different kind, several times every frame. The shadow pass
 * copies the caster's side, maps and clipping onto whichever depth material it uses,
 * so the shadow map is unchanged. Plain casters keep the shared material.
 */
function splitDepthPrograms(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh & Partial<THREE.InstancedMesh>
    if (!mesh.isMesh || !mesh.castShadow || mesh.customDepthMaterial || Array.isArray(mesh.material)) return
    const m = mesh.material as THREE.MeshStandardMaterial
    if (m.alphaTest > 0 || m.alphaToCoverage || m.displacementMap || m.clippingPlanes?.length) return
    const kind = [
      mesh.isInstancedMesh ? 'i' : '',
      mesh.instanceColor ? 'c' : '',
      (o as THREE.SkinnedMesh).isSkinnedMesh ? 's' : '',
      m.map ? 'm' : '',
      mesh.morphTargetInfluences ? 'x' : '',
    ].join('')
    if (!kind) return
    let depth = depthMaterials.get(kind)
    if (!depth) depthMaterials.set(kind, (depth = new THREE.MeshDepthMaterial({ name: `depth:${kind}` })))
    mesh.customDepthMaterial = depth
  })
}

/**
 * Shows the empty instanced meshes under `root` (hidden while they hold no instance)
 * for one render, so that frame links their programs, shadow pass included, without
 * drawing anything. Returns the function that hides them again.
 */
export function showEmpty(root: THREE.Object3D): () => void {
  const shown: THREE.Object3D[] = []
  root.traverse((o) => {
    const mesh = o as THREE.InstancedMesh
    if (mesh.isInstancedMesh && !mesh.visible && mesh.count === 0) {
      mesh.visible = true
      shown.push(mesh)
    }
  })
  return () => {
    for (const o of shown) o.visible = false
  }
}
