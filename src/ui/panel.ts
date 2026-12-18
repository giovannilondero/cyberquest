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
  section.append(
    quality,
    view,
    shake,
    scenes,
    el('p', 'muted', 'La qualità grafica si applica alla prossima partita.'),
    button('Fatto', back, 'row primary', 'check'),
  )
}
export function help(back: () => void) {
  const section = openPanel('Comandi', 'Guida del pilota', back)
  section.append(
    el(
      'p',
      '',
      'Pilota il cyborg da remoto. In campagna completa gli obiettivi e affronta il guardiano. In Arena resisti a tre ondate prima dello scontro finale.',
    ),
  )
  const keys = el('div', 'bindings')
  for (const [name, key] of [
    ['Movimento', 'W A S D'],
    ['Mira e spara', 'Clic sx / Frecce'],
    ['Seleziona slot', '1 – 4 / Rotella'],
    ['Inventario', 'I / Select'],
    ['Scatto', 'Spazio'],
    ['Installa modulo', 'Clic / 1 – 3'],
    ['Breccia', 'E / Tasto destro'],
    ['Usa strumento', 'F / Y / △'],
    ['Pausa / Menu', 'Esc'],
  ] as const) {
    const row = el('div', 'option', name)
    row.append(el('kbd', '', key))
    keys.append(row)
  }
  section.append(
    keys,
    el(
      'p',
      'hint',
      'Parti con un’arma. Seleziona uno slot libero prima di raccogliere un’arma viola, oppure lascia che il cyborg scelga il primo libero. Sparano tutte insieme. Premi I per scambiarle.',
    ),
    el(
      'p',
      'hint',
      'Breccia · Sfiora i colpi rossi o elimina nemici per ricaricarti. Premi E per convertire i colpi vicini in fuoco alleato.',
    ),
    el(
      'p',
      'muted',
      'Gamepad · Muoviti e spara con le levette, seleziona lo slot con i dorsali. Premi Select per aprire l’inventario, scegli con la croce direzionale e conferma con A. Usa il grilletto sinistro per lo scatto e il destro per la Breccia.',
    ),
    el(
      'p',
      'muted',
      'Spedizioni · Spara a cancelli e reattori. Resta nel cerchio per violare o difendere un terminale. Completa gli obiettivi e raggiungi il guardiano.',
    ),
    el(
      'p',
      'muted',
      'Il medikit ripara lo scafo. La saldatrice apre un cancello vicino, rianima un compagno o ripara lo scafo più danneggiato. L’estintore blocca i nemici e cancella i colpi nel raggio. La torretta spara per 24 secondi.',
    ),
    el(
      'p',
      'muted',
      'Evoluzioni · Combina i due moduli indicati in armeria per trasformare un’arma. Le evoluzioni durano una partita. Le missioni vinte sbloccano chip permanenti nell’hangar.',
    ),
    el(
      'p',
      'muted',
      'Esplorazione · Fermati un secondo sul segnale ? per avviare una sfida facoltativa. Spara ai barili rossi per colpire i nemici vicini, alle casse e ai depositi dorati per recuperare risorse.',
    ),
    el('p', 'muted', 'Co-op · Rimani accanto a un compagno a terra per rianimarlo.'),
  )
}
