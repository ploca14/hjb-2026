import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Dev: Vite serves the SPA and proxies the API to the .NET app (same origin → the auth cookie just works).
// Build: output goes straight into the monolith's wwwroot.
const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:5080'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.VITE_PORT ?? 5173),
    strictPort: true,
    proxy: {
      '/api': apiTarget,
      '/openapi': apiTarget,
      '/health': apiTarget,
    },
  },
  build: {
    outDir: '../src/RtCareFlow.App/wwwroot',
    emptyOutDir: true,
  },
})
