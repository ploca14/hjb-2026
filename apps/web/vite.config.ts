// Importing @hjb/env loads the repo-root .env into process.env for the server side.
import { env } from "@hjb/env";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

process.env.PORT = String(env.PORT);

export default defineConfig({
  resolve: { tsconfigPaths: true },
  server: {
    port: env.PORT,
    strictPort: true,
    // Reachable from other devices on the tailnet (Campfire, phones for demo).
    host: true,
    allowedHosts: true,
  },
  plugins: [devtools(), nitro(), tailwindcss(), tanstackStart(), viteReact()],
});
