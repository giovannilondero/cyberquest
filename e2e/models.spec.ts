import { test, expect } from '@playwright/test'

test('Baku comparison draws both variants, then enters a real mission', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const files = new Set<string>()
  page.on('response', (response) => {
    if (response.url().endsWith('.glb') && response.ok()) files.add(response.url())
  })
  await page.goto('/models.html')
  const stats = page.locator('output')
  await expect(stats.last()).toContainText('triangoli')
  expect(files.size).toEqual(3)
  expect(await stats.first().textContent()).not.toEqual(await stats.last().textContent())
  for (const option of ['rack', 'boss0', 'boss1', 'boss2', 'boss3']) {
    const old = await stats.last().textContent()
    await page.selectOption('#target', option)
    await expect(stats.last()).not.toHaveText(old!)
  }
  await page.click('#top')
  await page.click('#pause')
  await page.getByRole('link', { name: /gioca con baku/i }).click()
  await expect(page).toHaveURL(/\?models=baku/)
  await page.click('#settings')
  await page.getByRole('combobox').selectOption('low')
  await page.getByRole('button', { name: 'Fatto' }).click()
  await page.click('#hangar')
  await expect(page.locator('.showcase canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Conferma' }).click()
  await page.click('#solo')
  await page.getByRole('button', { name: /avvia missione/i }).click()
  await expect(page.locator('.radar-map')).toBeVisible()
  expect(errors).toEqual([])
})

test('normal launch avoids model downloads and a missing GLB falls back to the original rig', async ({
  page,
}) => {
  const files: string[] = []
  await page.route('**/*.glb', (route) => {
    files.push(route.request().url())
    return route.fulfill({ status: 404 })
  })
  await page.goto('/')
  await page.click('#hangar')
  await expect(page.locator('.showcase canvas')).toBeVisible()
  expect(files).toHaveLength(0)
  await page.goto('/?models=weapons')
  await expect(page.locator('#message')).toContainText('modelli originali')
  await page.click('#hangar')
  await expect(page.locator('.showcase canvas')).toBeVisible()
  expect(files).toHaveLength(1)
})
