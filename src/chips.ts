import { chips, type Chip } from './game.ts'

/** Pilot chips: permanent campaign perks unlocked by unique completed missions. */
export const chipInfo: Record<Chip, { name: string; description: string; required: number }> = {
  none: { name: 'Nessuno', description: 'Nessun potenziamento installato.', required: 0 },
  reserve: { name: 'Riserva', description: 'Inizi la missione con 20 CR in più.', required: 1 },
  hull: { name: 'Corazza', description: 'Scafo massimo aumentato di 15 punti.', required: 3 },
  sprint: { name: 'Scatto', description: 'Lo scatto si ricarica il 12% più in fretta.', required: 6 },
  pulse: { name: 'Impulso', description: 'Raggio della Breccia aumentato del 15%.', required: 10 },
  magnet: { name: 'Magnete', description: 'Attiri i crediti da 10 m invece di 6,5.', required: 15 },
  medic: { name: 'Medico', description: 'Inizi la missione con un medikit.', required: 20 },
  surge: { name: 'Sovraccarico', description: 'Cadenza di tiro aumentata del 10%.', required: 25 },
  phoenix: {
    name: 'Fenice',
    description: 'Una volta per missione sopravvivi a un colpo letale con il 25% dello scafo.',
    required: 30,
  },
}

export const isChip = (value: unknown): value is Chip =>
  typeof value === 'string' && (chips as readonly string[]).includes(value)

/** Whether `chip` is available after `completed` unique completed missions. */
export const chipUnlocked = (chip: Chip, completed: number) => completed >= chipInfo[chip].required

/** The chips available after `completed` unique completed missions, in unlock order. */
export const unlockedChips = (completed: number): Chip[] =>
  chips.filter((chip) => chipUnlocked(chip, completed))

/** The next chip still locked, if any. */
export const nextChip = (completed: number): Chip | undefined =>
  chips.find((chip) => !chipUnlocked(chip, completed))

/** Falls back to `none` for unknown or still locked chips. */
export const clampChip = (chip: unknown, completed: number): Chip =>
  isChip(chip) && chipUnlocked(chip, completed) ? chip : 'none'

/** Chips that become available when unique completed missions go from `before` to `after`. */
export const chipsUnlockedBy = (before: number, after: number): Chip[] =>
  chips.filter((chip) => !chipUnlocked(chip, before) && chipUnlocked(chip, after))
