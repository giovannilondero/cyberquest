import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/barlow-condensed/latin-800.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './ui/base.css'
import { embers } from './ui/atmosphere.ts'
import { ready } from './ui/boot.ts'
import './ui/panel.css'
import './ui/hud.css'
import { get, mountIcons, button, icon, notify, el } from './ui/elements.ts'
import { readProfile, save } from './profile.ts'
import { help, settings, promptName, closePanel, openPanel } from './ui/panel.ts'
import { garage, mapSelect, networkMenu } from './ui/setup.ts'
import { connect, type Connection } from './net/client.ts'
import { createAudio } from './audio/index.ts'
import { getMission } from './campaign.ts'
import type { Run } from './game.ts'
import type { startSession } from './session.ts'

mountIcons()
const sparks = embers(get('embers'))
sparks(true)
const profile = readProfile()
const audio = createAudio()
const sound = get('sound'),
  fullscreen = get('fullscreen')
let session: ReturnType<typeof startSession> | undefined
let connection: Connection | undefined
let lobbyScreen: ReturnType<typeof import('./ui/lobby.ts').room> | undefined
let loading = 0
const variant = new URLSearchParams(location.search).get('models')
const family =
  variant === 'cyborg' || variant === 'weapons' || variant === 'bosses' || variant === 'enemies'
    ? variant
    : undefined
const assets =
  variant === null || variant === 'baku' || family
    ? import('./render/load-models.ts')
        .then((m) => m.loadModels(family ? [family] : undefined))
        .catch((error) => {
          console.warn(error)
          notify('Modelli Baku non disponibili. Uso i modelli originali.')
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
  if (!save(profile)) notify('Salvataggio locale non disponibile.')
}
function dispose() {
  loading++
  lobbyScreen?.dispose()
  lobbyScreen = undefined
  connection?.close()
  session?.dispose()
  connection = undefined
  session = undefined
}
function title(active: boolean) {
  get('home').hidden = get('cover').hidden = !active
  sparks(active)
}
function home() {
  dispose()
  title(true)
  closePanel()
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
function start(create: typeof startSession, models: Awaited<typeof assets>, run: Run, id: number) {
  title(false)
  try {
    session = create({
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
          home()
          void solo()
        }
      },
    })
  } catch (e) {
    fail(e)
  }
}
async function solo() {
  const request = ++loading
  changed()
  openPanel('Connessione…', 'In solo', home)
  try {
    const [{ startSession }, models] = await Promise.all([import('./session.ts'), sceneModels()])
    if (request !== loading) return
    start(
      startSession,
      models,
      {
        map: profile.mission ? getMission(profile.mission).map : profile.map,
        ...(profile.mission ? { mission: profile.mission } : {}),
        seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
        pilots: [{ id: 1, name: profile.name, loadout: profile.loadout }],
      },
      1,
    )
  } catch (e) {
    if (request === loading) fail(e)
  }
}
async function lobby(code: string) {
  const request = ++loading
  changed()
  openPanel('Connessione…', 'Co-op   /   Squadra', coop)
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
        start: (run, id) => start(startSession, models, run, id),
        frame: (commands, removed) => session?.advance(commands, removed),
        error: (message) => {
          home()
          coop()
          notify(message)
        },
      },
    )
    connection = client
    lobbyScreen = room(client, profile, models, changed, coop)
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
    team ? coop : home,
    () => hangar(() => choose(team)),
    team ? () => lobby('') : solo,
    prewarm,
  )
  prewarm()
}
function coop() {
  dispose()
  networkMenu(
    home,
    () => choose(true),
    lobby,
    () => hangar(coop),
  )
}
get('solo').onclick = () => choose(false)
get('coop').onclick = coop
get('hangar').onclick = () => hangar(home)
get('settings').onclick = () => settings(profile, changed, home)
get('profile').onclick = () => promptName(profile, home)
get('help').onclick = () => help(home)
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
sync()
void ready()
