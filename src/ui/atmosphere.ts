// Low-density cinders in front of the painted skyline. No WebGL required for the title.
export function embers(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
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
    ctx!.shadowColor = '#ff4315'
    ctx!.shadowBlur = 6
    ctx!.fillStyle = '#ff8842'
    for (const s of sparks) {
      s.x = (1 + s.x - dt * (0.008 + s.size * 0.012)) % 1
      s.y = (1 + s.y - dt * (0.012 + s.size * 0.045)) % 1
      ctx!.globalAlpha = (0.4 + Math.sin(now * 0.002 + s.phase) * 0.35) * s.y
      ctx!.beginPath()
      ctx!.ellipse(w * s.x, h * s.y, 1 + 3 * s.size, 0.6 + s.size, -0.73, 0, Math.PI * 2)
      ctx!.fill()
    }
  }
  return (active: boolean) => {
    cancelAnimationFrame(frame)
    if (active && !reduced.matches) frame = requestAnimationFrame(paint)
  }
}
