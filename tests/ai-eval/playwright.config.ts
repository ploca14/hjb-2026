import { defineConfig } from '@playwright/test'

// The AI assistant evaluation (README.md). run.sh starts Vite; the spec owns the backend (fresh database per scenario).
export default defineConfig({
  testDir: '.',
  testMatch: 'eval.spec.ts',
  timeout: 10 * 60_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list']],
  outputDir: `test-results/${process.env.EVAL_STAMP ?? 'default'}`, // one folder per run, so parallel runs don't wipe each other's
  use: {
    baseURL: `http://localhost:${process.env.EVAL_WEB_PORT ?? 5220}`,
    locale: 'cs-CZ',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
})
