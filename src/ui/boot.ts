/**
 * Hand the inline boot screen over to the styled title screen. The boot logo
 * flies into the title logo's place (same artwork, uniform scale), the cover
 * unveils behind it and the menu rows arrive in sequence. The menu is
 * interactive from the first frame of the hand-over.
 */
export async function ready() {
  // Wait only for what the title screen paints with, never longer than a beat.
  const logo = document.querySelector<HTMLImageElement>('#home h1 img')
  // The same file the #cover background picks (AVIF, portrait slice on phones, WebP fallback).
  const picture = document.createElement('picture')
  picture.innerHTML =
    '<source type="image/avif" media="(max-width: 720px) and (orientation: portrait)" srcset="/cover-portrait.avif">' +
    '<source type="image/avif" srcset="/cover.avif"><img src="/cover.webp" alt="">'
  const cover = picture.querySelector('img')!
  // Trigger layout after Vite has installed the font faces and title CSS.
  logo?.getBoundingClientRect()
  await Promise.race([
    Promise.allSettled([document.fonts.ready, logo?.decode(), cover.decode()]),
    new Promise((resolve) => setTimeout(resolve, 1000)),
  ])
  requestAnimationFrame(() => {
    const root = document.documentElement
    const boot = document.getElementById('boot')
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const mark = boot?.querySelector('img')
    if (!still && boot && mark && logo) fly(mark, logo)
    if (!still) {
      root.classList.add('intro')
      setTimeout(() => root.classList.remove('intro'), 1700)
    }
    root.classList.add('booted')
    if (!boot) return
    boot.setAttribute('aria-busy', 'false')
    const remove = () => boot.remove()
    if (still) return remove()
    boot.addEventListener('transitionend', remove, { once: true })
    setTimeout(remove, 600)
  })
}

function fly(mark: HTMLImageElement, logo: HTMLImageElement) {
  const from = mark.getBoundingClientRect()
  const to = logo.getBoundingClientRect()
  if (!from.width || !to.width) return
  const root = document.documentElement
  // Pin the boot logo outside the fading boot screen, exactly where it is now.
  mark.style.cssText = `position:fixed;left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;margin:0;z-index:2147483001;transform-origin:0 0;pointer-events:none`
  mark.alt = ''
  document.body.append(mark)
  root.classList.add('flying')
  const scale = to.width / from.width
  const flight = mark.animate(
    [
      { transform: 'none' },
      { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${scale})` },
    ],
    { duration: 640, easing: 'cubic-bezier(0.7, 0, 0.18, 1)', fill: 'forwards' },
  )
  const land = () => {
    root.classList.remove('flying')
    mark.remove()
  }
  flight.finished.then(land, land)
  // Never leave the title logo hidden, even if the animation never runs.
  setTimeout(land, 1200)
}
