import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Dev: Vite serves the SPA and proxies the API to the .NET app (same origin → the auth cookie just works).
// Build: output goes straight into the monolith's wwwroot.
const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:5080'
const outDir = '../src/RtCareFlow.App/wwwroot'

/** The MSW worker lives in public/ for the dev server only; never ship it. */
const dropMockWorker = (): Plugin => ({
  name: 'drop-mock-worker',
  apply: 'build',
  closeBundle() {
    rmSync(resolve(import.meta.dirname, outDir, 'mockServiceWorker.js'), { force: true })
  },
})

export default defineConfig({
  plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react(), tailwindcss(), dropMockWorker()],
  server: {
    port: Number(process.env.VITE_PORT ?? 5173),
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, ws: true }, // ws: the AI dictation relay (/api/ai/google/live)
      '/openapi': apiTarget,
      '/health': apiTarget,
    },
  },
  build: {
    outDir,
    emptyOutDir: true,
  },
})
