import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:4173', serviceWorkers: 'block' }, // 가짜 응답을 워커가 가로채지 않게 막고, v214의 워커 시험에서만 켠다.
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'], testIgnore: /mobile/ },
    { name: 'android', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: { command: 'npm run build && npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173' },
})
