import './guide.css'
import { button, el, get, icon, notify } from './elements.ts'
import { parseName } from '../net/protocol.ts'
import type { Profile } from '../profile.ts'

const panel = get<HTMLDialogElement>('panel')
export function openPanel(
  title: string,
  kicker: string,
  back: (() => void) | null,
  cls = '',
  backLabel = 'Indietro',
) {
  const section = el('section', 'sheet ' + cls)
  // Built inside a View Transition: the transition animates it, not its own entrance.
  if (document.documentElement.dataset.nav) section.classList.add('captured')
  const head = el('div', 'sheet-head')
  const heading = el('h2', '', title)
  heading.id = 'heading'
  const top = el('div')
  top.append(el('div', 'kicker', kicker), heading)
  head.append(top)
  if (back) head.append(button(backLabel, back, 'flat', 'back'))
  section.append(head)
  panel.replaceChildren(section)
  panel.oncancel = (e) => {
    e.preventDefault()
    back?.()
  }
  panel.onkeydown = null
  if (!panel.open) panel.showModal()
  else section.querySelector('button')?.focus()
  panel.scrollTop = 0
  return section
}
export function closePanel() {
  panel.close()
}
export function action(text: string, doIt: () => void) {
  const primary = button(text, doIt, 'row primary', 'play')
  primary.append(icon('next'))
  return primary
}
export function promptName(profile: Profile, back: () => void) {
  const section = openPanel('Profilo hacker', 'Terminale locale', back)
  const input = el('input')
  input.value = profile.name
  input.maxLength = 16
  input.setAttribute('autocomplete', 'nickname')
  const label = el('label', 'field', 'Nome in partita')
  label.append(input)
  const form = el('form', 'stack')
  const stats = el('div', 'summary')
  for (const [text, value] of [
    ['Partite', profile.runs],
    ['Vittorie', profile.wins],
    ['Uccisioni', profile.kills],
    ['Record', profile.best],
  ] as const) {
    if (value >= 1_000_000) stats.classList.add('long-totals')
    const cell = el('div', 'meta', text)
    cell.append(el('strong', '', String(value)))
    stats.append(cell)
  }
  const submit = button('Salva profilo', () => {}, 'row primary', 'check')
  submit.type = 'submit'
  form.onsubmit = (e) => {
    e.preventDefault()
    const name = parseName(input.value)
    if (!name) {
      notify('Inserisci un nome valido.')
      input.focus()
      return
    }
    profile.name = name
    back()
  }
  form.append(label, stats, submit)
  section.append(form)
  input.select()
}
export function settings(profile: Profile, changed: () => void, back: () => void) {
  const section = openPanel('Impostazioni', 'Preferenze locali', back)
  for (const [key, text] of [
    ['music', 'Musica'],
    ['sfx', 'Effetti sonori'],
  ] as const) {
    const label = el('label', 'option', text)
    const range = el('input')
    range.type = 'range'
    range.value = String(Math.round(profile[key] * 100))
    range.setAttribute('aria-label', text)
    const value = el('span', 'meta', range.value + '%')
    range.oninput = () => {
      profile[key] = Number(range.value) / 100
      profile.muted = false
      value.textContent = range.value + '%'
      changed()
    }
    label.append(range, value)
    section.append(label)
  }
  const quality = el('label', 'option', 'Grafica')
  const select = el('select')
  const levels = ['auto', 'high', 'low'] as const
  for (const [i, name] of ['Automatica', 'Alta', 'Prestazioni'].entries())
    select.add(new Option(name, levels[i]))
  select.value = profile.quality
  select.onchange = () => {
    profile.quality = levels[select.selectedIndex] ?? 'auto'
    changed()
  }
  quality.append(select)
  const view = el('label', 'option', 'Zoom di gioco')
  const zoom = el('input')
  zoom.type = 'range'
  zoom.min = '90'
  zoom.max = '130'
  zoom.step = '5'
  zoom.value = String(profile.zoom)
  zoom.setAttribute('aria-label', 'Zoom di gioco')
  const scale = el('span', 'meta', zoom.value + '%')
  zoom.oninput = () => {
    profile.zoom = zoom.valueAsNumber
    scale.textContent = zoom.value + '%'
    changed()
  }
  view.append(zoom, scale)
  const shake = el('label', 'option', 'Vibrazione camera')
  const toggle = el('input')
  toggle.type = 'checkbox'
  toggle.checked = profile.shake
  toggle.onchange = () => {
    profile.shake = toggle.checked
    changed()
  }
  shake.append(toggle)
  const scenes = el('label', 'option', 'Scene della campagna')
  const play = el('input')
  play.type = 'checkbox'
  play.checked = profile.scenes
  play.onchange = () => {
    profile.scenes = play.checked
    changed()
  }
  scenes.append(play)
  const numbers = el('label', 'option', 'Numeri di danno')
  const damage = el('input')
  damage.type = 'checkbox'
  damage.checked = profile.numbers !== false
  damage.onchange = () => {
    profile.numbers = damage.checked
    changed()
  }
  numbers.append(damage)
  section.append(
    quality,
    view,
    shake,
    numbers,
    scenes,
    el('p', 'muted', 'La qualità grafica si applica alla prossima partita.'),
    button('Fatto', back, 'row primary', 'check'),
  )
}
export function help(back: () => void) {
  const section = openPanel('Comandi', 'Guida del pilota', back, 'guide-sheet')
  section.append(
    el(
      'p',
      'guide-intro',
      'Per raggiungere il guardiano, completa gli obiettivi in campagna o supera tre ondate in Arena. Quando alza lo scudo, punta ai rinforzi.',
    ),
  )
  type Scheme = {
    id: string
    label: string
    bindings: readonly (readonly [string, ...string[]])[]
    note: string
  }
  const schemes: readonly Scheme[] = [
    {
      id: 'keyboard',
      label: 'Tastiera',
      bindings: [
        ['Movimento', 'W A S D'],
        ['Mira e fuoco', 'Mouse + clic sx', 'Frecce'],
        ['Seleziona slot', '1–4', 'Rotella'],
        ['Scatto', 'Spazio', 'Maiusc'],
        ['Breccia', 'E', 'Clic destro'],
        ['Strumento', 'F'],
        ['Inventario', 'I'],
        ['Mappa tattica', 'M'],
        ['Pausa / menu', 'Esc', 'P'],
      ],
      note: 'Al passaggio di livello scegli il modulo con clic, 1–3 o Tab + Invio.',
    },
    {
      id: 'gamepad',
      label: 'Gamepad',
      bindings: [
        ['Movimento', 'Levetta sinistra'],
        ['Mira e fuoco', 'Levetta destra'],
        ['Slot arma', 'LB / RB'],
        ['Scatto', 'LT / L2', 'A / ✕'],
        ['Breccia', 'RT / R2', 'X / □'],
        ['Strumento', 'Y / △'],
        ['Inventario', 'Select'],
        ['Mappa tattica', 'Croce ↑'],
        ['Pausa / menu', 'Start'],
        ['Riprendi dalla pausa', 'Start', 'B / ○'],
      ],
      note: 'Scegli un modulo con la croce direzionale e conferma con A / ✕. In inventario usa gli stessi comandi per slot e armi. Chiudi con B / ○ o Select.',
    },
    {
      id: 'touch',
      label: 'Touch',
      bindings: [
        ['Movimento', 'Leva sinistra'],
        ['Mira e fuoco', 'Leva destra'],
        ['Slot arma', 'Tocca lo slot'],
        ['Scatto', 'Pulsante Scatto'],
        ['Breccia', 'Pulsante Breccia'],
        ['Strumento', 'Pulsante strumento'],
        ['Inventario', 'Icona scatola'],
        ['Mappa tattica', 'Tocca il radar'],
        ['Pausa / menu', 'Icona pausa'],
      ],
      note: 'Inclina la leva destra per mirare e sparare. Trovi inventario e pausa in alto a destra, gli slot delle armi in basso.',
    },
  ]
  const main = el('div', 'guide-main')
  const tabs = el('div', 'guide-tabs')
  tabs.setAttribute('role', 'tablist')
  tabs.ariaLabel = 'Dispositivo di controllo'
  const panes = schemes.map((scheme) => {
    const pane = el('div', 'guide-pane')
    pane.id = 'guide-pane-' + scheme.id
    pane.setAttribute('role', 'tabpanel')
    pane.setAttribute('aria-labelledby', 'guide-tab-' + scheme.id)
    pane.tabIndex = 0
    const list = el('ul', scheme.id === 'keyboard' ? 'guide-bindings bindings' : 'guide-bindings')
    for (const [name, ...keys] of scheme.bindings) {
      const row = el('li', 'guide-binding')
      row.append(el('span', 'guide-action', name))
      const values = el('span', 'guide-keys')
      keys.forEach((key, i) => {
        if (i) values.append(el('span', 'guide-alt', '/'))
        values.append(el('kbd', '', key))
      })
      row.append(values)
      list.append(row)
    }
    pane.append(list, el('p', 'guide-note', scheme.note))
    return pane
  })
  const tabButtons = schemes.map((scheme, index) => {
    const tab = button(scheme.label, () => select(index), 'guide-tab')
    tab.id = 'guide-tab-' + scheme.id
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-controls', panes[index]!.id)
    tab.onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
      e.preventDefault()
      let next = index
      if (e.key === 'ArrowLeft') next = (index + schemes.length - 1) % schemes.length
      else if (e.key === 'ArrowRight') next = (index + 1) % schemes.length
      else if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = schemes.length - 1
      select(next)
      tabButtons[next]?.focus()
    }
    tabs.append(tab)
    return tab
  })
  function select(index: number) {
    tabButtons.forEach((tab, i) => {
      const active = i === index
      tab.setAttribute('aria-selected', String(active))
      tab.tabIndex = active ? 0 : -1
      panes[i]!.hidden = !active
    })
  }
  select(matchMedia('(pointer:coarse)').matches ? 2 : 0)
  main.append(tabs, ...panes)

  const tips = el('section', 'guide-tips')
  tips.setAttribute('aria-labelledby', 'guide-tips-title')
  const tipsHeading = el('h3', 'guide-tips-title', 'Consigli tattici')
  tipsHeading.id = 'guide-tips-title'
  const grid = el('div', 'guide-tip-grid')
  const cards: readonly {
    title: string
    text?: string
    tools?: readonly (readonly [string, string])[]
  }[] = [
    {
      title: 'Tre colpi',
      text: 'Scatta dentro una raffica rosa per respingere un colpo. Al terzo scatto perfetto parte una Breccia gratuita. Sfiora i proiettili o elimina nemici per ricaricare quella manuale e convertire i colpi vicini.',
    },
    {
      title: 'Armi e moduli',
      text: 'Le armi montate sparano insieme. Quella in mano è più potente e veloce. Scegli uno slot libero prima di raccogliere un’arma viola. Combina i due moduli indicati per evolvere l’arma.',
    },
    {
      title: 'Strumenti · uno alla volta',
      tools: [
        ['Medikit', 'recupera il 60% dello scafo e cura il veleno.'],
        ['Saldatrice', 'apre un cancello vicino, rianima o ripara 45 punti.'],
        ['Torretta', 'spara per 24 s ai nemici visibili.'],
        ['Estintore', 'annulla proiettili e fulmini e blocca per 3 s i nemici comuni entro 10 m.'],
      ],
    },
    {
      title: 'Missione e co-op',
      text: 'Resta 3 s sul terminale o 10 s sul generatore. Spara al nucleo del reattore. Per rianimare un compagno restagli vicino per 3 s. Usate la Breccia a meno di un secondo di distanza per ampliare il secondo impulso.',
    },
  ]
  for (const card of cards) {
    const box = el('article', 'guide-tip')
    box.append(el('h4', 'guide-tip-title', card.title))
    if (card.text) box.append(el('p', '', card.text))
    if (card.tools) {
      const list = el('ul', 'guide-tool-list')
      for (const [name, text] of card.tools) {
        const item = el('li')
        item.append(el('strong', '', name), el('span', '', text))
        list.append(item)
      }
      box.append(list)
    }
    grid.append(box)
  }
  tips.append(tipsHeading, grid)
  section.append(main, tips)
}
