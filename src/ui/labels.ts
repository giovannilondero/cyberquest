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
} satisfies { [K in Exclude<keyof Loadout, 'guns' | 'chip'>]: Record<Loadout[K], string> }
export const traits = {
  assault: 'Danni e cadenza di tiro maggiori. Due pallini extra per ogni colpo a pompa.',
  ghost: 'Scatto più frequente e più a lungo invulnerabile. Sfiorare i colpi genera più carica.',
  engineer: 'Ripara lo scafo nel tempo. La Breccia colpisce più forte e più lontano.',
}
/** Weapon names indexed by gun id 0..7 (one starter and up to three additional weapons). */
export const arsenal = [
  'Fucile',
  'Pompa',
  'Railgun',
  'Plasma',
  'Minigun',
  'Criocannone',
  'Tesla',
  'Lanciamissili',
] as const
/** One line per gun id: what the weapon does in a fight. */
export const arsenalInfo = [
  'Raffiche precise a media distanza. Affidabile in ogni settore.',
  'Rosa di pallini devastante a corto raggio.',
  'Colpo perforante che attraversa le file nemiche.',
  'Sfere di energia lente che esplodono all’impatto.',
  'Cadenza altissima che cresce tenendo premuto il grilletto.',
  'Getto criogenico che rallenta e congela i bersagli.',
  'Archi elettrici che saltano da un nemico all’altro.',
  'Missili a ricerca che inseguono il bersaglio più vicino.',
] as const
/** Short tags shown next to a weapon name. */
export const arsenalTag = [
  'Bilanciato',
  'Corto raggio',
  'Perforante',
  'Area',
  'Saturazione',
  'Congela',
  'Catena',
  'A ricerca',
] as const
