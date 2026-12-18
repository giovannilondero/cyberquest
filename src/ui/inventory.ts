import { gunAt, type Player } from '../game.ts'
import { upgrades } from '../sim/catalog.ts'
import { evolved, evolutions } from '../sim/evolution.ts'
import { mountNames } from './armory.ts'
import { button, el } from './elements.ts'
import { arsenal, arsenalInfo, arsenalTag } from './labels.ts'
import { openPanel } from './panel.ts'
import { weaponIcon } from './weapon.ts'
import './inventory.css'

export type InventoryKey = 'close' | 'confirm' | 'prevSlot' | 'nextSlot' | 'prevGun' | 'nextGun'

/** One transactional refit. Only confirmation submits a command to the simulation. */
export function inventory(
  player: Player,
  online: boolean,
  close: () => void,
  install: (slot: number, gun: number) => void,
) {
  const sheet = openPanel(
    'Inventario',
    online ? 'Co-op   /   Partita in corso' : 'In pausa   /   Armi della partita',
    close,
    'inventory',
    'Chiudi',
  )
  let reserve = player.reserve ?? []
  let slot = player.weapon
  let pick = reserve.length - 1
  const mounted = el('div', 'armory-slots')
  const stash = el('div', 'armory-slots')
  const compare = el('div', 'weapon-compare')
  compare.setAttribute('aria-live', 'polite')
  const confirm = button('', submit, 'row primary', 'check')
  const title = el('span')
  confirm.append(title)
  function submit() {
    const gun = reserve[pick]
    if (gun !== undefined) install(slot, gun)
  }
  function card(gun: number, i: number, current: boolean) {
    const item = button(
      '',
      () => {
        if (current) slot = i
        else pick = i
        paint()
      },
      'armory-slot',
    )
    item.append(
      el('kbd', '', current ? String(i + 1) : 'R' + (i + 1)),
      weaponIcon(gun),
      el('strong', '', arsenal[gun]),
      el('span', 'meta', current ? mountNames[i] : arsenalTag[gun]),
    )
    item.ariaLabel = (current ? 'Slot ' : 'Riserva ') + (i + 1) + ' · ' + arsenal[gun]
    if (evolved(gun, player.upgrades)) item.classList.add('upgraded')
    return item
  }
  let slots: HTMLButtonElement[] = []
  let choices: HTMLButtonElement[] = []
  function detail(id: number, label: string) {
    const block = el('div')
    const recipe = evolutions[id]!
    const ready = evolved(id, player.upgrades)
    const parts = recipe.pair.map((key) => (player.upgrades.includes(key) ? '✓ ' : '') + upgrades[key].name)
    block.append(
      el('span', 'meta', label),
      el('strong', '', arsenal[id]),
      el('p', 'muted', arsenalInfo[id]),
      el(
        'span',
        'recipe' + (ready ? ' ready' : ''),
        recipe.name + ' · ' + (ready ? recipe.effect : parts.join(' + ')),
      ),
    )
    return block
  }
  function paint() {
    slots.forEach((s, i) => s.setAttribute('aria-pressed', String(i === slot)))
    choices.forEach((s, i) => s.setAttribute('aria-pressed', String(i === pick)))
    const gun = reserve[pick]
    const current = gunAt(player.loadout, slot)
    compare.replaceChildren(detail(current, gun === undefined ? 'Montata' : 'Torna in riserva'))
    if (gun !== undefined) {
      compare.append(detail(gun, 'Da montare'))
      title.textContent = 'Monta ' + arsenal[gun] + ' nello slot ' + (slot + 1)
    }
  }
  const row = el('div', 'inventory-set')
  row.append(el('div', 'meta', 'Montate · Fuoco simultaneo'), mounted)
  const bag = el('div', 'inventory-set')
  const resume = button('Riprendi', close, 'row primary', 'play')
  sheet.append(row, bag, compare)
  // In co-op an in-flight swap or pickup can arrive while the panel is open.
  // Keep the selected mount and reserve weapon when they are still available.
  function refresh(next: Player) {
    const selected = reserve[pick]
    player = next
    reserve = next.reserve ?? []
    pick = selected === undefined ? -1 : reserve.indexOf(selected)
    if (pick < 0) pick = reserve.length - 1
    slots = mountNames.map((_, i) => card(gunAt(player.loadout, i), i, true))
    choices = reserve.map((gun, i) => card(gun, i, false))
    mounted.replaceChildren(...slots)
    stash.replaceChildren(...choices)
    bag.replaceChildren(
      el('div', 'meta', 'Riserva   /   ' + choices.length + ' di 4'),
      choices.length
        ? stash
        : el(
            'p',
            'empty-rack',
            'Avvicinati a un’arma sull’alone viola per raccoglierla. La prima si trova poco a nord del punto di partenza.',
          ),
    )
    const primary = choices.length ? confirm : resume
    if (choices.length) resume.remove()
    else confirm.remove()
    if (!primary.isConnected) sheet.append(primary)
    paint()
    primary.focus({ preventScroll: true })
  }
  function navigate(action: InventoryKey) {
    if (action === 'close') return close()
    if (action === 'confirm') return choices.length ? submit() : close()
    if (action === 'prevSlot' || action === 'nextSlot') slot = (slot + (action === 'nextSlot' ? 1 : 3)) % 4
    else if (choices.length) pick = (pick + (action === 'nextGun' ? 1 : -1) + choices.length) % choices.length
    paint()
  }
  sheet.onkeydown = (e) => {
    if (e.repeat) return
    if (/^[1-4]$/.test(e.key)) {
      slot = Number(e.key) - 1
      paint()
      return
    }
    const keys: Record<string, InventoryKey> = {
      i: 'close',
      I: 'close',
      ArrowLeft: 'prevSlot',
      ArrowRight: 'nextSlot',
      ArrowDown: 'nextGun',
      ArrowUp: 'prevGun',
    }
    const action = keys[e.key]
    if (action) {
      e.preventDefault()
      navigate(action)
    }
  }
  refresh(player)
  return { navigate, refresh }
}
