import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// The one Node global read here; the project has no Node types.
declare const process: { env: Record<string, string | undefined> }

/**
 * Stamps the build with the deployed commit (or the build time) and publishes it as /version.json,
 * so an open tab can tell that a newer deploy exists (ADR-052).
 */
function appVersion(): Plugin {
  const version = process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now())
  return {
    name: 'app-version',
    apply: 'build',
    config: () => ({ define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) } }),
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
    },
  }
}

export default defineConfig({
  plugins: [react(), appVersion()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.{ts,mjs}'],
  },
})
