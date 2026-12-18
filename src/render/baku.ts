import { Color, type BufferGeometry } from 'three'
import { C, glowColor, clothColor, type Config } from './mech/rig.ts'
import type { Kit } from './mech/kit.ts'
import type { Place } from './monsters/geometry.ts'

export const mobNames = [
  'crawler',
  'spitter',
  'brute',
  'wisp',
  'reaper',
  'mortar',
  'sniper',
  'swarm',
] as const
export const groups = {
  cyborg: ['head', 'chest', 'pauldron'],
  weapons: Array.from({ length: 8 }, (_, i) => 'weapon' + i),
  enemies: Array.from<string>(mobNames),
  bosses: ['rain0', 'lava0', 'forest0', 'forest1', 'abyss0', 'abyss1'],
}
export type Family = keyof typeof groups
export type Surface = { geometry: BufferGeometry; finish: string }
export type Models = ReadonlyMap<string, readonly Surface[]>

const lights = { cyan: 0x26e8ff, amber: 0xffae33, blue: 0x6666ff }
export const tissue: Record<string, Place> = {
  basalt: { shell: 1, crack: 0.78 },
  shell: { shell: 1 },
  flesh: {},
  vein: { crack: 1 },
  core: { glow: 1 },
  rim: { shell: 1, glow: 0.18, crack: 0.4 },
}
export function knownFinish(group: Family, finish: string) {
  return group === 'bosses' || group === 'enemies'
    ? Object.hasOwn(tissue, finish)
    : Object.hasOwn(C, finish) ||
        Object.hasOwn(lights, finish) ||
        ['accent', 'glow', 'cloth'].includes(finish)
}

// Kit consumes and transforms its input. Templates must survive mirrored
// shoulders, different armour sizes, team colours and hangar rebuilds.
export function plate(kit: Kit, cfg: Config, pieces: readonly Surface[]) {
  for (const { geometry, finish } of pieces) {
    const part = geometry.clone()
    if (finish === 'glow') kit.add(part, 'glow', glowColor(cfg, 2.4))
    else if (finish === 'accent') kit.add(part, 'paint', cfg.accent)
    else if (finish === 'cloth') kit.add(part, 'cloth', clothColor(cfg))
    else if (Object.hasOwn(lights, finish))
      kit.add(part, 'glow', new Color(lights[finish as keyof typeof lights]).multiplyScalar(2))
    else
      kit.add(
        part,
        ['white', 'white2', 'grey', 'dgrey', 'black'].includes(finish) ? 'paint' : 'metal',
        C[finish as keyof typeof C],
      )
  }
}
