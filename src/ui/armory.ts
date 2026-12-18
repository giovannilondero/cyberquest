import { evolutions } from '../sim/evolution.ts'
import { upgrades } from '../sim/catalog.ts'
import { defaultGuns } from '../game.ts'
import type { Profile } from '../profile.ts'
import { button, el } from './elements.ts'
import { arsenal, arsenalInfo as info, arsenalTag as tag } from './labels.ts'
import { weaponIcon } from './weapon.ts'

const slots = 4
export const equipped = (profile: Profile) => profile.loadout.guns
/** Gun id of the starting weapon (the slot `profile.weapon`). */
export const startingGun = (profile: Profile) => equipped(profile)[profile.weapon]!

/**
 * Picks the four weapons of a run: select a slot (it also becomes the starting
 * weapon), then a gun from the arsenal. A gun already equipped elsewhere swaps
 * places, so the loadout always holds four distinct weapons.
 * `changed` receives the starting gun id after every edit.
 */
export function armory(profile: Profile, changed: (gun: number) => void = () => {}, compact = false) {
  const root = el('fieldset', 'armory' + (compact ? ' compact' : ''))
  const legend = el('legend', 'meta', 'Armeria  ·  4 armi')
  const help = el(
    'span',
    'meta armory-help',
    'Scegli uno slot, poi un’arma. Lo slot attivo è l’arma iniziale.',
  )
  const bay = el('div', 'armory-slots')
  bay.setAttribute('role', 'radiogroup')
  bay.setAttribute('aria-label', 'Slot armi, lo slot selezionato è l’arma iniziale')
  const rack = el('div', 'armory-rack')
  rack.setAttribute('role', 'group')
  rack.setAttribute('aria-label', 'Arsenale')
  const detail = el('p', 'armory-detail')
  detail.setAttribute('aria-live', 'polite')
  const slotButtons = Array.from({ length: slots }, (_, slot) => {
    const item = button('', () => pickSlot(slot), 'armory-slot')
    item.setAttribute('role', 'radio')
    item.onkeydown = (e) => {
      const step =
        e.key === 'ArrowRight' || e.key === 'ArrowDown'
          ? 1
          : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
            ? -1
            : 0
      if (!step) return
      e.preventDefault()
      const next = (slot + step + slots) % slots
      pickSlot(next)
      slotButtons[next]!.focus()
    }
    bay.append(item)
    return item
  })
  const gunButtons = arsenal.map((name, id) => {
    const item = button('', () => pickGun(id), 'armory-gun')
    item.append(weaponIcon(id), el('strong', '', name), el('span', 'meta', tag[id]!), el('b', 'armory-badge'))
    item.title = info[id]!
    rack.append(item)
    return item
  })
  function pickSlot(slot: number) {
    profile.weapon = slot
    paint()
    changed(startingGun(profile))
  }
  function pickGun(id: number) {
    const guns = equipped(profile)
    const slot = profile.weapon
    const other = guns.indexOf(id)
    if (other >= 0 && other !== slot) guns[other] = guns[slot]!
    guns[slot] = id
    paint()
    changed(id)
  }
  function paint() {
    const guns = equipped(profile)
    slotButtons.forEach((item, slot) => {
      const id = guns[slot]!
      const active = slot === profile.weapon
      item.replaceChildren(
        el('kbd', '', String(slot + 1)),
        weaponIcon(id),
        el('strong', '', arsenal[id]!),
        el('span', 'meta', active ? 'Iniziale' : tag[id]!),
      )
      item.setAttribute('aria-checked', String(active))
      item.tabIndex = active ? 0 : -1
      item.ariaLabel = 'Slot ' + (slot + 1) + ': ' + arsenal[id]! + (active ? ', arma iniziale' : '')
    })
    gunButtons.forEach((item, id) => {
      const slot = guns.indexOf(id)
      item.setAttribute('aria-pressed', String(slot >= 0))
      item.classList.toggle('current', slot === profile.weapon)
      item.querySelector('.armory-badge')!.textContent = slot >= 0 ? String(slot + 1) : ''
      item.ariaLabel =
        arsenal[id]! +
        ', ' +
        info[id]! +
        (slot >= 0
          ? ' Equipaggiata nello slot ' + (slot + 1) + '.'
          : ' Assegna allo slot ' + (profile.weapon + 1) + '.')
    })
    const id = guns[profile.weapon]!
    const evo = evolutions[id]!
    const recipe = el(
      'span',
      'recipe',
      'Evoluzione ' + evo.name + '  ·  ' + evo.pair.map((part) => upgrades[part].name).join(' + '),
    )
    recipe.title = evo.effect
    detail.replaceChildren(el('strong', '', arsenal[id]! + '  '), info[id]!, recipe)
  }
  paint()
  root.append(legend, help, bay, rack, detail)
  return root
}
/** A row of the four equipped weapon icons, for compact summaries. */
export function gunStrip(guns: readonly number[] | undefined, start = -1) {
  const strip = el('span', 'gun-strip')
  const list = guns?.length === slots ? guns : defaultGuns
  strip.ariaLabel = 'Armi: ' + list.map((id) => arsenal[id] ?? '?').join(', ')
  strip.setAttribute('role', 'img')
  list.forEach((id, slot) => {
    const icon = weaponIcon(id)
    if (slot === start) icon.classList.add('start')
    strip.append(icon)
  })
  return strip
}
