import { test, expect } from '@playwright/test'

test('the workshop compares Bloodshot, Baku and the original, then enters a real mission', async ({
  page,
}) => {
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
  // Inspect the same pose across swaps. Pausing also avoids continuous
  // software rendering of the two crowds while waiting for the browser.
  await page.click('#pause')
  await expect(page.locator('#pause')).toHaveAttribute('aria-pressed', 'true')
  expect(files.size).toEqual(4)
  expect([...files].every((url) => new URL(url).pathname.startsWith('/models/bloodshot/'))).toBe(true)
  await expect(page.locator('h2 span')).toHaveText(['Originale', 'Bloodshot'])
  const original = await stats.first().textContent()
  const bloodshot = await stats.last().textContent()
  await page.selectOption('#compare', 'baku')
  await expect(page.locator('h2 span')).toHaveText(['Baku', 'Bloodshot'])
  await expect(stats.first()).not.toHaveText(original!)
  expect(files.size).toBe(8)
  const baku = await stats.first().textContent()
  await expect(stats.last()).toHaveText(bloodshot!)
  await page.selectOption('#compare', 'legacy')
  await expect(page.locator('h2 span')).toHaveText(['Originale', 'Baku'])
  await expect(stats.last()).toHaveText(baku!)
  await expect(page.locator('#play')).toHaveAttribute('href', '/?models=baku')
  await page.selectOption('#compare', 'original')
  await expect(stats.last()).toHaveText(bloodshot!)
  expect(await stats.first().textContent()).not.toEqual(await stats.last().textContent())
  for (const option of [
    'rack',
    'boss0',
    'boss1',
    'boss2',
    'boss3',
    'mob0',
    'mob1',
    'mob2',
    'mob3',
    'mob4',
    'mob5',
    'mob6',
    'mob7',
    'horde',
    'squad',
  ]) {
    const old = await stats.last().textContent()
    await page.selectOption('#target', option)
    await expect(stats.last()).not.toHaveText(old!)
  }
  await page.click('#top')
  await page.getByRole('link', { name: /gioca con bloodshot/i }).click()
  await expect(page).toHaveURL(/\?models=bloodshot/)
  await page.click('#settings')
  const zoom = page.getByRole('slider', { name: 'Zoom di gioco' })
  await expect(zoom).toHaveValue('110')
  await zoom.press('ArrowRight')
  await expect(zoom).toHaveValue('115')
  await page.getByRole('combobox').selectOption('low')
  await page.getByRole('button', { name: 'Fatto' }).click()
  await page.click('#hangar')
  await expect(page.locator('.showcase canvas')).toBeVisible()
  await page.getByRole('button', { name: 'Conferma' }).click()
  await page.click('#solo')
  await page.getByRole('button', { name: /avvia missione/i }).click()
  await page.getByRole('button', { name: 'Salta scena' }).click()
  await expect(page.locator('.radar-map')).toBeVisible()
  expect(errors).toEqual([])
})

test('a failed comparison still lets the workshop open a different pair', async ({ page }) => {
  await page.route('**/models/bloodshot/*.glb', (route) => route.fulfill({ status: 404 }))
  await page.goto('/models.html?compare=baku')
  await expect(page.getByRole('status').filter({ hasText: 'Confronto non disponibile' })).toBeVisible()
  await page.selectOption('#compare', 'legacy')
  await expect(page.locator('h2 span')).toHaveText(['Originale', 'Baku'])
  await expect(page.locator('output').last()).toContainText('triangoli')
  await expect(page.locator('p[role="status"]')).toBeHidden()
})

test('original mode avoids model downloads and a missing GLB falls back to the original rig', async ({
  page,
}) => {
  const files: string[] = []
  await page.route('**/*.glb', (route) => {
    files.push(route.request().url())
    return route.fulfill({ status: 404 })
  })
  await page.goto('/?models=original')
  await page.click('#hangar')
  await expect(page.locator('.showcase canvas')).toBeVisible()
  expect(files).toHaveLength(0)
  await page.goto('/?models=weapons')
  await expect(page.locator('#message')).toContainText('modelli originali')
  await page.click('#hangar')
  await expect(page.locator('.showcase canvas')).toBeVisible()
  expect(files).toHaveLength(1)
  expect(files[0]).toMatch(/\/models\/bloodshot\/weapons\.glb$/)
})

test('default game loads all Bloodshot families and saves zoom across reloads', async ({ page }) => {
  const families = new Set<string>()
  page.on('response', (response) => {
    if (response.ok() && response.url().endsWith('.glb')) families.add(new URL(response.url()).pathname)
  })
  await page.goto('/')
  await page.click('#settings')
  const scale = page.getByRole('slider', { name: 'Zoom di gioco' })
  await scale.press('End')
  await page.reload()
  await page.click('#settings')
  await expect(scale).toHaveValue('130')
  await expect.poll(() => families.size).toBe(4)
  expect([...families].sort()).toEqual(
    ['bosses', 'cyborg', 'enemies', 'weapons'].map((name) => '/models/bloodshot/' + name + '.glb'),
  )
  families.clear()
  await page.goto('/?models=baku')
  await expect.poll(() => families.size).toBe(4)
  expect([...families].sort()).toEqual(
    ['bosses', 'cyborg', 'enemies', 'weapons'].map((name) => '/models/' + name + '.glb'),
  )
})

test('a stalled model download cannot block the default hangar', async ({ page }) => {
  let resume!: () => void
  const blocker = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/enemies.glb', async (route) => {
    await blocker
    await route.continue()
  })
  try {
    await Promise.all([page.waitForRequest('**/enemies.glb'), page.goto('/')])
    await page.click('#hangar')
    await expect(page.locator('.showcase canvas')).toBeVisible({ timeout: process.env.CI ? 30000 : 8000 })
  } finally {
    resume()
  }
})
