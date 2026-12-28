import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/barlow-condensed/latin-800.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './ui/base.css'
import { livingTitle } from './ui/title.ts'
import { ready } from './ui/boot.ts'
import { navigate, painted } from './ui/motion.ts'
import { deploy, type Deploy } from './ui/deploy.ts'
import { afterBoot } from './after-boot.ts'
import './ui/panel.css'
import './ui/hud.css'
import { get, mountIcons, button, icon, notify, el } from './ui/elements.ts'
import {
  flush,
  onPersistence,
  openProfile,
  persistence,
  recovery,
  refresh,
  resume,
  save,
  type Persistence,
} from './profile.ts'
import { help, settings, promptName, closePanel, openPanel } from './ui/panel.ts'
import { garage, mapSelect, networkMenu } from './ui/setup.ts'
import { connect, type Connection } from './net/client.ts'
import { createAudio } from './audio/index.ts'
import { getMission } from './campaign.ts'
import type { Run } from './game.ts'
import type { startSession } from './session.ts'
import type { Phase } from './render/world.ts'

mountIcons()
const scene = livingTitle(get('cover'))
scene.active(true)
const { found, profile } = openProfile()
// A first visit creates the profile now, so that later saves only write changes.
// A damaged one is copied and replaced now, so that the player knows before playing.
if (found === 'absent' || found === 'invalid') void save()
const audio = createAudio()
const sound = get('sound'),
  fullscreen = get('fullscreen')
let session: ReturnType<typeof startSession> | undefined
let connection: Connection | undefined
let lobbyScreen: ReturnType<typeof import('./ui/lobby.ts').room> | undefined
let loading = 0
// The card between the menu and the first frame.
let deploying: Deploy | undefined
const variant = new URLSearchParams(location.search).get('models')
const family =
  variant === 'cyborg' || variant === 'weapons' || variant === 'bosses' || variant === 'enemies'
    ? variant
    : undefined
const assets =
  variant === null || variant === 'bloodshot' || variant === 'baku' || family
    ? import('./render/load-models.ts')
        .then((m) => m.loadModels(family ? [family] : undefined, variant === 'baku' ? 'baku' : 'bloodshot'))
        .catch((error) => {
          console.warn(error)
          notify('Modelli 3D non disponibili. Uso i modelli originali.')
          return undefined
        })
    : undefined

// A slow model download must not hold up the lobby. Finish it in the
// background, then use the new rig at the next scene boundary.
async function sceneModels() {
  if (!assets || variant !== null) return assets
  let timer: number | undefined
  try {
    return await Promise.race([
      assets,
      new Promise<undefined>((resolve) => {
        timer = window.setTimeout(() => resolve(undefined), 1500)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function sync() {
  get('alias').textContent = profile.name
  audio.volume(profile.muted ? 0 : profile.music, profile.muted ? 0 : profile.sfx)
  sound.replaceChildren(icon(profile.muted ? 'mute' : 'volume'))
  sound.ariaLabel = profile.muted ? 'Attiva audio' : 'Disattiva audio'
}
function changed() {
  sync()
  void save()
}
/** Shows what other tabs saved, but only on the bare title: never under a match or an open menu. */
function adopt() {
  const busy = deploying || session || connection || get<HTMLDialogElement>('panel').open
  if (busy || get('home').hidden) return
  refresh()
  sync()
}
const outages: Record<Exclude<Persistence, 'ready' | 'recovered' | 'saving'>, string> = {
  unreadable: 'Salvataggio locale non leggibile. I progressi non vengono salvati.',
  foreign:
    'Salvataggio di una versione più recente o sconosciuta del gioco. Non viene modificato e i progressi non vengono salvati.',
  conflict:
    'Salvataggio locale danneggiato. Non è stato possibile farne una copia: non viene modificato e i progressi non vengono salvati.',
  unwritable: 'Salvataggio locale non disponibile.',
}
const notice = get('save-notice')
const saveText = get('save-text')
const dismiss = get('dismiss-save')
let warned: Persistence = 'ready'
let withdraw: (() => void) | undefined
let copied: string | undefined
let dismissed: string | undefined
function dismissCopy() {
  if (dismiss.hidden) return
  dismissed = copied
  withdraw?.()
  notice.hidden = true
}
dismiss.onclick = dismissCopy
get('panel').addEventListener('beforetoggle', (event) => {
  if (event.newState === 'open') dismissCopy()
})
/** One announcement per outage and per damaged save. Keep its text on the title. */
function warn() {
  const state = persistence()
  if (state !== warned) withdraw?.()
  if (state === 'ready' || state === 'saving') {
    notice.hidden = true
    if (state === 'ready') warned = state
    return
  }
  if (document.hidden) return
  const copy = recovery()
  const recovered = state === 'recovered'
  const announce = recovered ? copy !== copied : state !== warned
  const text = recovered
    ? `Salvataggio locale danneggiato: copia conservata nel browser come ${copy}. I progressi vengono salvati.`
    : outages[state]
  if (recovered) copied = copy
  warned = state
  notice.hidden = recovered && copy === dismissed
  dismiss.hidden = !recovered
  if (saveText.textContent !== text) saveText.textContent = text
  if (announce) {
    const onTitle = !get('home').hidden && !get<HTMLDialogElement>('panel').open
    withdraw = notify(text, onTitle ? saveText : undefined)
  }
}
function dispose() {
  loading++
  deploying?.cancel()
  deploying = undefined
  lobbyScreen?.dispose()
  lobbyScreen = undefined
  connection?.close()
  session?.dispose()
  connection = undefined
  session = undefined
}
function title(active: boolean) {
  if (!active) dismissCopy()
  get('home').hidden = get('cover').hidden = !active
  scene.active(active)
}
// Menu navigation runs inside a View Transition. Save first: a reload may follow at once,
// and `flush` then writes a save still waiting for its turn.
const forward = (go: () => void) => () => navigate(go, 'forward')
const backTo = (go: () => void) => () => {
  changed()
  navigate(go, 'back')
}
const toHome = backTo(home)
function home() {
  dispose()
  title(true)
  closePanel()
  adopt()
  changed()
  audio.track('menu')
}
function fail(error: unknown) {
  console.error(error)
  home()
  const s = openPanel('Avvio non riuscito', 'Grafica 3D', home)
  s.append(
    el('p', '', 'Verifica che WebGL 2 e l’accelerazione grafica siano abilitati nel browser.'),
    button('Riprova', home, 'row', 'back'),
  )
}
async function hangar(done: () => void) {
  const request = ++loading
  openPanel('Caricamento…', 'Hangar', done)
  try {
    const [{ studio }, models] = await Promise.all([import('./render/studio.ts'), sceneModels()])
    if (request !== loading) return
    const canvas = el('canvas')
    const preview = studio(canvas, profile.quality !== 'low', models)
    garage(
      profile,
      canvas,
      () => preview.change(profile.loadout),
      () => {
        preview.dispose()
        changed()
        done()
      },
    )
  } catch (e) {
    if (request === loading) fail(e)
  }
}
/** Deploy card labels for the world's preparation phases. */
const phases: Record<Phase, string> = {
  textures: 'Verniciatura delle corazze',
  terrain: 'Costruzione del settore',
  models: 'Assemblaggio dei mech',
  shaders: 'Calibrazione dei sensori',
  frame: 'Accensione dei sistemi',
}
function start(
  create: typeof startSession,
  models: Awaited<typeof assets>,
  run: Run,
  id: number,
  card: Deploy,
) {
  title(false)
  deploying = card
  const reveal = () => {
    clearTimeout(fallback)
    void card.reveal().then(() => {
      if (deploying === card) deploying = undefined
    })
  }
  // Never strand the player behind the card if no frame is reported.
  const fallback = setTimeout(reveal, 10000)
  try {
    session = create({
      ready: reveal,
      // The world is staged in time slices (or was staged on the menu): show its real progress.
      progress: (fraction, phase) => card.progress(0.56 + 0.42 * fraction, phases[phase]),
      models,
      run,
      id,
      profile,
      audio,
      online: connection,
      changed,
      exit: home,
      next: () => {
        if (!run.mission || connection) return
        profile.mission = run.mission + 1
        profile.map = getMission(profile.mission).map
        home()
        choose(false)
      },
      retry: () => {
        if (connection) {
          session?.dispose()
          session = undefined
          title(true)
          audio.track('menu')
          lobbyScreen?.waiting()
          connection.rematch()
        } else {
          // Straight from the report to the deploy card, without the title in between.
          dispose()
          void solo()
        }
      },
    })
  } catch (e) {
    clearTimeout(fallback)
    fail(e)
  }
}
/** Shows the deploy card, then builds the session once the card is on screen. */
function mission(run: Run, squad = 1, leave?: () => void) {
  return deploy({
    map: run.map,
    ...(run.mission ? { mission: run.mission } : {}),
    squad,
    leave: () => {
      leave?.()
      title(false)
    },
  })
}
async function build(card: Deploy) {
  await card.shown
  card.progress(0.56, 'Costruzione del settore')
  // Let the label and the creeping bar reach the compositor before the session starts.
  await painted()
}
async function solo() {
  const request = ++loading
  changed()
  const run: Run = {
    map: profile.mission ? getMission(profile.mission).map : profile.map,
    ...(profile.mission ? { mission: profile.mission } : {}),
    seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
    pilots: [{ id: 1, name: profile.name, loadout: profile.loadout }],
  }
  const card = mission(run, 1, closePanel)
  deploying = card
  let parts = 0
  const part = <T>(task: Promise<T>) =>
    task.then((value) => {
      parts++
      card.progress(0.06 + parts * 0.24, parts < 2 ? 'Caricamento dei modelli' : 'Costruzione del settore')
      return value
    })
  try {
    const [{ startSession }, models] = await Promise.all([part(import('./session.ts')), part(sceneModels())])
    await build(card)
    if (request !== loading) return card.cancel()
    start(startSession, models, run, 1, card)
  } catch (e) {
    card.cancel()
    if (request === loading) fail(e)
  }
}
/** Builds the session of a co-op run. The connection holds the frames that arrive until this resolves. */
async function launch(create: typeof startSession, models: Awaited<typeof assets>, run: Run, id: number) {
  const request = loading
  const card = mission(run, run.pilots.length)
  deploying = card
  await build(card)
  if (request !== loading) return card.cancel()
  start(create, models, run, id, card)
}
async function lobby(code: string) {
  const request = ++loading
  changed()
  openPanel('Connessione…', 'Co-op   /   Squadra', backTo(coop))
  try {
    const [{ startSession }, { room }, models] = await Promise.all([
      import('./session.ts'),
      import('./ui/lobby.ts'),
      sceneModels(),
    ])
    if (request !== loading) return
    const client: Connection = connect(
      {
        code,
        map: profile.map,
        ...(profile.mission ? { mission: profile.mission } : {}),
        name: profile.name,
        loadout: profile.loadout,
      },
      {
        lobby: (data) => lobbyScreen?.update(data),
        start: (run, id) => launch(startSession, models, run, id),
        frame: (commands, removed) => session?.advance(commands, removed),
        error: (message) => {
          home()
          coop()
          notify(message)
        },
      },
    )
    connection = client
    lobbyScreen = room(client, profile, models, changed, backTo(coop))
  } catch (e) {
    if (request === loading) fail(e)
  }
}
// Prepare the selected mission's world while the player is on the selection screen.
function prewarm() {
  void Promise.all([import('./render/prewarm.ts'), assets]).then(([m, models]) => m.prewarm(profile, models))
}
function choose(team: boolean) {
  loading++
  mapSelect(
    profile,
    team,
    team ? backTo(coop) : toHome,
    forward(() => hangar(backTo(() => choose(team)))),
    team ? forward(() => lobby('')) : solo,
    prewarm,
  )
  prewarm()
}
function coop() {
  dispose()
  networkMenu(
    toHome,
    forward(() => choose(true)),
    (code) => navigate(() => lobby(code)),
    forward(() => hangar(backTo(coop))),
  )
}
get('solo').onclick = forward(() => choose(false))
get('coop').onclick = forward(coop)
get('hangar').onclick = forward(() => hangar(toHome))
get('settings').onclick = forward(() => settings(profile, changed, toHome))
get('profile').onclick = forward(() => promptName(profile, toHome))
get('help').onclick = forward(() => help(toHome))
sound.onclick = () => {
  profile.muted = !profile.muted
  changed()
}
fullscreen.hidden = !document.fullscreenEnabled
fullscreen.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    notify('Schermo intero non disponibile.')
  }
}
document.onfullscreenchange = () => {
  fullscreen.replaceChildren(icon(document.fullscreenElement ? 'collapse' : 'expand'))
  fullscreen.ariaLabel = document.fullscreenElement ? 'Esci da schermo intero' : 'Schermo intero'
}
function unlock() {
  audio.unlock()
  audio.track('menu')
  document.removeEventListener('keydown', unlock)
  document.removeEventListener('pointerdown', unlock)
}
document.addEventListener('keydown', unlock)
document.addEventListener('pointerdown', unlock)
document.addEventListener(
  'click',
  (e) => {
    if (e.target instanceof Element && e.target.closest('button')) audio.ui('click')
  },
  true,
)
document.addEventListener('pointerover', (e) => {
  if (e.target instanceof Element && e.target.matches('button')) audio.ui('hover')
})
window.addEventListener('pagehide', flush)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flush()
})
window.addEventListener('storage', adopt)
sync()
void ready().then(() => {
  // The title is on screen: from here on the player can read a notice.
  warn()
  onPersistence((state) => {
    warn()
    if (state === 'ready' || state === 'recovered') adopt()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    resume()
    adopt()
    warn()
  })
  afterBoot()
})
