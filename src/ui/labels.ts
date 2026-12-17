import type { Biome, Loadout } from '../game.ts'
export const sectors = {
  rain: {
    name: 'Distretto 09',
    type: 'Pioggia',
    info: 'Sui tetti di una metropoli sommersa dalla pioggia, i proiettili nemici viaggiano più veloci.',
    boss: 'Arconte',
  },
  lava: {
    name: 'Caldera',
    type: 'Fuoco',
    info: 'Tra fiumi di magma, le creature da assalto si muovono più in fretta. I proiettili nemici sono più lenti.',
    boss: 'Vulcan',
  },
  forest: {
    name: 'Selva zero',
    type: 'Foresta',
    info: 'Le radici hanno inghiottito il complesso. Sciami di spettri proteggono il guardiano della foresta.',
    boss: 'Silvano',
  },
  abyss: {
    name: 'Fossa Nera',
    type: 'Abisso',
    info: 'Sul fondale oceanico le creature da assalto sono più lente. Attenzione agli spettri del guardiano.',
    boss: 'Leviatano',
  },
} satisfies Record<Biome, { name: string; type: string; info: string; boss: string }>
export const modules = {
  role: { assault: 'Assalto', ghost: 'Spettro', engineer: 'Tecnico' },
  legs: { biped: 'Bipede', tracks: 'Cingoli', spider: 'Aracnide' },
  armor: { light: 'Leggera', medium: 'Media', heavy: 'Pesante' },
} satisfies { [K in keyof Loadout]: Record<Loadout[K], string> }
export const traits = {
  assault: 'Danni e cadenza di tiro maggiori. Due pallini extra per ogni colpo a pompa.',
  ghost: 'Scatto più frequente e più a lungo invulnerabile. Sfiorare i colpi genera più carica.',
  engineer: 'Ripara lo scafo nel tempo. La Breccia colpisce più forte e più lontano.',
}
export const arsenal = ['Fucile', 'Pompa', 'Railgun', 'Plasma']
