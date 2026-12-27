import { recordingId, recordings, recoverRecording } from './recordings.ts'
import { playStory, playRecording } from './ui/story.ts'
import { chipsUnlockedBy } from './chips.ts'
import { evolved, evolutions } from './sim/evolution.ts'
import { navigation, events } from './ui/navigation.ts'
import { tacticalMap } from './ui/tactical.ts'
import { inventory } from './ui/inventory.ts'
import { arsenal } from './ui/labels.ts'
import type { Models } from './render/baku.ts'
import { defaultGuns, EMPTY_GUN, neutral, type Run, type Command, type View } from './game.ts'
import { getMission, missions } from './campaign.ts'
import { createSimulation } from './sim/index.ts'
import { DRAFT_INTRO, DRAFT_SECONDS } from './sim/catalog.ts'
import { createWorld, type Progress } from './render/world.ts'
import { createPresenter } from './render/interpolate.ts'
import { FixedStep, FrameTimer, Playout, presentAt, SnapshotRing } from './render/playout.ts'
import { attention, input } from './input.ts'
import { button, el, get, notify } from './ui/elements.ts'
import { hud } from './ui/hud.ts'
import { finale, FINALE_SECONDS, type Finale } from './render/finale.ts'
import { announce } from './ui/interlude.ts'
import { draft, outcome, revealSeconds } from './ui/progress.ts'
import { closePanel, openPanel, help, settings } from './ui/panel.ts'
import type { Connection } from './net/client.ts'
import type { Profile } from './profile.ts'
import type { createAudio } from './audio/index.ts'

/** `?interp=0` draws the newest tick as is (the pre-interpolation renderer), for A/B comparison. */
const interpolation = new URLSearchParams(location.search).get('interp') !== '0'

interface SessionOptions {
  models: Models | undefined
  run: Run
  id: number
  profile: Profile
  audio: ReturnType<typeof createAudio>
  online: Connection | undefined
  changed: () => void
  next: () => void
  retry: () => void
  exit: () => void
  /** Called once, right after the first frame of the world has been drawn. */
  ready?: () => void
  /** Preparation of the world before its first frame (see `Phase`), for a loading screen. */
  progress?: Progress
}

export function startSession({
  models,
  run,
  id,
  profile,
  audio,
  online,
  changed,
  next,
  retry,
  exit,
  ready,
  progress: preparing,
}: SessionOptions) {
  const canvas = get<HTMLCanvasElement>('world')
  const overlay = get('hud')
  const simulation = createSimulation(run)
  const world = createWorld(canvas, run, id, profile, models, preparing ? { onProgress: preparing } : {})
  const focus = attention((here) => (here ? back() : away()))
  const controls = input(canvas, overlay, world, focus)
  controls.weapon(profile.weapon)
  const nav = run.mission ? navigation(getMission(run.mission)) : undefined
  const display = hud(
    overlay,
    world,
    controls,
    run.map,
    pause,
    !!online,
    openInventory,
    profile.runs < 3 && !profile.wins,
    nav,
    openMap,
    profile,
  )
  let firstDraw = true
  let stopStory: (() => void) | undefined
  let recovered: number | undefined
  let waiting: HTMLElement | undefined
  let view = simulation.view()
  let paused: false | 'menu' | 'panel' = false,
    finished = false,
    disposed = false
  let frame = 0,
    last = 0
  // Solo steps a fixed timestep; co-op steps on arrival and presents along a playout clock.
  const clock = new FixedStep()
  const timer = new FrameTimer()
  const playout = new Playout()
  const ring = new SnapshotRing()
  const presenter = createPresenter()
  ring.put(view)
  let clearCue: (() => void) | undefined
  let startedAt = 0
  let ending: Finale | undefined
  let showReport: (() => void) | undefined
  let beforeDraft: readonly string[] = []
  let progress: ReturnType<typeof draft> | undefined
  const local = () => view.players.find((p) => p.id === id)!
  let bag: ReturnType<typeof inventory> | undefined
  let fitting: { weapon: number; swap: number } | undefined
  let mapPanel: ReturnType<typeof tacticalMap> | undefined
  function openMap() {
    if (
      !nav ||
      !view.expedition ||
      view.expedition.stage === 'boss' ||
      view.phase !== 'fight' ||
      finished ||
      waiting ||
      local().hp <= 0
    )
      return
    paused = 'panel'
    controls.clear()
    online?.send({ ...neutral, weapon: local().weapon })
    mapPanel = tacticalMap(getMission(view.expedition.mission), nav, !!online, resume, view, local())
  }
  function openInventory() {
    if (view.phase !== 'fight' || finished || waiting || local().hp <= 0) return
    paused = 'panel'
    controls.clear()
    online?.send({ ...neutral, weapon: local().weapon })
    bag = inventory(local(), !!online, resume, (slot, gun) => {
      controls.weapon(slot)
      const refit = { weapon: slot, swap: gun }
      if (online) online.send({ ...neutral, ...refit })
      else fitting = refit
      resume()
    })
  }
  function resume() {
    bag = undefined
    mapPanel = undefined
    closePanel()
    canvas.focus()
    last = 0
    clock.reset()
    controls.clear()
    paused = false
  }
  function pause() {
    if (view.phase !== 'fight' || finished) return
    paused = 'menu'
    controls.clear()
    online?.send({ ...neutral, weapon: local().weapon })
    const panel = openPanel(
      online ? 'Menu squadra' : 'In pausa',
      online ? 'Co-op   /   Partita in corso' : 'In solo',
      resume,
    )
    if (online) panel.append(el('p', 'hint', 'La partita continua per tutti mentre il menu è aperto.'))
    panel.append(
      button('Riprendi', resume, 'row primary', 'play'),
      ...(local().hp > 0 ? [button('Inventario', openInventory, 'row', 'box')] : []),
      ...(view.expedition && view.expedition.stage !== 'boss' && local().hp > 0
        ? [button('Mappa tattica', openMap, 'row', 'target')]
        : []),
      button('Comandi', () => subpanel(() => help(pause)), 'row', 'keyboard'),
      button('Impostazioni', () => subpanel(() => settings(profile, changed, pause)), 'row', 'settings'),
      button('Abbandona partita', exit, 'flat', 'back'),
    )
  }
  function subpanel(open: () => void) {
    paused = 'panel'
    controls.drain()
    open()
  }
  /** The page is no longer visible and focused: once per loss, in any order of its events. */
  function away() {
    controls.lose()
    settle()
  }
  /** Leaves the match safe while the player is away, also when it starts like that. */
  function settle() {
    // Stories pause themselves. Before the first tick and after the last there is nothing to stop.
    if (focus.here() || stopStory || waiting || finished) return
    if (online) {
      // No later frame may come: the neutral state goes out now, with a draft choice not sampled yet.
      const { weapon, choice } = controls.sample(local(), false).controls
      online.send({ ...neutral, weapon, choice }, true)
    } else if (view.phase === 'fight' && !paused) pause()
  }
  /** The player is at the game again. A paused fight stays paused. */
  function back() {
    controls.drain()
    clock.reset()
    last = 0
  }
  function dismiss() {
    clearCue?.()
    clearCue = undefined
  }
  function transition(previous: typeof view) {
    dismiss()
    progress = undefined
    bag = undefined
    mapPanel = undefined
    fitting = undefined
    controls.clear()
    paused = false
    overlay.hidden = view.phase !== 'fight'
    if (view.phase === 'fight') {
      resume()
      audio.track(view.wave === 4 ? 'boss' : 'battle')
      // The squad already has the neutral state; a solo fight must not start unattended.
      if (!online) settle()
      return
    }
    closePanel()
    startedAt = performance.now()
    clearCue = announce(overlay, view, run.map)
    if (view.phase === 'draft') {
      beforeDraft = local().upgrades
      audio.ui('draft')
    } else {
      // Persist immediately, even when the tab closes during the death sequence.
      finished = true
      ending = finale(previous, view, id, matchMedia('(prefers-reduced-motion: reduce)').matches)
      const player = local()
      const completed = profile.completed.length
      if (run.mission && view.phase === 'won') {
        if (!profile.completed.includes(run.mission)) profile.completed.push(run.mission)
        if (online && run.mission === profile.mission && run.mission < missions.length) {
          profile.mission++
          profile.map = getMission(profile.mission).map
        }
      }
      profile.runs++
      profile.wins += Number(view.phase === 'won')
      profile.kills += player.kills
      profile.best = Math.max(profile.best, player.kills)
      changed()
      audio.track('off')
      audio.ui(view.phase)
      const track = recovered
      showReport = () =>
        outcome(
          view,
          player,
          run.map,
          retry,
          exit,
          !!online,
          next,
          chipsUnlockedBy(completed, profile.completed.length),
          track
            ? {
                title: recordings[track - 1]!.title,
                play: () => {
                  stopStory = playRecording(track, profile, () => {
                    stopStory = undefined
                  })
                },
              }
            : undefined,
        )
    }
  }
  function advance(commands: Command[], removed: number[]) {
    if (disposed || finished) return
    // A slow client may outlive the server's loading window. The first
    // authoritative frame always takes precedence over local playback.
    if (stopStory) {
      stopStory()
      beginFight()
    }
    if (waiting) {
      waiting.remove()
      waiting = undefined
      controls.clear()
      settle()
    }
    for (const removedId of removed) {
      const player = view.players.find((p) => p.id === removedId)
      if (player) notify(player.name + ' ha lasciato la partita')
      simulation.remove(removedId)
    }
    const previous = view
    const phase = view.phase
    view = simulation.step(commands)
    ring.put(view)
    if (online) playout.arrive(view.tick, performance.now())
    // Every tick, so combat feedback never misses a hit on frames that run several ticks.
    display.collect(view, id)
    const now = local()
    const old = previous.players.find((p) => p.id === id)
    if ((bag || mapPanel) && now.hp <= 0) resume()
    if (mapPanel && view.phase === 'fight') {
      if (view.expedition?.stage === 'boss') resume()
      else if (
        view.tick % 10 === 0 ||
        previous.expedition?.incident?.state !== view.expedition?.incident?.state ||
        previous.expedition?.stage !== view.expedition?.stage
      )
        mapPanel.refresh(view, now)
    }
    const count = old?.reserve?.length ?? 0
    const reserve = now.reserve ?? []
    const guns = now.loadout.guns!
    const refitted = old && guns.some((g, i) => g !== old.loadout.guns?.[i])
    if (reserve.length > count || refitted) {
      bag?.refresh(now)
      const changes: string[] = []
      if (refitted) {
        guns.forEach((gun, i) => {
          if (gun === EMPTY_GUN || gun === old.loadout.guns?.[i]) return
          const name = evolved(gun, now.upgrades) ? evolutions[gun]!.name : arsenal[gun]
          changes.push('Slot ' + (i + 1) + ' · ' + name)
        })
      }
      if (reserve.length > count) {
        changes.push(
          reserve
            .slice(count)
            .map((gun) => arsenal[gun])
            .join(' · ') + ' in riserva  ·  Inventario',
        )
      }
      audio.ui('click')
      notify(changes.join('   /   '))
    }
    const exp = view.expedition
    if (exp?.incident && previous.expedition?.incident?.state !== exp.incident.state) {
      if (exp.incident.state === 'won')
        notify('Evento completato · +30 CR · ' + events[exp.incident.kind].perk)
      if (exp.incident.state === 'lost') notify('Segnale perso · Evento terminato')
    }
    if (
      exp?.props?.some((p) => p.kind === 'vault' && p.hp === 0) &&
      previous.expedition?.props?.some((p) => p.kind === 'vault' && p.hp > 0)
    ) {
      if (recoverRecording(profile.recordings, exp.mission)) {
        recovered = recordingId(exp.mission)
        notify('Canale 3 · Trasmissione recuperata · +45 CR e torretta')
        changed()
      } else notify('Deposito segreto · +45 CR e torretta')
    }
    if (phase === 'draft' && view.phase === 'fight') {
      const player = local()
      const acquired = (player.loadout.guns ?? defaultGuns).filter(
        (g) => evolved(g, player.upgrades) && !evolved(g, beforeDraft),
      )
      if (acquired.length) notify('Evoluzione · ' + acquired.map((g) => evolutions[g]!.name).join(' / '))
    }
    if (view.events.length) {
      if (old && now.kills > old.kills) controls.confirmHit(true)
      else if (view.events.some((e) => e.kind === 'hit' && e.playerId === id && e.value > 0))
        controls.confirmHit(false)
      audio.play(view.events, id)
      if (view.expedition && view.events.some((e) => e.kind === 'wave' && e.value === 4)) audio.track('boss')
      world.emit(view)
      if (view.events.some((e) => e.kind === 'chain')) notify('Breccia concatenata  ·  +50% raggio')
    }
    if (view.phase !== phase) transition(previous)
    progress?.update(Math.min(view.draftSeconds, DRAFT_SECONDS))
    return view
  }
  let announced = false
  let hudShown = true
  function drawn() {
    if (announced) return
    announced = true
    ready?.()
  }
  function render(now: number) {
    if (disposed) return
    // The world prepares in time slices (see render/world.ts): draw nothing until it can.
    if (!world.prepared) {
      frame = requestAnimationFrame(render)
      return
    }
    if (stopStory) {
      // Warm the actual world exactly once. Leave the simulation on tick 0.
      if (firstDraw) {
        world.draw(view, local(), 0)
        firstDraw = false
        drawn()
      }
      frame = requestAnimationFrame(render)
      return
    }
    // Interpolated frames run on a cadence-smoothed clock (rAF timestamps are noisy).
    const time = timer.frame(now)
    const dt = !last ? 0 : interpolation ? Math.min(0.1, timer.dt) : Math.min(0.1, (now - last) / 1000)
    last = now
    if (bag) controls.menu(bag.navigate)
    else if (mapPanel) controls.menu(mapPanel.navigate)
    else if (paused) {
      if (controls.dialog() === 'close') {
        if (paused === 'menu') resume()
        else pause()
      }
    } else if (progress) {
      const intent = controls.dialog()
      if (intent && intent !== 'close') progress.navigate(intent)
    }
    if (!paused && !finished && !waiting) {
      if (!online) clock.accumulate(dt)
      // Consume pressed edges only when the simulation can accept them.
      if (online || clock.due) {
        const {
          controls: state,
          pause: requested,
          inventory: refit,
          map: plan,
        } = controls.sample(local(), view.phase === 'fight')
        // Consume a confirmed refit only when a tick actually runs. Opening a
        // menu in the same frame must not discard the pending command.
        if (requested) pause()
        else if (refit) openInventory()
        else if (plan && nav && view.expedition?.stage !== 'boss') openMap()
        else if (online) {
          // Away, the squad already has the neutral state: only a draft choice may follow it.
          if (focus.here() || state.choice >= 0) online.send(state)
        } else {
          const command = { ...state, ...fitting, id }
          fitting = undefined
          // Sampled input feeds the ticks right away, then the frame is drawn.
          clock.drain(() => {
            advance([command], [])
            command.gear = command.hack = command.dash = false
            command.choice = -1
            delete command.swap
            if (view.phase === 'draft') {
              clock.reset()
              return false
            }
            return !finished && !paused
          })
        }
      }
      if (!online && interpolation) clock.settle()
    }
    // A fight that starts paused still needs its first frame behind the dialog.
    if (!paused || online || !hudShown) {
      const shown = present(time, Math.min(0.1, timer.dt))
      const p = shown.players.find((player) => player.id === id)!
      const seconds = Math.max(0, (now - startedAt) / 1000)
      if (ending) ending.elapsed = Math.min(FINALE_SECONDS, seconds)
      world.draw(shown, p, dt, ending)
      drawn()
      if (!hudShown) {
        hudShown = true
        overlay.hidden = false
      }
      if (view.phase === 'fight') display(shown, p)
      if (view.phase === 'draft' && !progress) {
        // Use the server's clock in co-op. The cards animate in during the
        // last part of the announcement, leaving a full decision window.
        const remaining = view.draftSeconds > 0 ? view.draftSeconds - DRAFT_SECONDS : DRAFT_INTRO - seconds
        if (remaining <= revealSeconds) {
          dismiss()
          controls.drain()
          progress = draft(p, view.wave, controls.choose, exit, view.expedition?.level)
          progress.update(Math.min(view.draftSeconds, DRAFT_SECONDS))
        }
      }
      if (ending && seconds >= FINALE_SECONDS) {
        dismiss()
        if (run.mission && profile.scenes && view.phase === 'won') {
          audio.track('menu')
          stopStory = playStory(
            run.mission,
            'victory',
            profile,
            online ? 'squad' : 'solo',
            () => {
              stopStory = undefined
              audio.track('off')
              showReport?.()
            },
            controls,
          )
        } else showReport?.()
        return
      }
      if (firstDraw && online && !view.tick) {
        firstDraw = false
        // Give the browser a chance to present the arena before allowing tick 1.
        requestAnimationFrame(() => {
          if (!disposed && !view.tick) online.loaded()
        })
      }
    }
    frame = requestAnimationFrame(render)
  }
  /**
   * The view to draw this frame: positions between the two ticks around the presentation
   * time, everything else (and `tick`, `events`) from the newest tick. Drafts, the finale,
   * the co-op handshake and `?interp=0` draw the newest tick as before.
   */
  function present(now: number, dt: number): View {
    if (!interpolation) return view
    // The co-op clock keeps running through drafts and menus so it never jumps back.
    const position = online ? playout.frame(now, dt, view.tick, view.tick - ring.size + 2) : NaN
    if (ending || waiting || view.phase !== 'fight' || !view.tick) return view
    const shown = presentAt(presenter, ring, view, online ? position : view.tick - 1 + clock.alpha)
    // The local mech follows the mouse at once: presentation only, commands are unchanged.
    const p = shown.players.find((player) => player.id === id)
    if (shown !== view && p && !online && !paused && p.hp > 0) {
      const yaw = controls.aimYaw(p)
      if (Number.isFinite(yaw)) p.yaw = yaw
    }
    return shown
  }
  canvas.tabIndex = -1
  canvas.hidden = false
  function beginFight() {
    stopStory = undefined
    // Shown with the first frame of the world, which may still be preparing.
    hudShown = false
    resume()
    audio.ui('start')
    audio.track('battle')
    // Even if the intro was skipped immediately, draw before signalling ready.
    firstDraw = true
    if (online && view.tick === 0) {
      waiting = el('div', 'story-wait', 'In attesa della squadra…')
      waiting.setAttribute('role', 'status')
      overlay.after(waiting)
    }
    settle()
  }
  const mission = run.mission
  if (mission && profile.scenes && !profile.introduced.includes(mission)) {
    closePanel()
    overlay.hidden = true
    stopStory = playStory(
      mission,
      'intro',
      profile,
      online ? 'squad' : 'solo',
      () => {
        profile.introduced.push(mission)
        changed()
        beginFight()
      },
      controls,
    )
  } else beginFight()
  frame = requestAnimationFrame(render)
  return {
    advance,
    dispose() {
      disposed = true
      stopStory?.()
      waiting?.remove()
      dismiss()
      cancelAnimationFrame(frame)
      focus.dispose()
      controls.dispose()
      world.dispose()
      canvas.hidden = overlay.hidden = true
      overlay.replaceChildren()
    },
  }
}
