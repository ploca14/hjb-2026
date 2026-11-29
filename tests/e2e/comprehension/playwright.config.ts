import { defineConfig } from '@playwright/test'

// Capture-only config: `npm run comprehension:capture` (needs a running stack, APP_URL defaults to :8080).
export default defineConfig({
  testDir: '.',
  testMatch: 'capture.spec.ts',
  timeout: 240_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.APP_URL ?? 'http://localhost:8080',
    locale: 'cs-CZ',
    viewport: { width: 1366, height: 800 },
    deviceScaleFactor: 1,
  },
})
