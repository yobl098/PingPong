// Charge firestore.rules dans l'émulateur avec l'UID admin remplacé par 'test-admin' avant Playwright,
// pour que `playwright test` seul ait les mêmes règles que les tests de règles.
const { TEST_RULES } = require('./rules-source');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');

module.exports = async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return; // hors émulateur : rien à charger
  const rules = TEST_RULES;
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  const env = await initializeTestEnvironment({ projectId: 'demo-pingpong', firestore: { rules, host, port: Number(port) } });
  await env.cleanup();
};
