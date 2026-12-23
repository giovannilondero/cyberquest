// Guardian presentation: a name card that slams in on arrival and collapses
// into the top bar, a bar cut in three phases with a ghost damage trail,
// phase-change punctuation and the shield countdown.
import type { Enemy } from '../../game.ts'
import { el } from '../elements.ts'
import { fraction, ghostTrail } from './dom.ts'

/** How long the arrival card stays before the bar takes over. */
export const CARD_MS = 2100

export function guardianBar(root: HTMLElement) {
  const boss = el('div', 'boss')
  const name = el('span', 'meta')
  const status = el('span', 'meta')
  const head = el('div', 'boss-head')
  head.append(name, status)
  const track = el('div', 'bar boss-bar')
  const ghost = el('div', 'ghost')
  const fill = el('div', 'fill')
  track.append(ghost, fill)
  const shield = el('div', 'boss-shield')
  const shieldFill = el('i')
  shield.append(shieldFill)
  const stamp = el('div', 'boss-stamp')
  stamp.setAttribute('aria-hidden', 'true')
  stamp.hidden = true
  boss.append(head, track, shield, stamp)
  boss.hidden = true

  const card = el('div', 'boss-card')
  card.setAttribute('aria-hidden', 'true')
  const kicker = el('span', 'boss-kicker', 'Guardiano in arrivo')
  const title = el('strong')
  const sub = el('span', 'boss-sub')
  card.append(kicker, title, sub)
  card.hidden = true
  // The card is decorative: screen readers hear the arrival once from here.
  const notice = el('div', 'visually-hidden')
  notice.setAttribute('role', 'status')
  root.append(boss, card, notice)

  const setFill = fraction(fill)
  const setGhost = ghostTrail(ghost)
  const setShield = fraction(shieldFill)
  let present = false,
    seen = false,
    cardUntil = 0,
    phase = 0,
    shieldMax = 0,
    flip = false,
    stampFlip = false,
    stampUntil = 0,
    shielded: boolean | undefined,
    charging: boolean | undefined,
    label = NaN

  function punch() {
    flip = !flip
    boss.classList.toggle('punch-a', flip)
    boss.classList.toggle('punch-b', !flip)
  }
  return {
    name,
    boss,
    /** Sector or mission line for the arrival card. */
    describe(guardian: string, line: string) {
      if (name.textContent !== guardian) name.textContent = guardian
      title.textContent = guardian
      sub.textContent = line
    },
    update(
      guardian: Enemy | undefined,
      now: number,
      still: boolean,
      text: (node: HTMLElement, value: string) => void,
    ) {
      const here = !!guardian
      if (here !== present) {
        present = here
        boss.hidden = !here
        if (here && !seen) {
          seen = true
          card.hidden = false
          cardUntil = now + CARD_MS
          boss.classList.add('arriving')
          notice.textContent = 'Guardiano in arrivo: ' + title.textContent
        }
      }
      if (cardUntil && now >= cardUntil) {
        cardUntil = 0
        card.hidden = true
        boss.classList.remove('arriving')
      }
      if (stampUntil && now >= stampUntil) {
        stampUntil = 0
        stamp.hidden = true
      }
      if (!guardian?.guardian) return
      const g = guardian.guardian
      const ratio = guardian.hp / guardian.maxHp
      setFill(ratio)
      setGhost(ratio, now, still)
      if (phase && g.phase > phase) {
        // The fight has moved on: the arrival card gives way to the stamp.
        if (cardUntil) cardUntil = now
        punch()
        stamp.textContent = 'Fase ' + g.phase + ' / 3'
        stamp.hidden = false
        stampFlip = !stampFlip
        stamp.classList.toggle('stamp-a', stampFlip)
        stamp.classList.toggle('stamp-b', !stampFlip)
        stampUntil = now + 1300
      }
      if (cardUntil && now >= cardUntil) {
        cardUntil = 0
        card.hidden = true
        boss.classList.remove('arriving')
      }
      if (g.phase !== phase) {
        phase = g.phase
        boss.dataset.phase = String(phase)
      }
      const shieldUp = g.shieldSeconds > 0
      if (shieldUp !== shielded) {
        shielded = shieldUp
        boss.classList.toggle('shielded', shieldUp)
        if (shieldUp) shieldMax = 0
      }
      if (shieldUp) {
        shieldMax = Math.max(shieldMax, g.shieldSeconds)
        setShield(g.shieldSeconds / shieldMax)
      }
      const charge = !shieldUp && guardian.charge > 0
      if (charge !== charging) {
        charging = charge
        boss.classList.toggle('charging', charge)
      }
      // Tenths of a second: the label changes at most six times a second.
      const tenths = Math.ceil(g.shieldSeconds * 10)
      const next = shieldUp ? 100 + tenths : charge ? -1 : phase
      if (next === label) return
      label = next
      text(
        status,
        shieldUp
          ? 'Scudo ' + (tenths / 10).toFixed(1).replace('.', ',') + ' s'
          : charge
            ? 'In carica'
            : 'Fase ' + phase + ' / 3',
      )
    },
  }
}
