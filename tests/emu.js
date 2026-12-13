// Aide de test : état propre des émulateurs et compte admin « test-admin » (valeurs factices).
const ADMIN = { localId: 'test-admin', email: 'admin@test.local', password: 'dummy-admin-test' };

async function resetEmulators() {
  const a = await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-pingpong/accounts', { method: 'DELETE' });
  const f = await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-pingpong/databases/(default)/documents', { method: 'DELETE' });
  if (!a.ok || !f.ok) throw new Error('reset des émulateurs impossible');
}

async function createAdminUser() {
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-pingpong/accounts', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify(ADMIN),
  });
  if (!r.ok) throw new Error('création de l’admin de test impossible');
}

module.exports = { ADMIN, resetEmulators, createAdminUser };
