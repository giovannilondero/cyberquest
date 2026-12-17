import { button, el, get, icon, type Icon } from './elements.ts'
import { openPanel } from './panel.ts'
import { getMission, missions } from '../campaign.ts'
import { sectors } from './labels.ts'
import { timeLabel } from './hud.ts'
import { isUpgrade, upgrades, type UpgradeId } from '../sim/catalog.ts'
import type { Player, View, Biome } from '../game.ts'

export function draft(
  p: Player,
  wave: number,
  choose: (index: number) => void,
  exit: () => void,
  level?: number,
) {
  const section = openPanel(
    level ? 'Scegli un potenziamento' : 'Installa un modulo',
    level ? 'Livello ' + level + '   /   ' + p.credits + ' crediti' : 'Ondata 0' + wave + ' completata',
    null,
    'wide',
  )
  const price = (i: number) => p.prices?.[i] ?? 0
  const affordable = (i: number) => price(i) <= (p.credits ?? 0)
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
    if (chosen || !p.options[i] || !affordable(i)) return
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
    if (level) {
      card.disabled = !affordable(i)
      card.append(
        el(
          'strong',
          'meta cost',
          price(i) ? price(i) + ' CR' + (card.disabled ? ' · Saldo insufficiente' : '') : 'Gratuito',
        ),
      )
    }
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
      (chosen
        ? 'In attesa dei compagni…'
        : level
          ? 'I crediti risparmiati restano disponibili fino al termine della missione.'
          : 'Scegli uno dei tre potenziamenti') + (seconds > 0 ? '   /   ' + Math.ceil(seconds) + ' s' : '')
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
  next: () => void,
) {
  const exp = view.expedition
  const won = view.phase === 'won'
  const sheet = openPanel(
    won ? (exp ? 'Missione completata' : 'Settore liberato') : 'Segnale perso',
    (exp ? getMission(exp.mission).name : sectors[map].name) + '   /   Rapporto',
    exit,
  )
  const summary = el('div', 'summary')
  for (const [name, value] of [
    ['Tempo', timeLabel(view.tick)],
    exp
      ? ['Obiettivi', exp.objectives.filter((o) => o.progress >= 1).length + '/' + exp.objectives.length]
      : ['Ondata', view.wave + '/4'],
    ['Livello', exp?.level ?? p.upgrades.length + 1],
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
  const advance = won && exp && exp.mission < missions.length
  if (advance) sheet.append(button('Prossima missione', online ? retry : next, 'row primary', 'next'))
  if (!advance || !online)
    sheet.append(button(online ? 'Rivincita' : 'Riprova', retry, advance ? 'row' : 'row primary', 'rotate'))
  sheet.append(button('Menu principale', exit, 'flat', 'back'))
}
