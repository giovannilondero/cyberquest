import { expect, test } from '@playwright/test'
import { artworks } from '../src/story.ts'

// Real decoders, including the fallback a browser won't normally request.
test('the cover, phone crop and all 2×2 sheets decode and match between formats', async ({ page }) => {
  await page.goto('/?models=original')
  const result = await page.evaluate(async (pages) => {
    const load = async (path: string) => {
      const img = new Image()
      img.src = path
      await img.decode()
      return img
    }
    const canvas = document.createElement('canvas')
    canvas.width = 32
    canvas.height = 18
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    function sample(image: HTMLImageElement, x: number, y: number, w: number, h: number) {
      ctx.drawImage(image, x, y, w, h, 0, 0, 32, 18)
      return ctx.getImageData(0, 0, 32, 18).data
    }
    function distance(a: Uint8ClampedArray, b: Uint8ClampedArray) {
      return a.reduce((sum, c, i) => sum + Math.abs(c - b[i]!), 0) / a.length
    }
    const errors: string[] = []
    const signatures: Uint8ClampedArray[] = []
    for (const file of ['cover', 'sectors', ...Array.from({ length: pages }, (_, i) => 'story/' + i)]) {
      const avif = await load('/' + file + '.avif')
      const webp = await load('/' + file + '.webp')
      const { naturalWidth: w, naturalHeight: h } = avif
      const grid = file === 'cover' ? 1 : 2
      // The original 1672×941 sheets round the height up. Sample at the
      // fractional midpoint just as the browser does for the 2×2 backgrounds.
      if (w !== webp.naturalWidth || h !== webp.naturalHeight || h !== Math.round((w * 9) / 16))
        errors.push(file + ' layout')
      if (file === 'cover') {
        const portrait = await load('/cover-portrait.avif')
        if (
          portrait.naturalWidth !== h ||
          portrait.naturalHeight !== h ||
          distance(sample(portrait, 0, 0, h, h), sample(avif, Math.round((w - h) * 0.66), 0, h, h)) > 4
        )
          errors.push('portrait framing')
      }
      for (let j = 0; j < grid; j++)
        for (let i = 0; i < grid; i++) {
          const cell: [number, number, number, number] = [(i * w) / grid, (j * h) / grid, w / grid, h / grid]
          const a = sample(avif, ...cell)
          const b = sample(webp, ...cell)
          if (distance(a, b) > 5) errors.push(file + ' formats disagree at ' + i + ',' + j)
          if (signatures.some((other) => distance(a, other) < 2))
            errors.push(file + ' duplicate at ' + i + ',' + j)
          signatures.push(a)
        }
    }
    return { errors, count: signatures.length }
  }, artworks.length / 4)
  expect(result).toEqual({ errors: [], count: artworks.length + 5 })
})
