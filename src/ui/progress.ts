import { evolutions, evolved, rarity } from '../sim/evolution.ts'
import { chipInfo } from '../chips.ts'
import { defaultGuns, type Chip } from '../game.ts'
import { arsenal, sectors } from './labels.ts'
import { button, el, icon, type Icon } from './elements.ts'
import { openPanel } from './panel.ts'
import { getMission, missions } from '../campaign.ts'
import { timeLabel } from './hud.ts'
import { isUpgrade, upgrades, type UpgradeId } from '../sim/catalog.ts'
import type { Player, View, Biome } from '../game.ts'

// A modal can open between keydown and keyup, including in the middle of
// repeated dashes. Space is never a purchase. Tab + Enter and 1–3 are explicit.
export const revealSeconds = 0.24
function protectActions(sheet: HTMLElement, shortcut?: (i: number) => void) {
  const title = sheet.querySelector('h2')!
  title.tabIndex = -1
  title.focus({ preventScroll: true })
  const armedAt = performance.now() + revealSeconds * 1000
  const space = (e: KeyboardEvent) => e.key === ' ' || e.code === 'Space'
  sheet.onkeydown = (e) => {
    if (space(e) || (e.key === 'Enter' && (e.repeat || performance.now() < armedAt))) {
      e.preventDefault()
      return
    }
    if (!shortcut || !['1', '2', '3'].includes(e.key)) return
    e.preventDefault()
    if (!e.repeat && performance.now() >= armedAt) shortcut(Number(e.key) - 1)
  }
  sheet.onkeyup = (e) => {
    if (space(e)) e.preventDefault()
  }
  sheet.addEventListener(
    'click',
    (e) => {
      if (performance.now() < armedAt) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    true,
  )
}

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
    const tier = rarity(key)
    card.dataset.tier = String(tier)
    shortcut.append(
      icon(icons[key]),
      el('span', 'meta', ['Comune', 'Raro', 'Epico'][tier]),
      el('kbd', '', String(i + 1)),
    )
    card.append(shortcut, el('h3', '', upgrade.name), el('p', 'muted', upgrade.description))
    const combos = el('span', 'combos')
    if (!p.upgrades.includes(key))
      for (const gun of p.loadout.guns ?? defaultGuns) {
        const evo = evolutions[gun]
        if (!evo || !evo.pair.some((id) => id === key)) continue
        const other = evo.pair.find((id) => id !== key)!
        const ready = p.upgrades.includes(other)
        const hint = el(
          'span',
          ready ? 'recipe ready' : 'recipe',
          ready ? arsenal[gun] + ' → ' + evo.name : arsenal[gun] + ' · Abbina ' + upgrades[other].name,
        )
        if (ready) hint.append(el('span', 'perk', evo.effect))
        combos.append(hint)
      }
    card.append(combos)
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
  protectActions(section, pick)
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
  unlocked: Chip[] = [],
) {
  const exp = view.expedition
  const won = view.phase === 'won'
  const sheet = openPanel(
    won ? 'Vittoria' : 'Sconfitta',
    (exp ? getMission(exp.mission).name : sectors[map].name) +
      (won ? (exp ? '   /   Missione completata' : '   /   Settore liberato') : '   /   Segnale perso'),
    exit,
    won ? 'report won' : 'report lost',
  )
  protectActions(sheet)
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
  for (const chip of unlocked) {
    const info = chipInfo[chip]
    sheet.append(
      el('p', 'hint', 'Nuovo chip · ' + info.name + ' — ' + info.description + ' Equipaggialo nell’hangar.'),
    )
  }
  if (exp) {
    const vault = exp.props?.some((prop) => prop.kind === 'vault' && prop.hp === 0)
    const extras = [
      exp.incident?.state === 'won' ? 'Evento completato' : '',
      vault ? 'Deposito segreto aperto' : '',
    ].filter(Boolean)
    if (extras.length) sheet.append(el('p', 'meta', extras.join('  /  ')))
  }
  const names = (p.loadout.guns ?? defaultGuns)
    .filter((g) => evolved(g, p.upgrades))
    .map((g) => evolutions[g]!.name)
  if (names.length) sheet.append(el('p', 'recipe ready', 'Evoluzioni · ' + names.join(' / ')))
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
