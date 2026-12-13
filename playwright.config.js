const { defineConfig } = require('@playwright/test');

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
  // Serveur statique local pour index.html (devDependency serve-handler).
  webServer: {
    command: 'node tests/serve.js',
    url: 'http://localhost:4173/package.json',
    reuseExistingServer: true,
  },
});
