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
  await expect(page.locator('.radar-map')).toBeVisible({ timeout: 8000 })
  await expect(page.locator('.story')).toHaveCount(0)
})
