const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.js/,
  timeout: 30000,
  workers: 1,
  globalSetup: './tests/global-setup.js',
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 375, height: 700 },
    serviceWorkers: 'block', // les tests hors ligne l'autorisent explicitement sur leur propre contexte
    ...(process.env.PW_CHROMIUM ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } } : {}),
  },
  // iPhone (375 px, tous les tests) + Android (Pixel 7 sous Chrome : parcours complets et v1.5), car les joueurs ont les deux.
  projects: [
    { name: 'iphone' },
    { name: 'android', testMatch: /(e2e|v15|v16|v17|v18|v19|v110|v112|v20|v22|v23|v24|v25)\.spec\.js/, use: { ...devices['Pixel 7'] } },
  ],
  // Serveur statique local pour index.html (devDependency serve-handler).
  webServer: {
    command: 'node tests/serve.js',
    url: 'http://localhost:4173/package.json',
    reuseExistingServer: true,
  },
});
