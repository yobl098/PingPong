// Aide de test : état propre des émulateurs et compte admin « test-admin » (valeurs factices).
const ADMIN = { localId: 'test-admin', email: 'admin@test.local', password: 'dummy-admin-test' };

// La remise à zéro de l'émulateur Firestore échoue parfois juste après un test chargé (écritures encore en cours) :
// on réessaie quelques fois avant d'abandonner, avec le statut et la réponse dans l'erreur.
async function resetEmulators() {
  let last = '';
  for (let i = 0; i < 4; i++) {
    const a = await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-pingpong/accounts', { method: 'DELETE' });
    const f = await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-pingpong/databases/(default)/documents', { method: 'DELETE' });
    if (a.ok && f.ok) return;
    last = 'auth ' + a.status + (a.ok ? '' : ' ' + (await a.text())) + ' · firestore ' + f.status + (f.ok ? '' : ' ' + (await f.text()));
    await new Promise((r) => setTimeout(r, 500 * (i + 1)));
  }
  throw new Error('reset des émulateurs impossible : ' + last);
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
