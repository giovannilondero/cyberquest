import type { Input } from '../input.ts'
import { recordings } from '../recordings.ts'
import { getMission } from '../campaign.ts'
import type { Profile } from '../profile.ts'
import { acts, artworks, chapter, duration, type Artwork, type Scene, type Sequence } from '../story.ts'
import { signal } from '../audio/signal.ts'
import { button, el, icon } from './elements.ts'
import './story.css'

type Mode = 'solo' | 'squad' | 'archive'

/** Share one sheet and its browser-selected format between the radio archive and playback. */
export function setArtwork(still: HTMLElement, art: Artwork) {
  const index = artworks.indexOf(art)
  const sheet = '/story/' + Math.floor(index / 4)
  // Browsers without image-set() keep the WebP.
  still.style.backgroundImage = `url(${sheet}.webp)`
  still.style.backgroundImage = `image-set(url(${sheet}.avif) type('image/avif'), url(${sheet}.webp) type('image/webp'))`
  const column = index % 2 ? 'right' : 'left'
  const row = index % 4 < 2 ? 'top' : 'bottom'
  still.style.backgroundPosition = `${column} var(--art-inset, 1%) ${row} 1%`
}

function panel(art: Artwork) {
  const still = el('div', 'story-art')
  still.dataset.art = art
  setArtwork(still, art)
  return still
}

/** Independent modal so archive playback preserves the mission picker and its focus. */
export function playStory(
  id: number,
  sequence: Sequence,
  profile: Profile,
  mode: Mode,
  done: () => void = () => {},
  controls?: Pick<Input, 'menu'>,
) {
  return playScene(id, chapter(id)[sequence], getMission(id).name, sequence, profile, mode, done, controls)
}

export function playRecording(id: number, profile: Profile, done: () => void = () => {}) {
  const track = recordings[id - 1]!
  return playScene(id, track.scene, track.title, 'recording', profile, 'archive', done)
}

function playScene(
  id: number,
  script: Scene,
  title: string,
  sequence: Sequence | 'recording',
  profile: Profile,
  mode: Mode,
  done: () => void,
  controls?: Pick<Input, 'menu'>,
) {
  const intro = sequence === 'intro'
  const live = intro && mode === 'squad'
  const recovered = sequence === 'recording'
  const dialog = el('dialog', 'story')
  const stage = el('div', 'story-stage')
  stage.setAttribute('aria-hidden', 'true')
  const stills = script.map(([art]) => panel(art))
  stage.append(...stills)
  const info = el('div', 'story-heading')
  const act = acts[Math.floor((id - 1) / 5)]
  const label = recovered ? 'Canale 3' : intro ? 'Introduzione' : 'Epilogo'
  dialog.ariaLabel = label + ' · ' + title
  info.append(
    el('div', 'story-act', recovered ? 'Canale 3  /  Voci dai rifugi' : 'Atto ' + act),
    el('h2', '', String(id).padStart(2, '0') + ' / ' + title),
  )
  const line = el('div', 'story-line')
  line.setAttribute('aria-live', 'polite')
  line.setAttribute('aria-atomic', 'true')
  const speaker = el('div', 'story-speaker')
  const text = el('p')
  line.append(speaker, text)
  const timeline = el('div', 'story-timeline')
  const bars = script.map(() => {
    const track = el('div')
    const fill = el('i')
    track.append(fill)
    timeline.append(track)
    return fill
  })
  const lower = el('div', 'story-lower')
  const actions = el('div', 'story-actions')
  const exit = button('Salta', finish, 'story-skip', 'next')
  exit.ariaLabel = 'Salta scena'
  const previous = button('', () => show(index - 1), '', 'back')
  previous.ariaLabel = 'Battuta precedente'
  const hold = button('', toggle, '', 'pause')
  hold.ariaLabel = 'Pausa scena'
  const next = button('', advance, 'story-next')
  const number = el('span', 'story-count')
  actions.append(number)
  if (live) actions.append(el('span', 'story-live', 'Co-op'))
  else actions.append(previous, hold)
  actions.append(next)
  lower.append(line, timeline, actions)
  const image = el('div', 'story-image')
  image.append(stage)
  dialog.append(image, info, exit, lower)

  let index = 0
  let started = 0
  let pausedAt: number | undefined
  let frame = 0
  let frameShown = false
  let cancelSignal: (() => void) | undefined
  function dispose() {
    document.removeEventListener('visibilitychange', hide)
    cancelAnimationFrame(frame)
    cancelSignal?.()
    dialog.close()
    dialog.remove()
  }
  function finish() {
    if (!dialog.open) return
    dispose()
    done()
  }
  function advance() {
    if (index + 1 === script.length) finish()
    else show(index + 1)
  }
  function playCue(elapsed: number) {
    cancelSignal?.()
    const cue = script[index]![3]
    cancelSignal =
      cue && pausedAt === undefined && !profile.muted ? signal(cue, profile.sfx ** 2, elapsed) : undefined
  }
  function toggle() {
    if (live) return
    if (pausedAt !== undefined) {
      started += performance.now() - pausedAt
      pausedAt = undefined
    } else pausedAt = performance.now()
    const paused = pausedAt !== undefined
    playCue((performance.now() - started) / 1000)
    image.classList.toggle('paused', paused)
    hold.replaceChildren(icon(paused ? 'play' : 'pause'))
    hold.ariaLabel = paused ? 'Riprendi scena' : 'Pausa scena'
  }
  function show(i: number) {
    if (i < 0 || i >= script.length) return
    index = i
    started = performance.now()
    if (pausedAt !== undefined) pausedAt = started
    const [art, voice, words] = script[i]!
    image.dataset.weather =
      art === 'tower' || art === 'harbor' || art === 'bell' ? 'rain' : art === 'forge' ? 'ash' : ''
    stills.forEach((s, j) => s.classList.toggle('show', j === i))
    bars.forEach((bar, j) => (bar.style.transform = j < i ? 'scaleX(1)' : 'scaleX(0)'))
    speaker.replaceChildren(icon('radio'), voice)
    speaker.dataset.voice = voice
    text.textContent = words
    number.textContent = (intro ? 'Trasmissione' : label) + '  ' + (i + 1) + ' / ' + script.length
    previous.disabled = !i
    const last = i === script.length - 1
    const end = mode === 'archive' ? 'Chiudi' : intro ? 'Inizia' : 'Risultati'
    next.replaceChildren(last ? end : 'Avanti', icon(last ? 'next' : 'arrow'))
    playCue(0)
  }
  function hide() {
    if (document.hidden && pausedAt === undefined) toggle()
  }
  function tick(now: number) {
    // The first WebGL frame can take seconds on a phone. Preserve reading time.
    if (!frameShown && pausedAt === undefined) started = now
    frameShown = true
    controls?.menu((key) => {
      if (key === 'close') finish()
      else if (key === 'confirm' || key === 'nextSlot') advance()
      else if (key === 'prevSlot' && !live) show(index - 1)
    })
    if (!dialog.open) return
    const ratio = Math.max(0, ((pausedAt ?? now) - started) / duration(script[index]!))
    bars[index]!.style.transform = 'scaleX(' + Math.min(1, ratio) + ')'
    if (ratio >= 1 && pausedAt === undefined) advance()
    if (dialog.open) frame = requestAnimationFrame(tick)
  }
  dialog.oncancel = (e) => {
    e.preventDefault()
    finish()
  }
  dialog.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'Tab') return
    if (e.repeat || e.key === ' ') e.preventDefault()
    if (e.repeat) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') e.preventDefault()
    if (e.key === 'ArrowRight') advance()
    if (e.key === 'ArrowLeft' && !live) show(index - 1)
    if (e.key === ' ') toggle()
  }
  document.body.append(dialog)
  document.addEventListener('visibilitychange', hide)
  dialog.showModal()
  show(0)
  next.focus({ preventScroll: true })
  frame = requestAnimationFrame(tick)
  return dispose
}
