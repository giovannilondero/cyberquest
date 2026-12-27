import './campaign.css'
import './armory.css'
import { armory, gunStrip } from './armory.ts'
import { campaignPicker } from './campaign.ts'
import { missionSelection } from './selection.ts'
import { missions } from '../campaign.ts'
import { maps, legs, armors, classes, type Loadout } from '../game.ts'
import { save, type Profile } from '../profile.ts'
import { stats } from '../sim/catalog.ts'
import { codeLength, parseCode } from '../net/protocol.ts'
import { button, el, icon, notify } from './elements.ts'
import { action, openPanel } from './panel.ts'
import { modules, sectors, traits } from './labels.ts'
import { chipLabel, chipPicker } from './chips.ts'
import { navigate } from './motion.ts'

export function mapSelect(
  profile: Profile,
  coop: boolean,
  back: () => void,
  hangar: () => void,
  start: () => void,
  selected?: () => void,
) {
  const section = openPanel(
    'Scegli la missione',
    coop ? 'Co-op   /   Crea stanza' : 'In solo   /   Nuova partita',
    back,
    'wide campaign-sheet',
  )
  const heading = section.querySelector('h2')!
  // Selection handlers run first; then the caller re-targets its preparation.
  if (selected) for (const type of ['click', 'keyup']) section.addEventListener(type, selected)
  // tabs: campaign route or the classic four-sector arena
  const tabs = el('div', 'campaign-tabs')
  tabs.setAttribute('role', 'tablist')
  tabs.ariaLabel = 'Modalità'
  const selection = missionSelection(profile)
  function commit() {
    selection.apply()
    // The page reports a save that did not land (src/main.ts), once per outage.
    save(profile)
  }
  const picker = campaignPicker(profile, selection, commit)
  const campaign = el('div', 'campaign-pane')
  campaign.append(picker.root)
  const arena = el('div', 'campaign-pane')
  const grid = el('div', 'sectors')
  const info = el('p', 'brief')
  function showSector() {
    maps.forEach((map, i) => grid.children[i]?.setAttribute('aria-pressed', String(selection.sector === map)))
    info.textContent = sectors[selection.sector].info
  }
  for (const [i, id] of maps.entries()) {
    const data = sectors[id]
    const sector = button(
      '',
      () => {
        if (!selection.arena) return
        selection.sector = id
        commit()
        showSector()
      },
      'sector',
    )
    const art = el('span', 'sector-art')
    art.style.backgroundPosition = (i % 2 ? '100%' : '0') + ' ' + (i < 2 ? '0' : '100%')
    sector.append(
      art,
      el('span', 'meta', '0' + (i + 1) + ' / ' + data.type),
      el('strong', '', data.name),
      icon('check'),
    )
    grid.append(sector)
  }
  arena.append(el('p', 'muted', 'Sopravvivi a tre ondate e sconfiggi il guardiano del settore.'), grid, info)
  const panes = [campaign, arena] as const
  const tabButtons = (['Campagna', 'Arena'] as const).map((text, i) => {
    const tab = button(text, () => go(i), 'campaign-tab', i ? 'target' : 'radio')
    tab.setAttribute('role', 'tab')
    const pane = panes[i]!
    tab.id = 'mode-tab-' + i
    pane.id = 'mode-pane-' + i
    pane.setAttribute('role', 'tabpanel')
    pane.setAttribute('aria-labelledby', tab.id)
    tab.setAttribute('aria-controls', pane.id)
    tab.onkeydown = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      go(1 - i)
      tabButtons[1 - i]!.focus()
    }
    tabs.append(tab)
    return tab
  })
  if (selection.done.size) {
    const done = el(
      'span',
      'meta campaign-count',
      selection.done.size + '/' + missions.length + ' completate',
    )
    tabButtons[0]!.append(done)
  }
  function go(index: number) {
    const toArena = index === 1
    if (selection.arena === toArena) return
    // Switching tabs commits the destination pane's choice before the transition.
    selection.arena = toArena
    commit()
    navigate(show, index ? 'tab' : 'tab-back')
  }
  function show() {
    const index = selection.arena ? 1 : 0
    tabButtons.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index))
      tab.tabIndex = i === index ? 0 : -1
      panes[i]!.hidden = i !== index
    })
    heading.textContent = index ? 'Scegli il settore' : 'Scegli la missione'
    if (index) showSector()
    else picker.reveal()
  }
  show()

  const bottom = el('div', 'actions campaign-actions')
  const { role, legs: drive, armor, chip } = profile.loadout
  const gear = button(
    [modules.role[role], modules.legs[drive], modules.armor[armor], chipLabel(chip)]
      .filter(Boolean)
      .join(' · '),
    hangar,
    'flat',
    'box',
  )
  gear.prepend(gunStrip(profile.loadout.guns))
  gear.append(icon('edit'))
  gear.ariaLabel = 'Modifica cyborg: ' + gear.textContent
  bottom.append(gear, action(coop ? 'Crea stanza' : 'Avvia missione', start))
  section.append(
    tabs,
    campaign,
    arena,
    armory(
      profile,
      () => {
        gear.querySelector('.gun-strip')?.replaceWith(gunStrip(profile.loadout.guns))
        gear.ariaLabel = 'Modifica cyborg: ' + gear.textContent
      },
      true,
    ),
    el(
      'p',
      'hint',
      coop
        ? 'Attivate due Brecce vicine entro un secondo per aumentare il raggio della seconda del 50%.'
        : 'Sfiora i proiettili per caricare la Breccia. Premi E per rivoltarli contro i nemici.',
    ),
    bottom,
  )
}
export function garage(
  profile: Profile,
  canvas: HTMLCanvasElement,
  update: () => void,
  done: () => void,
  cancel?: () => void,
) {
  const section = openPanel(
    cancel ? 'Armeria' : 'Hangar',
    cancel ? 'Co-op   /   La squadra ti aspetta' : 'Cyborg   /   Configurazione',
    cancel ?? done,
    'wide',
    cancel ? 'Annulla' : undefined,
  )
  const split = el('div', 'hangar-grid')
  const showcase = el('div', 'showcase')
  showcase.append(canvas, el('span', 'meta', 'Trascina per ruotare'))
  const form = el('div', 'stack')
  const info = el('p', 'muted')
  const values = el('div', 'summary')
  const render = () => {
    const s = stats(profile.loadout)
    if (profile.mission && profile.loadout.chip === 'hull') s.hp += 15
    if (profile.mission && profile.loadout.chip === 'sprint') s.cooldown *= 0.88
    info.textContent = traits[profile.loadout.role]
    values.replaceChildren()
    for (const [key, value] of [
      ['Scafo', s.hp],
      ['Danni', Math.round(s.damage * 100) + '%'],
      ['Velocità', s.speed.toFixed(1)],
      ['Scatto', s.cooldown.toFixed(2) + 's'],
    ] as const) {
      const cell = el('div', 'meta', key)
      cell.append(el('strong', '', String(value)))
      values.append(cell)
    }
    update()
  }
  function field<K extends Exclude<keyof Loadout, 'guns' | 'chip'>>(
    label: string,
    key: K,
    options: readonly Loadout[K][],
    labels: Record<Loadout[K], string>,
  ) {
    const fieldset = el('fieldset')
    const items = el('div', 'options')
    const mark = () =>
      options.forEach((value, i) =>
        items.children[i]?.setAttribute('aria-pressed', String(value === profile.loadout[key])),
      )
    for (const value of options)
      items.append(
        button(
          labels[value],
          () => {
            const target: Loadout = profile.loadout
            target[key] = value
            mark()
            render()
          },
          'chip',
        ),
      )
    mark()
    fieldset.append(el('legend', 'meta', label), items)
    form.append(fieldset)
  }
  field('Classe', 'role', classes, modules.role)
  form.append(info)
  field('Armatura', 'armor', armors, modules.armor)
  field('Locomozione', 'legs', legs, modules.legs)
  const rig = el('div', 'pilot-rig')
  rig.append(showcase, chipPicker(profile, render))
  form.append(values, armory(profile, update), button('Conferma', done, 'row primary', 'check'))
  split.append(rig, form)
  section.append(split)
  render()
}
export function networkMenu(
  back: () => void,
  create: () => void,
  join: (code: string) => void,
  gear: () => void,
) {
  const section = openPanel('Co-op', 'Squadra   /   2–4 giocatori', back)
  const form = el('form', 'stack')
  const label = el('label', 'field', 'Codice stanza')
  const input = el('input')
  input.maxLength = codeLength
  input.spellcheck = false
  input.placeholder = 'XXXXXX'
  input.autocomplete = 'off'
  input.oninput = () => {
    input.value = input.value.toUpperCase()
  }
  label.append(input)
  const submit = button('Entra nella stanza', () => {}, 'row', 'link')
  submit.type = 'submit'
  form.onsubmit = (e) => {
    e.preventDefault()
    const code = parseCode(input.value)
    if (code) join(code)
    else {
      input.focus()
      notify('Inserisci un codice stanza valido di 6 caratteri.')
    }
  }
  form.append(label, submit)
  section.append(action('Crea stanza', create), form, button('Configura cyborg', gear, 'flat', 'box'))
}
