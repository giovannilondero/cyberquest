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

export function input(canvas: HTMLCanvasElement, hud: HTMLElement, world: World) {
  const keyboard = Keyboard.actions(window, {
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
  const activity = {
    device: (matchMedia('(pointer:coarse)').matches ? 'touch' : 'keyboard') as Device,
    moved: false,
    fired: false,
  }
  window.addEventListener(
    'keydown',
    () => {
      activity.device = 'keyboard'
    },
    opts,
  )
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
  function clear() {
    firing.clear()
    tapped = hack = dash = gear = false
    choice = -1
    live = directional = false
    sight.firing(false)
    sync()
    left.release()
    right.release()
    keyboard.snapshot()
    pad.snapshot()
  }
  return {
    clear,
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
    menu(navigate: (key: InventoryKey) => void) {
      const { buttons: b } = pad.snapshot()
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
    sample(p: Player, active: boolean) {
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
