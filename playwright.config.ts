import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const port = 5188
const baseURL = process.env.CQ_DEV ? 'http://localhost:5187' : 'http://127.0.0.1:' + port
const browser = process.env.CQ_BROWSER ?? (existsSync('/usr/bin/brave') ? '/usr/bin/brave' : undefined)
export default defineConfig({
  testDir: 'e2e',
  // SwiftShader on shared CI runners shades every pixel on the CPU. Keep the
  // same CSS viewport and input coordinates while reducing the render target.
  workers: 1,
  reporter: 'list',
  retries: process.env.CI ? 1 : 0,
  timeout: process.env.CI ? 120000 : 60000,
  expect: { timeout: process.env.CI ? 35000 : 15000 },
  use: {
    baseURL,
    deviceScaleFactor: process.env.CI ? 0.4 : 1,
    viewport: { width: 1024, height: 690 },
    trace: 'on-first-retry',
    launchOptions: { ...(browser ? { executablePath: browser } : {}), args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: process.env.CQ_DEV ? 'pnpm dev --port 5187 --strictPort' : 'pnpm start',
    url: baseURL,
    env: { PORT: String(port), HOST: '127.0.0.1' },
    reuseExistingServer: !!process.env.CQ_DEV,
  },
})
