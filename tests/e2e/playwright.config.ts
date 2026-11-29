import { defineConfig } from '@playwright/test'

// Runs against a running stack (`docker compose up --build`). `./run-fresh.sh` resets the database first.
export default defineConfig({
  testDir: '.',
  testIgnore: 'comprehension/**', // own config: comprehension/playwright.config.ts
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.APP_URL ?? 'http://localhost:8080',
    locale: 'cs-CZ',
    viewport: { width: 1280, height: 800 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: process.env.E2E_VIDEO ? 'on' : 'off',
  },
})
