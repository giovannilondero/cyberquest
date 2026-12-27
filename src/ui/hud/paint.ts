// Overlay painter for the full-screen HUD canvas.
//
// Two ideas keep it cheap:
// - Dirty rectangles: every primitive records the box it touched, and the next
//   frame clears only those boxes instead of the whole screen (a quiet frame
//   clears nothing at all).
// - Sprites: text is rasterised once per (style, string) into a small offscreen
//   canvas and blitted with drawImage, so steady frames do no font shaping.
//   Damage numbers use a digit atlas, so a growing total never rasterises text.

const MAX_RECTS = 96

export interface TextStyle {
  readonly color: string
  readonly size: number
  readonly cache: Map<string, Sprite>
}
interface Sprite {
  canvas: HTMLCanvasElement
  w: number
  h: number
  /** Distance from the sprite's top to the text baseline. */
  base: number
}

const pool: HTMLCanvasElement[] = []
const styles: TextStyle[] = []
/** Caption sprites per style before the oldest ones are recycled. */
const CACHE = 40

export function textStyle(color: string, size: number): TextStyle {
  const style = { color, size, cache: new Map<string, Sprite>() }
  styles.push(style)
  return style
}

function rasterise(style: TextStyle, value: string): Sprite {
  const canvas = pool.pop() ?? document.createElement('canvas')
  const g = canvas.getContext('2d')!
  const font = 'bold ' + style.size + 'px "Barlow Condensed"'
  g.font = font
  const w = Math.ceil(g.measureText(value).width) + 8
  const h = Math.ceil(style.size * 1.25) + 6
  if (canvas.width < w || canvas.height < h) {
    canvas.width = Math.max(canvas.width, w)
    canvas.height = Math.max(canvas.height, h)
  } else g.clearRect(0, 0, canvas.width, canvas.height)
  const base = Math.round(style.size * 0.95) + 3
  g.font = font
  g.textAlign = 'left'
  g.textBaseline = 'alphabetic'
  g.lineJoin = 'round'
  g.lineWidth = 4
  g.strokeStyle = '#000'
  g.strokeText(value, 4, base)
  g.fillStyle = style.color
  g.fillText(value, 4, base)
  return { canvas, w, h, base }
}

/** Drop every cached raster, e.g. when the web font finishes loading. */
export function flushSprites() {
  for (const style of styles) {
    for (const sprite of style.cache.values()) pool.push(sprite.canvas)
    style.cache.clear()
  }
  atlas = undefined
}
if (typeof document !== 'undefined' && document.fonts)
  document.fonts.addEventListener('loadingdone', flushSprites)

function sprite(style: TextStyle, value: string) {
  let found = style.cache.get(value)
  if (!found) {
    if (style.cache.size >= CACHE) {
      // Insertion order: the first key is the oldest raster.
      const oldest = style.cache.keys().next().value!
      pool.push(style.cache.get(oldest)!.canvas)
      style.cache.delete(oldest)
    }
    found = rasterise(style, value)
    style.cache.set(value, found)
  }
  return found
}

// Digit atlas: 0-9 in two looks, plus the kill cross.
const GLYPHS = '0123456789'
const ATLAS_SIZE = 30
interface Atlas {
  canvas: HTMLCanvasElement
  /** x offset and advance of each glyph, for each look. */
  x: Float32Array
  w: Float32Array
  h: number
  base: number
}
let atlas: Atlas | undefined
export const Look = { Hit: 0, Heavy: 1, Kill: 2 } as const
export type Look = (typeof Look)[keyof typeof Look]
const looks = ['#f4f6f7', '#ffd34d', '#ff7549']
function buildAtlas(): Atlas {
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')!
  const font = '800 ' + ATLAS_SIZE + 'px "Barlow Condensed"'
  g.font = font
  const x = new Float32Array(GLYPHS.length * looks.length)
  const w = new Float32Array(GLYPHS.length * looks.length)
  const h = Math.ceil(ATLAS_SIZE * 1.2) + 6
  let cursor = 0
  for (let l = 0; l < looks.length; l++)
    for (let i = 0; i < GLYPHS.length; i++) {
      const k = l * GLYPHS.length + i
      x[k] = cursor
      w[k] = Math.ceil(g.measureText(GLYPHS[i]!).width) + 6
      cursor += w[k]! + 2
    }
  canvas.width = cursor
  canvas.height = h
  const base = Math.round(ATLAS_SIZE * 0.95) + 3
  g.font = font
  g.lineJoin = 'round'
  g.lineWidth = 5
  g.strokeStyle = '#0a0d10'
  for (let l = 0; l < looks.length; l++) {
    g.fillStyle = looks[l]!
    for (let i = 0; i < GLYPHS.length; i++) {
      const k = l * GLYPHS.length + i
      g.strokeText(GLYPHS[i]!, x[k]! + 3, base)
      g.fillText(GLYPHS[i]!, x[k]! + 3, base)
    }
  }
  return { canvas, x, w, h, base }
}

export function painter(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  // Boxes drawn last frame (to clear now) and this frame (to clear next).
  let previous = new Float32Array(MAX_RECTS * 4),
    current = new Float32Array(MAX_RECTS * 4)
  let previousCount = 0,
    count = 0,
    overflow = true,
    cleared = 0
  const digits = new Uint8Array(8)

  function dirty(x: number, y: number, w: number, h: number) {
    if (count >= MAX_RECTS) {
      overflow = true
      return
    }
    const i = count++ * 4
    current[i] = x - 2
    current[i + 1] = y - 2
    current[i + 2] = w + 4
    current[i + 3] = h + 4
  }
  return {
    ctx,
    dirty,
    /** Area cleared by the last `begin`, in CSS pixels, for the benchmark. */
    get cleared() {
      return cleared
    },
    /** Resize if needed and erase only what the previous frame drew. */
    begin(w: number, h: number) {
      if (!ctx) return
      cleared = 0
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        overflow = false
        previousCount = count = 0
        return
      }
      const swap = previous
      previous = current
      current = swap
      previousCount = count
      count = 0
      if (overflow) {
        ctx.clearRect(0, 0, w, h)
        cleared = w * h
        overflow = false
        return
      }
      for (let i = 0; i < previousCount * 4; i += 4) {
        ctx.clearRect(previous[i]!, previous[i + 1]!, previous[i + 2]!, previous[i + 3]!)
        cleared += previous[i + 2]! * previous[i + 3]!
      }
    },
    /** Centred caption with its baseline at y. */
    text(style: TextStyle, value: string, x: number, y: number, alpha = 1) {
      if (!ctx || !value) return
      const s = sprite(style, value)
      const left = Math.round(x - s.w / 2),
        top = Math.round(y - s.base)
      if (alpha < 1) ctx.globalAlpha = alpha
      ctx.drawImage(s.canvas, 0, 0, s.w, s.h, left, top, s.w, s.h)
      if (alpha < 1) ctx.globalAlpha = 1
      dirty(left, top, s.w, s.h)
    },
    /** A whole number from the digit atlas, centred on x with its baseline at y. */
    number(value: number, x: number, y: number, scale: number, look: Look, alpha: number) {
      if (!ctx) return
      atlas ??= buildAtlas()
      let n = Math.max(0, Math.round(value)),
        length = 0
      do {
        digits[length++] = n % 10
        n = Math.floor(n / 10)
      } while (n > 0 && length < digits.length)
      let width = 0
      for (let i = 0; i < length; i++) width += atlas.w[look * 10 + digits[i]!]! - 6
      width = (width + 6) * scale
      let left = x - width / 2
      const top = y - atlas.base * scale
      ctx.globalAlpha = alpha
      for (let i = length - 1; i >= 0; i--) {
        const k = look * 10 + digits[i]!
        const gw = atlas.w[k]!
        ctx.drawImage(atlas.canvas, atlas.x[k]!, 0, gw, atlas.h, left, top, gw * scale, atlas.h * scale)
        left += (gw - 6) * scale
      }
      ctx.globalAlpha = 1
      dirty(x - width / 2, top, width, atlas.h * scale)
    },
    meter(x: number, y: number, width: number, value: number, color: string) {
      if (!ctx) return
      ctx.fillStyle = '#000000d0'
      ctx.fillRect(x - width / 2 - 2, y - 2, width + 4, 8)
      ctx.fillStyle = color
      ctx.fillRect(x - width / 2, y, width * Math.min(1, Math.max(0, value)), 4)
      dirty(x - width / 2 - 2, y - 2, width + 4, 8)
    },
  }
}
export type Painter = ReturnType<typeof painter>

/** Remembers the last number formatted into a label, so unchanged values build no string. */
export function memo(format: (n: number) => string) {
  let last = NaN,
    text = ''
  return (n: number) => {
    if (n !== last) {
      last = n
      text = format(n)
    }
    return text
  }
}
