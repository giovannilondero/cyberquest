import { expect, test, type Page } from '@playwright/test'

declare global {
  interface Window {
    vibrations: number[]
  }
}

test.use({ hasTouch: true, viewport: { width: 844, height: 390 } })

const button = (page: Page, name: RegExp) => page.getByRole('button', { name })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.vibrations = []
    Object.defineProperty(navigator, 'vibrate', {
      value(ms: number) {
        window.vibrations.push(ms)
        return true
      },
    })
  })
  await page.goto('/')
  await button(page, /Impostazioni/i).tap()
  await page.getByRole('combobox').selectOption('low')
  await page.getByLabel('Scene della campagna').uncheck()
  await button(page, /Fatto/i).tap()
  await button(page, /Gioca in solo/i).tap()
  await button(page, /Avvia missione/i).tap()
})

async function setShake(page: Page, enabled: boolean) {
  await button(page, /Menu di gioco/i).tap()
  await button(page, /Impostazioni/i).tap()
  const shake = page.getByLabel('Vibrazione camera')
  await expect(shake).toBeChecked({ checked: !enabled })
  await shake.tap()
  await expect(shake).toBeChecked({ checked: enabled })
  await button(page, /Fatto/i).tap()
  await button(page, /Riprendi/i).tap()
}

async function dash(page: Page) {
  const scatto = button(page, /Scatto/i)
  await expect(scatto).toHaveClass(/ready/)
  await scatto.tap()
  await expect(scatto).not.toHaveClass(/ready/)
}

for (const failedSave of [false, true]) {
  test(
    'dash and hurt follow camera shake mid-mission' + (failedSave ? ' when saving fails' : ''),
    async ({ page }) => {
      if (failedSave) {
        await page.evaluate(() => {
          Storage.prototype.setItem = () => {
            throw new DOMException('Storage full', 'QuotaExceededError')
          }
        })
      }
      await setShake(page, false)
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('cyberquest.pilot.v1')!))
      expect(stored.shake).toBe(failedSave)

      const vibrations = () => page.evaluate(() => window.vibrations)
      await dash(page)
      expect(await vibrations()).toEqual([])

      // Stay still in the opening encounter and confirm the pilot actually takes damage.
      const hp = async () => Number(await page.locator('.health strong').textContent())
      const before = await hp()
      await expect.poll(hp).toBeLessThan(before)
      expect(await vibrations()).toEqual([])

      await setShake(page, true)
      await dash(page)
      expect(await vibrations()).toContain(12)
      await expect.poll(vibrations).toContain(28)
    },
  )
}
