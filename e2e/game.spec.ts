import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const action = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])])).toEqual([])
}
test('keyboard menu, profile persistence, sector selection and accessibility', async ({ page }) => {
  await page.goto('/')
  await expect(action(page, /Gioca in solo/i)).toBeVisible()
  await audit(page)
  await action(page, /modifica nome/i).click()
  await page.getByLabel('Nome in partita').fill('Reboot')
  await page.keyboard.press('Enter')
  await page.reload()
  await expect(page.locator('#alias')).toHaveText('Reboot')
  await action(page, /Gioca in solo/i).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('tab', { name: /Campagna/i })).toHaveAttribute('aria-selected', 'true')
  await audit(page)
  await page.getByRole('tab', { name: 'Arena' }).click()
  await action(page, /caldera/i).click()
  await expect(action(page, /caldera/i)).toHaveAttribute('aria-pressed', 'true')
  await audit(page)
  await page.keyboard.press('Escape')
  await action(page, /impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await page.keyboard.press('Escape')
  await action(page, /Comandi/i).click()
  await expect(page.locator('.bindings').getByText(/scatto/i)).toBeVisible()
  await page.getByRole('tab', { name: 'Tastiera' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tabpanel')).toContainText('LT / L2')
  await page.keyboard.press('End')
  await expect(page.getByRole('tabpanel')).toContainText('Leva sinistra')
  await expect(page.getByRole('heading', { name: 'Tre colpi' })).toBeVisible()
  await audit(page)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
})
test('button surfaces survive CSS chunk ordering and keyboard focus stays inside the game', async ({
  page,
}) => {
  await page.goto('/')
  const solo = page.locator('#solo')
  const coop = page.locator('#coop')
  await expect(solo).toBeVisible()
  // The story stylesheet can load before the reset in production. A bare
  // text button still passes visibility and accessibility checks.
  await expect(solo).toHaveCSS('background-color', 'rgb(255, 89, 38)')
  await expect(solo).toHaveCSS('font-family', /Barlow Condensed/)
  await expect(coop).toHaveCSS('background-image', /linear-gradient/)
  await expect(coop).toHaveCSS('border-left-width', '1px')
  await solo.focus()
  await page.keyboard.press('Tab')
  await expect(coop).toBeFocused()
  await expect(coop).toHaveCSS('outline-style', 'none')
  await expect(coop).toHaveCSS('box-shadow', /inset/)
  await solo.click()
  await expect(page.locator('.campaign-actions .primary')).toHaveCSS('background-color', 'rgb(255, 89, 38)')
  await expect(page.locator('.armory-gun').first()).toHaveCSS('border-top-width', '1px')
  await expect(page.locator('.sheet-head button')).toHaveCSS('outline-style', 'none')
  await page.getByRole('button', { name: 'Introduzione' }).click()
  await expect(page.locator('.story-next')).toHaveCSS('background-color', 'rgb(255, 89, 38)')
  await expect(page.locator('.story-next')).toHaveCSS('outline-style', 'none')
})

test('on a phone the title and every sector remain reachable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 })
  await page.goto('/')
  await expect(action(page, /Gioca in solo/i)).toBeInViewport()
  await action(page, /Gioca in solo/i).click()
  expect(await page.getByRole('dialog').evaluate((node) => node.scrollWidth <= node.clientWidth)).toBeTruthy()
  await page.getByRole('tab', { name: 'Arena' }).click()
  for (const card of await page.locator('.sector').all()) await card.click()
  await expect(page.locator('.sector').last()).toHaveAttribute('aria-pressed', 'true')
  expect(await page.getByRole('dialog').evaluate((node) => node.scrollWidth <= node.clientWidth)).toBeTruthy()
})
function errors(page: Page) {
  const messages: string[] = []
  page.on('pageerror', (e) => messages.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') messages.push(m.text())
  })
  return messages
}
async function prepare(page: Page) {
  await page.goto('/')
  await action(page, /impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await page.getByLabel('Scene della campagna').uncheck()
  await action(page, /Fatto/i).click()
}
test('configure a cyborg, play, hack, select a mount and pause', async ({ page }) => {
  const messages = errors(page)
  await prepare(page)
  await action(page, /hangar/i).click()
  await action(page, /cingoli/i).click()
  await action(page, /pesante/i).click()
  await expect(page.locator('.showcase canvas')).toBeVisible()
  await action(page, /conferma/i).click()
  await action(page, /gioca in solo/i).click()
  await expect(action(page, /cingoli/i)).toBeVisible()
  await action(page, /avvia missione/i).click()
  await expect(page.locator('#world')).toBeVisible()
  await page.keyboard.press('w')
  await expect(page.locator('#world')).toHaveCSS('outline-style', 'none')
  await page.mouse.move(650, 270)
  await expect(page.locator('.reticle')).toBeVisible()
  await expect(page.locator('.radar-map')).toBeVisible()
  await page.mouse.down()
  await page.keyboard.press('3')
  await page.keyboard.press('e')
  await expect(page.locator('.slot').nth(2)).toHaveClass(/active/)
  await expect(page.locator('.slot.empty')).toHaveCount(3)
  await expect(page.locator('.ability').last()).not.toHaveClass(/ready/)
  await page.mouse.up()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: /in pausa/i })).toBeVisible()
  await action(page, /riprendi/i).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await action(page, /menu di gioco/i).click()
  await action(page, /abbandona partita/i).click()
  await expect(action(page, /gioca in solo/i)).toBeVisible()
  expect(messages).toEqual([])
})
test('two browsers enter one room and both see combat', async ({ page, browser }) => {
  // The server keeps playing while the guest is in inventory. Keep both
  // software-rendered canvases small so idle pilots survive the interaction.
  const viewport = { width: 640, height: 420 }
  await page.setViewportSize(viewport)
  const guest = await browser.newPage({ viewport })
  const messages = [errors(page), errors(guest)]
  try {
    await Promise.all([prepare(page), prepare(guest)])
    await action(guest, /impostazioni/i).click()
    await guest.getByLabel('Scene della campagna').check()
    await action(guest, /Fatto/i).click()
    await action(page, /co-op/i).click()
    await action(page, /crea stanza/i).click()
    await action(page, /crea stanza/i).click()
    const code = await page.locator('.copy').textContent()
    expect(code).toHaveLength(6)
    await action(guest, /co-op/i).click()
    await guest.getByLabel('Codice stanza').fill(code!)
    await action(guest, /entra nella stanza/i).click()
    await action(page, /avvia missione/i).click()
    await expect(guest.locator('.story')).toBeVisible()
    await expect(page.locator('.story-wait')).toBeVisible()
    await expect(guest.locator('.story-wait')).toHaveCount(0)
    await action(guest, 'Salta scena').click()
    await expect(page.locator('.story-wait')).toHaveCount(0)
    await Promise.all(
      [page, guest].map(async (client) => {
        await expect(client.locator('.status')).toContainText(/Completa gli obiettivi/i)
        await expect(client.locator('.radar-map')).toBeVisible()
        await expect(client.locator('.squad')).toHaveText('Squadra · 2/4')
      }),
    )
    await guest.keyboard.press('i')
    await expect(guest.getByText('Co-op   /   Partita in corso')).toBeVisible()
    await guest.keyboard.press('2')
    await expect(action(guest, /^Slot 2 · vuoto/)).toHaveAttribute('aria-pressed', 'true')
    await guest.keyboard.press('Escape')
    await expect(guest.locator('.inventory')).toBeHidden()
    await expect(page.locator('.slot.empty')).toHaveCount(3)
    await page.close()
    await expect(guest.locator('.squad')).toBeVisible()
    await expect(guest.locator('.squad')).toHaveText('Squadra · 1/4')
    expect(messages).toEqual([[], []])
  } finally {
    await guest.close()
  }
})

test('touch controls stay separate after rotating a phone', async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 375, height: 720 } })
  try {
    await prepare(page)
    await action(page, /gioca in solo/i).tap()
    await action(page, /avvia missione/i).tap()
    await action(page, /apri mappa tattica/i).tap()
    await expect(page.locator('.tactical')).toBeVisible()
    await expect(page.locator('.tactical').getByRole('button', { name: /Reattore/ })).toBeVisible()
    expect(await page.locator('#panel').evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true)
    await page
      .locator('.tactical')
      .getByRole('button', { name: /Reattore/ })
      .tap()
    await expect(page.locator('.route-pin')).toContainText('X')
    const controls = page.locator('.stick, .slot, .ability, .gadget')
    await expect(page.locator('.stick')).toHaveCount(2)
    for (const viewport of [
      { width: 375, height: 720 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport)
      await expect
        .poll(() =>
          controls.evaluateAll((nodes) => {
            const rects = nodes.map((n) => n.getBoundingClientRect())
            return rects.every(
              (a, i) =>
                a.width > 0 &&
                a.height > 0 &&
                a.top >= 0 &&
                a.bottom <= innerHeight &&
                a.left >= 0 &&
                a.right <= innerWidth &&
                rects
                  .slice(i + 1)
                  .every(
                    (b) => b.left >= a.right || b.right <= a.left || b.top >= a.bottom || b.bottom <= a.top,
                  ),
            )
          }),
        )
        .toBe(true)
    }
    await page.locator('.slot').last().tap()
    await expect(page.locator('.slot').last()).toHaveClass(/active/)
    await page.locator('.ability').last().tap()
    await expect(page.locator('.ability').last()).not.toHaveClass(/ready/)
  } finally {
    await page.close()
  }
})

test('standard gamepad selects a mount, triggers both abilities and pauses', async ({ page }) => {
  await prepare(page)
  const controller = await page.evaluateHandle(() => {
    const pad = {
      id: 'Test',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
    return pad
  })
  await action(page, /gioca in solo/i).click()
  await action(page, /avvia missione/i).click()
  await expect(page.locator('.ability.ready')).toHaveCount(2)
  await controller.evaluate((pad) => {
    pad.buttons[12] = { pressed: true, touched: true, value: 1 }
  })
  await expect(page.locator('.tactical')).toBeVisible()
  await controller.evaluate((pad) => {
    pad.buttons[12] = { pressed: false, touched: false, value: 0 }
    pad.buttons[0] = { pressed: true, touched: true, value: 1 }
  })
  await expect(page.locator('.route-pin')).toContainText('H')
  await controller.evaluate((pad) => {
    pad.buttons[0] = { pressed: false, touched: false, value: 0 }
    pad.axes = [0.68, -0.68, 1, 0]
    for (const i of [5, 6, 7]) pad.buttons[i] = { pressed: true, touched: true, value: 1 }
  })
  await expect(page.locator('.slot').nth(1)).toHaveClass(/active/)
  await expect(page.locator('.ability.ready')).toHaveCount(0)
  await expect(page.locator('.ability kbd')).toHaveText(['LT / L2', 'RT / R2'])
  await controller.evaluate((pad) => {
    pad.buttons[9] = { pressed: true, touched: true, value: 1 }
  })
  await expect(page.getByRole('heading', { name: /in pausa/i })).toBeVisible()
  await controller.dispose()
})

test('mission thirty deploys with the selected starter and three empty mounts', async ({ page }) => {
  const messages = errors(page)
  await prepare(page)
  await action(page, /gioca in solo/i).click()
  const path = page.locator('.campaign-node')
  await expect(path).toHaveCount(30)
  await path.last().click()
  await action(page, /^Tesla,/).click()
  await action(page, /avvia missione/i).click()
  await expect(page.locator('.slot')).toHaveCount(4)
  await expect(page.locator('.slot.active')).toContainText('Tesla')
  await expect(page.locator('.slot.empty')).toHaveCount(3)
  await expect(page.locator('.status')).toContainText('M30')
  await page.keyboard.press('Escape')
  await action(page, /abbandona partita/i).click()
  await page.reload()
  await action(page, /gioca in solo/i).click()
  await expect(action(page, /^Tesla,/)).toHaveAttribute('aria-pressed', 'true')
  expect(messages).toEqual([])
})

test('a guest edits gear inside a connected co-op lobby and deploys with it', async ({ page, browser }) => {
  const guest = await browser.newPage({ viewport: { width: 840, height: 550 } })
  const messages = [errors(page), errors(guest)]
  try {
    await Promise.all([prepare(page), prepare(guest)])
    await action(page, /co-op/i).click()
    await action(page, /crea stanza/i).click()
    await action(page, /crea stanza/i).click()
    const code = await page.locator('.copy').textContent()
    expect(code).toHaveLength(6)
    await action(guest, /co-op/i).click()
    await guest.getByLabel('Codice stanza').fill(code!)
    await action(guest, /entra nella stanza/i).click()
    const launch = action(page, /avvia missione/i)
    await expect(launch).toBeEnabled()
    await expect(guest.locator('.campaign-hero h3')).toHaveText(
      (await page.locator('.campaign-hero h3').textContent()) ?? '',
    )
    await expect(guest.locator('.campaign-map')).toBeVisible()
    await guest.setViewportSize({ width: 375, height: 720 })
    expect(await guest.getByRole('dialog').evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(true)
    await guest.setViewportSize({ width: 840, height: 550 })
    // The host's row for the guest is the pilot entry without "(tu)".
    const guestStrip = page.locator('.option', { hasNotText: '(tu)' }).locator('.gun-strip')
    const initial = 'Arma iniziale: Fucile'
    await expect(guestStrip).toHaveAttribute('aria-label', initial)

    const edit = action(guest, /modifica equipaggiamento/i)
    const rack = guest.getByRole('group', { name: 'Arsenale' })
    // Cancel with the button: the pick is discarded and the host is unblocked again.
    await edit.click()
    await expect(rack.getByRole('button')).toHaveCount(8)
    await action(guest, /^Tesla,/).click()
    await expect(action(guest, /^Tesla,/)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText(/In armeria/)).toBeVisible()
    await expect(launch).toBeDisabled()
    await action(guest, /^Annulla$/).click()
    await expect(rack).toBeHidden()
    await expect(launch).toBeEnabled()
    await expect(guestStrip).toHaveAttribute('aria-label', initial)

    // Cancel with Escape: still nothing changes.
    await edit.click()
    await expect(action(guest, /^Fucile,/)).toHaveAttribute('aria-pressed', 'true')
    await action(guest, /^Minigun,/).click()
    await guest.keyboard.press('Escape')
    await expect(rack).toBeHidden()
    await expect(launch).toBeEnabled()
    await expect(guestStrip).toHaveAttribute('aria-label', initial)

    // Commit: the host sees the new loadout, the room keeps its code.
    await edit.click()
    await expect(rack.getByRole('button')).toHaveCount(8)
    await action(guest, /^Lanciamissili,/).click()
    await expect(page.getByText(/In armeria/)).toBeVisible()
    await expect(launch).toBeDisabled()
    await action(guest, /^Conferma$/).click()
    await expect(rack).toBeHidden()
    await expect(guestStrip).toHaveAttribute('aria-label', 'Arma iniziale: Lanciamissili')
    await expect(page.getByText(/In armeria/)).toBeHidden()
    await expect(guest.locator('.copy')).toHaveText(code!)
    await expect(page.locator('.copy')).toHaveText(code!)

    await expect(launch).toBeEnabled()
    await launch.click()
    await expect(guest.locator('.status')).toContainText(/Completa gli obiettivi/i)
    await expect(guest.locator('.squad')).toHaveText('Squadra · 2/4')
    await expect(guest.locator('.slot.active')).toContainText('Lanciamissili')
    expect(messages).toEqual([[], []])
  } finally {
    await guest.close()
  }
})

test('a returning pilot equips a permanent chip, inspects the recipe and starts with its bonus', async ({
  page,
}) => {
  const messages = errors(page)
  await prepare(page)
  // The transition back to the title saves the current profile when the panel closes.
  await expect(page.locator('#panel')).toBeHidden()
  await page.evaluate(() => {
    const key = 'cyberquest.pilot.v1'
    const profile = JSON.parse(localStorage.getItem(key)!)
    profile.completed = [1, 2, 3]
    localStorage.setItem(key, JSON.stringify(profile))
  })
  await page.reload()
  await action(page, /hangar/i).click()
  await expect(page.locator('.pilot-chips-count')).toHaveText('2/8 sbloccati')
  await expect(action(page, /^Fenice,/)).toHaveAttribute('aria-disabled', 'true')
  await action(page, /^Riserva\./).click()
  await action(page, /^Conferma$/).click()
  await page.reload()
  await action(page, /gioca in solo/i).click()
  await expect(page.locator('.armory-detail .recipe')).toContainText('Fase fantasma + Traccianti')
  await page.locator('.campaign-node').nth(4).click()
  await expect(page.locator('.campaign-goals')).toContainText('Eclisse')
  await page.locator('.campaign-node').nth(9).click()
  await expect(page.locator('.campaign-goals')).toContainText('Forgia')
  await action(page, /avvia missione/i).click()
  await expect(page.locator('.credits')).toContainText('20 cr')
  expect(messages).toEqual([])
})

test('destroy a crate, mount the drop on the back and promote it without changing the saved starter', async ({
  page,
}) => {
  const messages = errors(page)
  // Seed 6 puts a crate 6.45 m north and 1.47 m west of the landing pad.
  // Only the run seed is fixed. Damage, pickup and refit use the normal controls.
  await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto)
    crypto.getRandomValues = (array) => {
      if (array instanceof Uint32Array && array.length === 1) {
        array[0] = 6
        return array
      }
      return random(array)
    }
  })
  await prepare(page)
  await action(page, /gioca in solo/i).click()
  await action(page, /^Railgun,/).click()
  await action(page, /avvia missione/i).click()
  const slots = page.locator('.slot')
  await expect(page.locator('.slot.empty')).toHaveCount(3)
  await page.keyboard.press('i')
  await expect(page.locator('.empty-rack')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('4')
  await expect(slots.last()).toHaveClass(/active/)
  await page.mouse.move(465, 150)
  await page.mouse.down()
  await page.keyboard.down('w')
  try {
    await expect(page.locator('.slot.empty')).toHaveCount(2)
  } finally {
    await page.keyboard.up('w')
    await page.mouse.up()
  }
  await expect(slots.last()).toContainText('Pompa')
  await expect(slots.first()).toContainText('Railgun')
  await page.locator('.bag').click()
  await expect(action(page, /^Impugna Pompa/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(slots.last()).toContainText('Pompa')
  await page.keyboard.press('i')
  await page.setViewportSize({ width: 375, height: 720 })
  await expect(page.locator('.inventory')).toBeVisible()
  expect(await page.getByRole('dialog').evaluate((n) => n.scrollWidth === n.clientWidth)).toBe(true)
  await action(page, /^Impugna Pompa/).click()
  await expect(slots.first()).toContainText('Pompa')
  await expect(slots.last()).toContainText('Railgun')
  await page.setViewportSize({ width: 1024, height: 690 })
  await page.keyboard.press('i')
  // The simulation opens inventory on the next tick. Send 4 to the dialog, not the HUD.
  await expect(page.locator('.inventory')).toBeVisible()
  await page.keyboard.press('4')
  // Confirm and pause before a single simulation tick can consume the exchange.
  await action(page, /^Impugna Railgun/).evaluate((node) => {
    ;(node as HTMLButtonElement).click()
    for (const type of ['keydown', 'keyup'])
      window.dispatchEvent(new KeyboardEvent(type, { key: 'p', code: 'KeyP', bubbles: true }))
  })
  await action(page, /riprendi/i).click()
  await expect(slots.first()).toContainText('Railgun')
  await page.keyboard.press('Escape')
  await action(page, /abbandona partita/i).click()
  await action(page, /gioca in solo/i).click()
  await expect(action(page, /^Railgun,/)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.armory-mount.free')).toHaveCount(3)
  expect(messages).toEqual([])
})

test('the tactical map previews a gated detour, keeps the pin on resume and restores automatic routing', async ({
  page,
}) => {
  const messages = errors(page)
  await prepare(page)
  await action(page, /gioca in solo/i).click()
  await action(page, /avvia missione/i).click()
  const open = action(page, /apri mappa tattica/i)
  await expect(open).toBeVisible()
  await page.keyboard.press('m')
  const panel = page.locator('.tactical')
  await expect(panel).toBeVisible()
  const timer = page.locator('.zone .meta')
  const paused = await timer.textContent()
  const reactor = panel.getByRole('button', { name: /Reattore/ })
  await expect(reactor).toContainText('1 cancello')
  const site = panel.locator('.tactical-stop').filter({ hasText: '?' })
  await site.focus()
  await expect(panel.locator('.tactical-detail')).toContainText('+30 CR')
  await reactor.focus()
  await expect(panel.locator('.tactical-detail')).toContainText('spara al nucleo')
  await expect(timer).toHaveText(paused!)
  await page.keyboard.press('Enter')
  await expect(panel).toBeHidden()
  await expect(page.locator('.route-pin')).toContainText('X')
  await open.click()
  await expect(reactor).toHaveAttribute('aria-pressed', 'true')
  await action(page, /Percorso automatico/i).click()
  await expect(page.locator('.route-pin')).toBeHidden()
  await page.keyboard.press('m')
  await expect(panel).toBeVisible()
  await page.keyboard.press('m')
  await expect(panel).toBeHidden()
  await expect(page.locator('.zone .meta')).not.toHaveText(paused!)
  expect(messages).toEqual([])
})
