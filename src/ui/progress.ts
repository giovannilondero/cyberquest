import './draft.css'
import { events } from './navigation.ts'
import { defeatHint } from './coaching.ts'
import { compatible, evolutions, evolved, partner, rarity } from '../sim/evolution.ts'
import { chipInfo } from '../chips.ts'
import { defaultGuns, type Chip } from '../game.ts'
import { arsenal, sectors } from './labels.ts'
import { button, el, icon, type Icon } from './elements.ts'
import { openPanel } from './panel.ts'
import { getMission, missions } from '../campaign.ts'
import { timeLabel } from './hud.ts'
import { BOSS_WAVE, isUpgrade, upgradeLimit, upgrades, type UpgradeId } from '../sim/catalog.ts'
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

function impact(p: Player, key: UpgradeId) {
  const hp = Math.ceil(p.hp)
  if (key === 'nanoriparazione') {
    const heal = hp > 0 && hp < p.maxHp ? 'Integrità ' + hp + ' → ' + p.maxHp + '. ' : ''
    return heal + '+1 integrità al secondo.'
  }
  if (key === 'piastre') {
    return `Integrità ${hp}/${p.maxHp} → ${hp ? hp + 25 : 0}/${p.maxHp + 25}.`
  }
  if (key === 'gemella' || key === 'traccianti') {
    const affected = (p.loadout.guns ?? defaultGuns).filter((gun) => compatible(gun, key))
    if (key === 'gemella') {
      return affected.map((gun) => arsenal[gun] + (gun === 1 ? ' +3 pallini' : ' +1 colpo')).join(' · ')
    }
    const guided = affected.filter((gun) => gun !== 7).map((gun) => arsenal[gun])
    return [
      guided.length ? 'Colpi a ricerca per ' + guided.join(', ') + '.' : '',
      affected.includes(7) ? 'I missili virano più in fretta.' : '',
    ]
      .filter(Boolean)
      .join(' ')
  }
  return upgrades[key].description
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
    'wide draft-sheet',
  )
  const last = level ? level >= 10 : wave >= BOSS_WAVE - 1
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
    const owned = p.upgrades.filter((id) => id === key).length
    const rank = owned ? ' · ' + (owned + 1) + '/' + upgradeLimit[key] : ''
    card.dataset.tier = String(tier)
    shortcut.append(
      icon(icons[key]),
      el('span', 'meta', ['Comune', 'Raro', 'Epico'][tier] + rank),
      el('kbd', '', String(i + 1)),
    )
    card.append(shortcut, el('h3', '', upgrade.name), el('p', 'muted', impact(p, key)))
    const combos = el('span', 'combos')
    if (!owned)
      for (const gun of [...(p.loadout.guns ?? defaultGuns), ...(p.reserve ?? [])]) {
        const other = partner(gun, key)
        if (!other) continue
        const evo = evolutions[gun]!
        const ready = p.upgrades.includes(other)
        const stored = p.reserve?.includes(gun)
        if (!ready && (stored || last)) continue
        const hint = el(
          'span',
          ready && !stored ? 'recipe ready' : 'recipe',
          ready
            ? (stored ? 'In riserva · ' : '') + arsenal[gun] + ' → ' + evo.name
            : arsenal[gun] + ' · Abbina ' + upgrades[other].name,
        )
        if (ready && !stored) hint.append(el('span', 'perk', evo.effect))
        combos.append(hint)
      }
    card.append(combos)
    if (level) {
      card.disabled = !affordable(i)
      const left = (p.credits ?? 0) - price(i)
      card.append(
        el(
          'strong',
          'meta cost',
          price(i)
            ? price(i) + ' CR · ' + (left < 0 ? 'Mancano ' + -left : 'Saldo ' + left) + ' CR'
            : 'Gratuito',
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
        : seconds > 0
          ? 'Allo scadere si installa il primo modulo.'
          : last
            ? 'Ultima scelta prima del guardiano.'
            : level
              ? 'I crediti risparmiati restano disponibili fino al termine della missione.'
              : 'Scegli uno dei tre potenziamenti') +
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
  next: () => void,
  unlocked: Chip[] = [],
  recording?: { title: string; play: () => void },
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
  if (p.echoes) {
    const pulses = Math.floor(p.echoes / 3)
    const result =
      pulses === 1
        ? '1 Breccia gratuita'
        : pulses > 1
          ? pulses + ' Brecce gratuite'
          : 'Al terzo ottieni una Breccia gratuita'
    const count = p.echoes === 1 ? '1 scatto perfetto' : p.echoes + ' scatti perfetti'
    const line = el('div', 'echo-result', count + ' · ' + result)
    line.prepend(icon('zap'))
    sheet.append(line)
  }
  if (recording) sheet.append(button('Canale 3 · ' + recording.title, recording.play, 'radio-link', 'radio'))
  for (const chip of unlocked) {
    const info = chipInfo[chip]
    sheet.append(
      el('p', 'hint', 'Nuovo chip · ' + info.name + ' — ' + info.description + ' Equipaggialo nell’hangar.'),
    )
  }
  if (exp) {
    const vault = exp.props?.some((prop) => prop.kind === 'vault' && prop.hp === 0)
    const extras = [
      exp.incident?.state === 'won'
        ? events[exp.incident.kind].name + ' ✓ · ' + events[exp.incident.kind].short
        : '',
      vault ? 'Deposito segreto aperto' : '',
    ].filter(Boolean)
    if (extras.length) sheet.append(el('p', 'meta', extras.join('  /  ')))
  }
  const names = (p.loadout.guns ?? defaultGuns)
    .filter((g) => evolved(g, p.upgrades))
    .map((g) => evolutions[g]!.name)
  if (names.length) sheet.append(el('p', 'recipe ready', 'Evoluzioni · ' + names.join(' / ')))
  if (!won) sheet.append(el('p', 'hint', defeatHint(p)))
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
