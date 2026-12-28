import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('archive previews are optional, spoiler-safe and readable on touch', async ({ browser }) => {
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: 375, height: 720 },
    reducedMotion: 'reduce',
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  try {
    await page.goto('/')
    await page.locator('#solo').tap()
    await expect(button('Epilogo')).toHaveCount(0)
    await button('Introduzione').tap()
    await button('Pausa scena').tap()
    await expect(page.locator('.story-line')).toContainText('Diluvio')
    await button('Avanti').tap()
    await expect(page.locator('.story-line')).toContainText('Ada')
    for (const viewport of [
      { width: 375, height: 720 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport)
      for (const selector of ['.story-line', '.story-skip', '.story-next', '.story-heading']) {
        await expect(page.locator(selector)).toBeInViewport({ ratio: 1 })
      }
    }
    await button('Battuta precedente').tap()
    await expect(page.locator('.story-line')).toContainText('Diluvio')
    await button('Salta scena').tap()
    await expect(page.locator('.campaign-sheet')).toBeVisible()
    await expect(button('Epilogo')).toHaveCount(0)
  } finally {
    await page.close()
  }
})

test('intro freezes play, Escape goes to combat, the next attempt skips it', async ({ page }) => {
  await page.goto('/')
  const button = (name: RegExp) => page.getByRole('button', { name })
  await button(/Impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await button(/Fatto/i).click()
  await page.locator('#solo').click()
  await button(/Avvia missione/i).click()
  await expect(page.locator('.story')).toContainText('Diluvio')
  await expect(page.locator('#hud')).toBeHidden()
  await page.keyboard.press('Space')
  await expect(button(/Riprendi scena/)).toBeVisible()
  // The intro may have advanced while the first WebGL frame was compiling.
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.story-line')).toContainText('Dopo il Diluvio')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.story-line')).toContainText('tre colpi')
  const { violations } = await new AxeBuilder({ page })
    .include('.story')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.locator('.zone .meta')).toHaveText('00:00')
  await expect(page.locator('.ability.ready')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await button(/Abbandona partita/i).click()
  await page.reload()
  await page.locator('#solo').click()
  await button(/Avvia missione/i).click()
  await expect(page.locator('.radar-map')).toBeVisible({ timeout: process.env.CI ? 30000 : 8000 })
  await expect(page.locator('.story')).toHaveCount(0)
})

test('Canale 3 keeps undiscovered recordings secret and opens recovered ones without leaving the campaign', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 720 })
  await page.goto('/')
  await page.locator('#solo').click()
  await page.locator('.radio-link').click()
  const tracks = page.locator('.radio-track')
  await expect(tracks).toHaveCount(6)
  await expect(page.locator('.radio-track:enabled')).toHaveCount(0)
  await expect(page.locator('.radio-archive')).not.toContainText('Il cucchiaino')
  await page.keyboard.press('Escape')
  await expect(page.locator('.radio-archive')).toBeHidden()
  await page.keyboard.press('Escape')
  // The return transition saves the current pilot again when it closes the
  // campaign. Seed the recovered recordings after that last write.
  await expect(page.locator('#panel')).toBeHidden()
  await page.evaluate(() => {
    const key = 'cyberquest.pilot.v1'
    const p = JSON.parse(localStorage.getItem(key)!)
    p.recordings = [1, 6]
    localStorage.setItem(key, JSON.stringify(p))
  })
  await page.reload()
  await page.locator('#solo').click()
  await page.locator('.radio-link').click()
  await expect(page.locator('.radio-track:enabled')).toHaveCount(2)
  await expect(tracks.first()).toContainText('Il cucchiaino')
  expect(await page.locator('.radio-archive').evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(true)
  const { violations } = await new AxeBuilder({ page })
    .include('.radio-archive')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
  const thumbnail = tracks.first().locator('.radio-art')
  await expect(thumbnail).toHaveCSS('background-image', /0\.avif/)
  const image = await thumbnail.evaluate((el) => getComputedStyle(el).backgroundImage)
  await tracks.first().click()
  await expect(page.locator('.story-art').first()).toHaveCSS('background-image', image)
  await expect(page.locator('.story-line')).toContainText('mensa')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.story-line')).toContainText('cucina')
  await page.keyboard.press('Escape')
  await expect(tracks.first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.radio-link')).toBeFocused()
})
