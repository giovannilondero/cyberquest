import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

// Parallel checkouts on one machine pick their own port.
const port = Number(process.env.CQ_PORT ?? 5188)
const baseURL = process.env.CQ_DEV ? 'http://localhost:5187' : 'http://127.0.0.1:' + port
const browser = process.env.CQ_BROWSER ?? (existsSync('/usr/bin/brave') ? '/usr/bin/brave' : undefined)
const ci = !!process.env.CI
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  reporter: 'list',
  timeout: ci ? 240000 : 60000,
  expect: { timeout: ci ? 45000 : 15000 },
  use: {
    baseURL,
    // SwiftShader draws every pixel on the runner CPU. Keep CSS layout and inputs unchanged.
    deviceScaleFactor: ci ? 0.4 : 1,
    viewport: { width: 1024, height: 690 },
    // page.route cannot see requests a service worker answers: keep the network deterministic.
    // e2e/offline.spec.ts opts back in.
    serviceWorkers: 'block',
    trace: ci ? 'off' : 'retain-on-failure',
    launchOptions: { ...(browser ? { executablePath: browser } : {}), args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: process.env.CQ_DEV ? 'pnpm dev --port 5187 --strictPort' : 'pnpm start',
    url: baseURL,
    env: { PORT: String(port), HOST: '127.0.0.1' },
    reuseExistingServer: !!process.env.CQ_DEV,
  },
})
