import { defineConfig } from '@playwright/test'

// Deterministic tests of the assistant bar with a mocked model (robustness.spec.ts, roles.spec.ts): no key, no
// credits. Needs a running stack: backend + Vite on EVAL_WEB_PORT (README.md, "Mocked tests").
export default defineConfig({
  testDir: '.',
  testMatch: ['robustness.spec.ts', 'roles.spec.ts'],
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results/mock',
  use: {
    baseURL: `http://localhost:${process.env.EVAL_WEB_PORT ?? 5220}`,
    locale: 'cs-CZ',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
    // A fake microphone, so dictation can start headless.
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
    permissions: ['microphone'],
  },
})
