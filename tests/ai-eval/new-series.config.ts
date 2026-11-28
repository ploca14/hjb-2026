import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// „Nová série“ through the assistant with a scripted model (new-series.mock.spec.ts): no key, no quota.
export default defineConfig({ ...base, testMatch: 'new-series.mock.spec.ts', timeout: 5 * 60_000 })
