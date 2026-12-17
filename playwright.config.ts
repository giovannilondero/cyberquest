import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const port = 5188
const baseURL = process.env.CQ_DEV ? 'http://localhost:5187' : 'http://127.0.0.1:' + port
const browser = process.env.CQ_BROWSER ?? (existsSync('/usr/bin/brave') ? '/usr/bin/brave' : undefined)
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60000,
  expect: { timeout: 15000 },
  use: {
    baseURL,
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
