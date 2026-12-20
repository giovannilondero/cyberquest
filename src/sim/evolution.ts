import { defaultGuns, type Loadout } from '../game.ts'
import { upgradeIds, upgradeLimit, type UpgradeId } from './catalog.ts'
import type { Random } from '@typeonce/ritmo'

/** One recipe per gun id. The recipe is also the source of the armory and draft hints. */
export const evolutions = [
  {
    name: 'Ago fantasma',
    pair: ['fase', 'traccianti'],
    effect: 'I colpi attraversano un bersaglio e ne colpiscono un secondo.',
  },
  {
    name: 'Ariete',
    pair: ['servo', 'gemella'],
    effect: 'Una scarica centrale perforante respinge i nemici.',
  },
  {
    name: 'Fulcro',
    pair: ['rasoio', 'calibro'],
    effect: 'Ogni impatto del railgun genera un arco elettrico.',
  },
  {
    name: 'Supernova',
    pair: ['breccia', 'frammenti'],
    effect: 'Le sfere esplodono in otto schegge radiali.',
  },
  {
    name: 'Vulcano',
    pair: ['propulsori', 'overclock'],
    effect: 'A pieno regime i colpi esplodono in un raggio di 2 m.',
  },
  { name: 'Permafrost', pair: ['fase', 'condensatore'], effect: 'Il gelo si propaga ai nemici entro 3 m.' },
  {
    name: 'Tempesta',
    pair: ['rasoio', 'breccia'],
    effect: 'Gli archi saltano fino a sei volte e raggiungono 9 m.',
  },
  { name: 'Idra', pair: ['servo', 'traccianti'], effect: 'Ogni lancio aggiunge due micromissili a ricerca.' },
] as const satisfies readonly { name: string; pair: readonly [UpgradeId, UpgradeId]; effect: string }[]

export function evolved(gun: number, installed: readonly string[]) {
  return evolutions[gun]?.pair.every((id) => installed.includes(id)) ?? false
}

/** Only the other half of this particular recipe can turn a pick into an evolution. */
export function partner(gun: number, id: UpgradeId) {
  const pair = evolutions[gun]?.pair
  if (!pair) return
  if (pair[0] === id) return pair[1]
  if (pair[1] === id) return pair[0]
}

/** Weapon-specific modules only. Keep the draft and its preview in sync. */
export function compatible(gun: number, id: 'gemella' | 'traccianti') {
  return id === 'gemella'
    ? gun === 0 || gun === 1 || gun === 5
    : gun === 0 || gun === 3 || gun === 4 || gun === 7
}

export const rarity = (id: UpgradeId) =>
  ['servo', 'rasoio', 'propulsori', 'fase'].includes(id)
    ? 0
    : ['calibro', 'sifone', 'gemella', 'nanoriparazione', 'frammenti'].includes(id)
      ? 2
      : 1

export function offer(random: Random.Random, loadout: Loadout, installed: UpgradeId[], campaign: boolean) {
  const guns = loadout.guns ?? defaultGuns
  const pool = upgradeIds.filter((id) => {
    if ((id === 'gemella' || id === 'traccianti') && !guns.some((g) => compatible(g, id))) return false
    return installed.filter((u) => u === id).length < upgradeLimit[id]
  })
  const shuffled = random.shuffle(pool)
  // Prefer one finishing component, or seed a recipe for a carried gun.
  // Leave the other two choices random. Arena has no price bands.
  const relevant = shuffled.filter((id) => !installed.includes(id) && guns.some((g) => partner(g, id)))
  const finish = relevant.find((id) =>
    guns.some((gun) => {
      const other = partner(gun, id)
      return other && installed.includes(other)
    }),
  )
  const featured = finish ?? relevant[0]
  if (featured) shuffled.unshift(...shuffled.splice(shuffled.indexOf(featured), 1))
  if (!campaign) return shuffled.slice(0, 3)
  const choices: UpgradeId[] = []
  for (const tier of [0, 1, 2]) {
    const index = shuffled.findIndex((id) => rarity(id) === tier)
    if (shuffled.length) choices.push(...shuffled.splice(index === -1 ? 0 : index, 1))
  }
  return choices
}
