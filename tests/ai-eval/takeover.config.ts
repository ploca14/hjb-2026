import { defineConfig } from '@playwright/test'

// "The user always wins" with a mocked model (takeover.spec.ts), against a running stack on EVAL_WEB_PORT.
export default defineConfig({
  testDir: '.',
  testMatch: 'takeover.spec.ts',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results/takeover',
  use: {
    baseURL: `http://localhost:${process.env.EVAL_WEB_PORT ?? 5220}`,
    locale: 'cs-CZ',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
})
