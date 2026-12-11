import { defineConfig } from '@playwright/test'

const urlExterna = process.env.E2E_URL
const urlDev = 'http://127.0.0.1:5173'

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: urlExterna ?? urlDev,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  outputDir: './e2e/resultados',
  webServer: urlExterna ? undefined : {
    command: 'npm run dev -- --host 127.0.0.1',
    url: urlDev,
    reuseExistingServer: true,
    timeout: 60000,
  },
})
