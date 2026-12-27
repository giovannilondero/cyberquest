import { expect, test, type Page } from '@playwright/test'
import type { Command } from '../src/game.ts'

type Sample = Command & { playerX: number; playerZ: number }
type Point = { id: number; x: number; y: number }
declare global {
  interface Window {
    commands: Sample[]
  }
}

async function mission(page: Page) {
  // Observe solo commands at Battle.command, before cooldowns can hide duplicates.
  // Keep the probe in the test browser only. The next sample gives the new position.
  await page.route(/\/(?:assets\/session-[\w-]+\.js|src\/sim\/battle\.ts)$/, async (route) => {
    const response = await route.fetch()
    const source = await response.text()
    const body = source.replace(
      /\bcommand\((\w+)\)\s*\{/,
      '$&(window.commands ??= []).push({...$1, playerX:this.players[0].x, playerZ:this.players[0].z});',
    )
    expect(body !== source, 'found Battle.command').toBe(true)
    await route.fulfill({ response, body })
  })
  const action = (name: RegExp) => page.getByRole('button', { name })
  await page.goto('/')
  await action(/impostazioni/i).click()
  await page.getByRole('combobox').selectOption('low')
  await page.getByLabel('Scene della campagna').uncheck()
  await action(/Fatto/i).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  // The Medic chip equips a medkit, which stays available at full health.
  await page.evaluate(() => {
    const key = 'cyberquest.pilot.v1'
    const profile = JSON.parse(localStorage.getItem(key)!)
    profile.completed = Array.from({ length: 20 }, (_, i) => i + 1)
    profile.loadout.chip = 'medic'
    localStorage.setItem(key, JSON.stringify(profile))
  })
  await page.reload()
  await action(/gioca in solo/i).tap()
  // On a busy software renderer the idle pilot can die between inputs. Limit the
  // game clock to one 60 Hz tick per rendered frame, keeping real pointer events.
  await page.evaluate(() => {
    const frame = window.requestAnimationFrame.bind(window)
    let last = performance.now()
    let time = last
    window.requestAnimationFrame = (draw) =>
      frame((now) => {
        time += Math.min(1000 / 60, now - last)
        last = now
        draw(time)
      })
  })
  await action(/avvia missione/i).tap()
  await expect(page.locator('.ability.ready')).toHaveCount(2)
  await expect(page.locator('.gadget')).toBeEnabled()
  await expect(page.locator('#hud')).not.toHaveClass(/hud-enter/)
  await page.waitForFunction(() => window.commands?.length)
  const client = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchEnd' | 'touchCancel' | 'touchMove', ...touchPoints: Point[]) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints })
  async function tap(selector: string, ...held: Point[]) {
    const finger = await point(page, selector, 3)
    await touch('touchStart', ...held, finger)
    // End just this contact, so the stick still has an owner at the next tick.
    await touch('touchEnd', finger)
    return ticks(page)
  }
  return { touch, tap }
}

async function point(page: Page, selector: string, id: number, x = 0.5) {
  const box = (await page.locator(selector).first().boundingBox())!
  return { id, x: box.x + box.width * x, y: box.y + box.height / 2 }
}

async function ticks(page: Page, count = 2) {
  return page.evaluate(async (count) => {
    const end = window.commands.length + count
    while (window.commands.length < end) await new Promise(requestAnimationFrame)
    return window.commands
  }, count)
}

// Weapon is a persistent selection. Count transitions, not frames with a given slot.
function actions(commands: Sample[]) {
  return commands.flatMap((c, i) => {
    const changes = []
    if (c.dash) changes.push('dash')
    if (c.hack) changes.push('hack')
    if (c.gear) changes.push('gear')
    if (c.weapon !== (commands[i - 1]?.weapon ?? 0)) changes.push(c.weapon)
    return changes
  })
}

for (const viewport of [
  { width: 844, height: 390 },
  { width: 360, height: 640 },
]) {
  test.describe(viewport.width + '×' + viewport.height, () => {
    test.use({ hasTouch: true, viewport, reducedMotion: 'reduce', deviceScaleFactor: 0.5 })

    test('dash with the left stick held sideways', async ({ page }) => {
      const { touch, tap } = await mission(page)
      const left = await point(page, '.stick.left', 1, 0.8)
      const dash = await point(page, '.ability', 2)
      await touch('touchStart', left)
      await touch('touchStart', left, dash)
      expect(actions(await ticks(page))).toEqual([])
      await touch('touchEnd', dash)
      const commands = await ticks(page, 5)
      expect(commands.filter((c) => c.dash)).toHaveLength(1)
      const i = commands.findIndex((c) => c.dash)
      const start = commands[i]!
      const end = commands[i + 4]!
      expect(start.x).toBeGreaterThan(0.5)
      expect(end.playerX - start.playerX).toBeGreaterThan(1)
      expect(Math.abs(end.playerZ - start.playerZ)).toBeLessThan(0.1)
      await expect(page.locator('.ability').first()).not.toHaveClass(/ready/)
      expect(actions(await tap('.ability:last-child', left))).toEqual(['dash', 'hack'])
      await expect(page.locator('.ability').last()).not.toHaveClass(/ready/)
      expect(actions(await tap('.slot:nth-child(2)', left))).toEqual(['dash', 'hack', 1])
      await expect(page.locator('.slot').nth(1)).toHaveAttribute('aria-pressed', 'true')
      expect(actions(await tap('.gadget', left))).toEqual(['dash', 'hack', 1, 'gear'])
      await touch('touchEnd', left)
    })

    test('right stick, both sticks and single taps', async ({ page }) => {
      const { touch, tap } = await mission(page)
      const right = await point(page, '.stick.right', 1, 0.2)
      const left = await point(page, '.stick.left', 2, 0.8)
      await touch('touchStart', right)
      const aiming = await tap('.slot:nth-child(3)', right)
      expect(aiming.at(-1)?.fire).toBe(true)
      expect(actions(aiming)).toEqual([2])
      await touch('touchStart', right, left)
      const both = await tap('.ability', right, left)
      const dash = both.find((c) => c.dash)!
      expect(dash.fire).toBe(true)
      expect(dash.x).toBeGreaterThan(0.5)
      expect(actions(both)).toEqual([2, 'dash'])
      await touch('touchEnd')
      expect(actions(await tap('.slot:last-child'))).toEqual([2, 'dash', 3])
      expect(actions(await tap('.slot:first-child'))).toEqual([2, 'dash', 3, 0])
      expect(actions(await tap('.ability:last-child'))).toEqual([2, 'dash', 3, 0, 'hack'])
      // Even a compatibility click arriving several ticks later must be harmless.
      await page
        .locator('.ability')
        .last()
        .evaluate((btn) => {
          btn.dispatchEvent(new PointerEvent('click', { pointerType: 'touch', detail: 1 }))
          btn.dispatchEvent(new MouseEvent('click', { detail: 1 }))
        })
      expect(actions(await ticks(page))).toEqual([2, 'dash', 3, 0, 'hack'])
    })

    test('cancel, drag off, lose capture or invalidate a held gadget', async ({ page }) => {
      const { touch, tap } = await mission(page)
      const gadget = page.locator('.gadget')
      const finger = await point(page, '.gadget', 1)
      await touch('touchStart', finger)
      expect(actions(await ticks(page))).toEqual([])
      await touch('touchCancel')
      await touch('touchStart', finger)
      await touch('touchMove', { ...finger, y: finger.y - 100 })
      await touch('touchMove', finger)
      await touch('touchEnd', finger)
      await gadget.evaluate((btn: HTMLButtonElement) => {
        btn.addEventListener('gotpointercapture', (e) => btn.releasePointerCapture(e.pointerId), {
          once: true,
        })
      })
      await touch('touchStart', finger)
      await touch('touchMove', { ...finger, x: finger.x + 12 })
      await touch('touchEnd', finger)
      for (const attr of ['disabled', 'hidden']) {
        await touch('touchStart', finger)
        await gadget.evaluate((btn, attr) => {
          btn.setAttribute(attr, '')
          btn.removeAttribute(attr)
        }, attr)
        await touch('touchEnd', finger)
      }
      expect(actions(await ticks(page))).toEqual([])
      expect(actions(await tap('.gadget'))).toEqual(['gear'])
    })

    test('a held button cannot survive a menu or window blur', async ({ page }) => {
      const { touch } = await mission(page)
      for (const key of ['Escape', 'i', 'm', 'blur']) {
        const finger = await point(page, '.ability', 1)
        await touch('touchStart', finger)
        if (key === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')))
        else await page.keyboard.press(key)
        await expect(page.getByRole('dialog')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('dialog')).toBeHidden()
        await touch('touchEnd', finger)
        expect(actions(await ticks(page)), key).toEqual([])
      }
    })

    test('mouse, Enter, Space and assistive clicks still activate combat buttons', async ({ page }) => {
      test.slow()
      const { tap } = await mission(page)
      expect(actions(await tap('.ability'))).toEqual(['dash'])
      const dash = page.locator('.ability').first()
      const hack = page.locator('.ability').last()
      const gear = page.locator('.gadget')
      const slot = page.locator('.slot').nth(1)
      const expected: (string | number)[] = ['dash']
      for (const input of ['mouse', 'Enter', 'Space']) {
        // Start keyboard navigation from the canvas to give the button visible focus.
        if (input !== 'mouse') {
          await page.locator('#world').focus()
          await page.keyboard.press('Tab')
        }
        for (const [btn, action] of [
          [dash, 'dash'],
          [hack, 'hack'],
          [gear, 'gear'],
          [slot, 1],
          [page.locator('.slot').first(), 0],
        ] as const) {
          if (input === 'mouse') await btn.click()
          else await btn.press(input)
          expected.push(action)
          expect(actions(await ticks(page)), input).toEqual(expected)
        }
      }
      await gear.evaluate((btn: HTMLButtonElement) => btn.click())
      expect(actions(await ticks(page))).toEqual([...expected, 'gear'])
    })

    test('canvas fire survives lifting the first of two fingers and a stick keeps its owner', async ({
      page,
    }) => {
      const { touch } = await mission(page)
      const a = await point(page, '#world', 1, 0.4)
      const b = await point(page, '#world', 2, 0.6)
      await touch('touchStart', a)
      await touch('touchStart', a, b)
      expect((await ticks(page)).at(-1)?.fire).toBe(true)
      await touch('touchEnd', a)
      expect((await ticks(page)).at(-1)?.fire).toBe(true)
      await touch('touchEnd', b)
      expect((await ticks(page)).at(-1)?.fire).toBe(false)
      const owner = await point(page, '.stick.left', 1, 0.8)
      const other = await point(page, '.stick.left', 2, 0.2)
      await touch('touchStart', owner)
      await touch('touchStart', owner, other)
      expect((await ticks(page)).at(-1)!.x).toBeGreaterThan(0.5)
      await touch('touchEnd', other)
      expect((await ticks(page)).at(-1)!.x).toBeGreaterThan(0.5)
      await touch('touchEnd', owner)
      expect((await ticks(page)).at(-1)!.x).toBe(0)
    })
  })
}
