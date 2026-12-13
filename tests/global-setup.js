// Charge firestore.rules dans l'émulateur avec ADMIN_UID = 'test-admin' avant Playwright,
// pour que `playwright test` seul ait les mêmes règles que les tests de règles.
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');

module.exports = async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return; // hors émulateur : rien à charger
  const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8').replace('ADMIN_UID', 'test-admin');
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  const env = await initializeTestEnvironment({ projectId: 'demo-pingpong', firestore: { rules, host, port: Number(port) } });
  await env.cleanup();
};
