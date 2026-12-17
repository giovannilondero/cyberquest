import { button, el, get, icon, type Icon } from './elements.ts'
import { openPanel } from './panel.ts'
import { sectors } from './labels.ts'
import { timeLabel } from './hud.ts'
import { isUpgrade, upgrades, type UpgradeId } from '../sim/catalog.ts'
import type { Player, View, Biome } from '../game.ts'

export function draft(p: Player, wave: number, choose: (index: number) => void, exit: () => void) {
  const section = openPanel('Installa un modulo', 'Ondata 0' + wave + ' completata', null, 'wide')
  const choices = el('div', 'draft')
  const status = el('p', 'muted')
  const icons: Record<UpgradeId, Icon> = {
    overclock: 'cpu',
    calibro: 'target',
    servo: 'move',
    piastre: 'shield',
    nanoriparazione: 'tool',
    propulsori: 'next',
    fase: 'hex',
    breccia: 'radio',
    rasoio: 'zap',
    sifone: 'link',
    frammenti: 'box',
    gemella: 'next',
    condensatore: 'zap',
    traccianti: 'target',
  }
  let chosen = false
  function pick(i: number) {
    if (chosen || !p.options[i]) return
    chosen = true
    for (const node of choices.querySelectorAll('button')) node.disabled = true
    choose(i)
  }
  p.options.forEach((key, i) => {
    if (!isUpgrade(key)) return
    const upgrade = upgrades[key]
    const card = button('', () => pick(i), 'upgrade')
    const shortcut = el('div', 'actions')
    shortcut.append(icon(icons[key]), el('kbd', '', String(i + 1)))
    card.append(shortcut, el('h3', '', upgrade.name), el('p', 'muted', upgrade.description))
    choices.append(card)
  })
  section.append(choices, status, button('Abbandona partita', exit, 'flat', 'back'))
  const dialog = get<HTMLDialogElement>('panel')
  dialog.onkeydown = (e) => {
    if (!e.repeat && ['1', '2', '3'].includes(e.key)) pick(Number(e.key) - 1)
  }
  choices.querySelector('button')?.focus()
  return (seconds: number) => {
    const label =
      (chosen ? 'In attesa dei compagni…' : 'Scegli uno dei tre potenziamenti') +
      (seconds > 0 ? '   /   ' + Math.ceil(seconds) + ' s' : '')
    if (status.textContent !== label) status.textContent = label
  }
}
export function outcome(
  view: View,
  p: Player,
  map: Biome,
  retry: () => void,
  exit: () => void,
  online: boolean,
) {
  const won = view.phase === 'won'
  const sheet = openPanel(
    won ? 'Settore liberato' : 'Segnale perso',
    sectors[map].name + '   /   Rapporto',
    exit,
  )
  const summary = el('div', 'summary')
  for (const [name, value] of [
    ['Tempo', timeLabel(view.tick)],
    ['Ondata', view.wave + '/4'],
    ['Livello', p.upgrades.length + 1],
    ['KO', p.kills],
  ] as const) {
    const cell = el('div', 'meta', name)
    cell.append(el('strong', '', String(value)))
    summary.append(cell)
  }
  sheet.append(summary)
  if (!won)
    sheet.append(
      el(
        'p',
        'hint',
        p.breach >= 1
          ? 'La Breccia era pronta. Usala per convertire una raffica in fuoco alleato.'
          : 'Lo scatto ti rende invulnerabile per un istante. Usalo per attraversare una raffica.',
      ),
    )
  if (p.upgrades.length)
    sheet.append(
      el(
        'p',
        'muted',
        p.upgrades
          .filter(isUpgrade)
          .map((key) => upgrades[key].name)
          .join('   /   '),
      ),
    )
  sheet.append(
    button(online ? 'Rivincita' : 'Riprova', retry, 'row primary', 'rotate'),
    button('Menu principale', exit, 'flat', 'back'),
  )
}
