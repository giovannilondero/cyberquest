import { expect, test, type Page } from '@playwright/test'
import { getMission } from '../src/campaign.ts'
import { maps, type Biome } from '../src/game.ts'
import type { Profile } from '../src/profile.ts'
import { sectors } from '../src/ui/labels.ts'

const key = 'cyberquest.pilot.v1'
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const solo = (page: Page) => button(page, /Gioca in solo/i).click()
const stored = (page: Page): Promise<Profile> =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key)

async function seed(page: Page, mission: number, map: Biome, completed: number[] = []) {
  await page.goto('/')
  await button(page, /impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await button(page, /Fatto/i).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  const profile = { ...(await stored(page)), mission, map, completed }
  await page.evaluate(({ key, profile }) => localStorage.setItem(key, JSON.stringify(profile)), {
    key,
    profile,
  })
  await page.reload()
  return profile
}

async function expectArena(page: Page, map: Biome) {
  await expect(page.getByRole('tab', { name: 'Arena', selected: true })).toBeVisible()
  await expect(page.getByRole('button', { name: sectors[map].name, pressed: true })).toBeVisible()
  // Saves wait for their turn among the tabs of the origin: the choice lands a moment later.
  await expect.poll(() => stored(page)).toMatchObject({ mission: 0, map })
}

async function expectCampaign(page: Page, mission: number) {
  await expect(page.getByRole('tab', { name: /Campagna/, selected: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Missione ' + mission + ':', pressed: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: getMission(mission).name })).toBeVisible()
  await expect.poll(() => stored(page)).toMatchObject({ mission, map: getMission(mission).map })
}

for (const map of maps) {
  test('Solo preserves the ' + map + ' arena on Escape', async ({ page }) => {
    const profile = await seed(page, 0, map)
    await solo(page)
    await expectArena(page, map)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    expect(await stored(page)).toEqual(profile)
  })
}

test('the chosen sector survives a reload, a trip to the hangar and Back', async ({ page }) => {
  await seed(page, 1, 'rain')
  await solo(page)
  await page.getByRole('tab', { name: 'Arena' }).click()
  await button(page, sectors.abyss.name).click()
  await page.reload()
  await solo(page)
  await expectArena(page, 'abyss')
  await button(page, /Modifica cyborg/).click()
  await button(page, 'Conferma').click()
  await expectArena(page, 'abyss')
  await button(page, 'Indietro').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect.poll(() => stored(page)).toMatchObject({ mission: 0, map: 'abyss' })
})

test('creating a co-op room uses the saved arena', async ({ page }) => {
  const profile = await seed(page, 0, 'forest')
  await button(page, /co-op/i).click()
  await button(page, 'Crea stanza').click()
  await expectArena(page, 'forest')
  await button(page, 'Crea stanza').click()
  await expect(page.locator('.lobby-destination')).toHaveText(sectors.forest.name)
  expect(await stored(page)).toEqual(profile)
})

test('switching tabs commits each pane’s last choice, including keyboard navigation', async ({ page }) => {
  await seed(page, 0, 'forest', [1])
  await solo(page)
  await expectArena(page, 'forest')
  const arena = page.getByRole('tab', { name: 'Arena' })
  const campaign = page.getByRole('tab', { name: /Campagna/ })
  await arena.press('ArrowLeft')
  await expect(campaign).toBeFocused()
  await expectCampaign(page, 2)
  await button(page, 'Missione 5:').click()
  await expectCampaign(page, 5)
  await arena.click()
  await expectArena(page, 'forest')
  await button(page, sectors.lava.name).click()
  await expectArena(page, 'lava')
  await campaign.click()
  await expectCampaign(page, 5)
  await campaign.press('ArrowRight')
  await expect(arena).toBeFocused()
  await expectArena(page, 'lava')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect.poll(() => stored(page)).toMatchObject({ mission: 0, map: 'lava' })
})

test('Solo keeps a saved campaign mission and reloads a newly chosen one', async ({ page }) => {
  const profile = await seed(page, 5, getMission(5).map)
  await solo(page)
  await expectCampaign(page, 5)
  await button(page, 'Indietro').click()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(await stored(page)).toEqual(profile)
  await solo(page)
  await button(page, 'Missione 2:').click()
  await page.reload()
  await solo(page)
  await expectCampaign(page, 2)
})

test('opening a migrated campaign profile leaves its original map untouched', async ({ page }) => {
  const profile = await seed(page, 1, 'abyss')
  await solo(page)
  await expect(page.getByRole('tab', { name: /Campagna/, selected: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Missione 1:', pressed: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(await stored(page)).toEqual(profile)
})

test('the post-match next action reopens Solo on the following mission', async ({ page }) => {
  // Skip combat and invoke the real next callback supplied by main.ts.
  await page.route(/\/(?:assets\/session-[\w-]+\.js|src\/session\.ts)(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `export function startSession({ ready, next }) {
        ready()
        queueMicrotask(next)
        return { dispose() {} }
      }`,
    }),
  )
  await seed(page, 4, getMission(4).map)
  await solo(page)
  await button(page, 'Avvia missione').click()
  await expectCampaign(page, 5)
})
