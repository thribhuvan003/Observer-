import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

// Chromium trusts *.localhost over plain HTTP, as it does the owner's 127.0.0.1.
const shop = 'http://shop.localhost:3000'

export default defineConfig({
  testDir: '.',
  outputDir: '/out/files',
  reporter: [['list'], ['json', { outputFile: '/out/report.json' }]],
  // Exported cases need a mounted folder, and the film needs three builds.
  testIgnore: [existsSync('/cases') ? '' : 'portable.spec.ts', process.env.FILM ? '' : 'film.spec.ts'].filter(Boolean),
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 30_000,
  use: {
    baseURL: shop,
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    locale: 'en-IN',
    launchOptions: { args: [`--host-resolver-rules=${process.env.HOST_RULES ?? 'MAP shop.localhost web'}`] },
  },
})
