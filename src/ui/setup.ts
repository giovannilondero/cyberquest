import './campaign.css'
import './armory.css'
import { armory, equipped, gunStrip, startingGun } from './armory.ts'
import { campaignPicker, chooseMission, completedSet, selectedMission, two } from './campaign.ts'
import { getMission, missions } from '../campaign.ts'
import { maps, legs, armors, classes, type Loadout } from '../game.ts'
import type { Profile } from '../profile.ts'
import { stats } from '../sim/catalog.ts'
import { codeLength, parseCode } from '../net/protocol.ts'
import type { Lobby } from '../net/client.ts'
import { button, el, icon, notify } from './elements.ts'
import { action, openPanel } from './panel.ts'
import { modules, sectors, traits } from './labels.ts'

export function mapSelect(
  profile: Profile,
  coop: boolean,
  back: () => void,
  hangar: () => void,
  start: () => void,
) {
  const section = openPanel(
    'Scegli la missione',
    coop ? 'Co-op   /   Crea stanza' : 'In solo   /   Nuova partita',
    back,
    'wide campaign-sheet',
  )
  const heading = section.querySelector('h2')!
  // tabs: campaign route or the classic four-sector arena
  const tabs = el('div', 'campaign-tabs')
  tabs.setAttribute('role', 'tablist')
  tabs.ariaLabel = 'Modalità'
  const picker = campaignPicker(profile)
  const campaign = el('div', 'campaign-pane')
  campaign.append(picker.root)
  const arena = el('div', 'campaign-pane')
  const grid = el('div', 'sectors')
  const info = el('p', 'brief')
  function selectSector() {
    maps.forEach((map, i) => grid.children[i]?.setAttribute('aria-pressed', String(profile.map === map)))
    info.textContent = sectors[profile.map].info
  }
  for (const [i, id] of maps.entries()) {
    const data = sectors[id]
    const sector = button(
      '',
      () => {
        profile.map = id
        chooseMission(profile, 0)
        selectSector()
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
    const tab = button(text, () => show(i), 'campaign-tab', i ? 'target' : 'radio')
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
      show(1 - i)
      tabButtons[1 - i]!.focus()
    }
    tabs.append(tab)
    return tab
  })
  if (completedSet(profile).size) {
    const done = el(
      'span',
      'meta campaign-count',
      completedSet(profile).size + '/' + missions.length + ' completate',
    )
    tabButtons[0]!.append(done)
  }
  function show(index: number) {
    tabButtons.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index))
      tab.tabIndex = i === index ? 0 : -1
      panes[i]!.hidden = i !== index
    })
    heading.textContent = index ? 'Scegli il settore' : 'Scegli la missione'
    if (index) chooseMission(profile, 0)
    else picker.activate()
    selectSector()
  }
  show(selectedMission(profile) === 0 ? 1 : 0)

  const bottom = el('div', 'actions campaign-actions')
  const { role, legs: drive, armor } = profile.loadout
  const gear = button(
    modules.role[role] + ' · ' + modules.legs[drive] + ' · ' + modules.armor[armor],
    hangar,
    'flat',
    'box',
  )
  gear.prepend(gunStrip(equipped(profile), profile.weapon))
  gear.append(icon('edit'))
  gear.ariaLabel = 'Modifica cyborg: ' + gear.textContent
  bottom.append(gear, action(coop ? 'Crea stanza' : 'Avvia missione', start))
  section.append(
    tabs,
    campaign,
    arena,
    armory(
      profile,
      () => gear.querySelector('.gun-strip')?.replaceWith(gunStrip(equipped(profile), profile.weapon)),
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
  update: (weapon: number) => void,
  done: () => void,
) {
  const section = openPanel('Hangar', 'Cyborg   /   Configurazione', done, 'wide')
  const split = el('div', 'hangar-grid')
  const showcase = el('div', 'showcase')
  showcase.append(canvas, el('span', 'meta', 'Trascina per ruotare'))
  const form = el('div', 'stack')
  const info = el('p', 'muted')
  const values = el('div', 'summary')
  const render = () => {
    const s = stats(profile.loadout)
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
    update(startingGun(profile))
  }
  function field<K extends Exclude<keyof Loadout, 'guns'>>(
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
  form.append(values, armory(profile, update), button('Conferma', done, 'row primary', 'check'))
  split.append(showcase, form)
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
export function room(back: () => void, start: () => void) {
  const section = openPanel('Connessione…', 'Co-op   /   Squadra', back)
  const code = button(
    '',
    async () => {
      try {
        await navigator.clipboard.writeText(code.textContent ?? '')
        notify('Codice copiato')
      } catch {
        notify('Codice stanza  ' + code.textContent)
      }
    },
    'copy',
  )
  const pilots = el('div')
  const launch = action('Avvia missione', start)
  const status = el('p', 'muted')
  return (data: Lobby) => {
    const mission = data.mission ? getMission(data.mission) : undefined
    section.querySelector('h2')!.textContent = mission?.name ?? sectors[data.map].name
    section.querySelector('.kicker')!.textContent = mission
      ? 'Co-op   /   Missione ' + two(mission.id) + ' · ' + sectors[mission.map].name
      : 'Co-op   /   Arena · ' + sectors[data.map].type
    if (!section.contains(code))
      section.append(
        el('p', 'muted', 'Condividi il codice con gli altri hacker.'),
        code,
        pilots,
        status,
        launch,
      )
    code.textContent = data.code
    code.append(icon('copy'))
    pilots.replaceChildren()
    for (const pilot of data.pilots) {
      const row = el('div', 'option', pilot.name + (data.id === pilot.id ? ' (tu)' : ''))
      row.append(
        gunStrip(pilot.loadout.guns),
        el('span', 'meta', (pilot.id === data.host ? 'Host · ' : '') + modules.role[pilot.loadout.role]),
      )
      pilots.append(row)
    }
    launch.hidden = data.id !== data.host
    launch.disabled = data.pilots.length < 2 || data.ready !== data.pilots.length
    status.textContent =
      data.pilots.length +
      '/4  ·  ' +
      (data.ready < data.pilots.length
        ? data.ready + ' pronti a partire'
        : launch.hidden
          ? 'In attesa dell’host'
          : launch.disabled
            ? 'In attesa di un compagno'
            : 'Squadra pronta')
  }
}
