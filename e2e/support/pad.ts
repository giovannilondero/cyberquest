import type { Page } from '@playwright/test'

/** Button indexes of the standard mapping. */
export const buttons = {
  south: 0,
  east: 1,
  west: 2,
  north: 3,
  leftBumper: 4,
  rightBumper: 5,
  leftTrigger: 6,
  rightTrigger: 7,
  select: 8,
  start: 9,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15,
} as const
export type PadButton = keyof typeof buttons

interface VirtualPad {
  axes: number[]
  buttons: { pressed: boolean; touched: boolean; value: number }[]
}
declare global {
  interface Window {
    virtualPad: VirtualPad
  }
}

/** A connected standard gamepad at rest, moved by `hold`, `release` and `tilt`. Call it before `page.goto`. */
export async function installPad(page: Page) {
  await page.addInitScript(() => {
    const pad = {
      id: 'Test',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    }
    window.virtualPad = pad
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  })
  const set = (names: PadButton[], down: boolean) =>
    page.evaluate(
      ({ indexes, down }) => {
        for (const i of indexes)
          window.virtualPad.buttons[i] = { pressed: down, touched: down, value: Number(down) }
      },
      { indexes: names.map((name) => buttons[name]), down },
    )
  return {
    hold: (...names: PadButton[]) => set(names, true),
    release: (...names: PadButton[]) => set(names, false),
    tilt: (side: 'left' | 'right', x: number, y: number) =>
      page.evaluate(
        ({ at, x, y }) => {
          window.virtualPad.axes[at] = x
          window.virtualPad.axes[at + 1] = y
        },
        { at: side === 'left' ? 0 : 2, x, y },
      ),
  }
}
export type Pad = Awaited<ReturnType<typeof installPad>>
