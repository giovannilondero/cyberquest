import { recordings } from '../recordings.ts'
import type { Profile } from '../profile.ts'
import { acts, artworks } from '../story.ts'
import { button, el, icon } from './elements.ts'
import { playRecording } from './story.ts'
import './radio.css'

/** Keep the picker mounted so the selected mission, scroll and focus survive playback. */
export function radio(profile: Profile) {
  const count = profile.recordings.length + ' / ' + recordings.length
  const open = button('Canale 3', show, 'radio-link', 'radio')
  open.append(el('span', 'meta', count))
  open.setAttribute('aria-haspopup', 'dialog')

  function show() {
    const dialog = el('dialog')
    dialog.ariaLabel = 'Canale 3 · Voci dai rifugi'
    const sheet = el('section', 'sheet radio-archive')
    const head = el('div', 'sheet-head')
    const title = el('div')
    title.append(el('div', 'kicker', 'Canale 3  /  ' + count), el('h2', '', 'Voci dai rifugi'))
    head.append(
      title,
      button('Indietro', () => dialog.close(), 'flat', 'back'),
    )
    const tracks = el('div', 'radio-tracks')
    for (const [i, track] of recordings.entries()) {
      const id = i + 1
      const found = profile.recordings.includes(id)
      const play = button('', () => playRecording(id, profile), 'radio-track')
      play.disabled = !found
      const meta = el('span')
      meta.append(
        el('span', 'meta', 'Atto ' + acts[i]),
        el('strong', '', found ? track.title : 'Segnale assente'),
      )
      const art = el('span', 'radio-art')
      if (found) {
        const index = artworks.indexOf(track.scene[0][0])
        art.style.backgroundImage = 'url(/story/' + Math.floor(index / 4) + '.webp)'
        art.style.backgroundPosition = (index % 2 === 0 ? '1%' : '99%') + (index % 4 < 2 ? ' 1%' : ' 99%')
      }
      play.append(art, meta, icon(found ? 'play' : 'radio'))
      tracks.append(play)
    }
    sheet.append(
      head,
      el(
        'p',
        'muted',
        profile.recordings.length === recordings.length
          ? 'Hai recuperato tutte le trasmissioni dei rifugi.'
          : 'Apri un deposito segreto per atto. Tre scatti perfetti rivelano la V dorata sul radar. Spara alle crepe per recuperare la trasmissione.',
      ),
      tracks,
    )
    dialog.append(sheet)
    dialog.onclose = () => dialog.remove()
    document.body.append(dialog)
    dialog.showModal()
  }
  return open
}
