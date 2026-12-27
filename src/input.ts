import { Gamepad, Keyboard } from '@typeonce/ritmo-browser'
import type { Controls, Player } from './game.ts'
import type { World } from './render/world.ts'
import { el } from './ui/elements.ts'
import type { InventoryKey } from './ui/inventory.ts'
import type { Device } from './ui/coaching.ts'
import { reticle } from './ui/reticle.ts'

function stick(parent: HTMLElement, side: 'left' | 'right') {
  const base = el('div', 'stick ' + side)
  const knob = el('span')
  base.append(knob)
  parent.append(base)
  let pointer = -1,
    x = 0,
    y = 0
  function release() {
    pointer = -1
    x = y = 0
    knob.style.transform = ''
  }
  function update(e: PointerEvent) {
    if (pointer !== e.pointerId) return
    const rect = base.getBoundingClientRect()
    const dx = e.clientX - rect.x - rect.width * 0.5
    const dy = e.clientY - rect.y - rect.height * 0.5
    const max = rect.width * 0.38
    const r = Math.max(max, Math.hypot(dx, dy))
    x = dx / r
    y = dy / r
    knob.style.transform = 'translate(' + x * max + 'px,' + y * max + 'px)'
  }
  base.onpointerdown = (e) => {
    if (pointer !== -1) return
    pointer = e.pointerId
    base.setPointerCapture(pointer)
    update(e)
  }
  base.onpointermove = update
  base.onlostpointercapture = (e) => {
    if (pointer === e.pointerId) release()
  }
  return { release, read: () => ({ x, y }) }
}

/**
 * Whether the player is at the game: the page is visible and has the focus. The one place that
 * knows it: `input` reads nothing for the game while `here()` is false, and `onChange` runs once
 * per loss and once per return, whatever the order of the browser's events. Create it before
 * `input`, so a key or tap that brings the player back is handled after the return.
 */
export function attention(onChange: (here: boolean) => void) {
  const stop = new AbortController()
  const visible = () => document.visibilityState === 'visible'
  let here = visible() && document.hasFocus()
  function set(next: boolean) {
    if (next === here) return
    here = next
    onChange(here)
  }
  const read = () => set(visible() && document.hasFocus())
  const lose = () => set(false)
  const opts = { signal: stop.signal }
  window.addEventListener('blur', lose, opts)
  window.addEventListener('focus', () => set(visible()), opts)
  window.addEventListener('pagehide', lose, opts)
  window.addEventListener('pageshow', read, opts)
  document.addEventListener('visibilitychange', read, opts)
  // Using the page proves the focus even if its event never came. Some touch
  // browsers do not report a focused document at all: there a tap is enough.
  const early = { ...opts, capture: true }
  window.addEventListener('keydown', () => here || read(), early)
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!here) set(visible() && (e.pointerType === 'touch' || document.hasFocus()))
    },
    early,
  )
  return { here: () => here, dispose: () => stop.abort() }
}
export type Attention = ReturnType<typeof attention>

const keys = () =>
  Keyboard.actions(window, {
    move: Keyboard.vector({ up: ['w'], down: ['s'], left: ['a'], right: ['d'] }),
    aim: Keyboard.vector({
      up: ['ArrowUp'],
      down: ['ArrowDown'],
      left: ['ArrowLeft'],
      right: ['ArrowRight'],
    }),
    dash: [' ', 'Shift'],
    hack: ['e'],
    gear: ['f'],
    inventory: ['i'],
    map: ['m'],
    pause: ['Escape', 'p'],
    one: ['1'],
    two: ['2'],
    three: ['3'],
    four: ['4'],
  })

export function input(canvas: HTMLCanvasElement, hud: HTMLElement, world: World, focus: Attention) {
  let keyboard = keys()
  const pad = Gamepad.actions(window, {
    move: Gamepad.vector({ stick: 'left' }),
    aim: Gamepad.vector({ stick: 'right' }),
    dash: ['leftTrigger', 'south'],
    hack: ['rightTrigger', 'west'],
    gear: ['north'],
    next: ['rightBumper'],
    previous: ['leftBumper'],
    inventory: ['select'],
    map: ['dpadUp'],
    pause: ['start'],
  })
  const left = stick(hud, 'left'),
    right = stick(hud, 'right')
  const firing = new Set<number>()
  let weapon = 0,
    tapped = false,
    hack = false,
    dash = false,
    gear = false,
    choice = -1
  let px = innerWidth * 0.5,
    py = innerHeight * 0.25,
    yaw = Math.PI,
    mouse = true
  // The reticle replaces the system cursor only while a real mouse aims at the
  // arena during play: touch, gamepad, arrow keys, menus and HUD buttons hide it.
  const sight = reticle(hud)
  let directional = false,
    hovering = false,
    live = false
  function sync() {
    const on = hovering && mouse && live
    sight.show(live && (on || directional))
    canvas.classList.toggle('aiming', on)
  }
  const stop = new AbortController()
  const opts = { signal: stop.signal }
  // Keys seen going down since the last loss of focus. A key held through it comes back as a
  // repeat, which Ritmo reads as a press: it may move the pilot again, but not dash.
  const down = new Set<string>()
  let echo = false
  const activity = {
    device: (matchMedia('(pointer:coarse)').matches ? 'touch' : 'keyboard') as Device,
    moved: false,
    fired: false,
  }
  window.addEventListener(
    'keydown',
    (e) => {
      activity.device = 'keyboard'
      if (e.repeat && !down.has(e.code)) echo = true
      down.add(e.code)
    },
    opts,
  )
  window.addEventListener('keyup', (e) => down.delete(e.code), opts)
  window.addEventListener(
    'pointerdown',
    (e) => {
      activity.device = e.pointerType === 'touch' ? 'touch' : 'keyboard'
    },
    opts,
  )
  function point(e: PointerEvent) {
    mouse = true
    directional = false
    px = e.clientX
    py = e.clientY
    const fine = e.pointerType === 'mouse'
    if (fine) sight.move(px, py)
    if (fine !== hovering) {
      hovering = fine
      sync()
    }
  }
  canvas.addEventListener('pointermove', point, opts)
  canvas.addEventListener('pointerenter', point, opts)
  canvas.addEventListener(
    'pointerleave',
    () => {
      hovering = false
      sync()
    },
    opts,
  )
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      point(e)
      canvas.setPointerCapture(e.pointerId)
      if (e.button === 0) {
        firing.add(e.pointerId)
        tapped = true
      }
      sight.firing(firing.size > 0)
      if (e.button === 2) hack = true
    },
    opts,
  )
  function releaseFire(e: PointerEvent) {
    if (firing.delete(e.pointerId)) sight.firing(firing.size > 0)
  }
  canvas.addEventListener('pointerup', releaseFire, opts)
  canvas.addEventListener('pointercancel', releaseFire, opts)
  canvas.addEventListener('lostpointercapture', releaseFire, opts)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opts)
  canvas.addEventListener(
    'wheel',
    (e) => {
      weapon = (weapon + Math.sign(e.deltaY) + 4) % 4
    },
    opts,
  )
  /** Forgets presses not sampled yet. A button still held needs a release before it acts again. */
  function drain() {
    tapped = hack = dash = gear = echo = false
    keyboard.snapshot()
    pad.snapshot()
  }
  /** Lets go of everything, but keeps the selected slot and a draft choice not sampled yet. */
  function release() {
    firing.clear()
    live = directional = false
    sight.firing(false)
    sync()
    left.release()
    right.release()
    drain()
  }
  return {
    clear() {
      choice = -1
      release()
    },
    drain,
    /** The player left: a key may come up unseen, so the keyboard starts again with nothing held. */
    lose() {
      keyboard.dispose()
      keyboard = keys()
      down.clear()
      release()
    },
    activity,
    confirmHit: sight.confirm,
    weapon: (index: number) => {
      weapon = index
    },
    hack: () => {
      hack = true
    },
    dash: () => {
      dash = true
    },
    gear: () => {
      gear = true
    },
    choose: (i: number) => {
      choice = i
    },
    /** One edge for pause or draft. A chord can close or move, never buy a card. */
    dialog(): 'close' | 'previous' | 'next' | 'confirm' | 'disconnect' | undefined {
      const { buttons: b, connected } = pad.snapshot()
      if (!focus.here()) return
      if (!connected) return 'disconnect'
      if (b.start.pressed || b.east.pressed) return 'close'
      if (b.dpadLeft.pressed || b.dpadUp.pressed) return 'previous'
      if (b.dpadRight.pressed || b.dpadDown.pressed) return 'next'
      if (b.south.pressed) return 'confirm'
    },
    menu(navigate: (key: InventoryKey) => void) {
      const { buttons: b } = pad.snapshot()
      if (!focus.here()) return
      if (b.select.pressed || b.east.pressed || b.start.pressed) navigate('close')
      else if (b.south.pressed) navigate('confirm')
      else if (b.leftBumper.pressed || b.dpadLeft.pressed) navigate('prevSlot')
      else if (b.rightBumper.pressed || b.dpadRight.pressed) navigate('nextSlot')
      else if (b.dpadUp.pressed) navigate('prevGun')
      else if (b.dpadDown.pressed) navigate('nextGun')
    },
    /** Live mouse aim from `p` for drawing, without consuming input. NaN for sticks and arrow keys. */
    aimYaw(p: Player) {
      return mouse && live && !directional ? world.aim(px, py, p) : Number.NaN
    },
    /**
     * The controls for the next tick, neutral unless `active` and the player is at the game. On
     * return a held stick or key moves (and an aiming stick fires) again at once, while dash,
     * Breccia, tool, slot and menu buttons need a fresh press.
     */
    sample(p: Player, active: boolean) {
      active &&= focus.here()
      if (echo) {
        echo = false
        keyboard.snapshot()
      }
      const { actions, vectors } = keyboard.snapshot()
      const gamepad = pad.snapshot()
      const buttons = gamepad.actions
      if (active && buttons.next.pressed) weapon = (weapon + 1) % 4
      if (active && buttons.previous.pressed) weapon = (weapon + 3) % 4
      const { one, two, three, four } = actions
      const change = [one, two, three, four].findIndex((a) => a.pressed)
      if (change !== -1 && active) weapon = change
      const touch = right.read()
      const analog = gamepad.vectors.aim
      const aim = Math.hypot(touch.x, touch.y) > 0.2 ? touch : analog.x || analog.y ? analog : vectors.aim
      const shooting = aim.x !== 0 || aim.y !== 0
      directional = shooting
      if (shooting) {
        mouse = false
        yaw = Math.atan2(aim.x, aim.y)
        const lead = innerWidth < innerHeight ? 4.6 : 6.5
        const pip = world.project(p.x + Math.sin(yaw) * lead, 0.85, p.z + Math.cos(yaw) * lead)
        sight.move(pip.x, pip.y)
      } else if (mouse) yaw = world.aim(px, py, p)
      live = active
      sync()
      const move = left.read()
      const controls: Controls = {
        x: active ? move.x || vectors.move.x || gamepad.vectors.move.x : 0,
        z: active ? move.y || vectors.move.y || gamepad.vectors.move.y : 0,
        yaw,
        weapon,
        choice,
        fire: active && (firing.size > 0 || tapped || shooting),
        dash: active && (dash || actions.dash.pressed || buttons.dash.pressed),
        hack: active && (hack || actions.hack.pressed || buttons.hack.pressed),
        gear: active && (gear || actions.gear.pressed || buttons.gear.pressed),
      }
      if (active) {
        if (
          analog.x ||
          analog.y ||
          gamepad.vectors.move.x ||
          gamepad.vectors.move.y ||
          buttons.hack.pressed ||
          buttons.dash.pressed ||
          buttons.gear.pressed ||
          buttons.next.pressed ||
          buttons.previous.pressed ||
          buttons.inventory.pressed ||
          buttons.map.pressed ||
          buttons.pause.pressed
        )
          activity.device = 'gamepad'
        activity.moved ||= !!(controls.x || controls.z)
        activity.fired ||= controls.fire
      }
      choice = -1
      tapped = dash = hack = gear = false
      return {
        controls,
        map: active && (buttons.map.pressed || actions.map.pressed),
        inventory: active && (buttons.inventory.pressed || actions.inventory.pressed),
        pause: active && (actions.pause.pressed || buttons.pause.pressed),
      }
    },
    dispose() {
      stop.abort()
      sight.dispose()
      canvas.classList.remove('aiming')
      keyboard.dispose()
      pad.dispose()
    },
  }
}
export type Input = ReturnType<typeof input>
