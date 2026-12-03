import { defineConfig, devices } from '@playwright/test'

const origin = 'http://127.0.0.1:43373'

export default defineConfig({
  testDir: 'tests/pwa',
  outputDir: 'test-results/pwa',
  timeout: 60_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: origin,
    launchOptions: { args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 43373 --strictPort',
    url: origin,
    timeout: 60_000,
  },
})
