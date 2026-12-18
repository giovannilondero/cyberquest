import { evolutions } from '../sim/evolution.ts'
import { upgrades } from '../sim/catalog.ts'
import type { Profile } from '../profile.ts'
import { button, el } from './elements.ts'
import { arsenal, arsenalInfo as info, arsenalTag as tag } from './labels.ts'
import { weaponIcon } from './weapon.ts'

/** Mount names, used by the in-run inventory for the four weapon slots. */
export const mountNames = ['In mano', 'Spalla sx', 'Spalla dx', 'Dorso'] as const
/** Pick one starting weapon. The other three mounts are filled in the run by pickups. */
export function armory(profile: Profile, changed: () => void = () => {}, compact = false) {
  const root = el('fieldset', 'armory' + (compact ? ' compact' : ''))
  const legend = el('legend', 'meta', 'Arma iniziale  ·  1 su 8')
  const mounts = el('div', 'armory-mounts')
  mounts.setAttribute('aria-hidden', 'true')
  const help = el(
    'p',
    'armory-help',
    'Raccogli le armi viola per riempire gli slot liberi. Le armi montate sparano insieme.',
  )
  const rack = el('div', 'armory-rack')
  rack.setAttribute('role', 'group')
  rack.setAttribute('aria-label', 'Arsenale')
  const detail = el('p', 'armory-detail')
  detail.setAttribute('aria-live', 'polite')
  const gunButtons = arsenal.map((name, id) => {
    const item = button('', () => pick(id), 'armory-gun')
    item.append(weaponIcon(id), el('strong', '', name), el('span', 'meta', tag[id]!), el('b', 'armory-badge'))
    item.title = info[id]!
    item.onkeydown = (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (!step) return
      e.preventDefault()
      gunButtons[(id + step + arsenal.length) % arsenal.length]!.focus()
    }
    rack.append(item)
    return item
  })
  function pick(id: number) {
    profile.loadout.guns = [id]
    paint()
    changed()
  }
  function paint() {
    const id = profile.loadout.guns[0]!
    mounts.replaceChildren(
      ...mountNames.map((mount, slot) => {
        const cell = el('div', 'armory-mount' + (slot ? ' free' : ' filled'))
        cell.append(
          el('kbd', '', String(slot + 1)),
          slot ? el('span', 'armory-plus', '+') : weaponIcon(id),
          el('strong', '', slot ? 'Libero' : arsenal[id]!),
          el('span', 'meta', mount),
        )
        return cell
      }),
    )
    gunButtons.forEach((item, gun) => {
      const active = gun === id
      item.setAttribute('aria-pressed', String(active))
      item.classList.toggle('current', active)
      item.querySelector('.armory-badge')!.textContent = active ? '✓' : ''
      item.ariaLabel =
        arsenal[gun]! +
        ', ' +
        info[gun]! +
        (active ? ' Arma iniziale scelta.' : ' Scegli come arma iniziale.')
    })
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
  root.append(legend, mounts, help, rack, detail)
  return root
}
/** The starting weapon icon, for compact summaries. */
export function gunStrip(guns: readonly number[] | undefined) {
  const id = guns?.[0] ?? 0
  const strip = el('span', 'gun-strip')
  strip.ariaLabel = 'Arma iniziale: ' + arsenal[id]
  strip.setAttribute('role', 'img')
  const icon = weaponIcon(id)
  icon.classList.add('start')
  strip.append(icon, el('span', 'gun-strip-name', arsenal[id]!))
  return strip
}
