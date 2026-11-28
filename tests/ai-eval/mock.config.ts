import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// Deterministic checks with a scripted fake model (no AI credits): `./run.sh -c mock.config.ts`.
export default defineConfig({ ...base, testMatch: '*-mock.spec.ts', outputDir: `test-results/mock-${process.env.EVAL_STAMP ?? 'default'}` })
