import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const ci = process.env.CI !== undefined

/** The tests of the whole website as built: the main page at `/`, the app at `/app/`. `pnpm e2e:site` builds it first. */
const PORT = 5196
const url = `http://localhost:${PORT}`

export default defineConfig({
  testDir: './e2e-site',
  retries: ci ? 2 : 0,
  reporter: ci ? [['github'], ['html', { open: 'never', outputFolder: fileURLToPath(new URL('../../playwright-report', import.meta.url)) }]] : 'list',
  use: { baseURL: url, ...(ci ? {} : { channel: 'msedge' }) },
  webServer: {
    command: `node node_modules/vite/bin/vite.js preview landing --port ${PORT} --strictPort`,
    url,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
