import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// Marks on the fields the assistant filled, per-field undo and „Zrušit vyplněné asistentem“, with a scripted model
// (filled-fields.mock.spec.ts): no key, no quota. Records a video of the flow.
export default defineConfig({
  ...base,
  testMatch: 'filled-fields.mock.spec.ts',
  timeout: 5 * 60_000,
  use: { ...base.use, video: { mode: 'on', size: { width: 1280, height: 800 } } },
})
