import './deploy.css'
import { elements, getMission, missions } from '../campaign.ts'
import { maps, type Biome } from '../game.ts'
import { biomeArt, two } from './campaign.ts'
import { el } from './elements.ts'
import { sectors } from './labels.ts'
import { navigate, painted, reducedMotion, settled } from './motion.ts'

export interface DeployInfo {
  /** Campaign mission id; 0 or absent for the arena. */
  mission?: number
  map: Biome
  /** Pilots in the run, for the co-op label. */
  squad?: number
  /** DOM changes that leave the menu (close the panel, hide the title), run with the card. */
  leave?: () => void
}
export interface Deploy {
  /** Monotonic: lower fractions are ignored. Labels are short Italian phase names. */
  progress(fraction: number, label?: string): void
  /** Wipe the card off the first rendered frame. Resolves once it is gone. */
  reveal(): Promise<void>
  /** Remove the card at once (failure, or the player left). */
  cancel(): void
  /** Resolves when the card is on screen and the menu transition is over: start heavy work after it. */
  shown: Promise<void>
}

const tips = [
  'Scatta dentro una raffica rosa per respingere il colpo. Al terzo scatto perfetto parte una Breccia gratuita.',
  'Sfiora i proiettili per caricare la Breccia, poi premi E per rivoltarli contro i nemici.',
  'Le armi montate sparano insieme. Quella in mano è più potente e più veloce.',
  'Scegli uno slot libero prima di raccogliere un’arma viola: verrà montata lì.',
  'Combina i due moduli indicati sulla carta per far evolvere un’arma.',
  'Quando il guardiano alza lo scudo, abbatti i rinforzi per aprirlo.',
  'Resta 3 s sul terminale per hackerarlo, 10 s sul generatore per difenderlo.',
  'La mappa tattica (M) mostra cancelli, risorse e un percorso alternativo.',
  'L’estintore annulla proiettili e fulmini vicini: tienilo per i momenti peggiori.',
  'In co-op restate vicini 3 s a un compagno a terra per rianimarlo.',
]
let tipIndex = Math.floor(Math.random() * tips.length)

/**
 * The full-screen deploy card between the menu and the first frame of play.
 * It lives in the top layer (manual popover) so it covers the lobby dialog and
 * an intro scene opened under it, and never takes focus or pointer input.
 * Every continuous animation is transform/opacity so it keeps moving while the
 * main thread builds the world.
 */
export function deploy(info: DeployInfo): Deploy {
  const mission = info.mission ? getMission(info.mission) : undefined
  const sector = sectors[info.map]
  const element = mission ? elements[mission.element] : undefined
  const card = el('div', 'deploy')
  card.popover = 'manual'
  card.setAttribute('role', 'status')
  card.setAttribute('aria-live', 'polite')
  card.style.setProperty('--element', element?.color ?? '#ff5926')

  // Two blast doors carry the sector art and split apart on reveal.
  const doors = (['top', 'bottom'] as const).map((side) => {
    const door = el('div', 'deploy-door ' + side)
    door.append(biomeArt(el('div', 'deploy-art'), info.map))
    return door
  })
  const hero = biomeArt(el('div', 'deploy-hero'), info.map)

  const body = el('div', 'deploy-body')
  const kicker = el(
    'div',
    'kicker',
    mission
      ? 'Missione ' + two(mission.id) + ' / ' + two(missions.length) + '   ·   ' + sector.name
      : 'Arena   ·   Settore ' + two(maps.indexOf(info.map) + 1) + ' / ' + sector.type,
  )
  const title = el('h2', '', mission ? mission.name : sector.name)
  const rule = el('div', 'deploy-rule')
  const swatch = el('span', 'deploy-swatch')
  const ruleText = el('div')
  ruleText.append(
    el('span', 'meta', element ? 'Elemento · ' + element.name : 'Settore · ' + sector.type),
    el('p', '', element ? element.effect : sector.info),
  )
  rule.append(swatch, ruleText)

  const meter = el('div', 'deploy-meter')
  const phase = el('span', 'deploy-phase meta', 'Apertura del canale')
  const pct = el('span', 'deploy-pct meta', '0%')
  const track = el('div', 'deploy-track')
  track.setAttribute('role', 'progressbar')
  track.ariaLabel = 'Preparazione del settore'
  track.setAttribute('aria-valuemin', '0')
  track.setAttribute('aria-valuemax', '100')
  track.setAttribute('aria-valuenow', '0')
  const fill = el('i', 'deploy-fill')
  const creep = el('i', 'deploy-creep')
  track.append(creep, fill, el('i', 'deploy-scan'))
  meter.append(phase, pct, track)

  const tip = el('p', 'deploy-tip')
  tip.append(el('span', 'meta', 'Consiglio'), tips[tipIndex++ % tips.length]!)
  const squad = info.squad && info.squad > 1 ? el('span', 'deploy-squad meta', 'Squadra · ' + info.squad) : ''
  body.append(kicker, title, rule, meter, tip)
  if (squad) body.prepend(squad)
  card.append(...doors, hero, body, el('div', 'deploy-chevrons'))
  card.ariaLabel = 'Schieramento: ' + title.textContent

  let shown = 0,
    removed = false
  function set(fraction: number, label?: string) {
    if (removed) return
    const f = Math.max(shown, Math.min(1, fraction))
    if (label && phase.textContent !== label) phase.textContent = label
    if (f === shown && fraction < 1) return
    shown = f
    fill.style.transform = `scaleX(${f})`
    // A ghost bar creeps ahead on the compositor while the main thread is busy.
    creep.style.transform = `scaleX(${f})`
    creep.getAnimations().forEach((a) => a.cancel())
    if (f < 1 && !reducedMotion.matches)
      creep.animate([{ transform: `scaleX(${f})` }, { transform: `scaleX(${f + (1 - f) * 0.7})` }], {
        duration: 4200,
        easing: 'cubic-bezier(0.1, 0.6, 0.3, 1)',
        fill: 'forwards',
      })
    const value = String(Math.round(f * 100))
    pct.textContent = value + '%'
    track.setAttribute('aria-valuenow', value)
  }
  // A dialog opened in the top layer (the intro scene, a lobby update) must stay under the card.
  const raise = new MutationObserver(() => {
    if (removed || !card.matches(':popover-open')) return
    if (!document.querySelector('dialog[open]')) return
    card.hidePopover()
    card.showPopover()
  })
  raise.observe(document.body, { subtree: true, attributeFilter: ['open'] })
  function remove() {
    if (removed) return
    removed = true
    raise.disconnect()
    if (card.isConnected && card.matches(':popover-open')) card.hidePopover()
    card.remove()
  }
  function show() {
    info.leave?.()
    document.body.append(card)
    card.showPopover()
  }
  const transition = navigate(show, 'deploy')
  const shownPromise = (async () => {
    if (transition) await transition.updateCallbackDone.catch(() => {})
    await settled()
    await painted()
  })()
  set(0.04)

  return {
    progress: set,
    shown: shownPromise,
    cancel: remove,
    async reveal() {
      if (removed) return
      await shownPromise
      if (removed) return
      set(1, 'Pronto')
      // A scene dialog may have opened in the top layer since: stay above it.
      card.hidePopover()
      card.showPopover()
      card.classList.add('revealing')
      if (reducedMotion.matches) {
        await card.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).finished
        return remove()
      }
      const ease = 'cubic-bezier(0.7, 0, 0.25, 1)'
      const parts = [
        body.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(1.03)' }], {
          duration: 160,
          fill: 'forwards',
        }),
        hero.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }),
        doors[0]!.animate([{ transform: 'none' }, { transform: 'translateY(-101%)' }], {
          duration: 420,
          delay: 110,
          easing: ease,
          fill: 'forwards',
        }),
        doors[1]!.animate([{ transform: 'none' }, { transform: 'translateY(101%)' }], {
          duration: 420,
          delay: 110,
          easing: ease,
          fill: 'forwards',
        }),
      ]
      await Promise.all(parts.map((a) => a.finished.catch(() => {})))
      remove()
    },
  }
}
