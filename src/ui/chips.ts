import './chips.css'
import { chipInfo, chipUnlocked, nextChip } from '../chips.ts'
import { chips, type Chip } from '../game.ts'
import type { Profile } from '../profile.ts'
import { button, el } from './elements.ts'

/** Unique completed missions: the currency of chip unlocks. */
export const missionsDone = (profile: Pick<Profile, 'completed'>) => new Set(profile.completed).size

/** Short label for a loadout's chip, empty when none is installed. */
export const chipLabel = (chip: Chip | undefined) => (chip && chip !== 'none' ? chipInfo[chip].name : '')

/** Compact chip selector for the hangar: locked chips show how many missions they need. */
export function chipPicker(profile: Profile, changed: () => void = () => {}) {
  const done = missionsDone(profile)
  const fieldset = el('fieldset', 'pilot-chips')
  const head = el('legend', 'pilot-chips-head')
  const unlocked = chips.filter((chip) => chipUnlocked(chip, done)).length - 1
  head.append(
    el('span', 'meta', 'Chip pilota'),
    el('span', 'meta pilot-chips-count', unlocked + '/' + (chips.length - 1) + ' sbloccati'),
  )
  const grid = el('div', 'pilot-chips-grid')
  const detail = el('p', 'pilot-chips-detail')
  detail.setAttribute('aria-live', 'polite')
  const describe = (chip: Chip) => {
    const info = chipInfo[chip]
    detail.replaceChildren(el('strong', '', info.name), document.createTextNode(info.description))
  }
  const mark = () => {
    chips.forEach((chip, i) =>
      grid.children[i]?.setAttribute('aria-pressed', String(chip === (profile.loadout.chip ?? 'none'))),
    )
    describe(profile.loadout.chip ?? 'none')
  }
  const goal = (n: number) => (n === 1 ? '1 missione' : n + ' missioni')
  for (const [i, chip] of chips.entries()) {
    const info = chipInfo[chip]
    const open = chipUnlocked(chip, done)
    const tile = button(
      '',
      () => {
        if (!open) return
        profile.loadout.chip = chip
        mark()
        changed()
      },
      'pilot-chip' + (open ? '' : ' locked'),
    )
    tile.append(
      el('span', 'pilot-chip-index', String(i).padStart(2, '0')),
      el('strong', '', info.name),
      el('span', 'pilot-chip-tag', open ? (chip === 'none' ? 'Vuoto' : 'Sbloccato') : goal(info.required)),
    )
    tile.title = info.name + ' · ' + info.description
    tile.ariaLabel = open
      ? info.name + '. ' + info.description
      : info.name + ', bloccato. Completa ' + goal(info.required) + '. ' + info.description
    if (!open) tile.setAttribute('aria-disabled', 'true')
    tile.onpointerenter = () => describe(chip)
    tile.onfocus = () => describe(chip)
    tile.onpointerleave = () => describe(profile.loadout.chip ?? 'none')
    tile.onblur = () => describe(profile.loadout.chip ?? 'none')
    grid.append(tile)
  }
  const next = nextChip(done)
  const footer = el(
    'p',
    'hint pilot-chips-next',
    next
      ? chipInfo[next].name + ' tra ' + goal(chipInfo[next].required - done) + ' · Solo in campagna'
      : 'Tutti i chip sbloccati. Attivi solo in campagna.',
  )
  if (next) {
    const bar = el('span', 'pilot-chips-bar')
    const prev = Math.max(...chips.filter((c) => chipUnlocked(c, done)).map((c) => chipInfo[c].required))
    bar.style.setProperty('--progress', String((done - prev) / (chipInfo[next].required - prev)))
    footer.prepend(bar)
  }
  fieldset.append(head, grid, detail, footer)
  mark()
  return fieldset
}
