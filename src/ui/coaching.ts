import type { Player, View } from '../game.ts'
import { HZ } from '../sim/catalog.ts'

export const bindings = {
  keyboard: { move: 'WASD', fire: 'Clic sinistro o frecce', hack: 'E', dash: 'Spazio', gear: 'F', bag: 'I' },
  gamepad: {
    move: 'Leva sinistra',
    fire: 'Leva destra',
    hack: 'RT / R2',
    dash: 'LT / L2',
    gear: 'Y / △',
    bag: 'Select',
  },
  touch: {
    move: 'Leva sinistra',
    fire: 'Leva destra',
    hack: 'Breccia',
    dash: 'Scatto',
    gear: 'Strumento',
    bag: 'Scatola',
  },
}
export type Device = keyof typeof bindings

export function convertibleShots(view: View, p: Player) {
  if (p.breach < 1 || p.hp <= 0) return 0
  let count = 0
  const rr = p.breachRadius ** 2
  for (const b of view.bullets) if (b.kind === 'hostile' && (b.x - p.x) ** 2 + (b.z - p.z) ** 2 <= rr) count++
  return count
}

/** Give each lesson a real opportunity in combat. Brief or obstructed
 * opportunities don't mark it learned, and urgent prompts take priority. */
export function coach() {
  let taughtBreach = false,
    taughtDash = false
  let volleyUntil = 0
  let lesson: 'hack' | 'dash' | undefined
  let next = 0
  return (view: View, p: Player, device: Device, moved: boolean, fired: boolean, busy: boolean) => {
    const { tick } = view
    if (p.breach < 1) taughtBreach = true
    if (p.echoes) taughtDash = true
    if (p.hp <= 0 || busy || tick >= 60 * HZ) {
      lesson = undefined
      return ''
    }
    const keys = bindings[device]
    if (lesson && (tick >= volleyUntil || (lesson === 'hack' ? taughtBreach : taughtDash || p.dash < 1))) {
      if (lesson === 'hack') taughtBreach = true
      else taughtDash = true
      next = tick + 2 * HZ
      lesson = undefined
    }
    if (
      !lesson &&
      tick >= next &&
      (!taughtBreach || !taughtDash) &&
      (view.enemies.some(
        (e) => e.kind === 'spitter' && e.charge > 0 && (e.x - p.x) ** 2 + (e.z - p.z) ** 2 <= 17 ** 2,
      ) ||
        view.bullets.some(
          (b) =>
            b.kind === 'hostile' &&
            (b.x - p.x) ** 2 + (b.z - p.z) ** 2 < 14 ** 2 &&
            (b.x - p.x) * b.vx + (b.z - p.z) * b.vz < 0,
        ))
    ) {
      if (!taughtBreach && p.breach >= 1) lesson = 'hack'
      else if (!taughtDash && p.dash >= 1) lesson = 'dash'
      volleyUntil = tick + 3 * HZ
    }
    if (lesson === 'hack')
      return (
        (device === 'touch' ? 'Breccia' : keys.hack + ' · Breccia') +
        '  ·  Il numero indica quanti colpi rosa respingi'
      )
    if (lesson === 'dash') return keys.dash + '  ·  Attraversa un colpo rosa per respingerlo'
    if (tick > 10 * HZ) return ''
    if (!moved && !fired) return keys.move + '  Muovi   /   ' + keys.fire + '  Spara'
    if (!fired && view.enemies.length) return keys.fire + '  ·  Mira e spara'
    if (!moved) return keys.move + '  ·  Muoviti per evitare i colpi'
    return ''
  }
}

export function defeatHint(p: Player) {
  switch (p.downedBy) {
    case 'storm':
      return 'Ti ha colpito un fulmine. Hai 1,5 s per uscire dal cerchio prima della scarica.'
    case 'fire':
      return 'Sei caduto tra le fiamme. Dopo un KO aggira le braci o spegnile con l’estintore.'
    case 'poison':
      return 'Il veleno ha esaurito la tua integrità. Un kit medico o un estintore interrompe il danno.'
    case 'shockwave':
      return 'Ti ha colpito un’onda d’urto. Supera il bordo esterno prima che i due cerchi si tocchino.'
    case 'contact':
      return 'Ti ha travolto un nemico. Scatta di lato e continua a sparare mentre ti allontani.'
    case 'shot':
      return p.breach >= 1
        ? 'Ti ha abbattuto un proiettile. La Breccia era pronta per convertire i colpi vicini.'
        : 'Ti ha abbattuto un proiettile. Scatta contro il prossimo per respingerlo.'
    default:
      return 'Lo scatto ti rende invulnerabile per un istante. Usalo per attraversare una raffica.'
  }
}
