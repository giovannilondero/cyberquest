import { guardian as specialGuardian, guardianNames } from '../sim/guardians.ts'
import { evolved, evolutions } from '../sim/evolution.ts'
import { weaponIcon } from './weapon.ts'
import { bindings, coach, convertibleShots, type Device } from './coaching.ts'
import { el, button, icon } from './elements.ts'
import { arsenal, sectors } from './labels.ts'
import { gunAt, type Biome, type Player, type View } from '../game.ts'
import type { World } from '../render/world.ts'
import type { Input } from '../input.ts'
import type { Expedition, Mission, Objective } from '../mission.ts'
import { elements, getMission } from '../campaign.ts'
import { readProfile } from '../profile.ts'
import { radar } from './radar.ts'
import { sight } from './reticle.ts'
import { type Navigation, type Trail, events, goals, objectiveColor } from './navigation.ts'
import { combatButton } from './hud/press.ts'
import { painter } from './hud/paint.ts'
import { markers, gearNames } from './hud/markers.ts'
import { feedback } from './hud/feedback.ts'
import { gauges, halo, type Gauges } from './hud/gauges.ts'
import { guardianBar } from './hud/boss.ts'
import { veil } from './hud/veil.ts'
import { hudPrefs } from './hud/prefs.ts'
import { flag, fraction, ghostTrail, hide, meterFrame, meters, pulse, text } from './hud/dom.ts'
import './hud/visor.css'

const stages = {
  explore: 'Completa gli obiettivi',
  hunt: 'Caccia · raggiungi il boss',
  boss: 'Abbatti il boss',
} as const
/** The entrance choreography runs once per mission, then the classes go. */
const ENTRANCE_MS = 900
const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
const opacities = Array.from({ length: 21 }, (_, i) => String(i / 20))

function bar(parent: HTMLElement, cls = 'bar') {
  const track = el('div', cls)
  const amount = el('div')
  track.append(amount)
  parent.append(track)
  return fraction(amount)
}
export function timeLabel(ticks: number) {
  const seconds = Math.floor(ticks / 60)
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
}
/** Strings that change at most once a second or on events, rebuilt only then. */
function cached<T>(format: (value: T) => string) {
  let last: T | undefined,
    value = ''
  return (next: T) => {
    if (next !== last) {
      last = next
      value = format(next)
    }
    return value
  }
}

export function hud(
  root: HTMLElement,
  world: World,
  controls: Input,
  map: Biome,
  pause: () => void,
  online: boolean,
  inventory: () => void,
  novice: boolean,
  nav: Navigation | undefined,
  openMap: () => void,
) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const stored = readProfile()
  hudPrefs.numbers = stored.numbers !== false
  hudPrefs.haptics = stored.shake
  const top = el('div', 'status')
  const level = el('strong'),
    wave = el('span', 'meta')
  top.append(level, wave)
  const squad = el('span', 'meta squad')
  if (online) top.append(squad)
  const zone = el('div', 'zone')
  const timer = el('span', 'meta')
  const menu = button('', pause, 'tool', 'pause')
  menu.ariaLabel = 'Menu di gioco'
  const bag = button('', inventory, 'tool bag', 'box')
  const count = el('b')
  bag.append(el('kbd', '', 'I'), count)
  bag.title = 'Inventario [I]'
  zone.append(timer, bag, menu)

  // Vitals: integrity with a ghost trail, condition line, XP and credits.
  const life = el('div', 'health')
  const health = el('strong'),
    ceiling = el('small'),
    kills = el('span', 'meta')
  const label = el('div', 'actions')
  label.append(icon('shield'), health, ceiling, kills)
  const integrity = el('div', 'bar integrity')
  const ghost = el('div', 'ghost')
  const hpFill = el('div', 'fill')
  integrity.append(ghost, hpFill)
  const condition = el('span', 'condition')
  condition.hidden = true
  life.append(label, integrity, condition)
  const hp = fraction(hpFill)
  const trail = ghostTrail(ghost)
  const hit = pulse(life, 'hit-a', 'hit-b')
  const critical = flag(life, 'critical')
  const downed = flag(life, 'downed')
  const combo = el('div', 'combo')
  life.append(combo)

  const guns = el('div', 'guns')
  const slots = [0, 1, 2, 3].map((i) => {
    const slot = combatButton(() => controls.weapon(i), 'slot')
    const name = el('span')
    let selected: boolean | undefined,
      gun: number | undefined,
      upgraded = false,
      started = 0
    slot.append(el('kbd', '', String(i + 1)), name)
    const charge = el('i', 'reload')
    slot.append(charge)
    guns.append(slot)
    const sweep = fraction(charge)
    const cycling = flag(slot, 'cycling')
    const ready = pulse(slot, 'ready-a', 'ready-b')
    return (id: number, active: boolean, evo: boolean, cooldown: number, now: number) => {
      sweep(1 - cooldown)
      const busy = cooldown > 0
      cycling(busy)
      if (busy && !started) started = now
      else if (!busy && started) {
        // Only long cycles earn a flash: a minigun would strobe otherwise.
        if (now - started > 450 && id >= 0) ready()
        started = 0
      }
      if (selected !== active) {
        slot.setAttribute('aria-pressed', String(active))
        slot.classList.toggle('active', active)
        selected = active
      }
      if (id === gun && upgraded === evo) return
      upgraded = evo
      gun = id
      const empty = id < 0
      slot.classList.toggle('evolved', evo)
      slot.classList.toggle('empty', empty)
      slot.title = empty
        ? 'Seleziona lo slot per la prossima arma raccolta'
        : (evo ? evolutions[id]!.effect + ' ' : '') + 'Seleziona lo slot per l’inventario'
      const label = empty ? 'Vuoto' : evo ? evolutions[id]!.name : (arsenal[id] ?? 'Arma ' + (id + 1))
      slot.querySelector('svg')?.remove()
      if (!empty) name.before(weaponIcon(id))
      text(name, label)
      slot.ariaLabel = i + 1 + ' ' + (empty ? 'Slot vuoto' : label)
    }
  })
  const skills = el('div', 'skills')
  // Single-use gadget: kept outside `.ability` so Breccia stays the last ability.
  const gadget = combatButton(controls.gear, 'gadget', 'tool')
  const gadgetName = el('span')
  gadget.append(el('kbd', '', 'F'), gadgetName)
  gadget.hidden = true
  skills.append(gadget)
  const gadgetReady = flag(gadget, 'ready')
  const gadgetFlash = pulse(gadget, 'got-a', 'got-b')
  let gadgetHeld: string | undefined = ''
  function ability(name: string, key: string, action: () => void) {
    const btn = combatButton(action, 'ability')
    btn.append(el('kbd', '', key), el('span', '', name))
    const fill = bar(btn)
    skills.append(btn)
    const ready = flag(btn, 'ready')
    return {
      btn,
      update(progress: number) {
        fill(progress)
        ready(progress >= 1)
      },
    }
  }
  const dash = ability('Scatto', 'Spazio', controls.dash)
  const dashButton = dash.btn
  const beats = el('span', 'echo-meter')
  beats.setAttribute('aria-hidden', 'true')
  beats.append(el('i'), el('i'), el('i'))
  dashButton.append(beats)
  dashButton.title =
    'Scatta contro un proiettile per respingerlo. Ogni tre scatti perfetti ottieni una Breccia gratuita.'
  const echo = el('div', 'echo-feedback')
  echo.setAttribute('role', 'status')
  echo.hidden = true
  const echoHidden = hide(echo)
  let counters = 0,
    echoEnd = 0,
    shownBeats = -1
  function rhythm(p: Player, tick: number) {
    // Read the cumulative count so missed render frames never swallow a counter.
    const total = p.echoes ?? 0
    const complete = total % 3 === 0
    if (total !== counters) {
      counters = total
      echoEnd = tick + 63
      text(echo, complete ? 'Tre colpi  ·  Breccia gratuita' : 'Scatto perfetto  ·  ' + (total % 3) + '/3')
      echo.classList.toggle('complete', complete)
    }
    echoHidden(tick >= echoEnd || p.hp <= 0)
    const charge = complete && !echo.hidden ? 3 : total % 3
    if (charge === shownBeats) return
    shownBeats = charge
    dashButton.setAttribute('aria-description', 'Tre colpi · ' + charge + ' su 3. ' + dashButton.title)
    for (let i = 0; i < 3; i++) beats.children[i]!.classList.toggle('lit', i < charge)
  }
  const breach = ability('Breccia', 'E', controls.hack)
  const targets = el('span', 'pulse-count')
  targets.hidden = true
  targets.setAttribute('aria-hidden', 'true')
  breach.btn.append(targets)
  breach.btn.title = 'Il numero indica quanti proiettili puoi convertire con la Breccia.'
  const targetsHidden = hide(targets)
  const tips = el('div', 'tips meta')
  const tipsHidden = hide(tips)
  // Campaign widgets, hidden in the classic mode.
  const brief = el('div', 'brief')
  const element = el('span', 'element')
  const stage = el('span', 'meta')
  brief.append(element, stage)
  brief.hidden = true
  top.append(brief)
  const xp = el('div', 'xp')
  // Kept as one `.credits` line so it reads "Lv 2 · XP 40/120 · 35 cr" as before.
  const credits = el('span', 'credits')
  const levelLabel = el('span'),
    xpLabel = el('span'),
    wallet = el('span', 'wallet')
  credits.append(levelLabel, ' · ', xpLabel, ' · ', wallet)
  const xpFill = bar(xp)
  xp.prepend(credits)
  xp.hidden = true
  life.append(xp)
  const earned = flag(xp, 'earned')
  const flare = pulse(xp, 'flare-a', 'flare-b')
  const tickUp = pulse(wallet, 'gain-a', 'gain-b')
  const chart = el('div', 'radar')
  const mapButton = button('', openMap, 'radar-toggle')
  const draw = radar(mapButton)
  const key = el('span', 'map-key')
  key.append(icon('expand'), el('kbd', '', 'M'))
  mapButton.append(key)
  mapButton.ariaLabel = 'Apri mappa tattica'
  const pin = el('span', 'route-pin')
  const bonus = el('span', 'event-bonus')
  let route: Trail | undefined
  chart.append(mapButton, pin)
  const list = el('ol', 'objectives')
  chart.append(list, bonus)
  chart.hidden = true
  const prompt = el('div', 'prompt')
  prompt.hidden = true
  const promptHidden = hide(prompt)
  const alert = el('div', 'alert')
  const dots = el('canvas', 'markers')
  dots.setAttribute('aria-hidden', 'true')
  const paint = painter(dots)
  const overlay = markers(world, paint, nav)
  root.append(dots, alert, top, zone, chart, life, guns, skills, tips, prompt)
  const guardian = guardianBar(root)
  root.append(echo)
  guardian.describe(sectors[map].boss, sectors[map].name + '  ·  ' + sectors[map].type)
  const fx = feedback(world, combo, reduced)
  // Readiness arcs: on the reticle with a mouse, around the cyborg otherwise.
  const ring = halo(root)
  let sightRing: Gauges | undefined
  let sightHost: SVGSVGElement | undefined
  const panels = veil([top, zone, chart, life, guns, skills, guardian.boss])
  const lesson = coach()
  let previousDevice: Device | undefined
  let keys = bindings[controls.activity.device]
  function updateDevice(device: Device) {
    if (device === previousDevice) return
    previousDevice = device
    keys = bindings[device]
    for (const [btn, label] of [
      [bag, keys.bag],
      [gadget, keys.gear],
      [dash.btn, keys.dash],
      [breach.btn, keys.hack],
    ] as const) {
      const shortcut = btn.querySelector('kbd')!
      shortcut.hidden = device === 'touch'
      text(shortcut, label)
    }
    bag.title = 'Inventario · ' + keys.bag
    const mapKey = key.querySelector('kbd')!
    mapKey.hidden = device === 'touch'
    text(mapKey, device === 'gamepad' ? '↑' : 'M')
    mapButton.title = 'Mappa tattica' + (device === 'touch' ? '' : ' · ' + mapKey.textContent)
    root.dataset.device = device
  }
  let mission: Mission | undefined
  const rows: {
    row: HTMLLIElement
    name: HTMLElement
    value: HTMLElement
    fill: (v: number) => void
    done: boolean
    pct: number
    kind: string
  }[] = []
  function objectives(entries: Objective[]) {
    while (rows.length < entries.length) {
      const row = el('li')
      const name = el('span'),
        value = el('b'),
        meter = el('i')
      row.append(name, value, meter)
      list.append(row)
      rows.push({ row, name, value, fill: fraction(meter), done: false, pct: -1, kind: '' })
    }
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!
      const o = entries[i]
      if (r.row.hidden !== !o) r.row.hidden = !o
      if (!o) continue
      if (r.kind !== o.kind) {
        r.kind = o.kind
        r.row.style.setProperty('--goal', objectiveColor[o.kind])
        text(r.name, goals[o.kind].name)
      }
      const done = o.progress >= 1
      const pct = Math.floor(o.progress * 100)
      if (pct === r.pct && done === r.done) continue
      if (done && !r.done && r.pct >= 0) r.row.classList.add('ticked')
      r.pct = pct
      r.done = done
      r.row.classList.toggle('done', done)
      r.fill(o.progress)
      text(r.value, done ? '✓' : pct + '%')
    }
  }
  // Short contextual hint for whatever the pilot stands next to.
  function context(e: Expedition, p: Player) {
    if (p.hp <= 0) return ''
    for (const h of e.hazards)
      if (near(h, p) < h.radius)
        return h.kind === 'storm' ? 'Fulmine in arrivo  ·  esci dal cerchio' : 'Incendio  ·  lascia la zona'
    if (p.poison)
      return (
        'Veleno  ·  ' + p.poison + ' s' + (p.gear === 'medkit' ? '  ·  ' + keys.gear + ' per curarti' : '')
      )
    for (const o of e.objectives) {
      if (o.progress >= 1) continue
      const goal = goals[o.kind]
      if (goal.radius && near(o, p) < goal.radius) {
        const seconds = Math.ceil((1 - o.progress) * (o.kind === 'hack' ? 3 : 10) * 10) / 10
        return (
          (o.kind === 'hack' ? 'Accesso automatico' : 'Difesa') +
          '  ·  Resta nel cerchio  ' +
          seconds.toFixed(1).replace('.', ',') +
          ' s'
        )
      }
    }
    const site = e.incident
    if (site && e.stage !== 'boss') {
      const inside = near(site, p) <= 4
      if (site.state === 'waiting' && near(site, p) < 10)
        return (
          (inside
            ? site.link
              ? 'Collegamento ' + Math.floor(site.link * 100) + '%'
              : 'Fermati 1 s'
            : 'Evento facoltativo') +
          ' · ' +
          events[site.kind].short
        )
      if (site.state === 'active') {
        if (e.stage === 'hunt' && near(e.boss, p) < 13 && online)
          return 'Evento in corso · Riunitevi qui per abbandonarlo'
        const task =
          site.kind === 'convoy'
            ? Math.round(site.progress * 5) + '/5 KO entro 16 m'
            : (inside
                ? site.kind === 'storm'
                  ? 'Schiva i fulmini'
                  : 'Mantieni la posizione'
                : 'Torna nel cerchio') +
              ' · ' +
              Math.floor(site.progress * 100) +
              '%'
        return task + ' · ' + site.seconds + ' s'
      }
    }
    for (const o of e.objectives) {
      if (o.progress >= 1) continue
      if (o.kind === 'destroy' && near(o, p) <= 16) return 'Bersaglio  ·  spara per distruggerlo'
    }
    for (const g of e.gates)
      if (g.hp > 0 && near(g, p) <= 12) return 'Cancello sbarrato  ·  spara per aprirlo'
    if (p.gear)
      for (const d of e.drops)
        if (d.kind !== 'credits' && near(d, p) <= 6)
          return gearNames[p.gear] + '  ·  ' + keys.gear + ' per usare o scambiare sul posto'
    if (e.stage === 'hunt') return 'Obiettivi completati  ·  raggiungi il boss'
    return ''
  }

  // Per-tick text, rebuilt only when its inputs change.
  const timeText = cached(timeLabel)
  const healthText = cached((n: number) => String(n))
  const ceilingText = cached((n: number) => '/ ' + n)
  const killText = cached((n: number) => n + ' KO')
  let classicLevel = -1,
    classicKills = -1
  const levelText = cached((n: number) => 'Lv ' + n)
  const walletText = cached((n: number) => n + ' cr')
  const squadText = cached((n: number) => 'Squadra · ' + n + '/4')
  const reviveText = cached((n: number) => 'A terra  ·  rianimazione ' + n + '%')
  const tipText = cached((n: number) => 'In attesa di rianimazione  ' + n + '%')
  let lastStage = '',
    lastDone = -1,
    lastWave = -1,
    lastRemaining = -1,
    lastXp = -1,
    lastNext = -1,
    lastLevel = -1,
    lastMaxed = false,
    lastHp = -1,
    lastAlert = -1,
    shownCredits = -1,
    targetCredits = 0,
    creditClock = 0,
    creditStep = 0,
    lastShots = -1,
    lastBag = -1,
    lastHint = '',
    tickShown = -1,
    tickCollected = -1,
    entered = 0,
    hapticAt = 0,
    radarTick = -1,
    slowTick = -1,
    slowStage = '',
    slowPin: string | undefined
  let previous: View | undefined, shownView: View | undefined

  function ingest(view: View, p: Player, now: number) {
    fx.ingest(view, previous, p.id, now, hudPrefs.numbers)
    if (hudPrefs.haptics && previousDevice === 'touch' && now - hapticAt > 120) {
      for (const e of view.events) {
        if (e.playerId !== p.id || (e.kind !== 'hurt' && e.kind !== 'dash')) continue
        hapticAt = now
        navigator.vibrate?.(e.kind === 'hurt' ? 28 : 12)
        break
      }
    }
    previous = view
  }

  function vitals(p: Player, campaign: boolean, now: number, tick: number) {
    const value = Math.ceil(p.hp)
    if (value !== lastHp) {
      if (value < lastHp && lastHp >= 0) hit()
      lastHp = value
      text(health, healthText(value))
    }
    text(ceiling, ceilingText(p.maxHp))
    if (campaign) text(kills, killText(p.kills))
    else {
      const lv = p.upgrades.length + 1
      if (lv !== classicLevel || p.kills !== classicKills) {
        classicLevel = lv
        classicKills = p.kills
        text(kills, 'Lv ' + lv + ' · ' + p.kills + ' KO')
      }
    }
    const down = p.hp <= 0
    const low = !down && p.hp < p.maxHp * 0.25
    critical(low)
    downed(down)
    if (down) {
      hp(p.revive)
      trail(p.revive, now, true)
      text(condition, reviveText(Math.round(p.revive * 100)))
    } else {
      hp(p.hp / p.maxHp)
      trail(p.hp / p.maxHp, now, reduced.matches)
      if (low) text(condition, 'Integrità critica')
    }
    if (condition.hidden !== !(down || low)) condition.hidden = !(down || low)
    const alertLevel = Math.round(Math.max(p.flash * 0.9, low ? 0.23 : 0) * 20)
    if (alertLevel !== lastAlert && (meters.open || lastAlert < 0)) {
      lastAlert = alertLevel
      alert.style.opacity = opacities[alertLevel]!
    }
    fx.streak(p, tick)
  }

  function campaignWidgets(view: View, e: Expedition, active: Mission, p: Player, now: number) {
    const info = elements[active.element]
    if (lastStage === '') {
      text(level, 'M' + String(active.id).padStart(2, '0') + ' · ' + active.name)
      text(element, info.name)
      element.style.setProperty('--element', info.color)
      element.title = info.effect
    }
    let done = 0
    for (const o of e.objectives) if (o.progress >= 1) done++
    if (e.stage !== lastStage || done !== lastDone) {
      lastStage = e.stage
      lastDone = done
      text(
        stage,
        e.stage === 'explore' ? stages.explore + ' · ' + done + '/' + e.objectives.length : stages[e.stage],
      )
    }
    const maxed = e.level >= 10
    if (e.level !== lastLevel) {
      if (lastLevel > 0 && e.level > lastLevel) flare()
      lastLevel = e.level
      text(levelLabel, levelText(e.level))
    }
    if (e.xp !== lastXp || e.nextXp !== lastNext || maxed !== lastMaxed) {
      const ready = !maxed && e.xp >= e.nextXp
      if (ready && !(lastXp >= lastNext) && lastXp >= 0) flare()
      lastXp = e.xp
      lastNext = e.nextXp
      lastMaxed = maxed
      text(xpLabel, maxed ? 'MAX' : ready ? 'Potenziamento pronto' : 'XP ' + e.xp + '/' + e.nextXp)
      earned(ready)
      xpFill(e.nextXp > 0 ? e.xp / e.nextXp : 0)
    }
    // Credits count up to the new balance instead of jumping.
    const cr = p.credits ?? 0
    if (shownCredits < 0) shownCredits = targetCredits = cr
    if (cr !== targetCredits) {
      if (cr > targetCredits) tickUp()
      targetCredits = cr
      creditClock = now
    }
    // About twelve steps a second: each one relays out the line.
    if (shownCredits !== targetCredits && now - creditStep >= 80) {
      creditStep = now
      const step = Math.max(
        1,
        Math.ceil(Math.abs(targetCredits - shownCredits) * Math.min(1, (now - creditClock) / 400)),
      )
      shownCredits = reduced.matches
        ? targetCredits
        : shownCredits < targetCredits
          ? Math.min(targetCredits, shownCredits + step)
          : Math.max(targetCredits, shownCredits - step)
    }
    text(wallet, walletText(shownCredits))
    const gear = p.gear
    if (gear !== gadgetHeld) {
      if (gear && gadgetHeld !== '') gadgetFlash()
      gadgetHeld = gear
      text(gadgetName, gear ? gearNames[gear] : 'Nessun gadget')
      gadget.disabled = !gear
    }
    gadgetReady(!!gear)
    const gadgetLabel = keys.gear + ' ' + (gear ? gearNames[gear] : 'Nessun gadget')
    if (gadget.ariaLabel !== gadgetLabel) gadget.ariaLabel = gadgetLabel
    objectives(e.objectives)
    // Route and hint read a few metres or tenths of a second: 10 Hz is plenty.
    const slow =
      view.tick - slowTick >= 6 || view.tick < slowTick || e.stage !== slowStage || nav?.pinned !== slowPin
    if (slow) {
      slowTick = view.tick
      slowStage = e.stage
      slowPin = nav?.pinned
      route = nav?.current(e, p)
    }
    const blocked = e.stage === 'boss' || p.hp <= 0
    if (mapButton.disabled !== blocked) mapButton.disabled = key.hidden = blocked
    const pinned = !!nav?.pinned && !!route
    if (pin.hidden !== !pinned) pin.hidden = !pinned
    if (pinned && route) {
      if (pin.style.color !== route.target.color) pin.style.color = route.target.color
      text(pin, '▸ ' + route.target.letter + ' · ' + route.metres + ' m')
    }
    const site = e.incident
    const showBonus = !!site && (site.state === 'won' || site.state === 'active')
    if (bonus.hidden !== !showBonus) bonus.hidden = !showBonus
    if (site && showBonus) {
      bonus.classList.toggle('earned', site.state === 'won')
      text(
        bonus,
        site.state === 'won'
          ? '✓ ' + events[site.kind].short
          : '? ' + Math.floor(site.progress * 100) + '% · ' + site.seconds + ' s',
      )
    }
    // The minimap redraws at 20 Hz: dots crawl, nobody reads them at 60.
    if (view.tick - radarTick >= 3 || view.tick < radarTick) {
      radarTick = view.tick
      draw(active, e, view.players, view.enemies, p, view.tick, route, !!nav?.hasVault)
    }
    const hint = slow ? context(e, p) : lastHint
    if (hint !== lastHint) {
      lastHint = hint
      promptHidden(!hint)
      text(prompt, hint)
    }
  }

  /** DOM state that only changes when the simulation advances. */
  function tickUpdate(view: View, p: Player, now: number) {
    const { device, moved, fired } = controls.activity
    updateDevice(device)
    const e = view.expedition
    if (e && mission?.id !== e.mission) {
      mission = getMission(e.mission)
      const kind = specialGuardian(mission.id)
      const name = kind ? guardianNames[kind] : sectors[map].boss
      guardian.describe(
        name,
        'M' +
          String(mission.id).padStart(2, '0') +
          '  ·  ' +
          mission.name +
          '  ·  ' +
          elements[mission.element].name,
      )
    }
    const active = e ? mission : undefined
    const campaign = !!active
    if (brief.hidden === campaign) brief.hidden = xp.hidden = chart.hidden = gadget.hidden = !campaign
    if (e && active) campaignWidgets(view, e, active, p, now)
    else {
      text(level, sectors[map].name)
      promptHidden(true)
      lastHint = ''
    }
    if (online) text(squad, squadText(view.players.length))
    if (wave.hidden !== campaign) wave.hidden = campaign
    if (view.tick === 0) text(wave, 'Sincronizzazione…')
    else if (view.wave !== lastWave || view.remaining !== lastRemaining) {
      lastWave = view.wave
      lastRemaining = view.remaining
      text(
        wave,
        'Ondata 0' +
          view.wave +
          ' / 04   ·   ' +
          view.remaining +
          (view.remaining === 1 ? ' ostile' : ' ostili'),
      )
    }
    text(timer, timeText(view.tick))
    vitals(p, campaign, now, view.tick)
    rhythm(p, view.tick)
    dash.update(p.dash)
    breach.update(p.breach)
    const shots = convertibleShots(view, p)
    if (shots !== lastShots) {
      lastShots = shots
      targetsHidden(shots === 0)
      if (shots) text(targets, String(shots))
    }
    const n = p.reserve?.length ?? 0
    if (bag.disabled !== p.hp <= 0) bag.disabled = p.hp <= 0
    if (n !== lastBag) {
      lastBag = n
      count.hidden = n === 0
      text(count, String(n))
      bag.ariaLabel = 'Inventario · ' + n + ' in riserva'
    }
    for (let i = 0; i < 4; i++) {
      const gun = gunAt(p.loadout, i)
      slots[i]!(gun, p.weapon === i, evolved(gun, p.upgrades), p.recharge?.[i] ?? 0, now)
    }
    const boss = findBoss(view)
    guardian.update(boss, now, reduced.matches, text)
    const busy = !prompt.hidden || !echo.hidden || !!boss
    const tip =
      p.hp <= 0
        ? tipText(Math.round(p.revive * 100))
        : novice
          ? lesson(view, p, device, moved, fired, busy)
          : ''
    tipsHidden(!tip)
    text(tips, tip)
  }

  function display(view: View, p: Player) {
    const now = performance.now()
    meterFrame(view.tick)
    // Layout reads come first, before this frame writes anything.
    panels.measure()
    if (!entered) {
      entered = now
      if (!reduced.matches) root.classList.add('hud-enter')
    } else if (entered > 0 && now - entered > ENTRANCE_MS) {
      entered = -1
      root.classList.remove('hud-enter')
      panels.invalidate()
    }
    // The session presents one pooled view object for every frame: the tick tells a new one.
    if (view !== shownView || view.tick !== tickShown) {
      shownView = view
      // Events reach `collect` on every tick; read them here only when the
      // session does not feed this HUD tick by tick (tests, benchmarks).
      if (view.tick !== tickCollected && view.tick !== tickShown) ingest(view, p, now)
      tickShown = view.tick
      tickUpdate(view, p, now)
    } else guardian.update(findBoss(view), now, reduced.matches, text)
    // Time-based layers: every frame.
    const mouse = previousDevice === 'keyboard' && sight.shown
    if (sight.svg !== sightHost) {
      sightHost = sight.svg
      sightRing = sightHost ? gauges(sightHost, 32) : undefined
    }
    const cycle = p.recharge?.[p.weapon] ?? 0
    const alive = p.hp > 0
    sightRing?.show(mouse && alive)
    sightRing?.update(p, cycle)
    ring.show(!mouse && alive)
    const self = world.project(p.x, 1, p.z)
    const sx = self.x,
      sy = self.y
    if (!mouse && alive) {
      ring.move(sx, sy)
      ring.update(p, cycle)
    }
    overlay.draw(view, p, route, {
      radar: !chart.hidden,
      stacked: !prompt.hidden || !tips.hidden,
      online,
    })
    fx.draw(paint, p, now)
    // The touch aim pip is not where the player looks: only a mouse sight veils panels.
    panels.update(sx, sy, mouse ? sight.x : NaN, mouse ? sight.y : NaN)
  }
  function findBoss(view: View) {
    for (const b of view.enemies) if (b.kind === 'boss') return b
    return undefined
  }
  return Object.assign(display, {
    /** Feed every simulated tick, including ones never displayed, to the combat feedback. */
    collect(view: View, id: number) {
      tickCollected = view.tick
      for (const p of view.players) if (p.id === id) ingest(view, p, performance.now())
    },
  })
}
