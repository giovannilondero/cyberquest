/** Hand the inline boot screen over to the styled title screen. */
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
    document.documentElement.classList.add('booted')
    const boot = document.getElementById('boot')
    if (!boot) return
    boot.setAttribute('aria-busy', 'false')
    const remove = () => boot.remove()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return remove()
    boot.addEventListener('transitionend', remove, { once: true })
    setTimeout(remove, 600)
  })
}
