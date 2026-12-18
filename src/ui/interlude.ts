import type { Biome, View } from '../game.ts'
import { guardian, guardianNames } from '../sim/guardians.ts'
import { el, icon } from './elements.ts'
import { sectors } from './labels.ts'
import './interlude.css'

/** Outside the HUD so the entire gameplay layer can be made inert. */
export function announce(hud: HTMLElement, view: View, map: Biome) {
  const cue = el('div', 'interlude')
  cue.setAttribute('role', 'status')
  cue.setAttribute('aria-atomic', 'true')
  const box = el('div', 'interlude-title')
  const line = el('div', 'interlude-line')
  const title = el('strong')
  const sub = el('span')
  const exp = view.expedition
  const won = view.phase === 'won'
  cue.dataset.phase = view.phase
  if (view.phase === 'draft') {
    line.append(icon('next'), exp ? 'Nuovo livello' : 'Ondata completata')
    title.textContent = exp ? 'Livello ' + exp.level : 'Ondata ' + view.wave
    sub.textContent = 'Potenziamento disponibile'
  } else {
    const variant = guardian(exp?.mission)
    const boss = variant ? guardianNames[variant] : sectors[map].boss
    line.append(icon(won ? 'check' : 'warning'), won ? 'Guardiano abbattuto' : 'Segnale perso')
    title.textContent = won ? 'Vittoria' : 'Sconfitta'
    sub.textContent = won
      ? boss
      : view.players.length > 1
        ? 'Squadra fuori combattimento'
        : 'Cyborg distrutto'
  }
  box.append(line, title, sub)
  cue.append(box)
  hud.inert = true
  hud.after(cue)
  return () => {
    hud.inert = false
    cue.remove()
  }
}
