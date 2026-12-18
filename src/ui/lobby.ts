import './lobby.css'
import { getMission } from '../campaign.ts'
import type { Connection, Lobby } from '../net/client.ts'
import type { Profile } from '../profile.ts'
import type { Models } from '../render/baku.ts'
import { studio } from '../render/studio.ts'
import { gunStrip } from './armory.ts'
import { biomeArt, briefing } from './campaign.ts'
import { button, el, icon, notify } from './elements.ts'
import { modules, sectors } from './labels.ts'
import { chipLabel } from './chips.ts'
import { clampChip } from '../chips.ts'
import { action, openPanel } from './panel.ts'
import { garage } from './setup.ts'

const availability = { ready: 'Pronto', editing: 'In armeria', results: 'Risultati' }

function roster(data: Lobby, connection: Connection, back: () => void) {
  const section = openPanel('Squadra', 'Co-op   /   Sala operativa', back, 'wide lobby')
  const mission = data.mission ? getMission(data.mission) : undefined
  const destination = el('p', 'lobby-destination', mission?.name ?? sectors[data.map].name)
  const layout = el('div', 'lobby-layout')
  const team = el('div', 'lobby-team')
  const code = button(
    data.code,
    async () => {
      try {
        await navigator.clipboard.writeText(data.code)
        notify('Codice copiato')
      } catch {
        notify('Codice stanza  ' + data.code)
      }
    },
    'copy',
  )
  code.title = 'Copia codice stanza'
  code.ariaLabel = 'Copia codice stanza ' + data.code
  code.append(icon('copy'))
  const pilots = el('div', 'lobby-pilots')
  const status = el('p', 'muted')
  status.setAttribute('role', 'status')
  const launch = action('Avvia missione', () => connection.start())
  const edit = button('Modifica equipaggiamento', () => connection.edit(), 'row', 'edit')
  team.append(el('span', 'meta', 'Codice stanza'), code, pilots, status, edit, launch)
  const brief = el('article', 'campaign-brief')
  if (mission) briefing(brief, mission, 'team')
  else {
    const sector = sectors[data.map]
    const hero = biomeArt(el('div', 'campaign-hero'), data.map)
    const title = el('div', 'campaign-title')
    title.append(el('div', 'kicker', 'Arena   /   ' + sector.type), el('h3', '', sector.name))
    hero.append(title)
    brief.append(
      hero,
      el('p', 'campaign-text', sector.info),
      el('p', 'hint', 'Resisti per tre ondate e abbatti ' + sector.boss + '.'),
    )
  }
  layout.append(team, brief)
  section.append(destination, layout)
  return (lobby: Lobby) => {
    pilots.replaceChildren()
    for (const pilot of lobby.pilots) {
      const row = el('div', 'option lobby-pilot')
      const identity = el('div')
      const name = el('strong', '', pilot.name + (lobby.id === pilot.id ? ' (tu)' : ''))
      const { role, legs, armor, guns, chip } = pilot.loadout
      identity.append(
        name,
        el(
          'span',
          'meta',
          (pilot.id === lobby.host ? 'Host · ' : '') +
            modules.role[role] +
            ' · ' +
            modules.legs[legs] +
            ' · ' +
            modules.armor[armor] +
            (chip && chip !== 'none' ? ' · Chip ' + chipLabel(chip) : ''),
        ),
      )
      const state = el('span', 'meta ' + pilot.state, availability[pilot.state])
      const strip = gunStrip(guns)
      strip.title = strip.ariaLabel ?? ''
      row.append(identity, state, strip)
      pilots.append(row)
    }
    const total = lobby.pilots.length
    launch.hidden = lobby.id !== lobby.host
    launch.disabled = total < 2 || lobby.ready !== total
    const ready = launch.hidden ? 'In attesa dell’host' : 'Squadra pronta'
    const waiting = total < 2 ? 'In attesa di un compagno' : ready
    status.textContent =
      lobby.ready < total ? 'Piloti pronti · ' + lobby.ready + ' su ' + total : total + '/4  ·  ' + waiting
  }
}

/** Server snapshots drive transitions. While editing, roster changes must
 * neither reset the local draft nor reopen a submitted one. */
export function room(
  connection: Connection,
  profile: Profile,
  models: Models | undefined,
  changed: () => void,
  back: () => void,
) {
  let render: ReturnType<typeof roster> | undefined
  let preview: ReturnType<typeof studio> | undefined
  let editing = false
  let confirmedSlot: number | undefined
  function dispose() {
    preview?.dispose()
    preview = undefined
    render = undefined
  }
  function waiting() {
    dispose()
    openPanel('Connessione…', 'Co-op   /   Squadra', back)
  }
  function openEditor() {
    const draft = structuredClone(profile)
    const canvas = el('canvas')
    function finish(save: boolean) {
      confirmedSlot = save ? draft.weapon : undefined
      waiting()
      connection.equip(save ? draft.loadout : undefined)
    }
    try {
      const current = studio(canvas, profile.quality !== 'low', models)
      preview = current
      garage(
        draft,
        canvas,
        (gun) => current.change(draft.loadout, gun),
        () => finish(true),
        () => finish(false),
      )
    } catch (error) {
      console.warn(error)
      finish(false)
      notify('Armeria non disponibile. Equipaggiamento invariato.')
    }
  }
  function update(data: Lobby) {
    const me = data.pilots.find((p) => p.id === data.id)
    if (me?.state === 'editing') {
      if (!editing) {
        editing = true
        openEditor()
      }
      return
    }
    if (editing) {
      editing = false
      dispose()
      // Persist only after the server makes our seat ready again.
      if (confirmedSlot !== undefined && me?.loadout.guns) {
        const chip = clampChip(me.loadout.chip, new Set(profile.completed).size)
        profile.loadout = { ...me.loadout, guns: [...me.loadout.guns], chip }
        profile.weapon = confirmedSlot
        changed()
      }
      confirmedSlot = undefined
    }
    render ??= roster(data, connection, back)
    render(data)
  }
  return { update, waiting, dispose }
}
