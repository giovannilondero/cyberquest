import {
  createElement,
  ArrowLeft,
  Box,
  Settings,
  Check,
  ChevronRight,
  ChevronsRight,
  Copy,
  Crosshair,
  Cpu,
  Fullscreen,
  Keyboard,
  Maximize,
  Minimize,
  Play,
  RotateCw,
  Shield,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  Zap,
  Pause,
  Move,
  Radio,
  Wrench,
  TriangleAlert,
  Mouse,
  Pencil,
  Link,
  Hexagon,
} from 'lucide'

const icons = {
  back: ArrowLeft,
  box: Box,
  settings: Settings,
  check: Check,
  arrow: ChevronRight,
  next: ChevronsRight,
  copy: Copy,
  target: Crosshair,
  cpu: Cpu,
  screen: Fullscreen,
  keyboard: Keyboard,
  expand: Maximize,
  collapse: Minimize,
  play: Play,
  rotate: RotateCw,
  shield: Shield,
  pilot: UserRound,
  group: Users,
  volume: Volume2,
  mute: VolumeX,
  zap: Zap,
  pause: Pause,
  move: Move,
  radio: Radio,
  tool: Wrench,
  warning: TriangleAlert,
  mouse: Mouse,
  edit: Pencil,
  link: Link,
  hex: Hexagon,
}
export type Icon = keyof typeof icons
export function icon(name: Icon) {
  const node = createElement(icons[name], { 'aria-hidden': 'true', 'stroke-width': 1.9 })
  if (name === 'play') node.setAttribute('fill', 'currentColor')
  return node
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', content = '') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = content
  return e
}
export function button(text: string, action: () => void, cls = 'row', glyph?: Icon) {
  const btn = el('button', cls, text)
  btn.type = 'button'
  if (glyph) btn.prepend(icon(glyph))
  btn.onclick = action
  return btn
}
export function get<T extends HTMLElement = HTMLElement>(id: string) {
  const target = document.getElementById(id)
  if (!target) throw new Error('Elemento mancante ' + id)
  return target as T
}
let timer = 0
export function notify(text: string) {
  const message = get('message')
  message.textContent = text
  message.hidden = false
  message.setAttribute('popover', 'manual')
  message.showPopover()
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    message.hidePopover()
    message.hidden = true
  }, 3500)
}
export function mountIcons() {
  for (const [name, glyph] of Object.entries(icons)) {
    for (const node of document.querySelectorAll('[data-icon="' + name + '"]'))
      node.replaceWith(
        createElement(glyph, {
          'aria-hidden': 'true',
          'stroke-width': 2,
          fill: name === 'play' ? 'currentColor' : 'none',
        }),
      )
  }
}
