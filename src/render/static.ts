import type * as THREE from 'three'

/**
 * Stops recomposing, every frame, the matrices of the scenery under `root` that never
 * moves. Lights, their targets and whatever `moves` names keep updating; a frozen child
 * of a moving object still follows it, since a parent that moved forces its children.
 * Call once the scenery is built and placed.
 */
export function freezeStatic(root: THREE.Object3D, moves: (o: THREE.Object3D) => boolean) {
  const targets = new Set<THREE.Object3D>()
  root.traverse((o) => {
    const target = (o as THREE.DirectionalLight).target
    if ((o as THREE.Light).isLight && target) targets.add(target)
  })
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    if ((o as THREE.Light).isLight || targets.has(o) || moves(o)) return
    o.matrixAutoUpdate = false
  })
}
