// Low-density cinders in front of the painted skyline. No WebGL required for the title.
// Each spark is a pre-rendered glow sprite: canvas `shadowBlur` per spark costs far more.
function sprite() {
  const size = 48
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const glow = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  glow.addColorStop(0, '#ffe2b8')
  glow.addColorStop(0.18, '#ff9a4a')
  glow.addColorStop(0.45, '#ff43154d')
  glow.addColorStop(1, '#ff431500')
  ctx.translate(size / 2, size / 2)
  ctx.rotate(-0.73)
  ctx.scale(1, 0.45)
  ctx.translate(-size / 2, -size / 2)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, size, size)
  return canvas
}

export function embers(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const glow = sprite()
  const sparks = Array.from({ length: 72 }, () => ({
    x: Math.random(),
    y: Math.random(),
    size: Math.random() ** 3,
    phase: Math.random() * 6,
  }))
  let frame = 0,
    last = 0
  function paint(now: number) {
    frame = requestAnimationFrame(paint)
    if (now - last < 33) return
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    const w = innerWidth,
      h = innerHeight
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    ctx!.clearRect(0, 0, w, h)
    for (const s of sparks) {
      s.x = (1 + s.x - dt * (0.008 + s.size * 0.012)) % 1
      s.y = (1 + s.y - dt * (0.012 + s.size * 0.045)) % 1
      ctx!.globalAlpha = Math.max(0, (0.45 + Math.sin(now * 0.002 + s.phase) * 0.4) * s.y)
      const r = 7 + 20 * s.size
      ctx!.drawImage(glow, w * s.x - r, h * s.y - r, r * 2, r * 2)
    }
  }
  return (active: boolean) => {
    cancelAnimationFrame(frame)
    last = 0
    if (active && !reduced.matches) frame = requestAnimationFrame(paint)
  }
}
