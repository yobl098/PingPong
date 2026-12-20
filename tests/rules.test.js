// Tests des règles Firestore. Lancés par `npm run test:rules` (émulateur Firestore, projet demo-pingpong).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const firebase = require('firebase/compat/app');
require('firebase/compat/firestore');

const { TEST_RULES: RULES, PROD_RULES, PROD_ADMIN_UID } = require('./rules-source');
firebase.firestore.setLogLevel('silent');
const TS = () => firebase.firestore.FieldValue.serverTimestamp();
const T = 'pub/main/tournaments/t1';
const M = (id) => `${T}/matches/${id}`;

let env;
before(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || 'localhost:8080').split(':');
  env = await initializeTestEnvironment({ projectId: 'demo-pingpong', firestore: { rules: RULES, host, port: Number(port) } });
});
after(async () => { await env.cleanup(); });

const todo = (extra) => ({ p1: 'pa', p2: 'pb', status: 'todo', sets: [], enteredBy: null, winner: null, bye: false, ...extra });
const sets2 = [{ a: 11, b: 5 }, { a: 11, b: 7 }];

async function seed(tournamentStatus = 'live') {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('logins/younes').set({ pid: 'pa', email: 'younes@joueurs.pingpong' });
    await db.doc('uids/ua').set({ pid: 'pa', active: true });
    await db.doc('uids/ub').set({ pid: 'pb', active: true });
    await db.doc('uids/uc').set({ pid: 'pc', active: true });
    await db.doc('uids/uold').set({ pid: 'pa', active: false });
    for (const [pid, name] of [['pa', 'A'], ['pb', 'B'], ['pc', 'C'], ['pd', 'D']]) {
      await db.doc('pub/main/players/' + pid).set({ name, active: true });
    }
    await db.doc(T).set({ name: 'T', status: tournamentStatus, format: 'elim', setsToWin: 2 });
    await db.doc(M('g1')).set(todo({ pool: 'A' }));
    await db.doc(M('g2')).set(todo({ pool: 'A', status: 'pending', sets: sets2, enteredBy: 'pa', winner: 'pa' }));
    await db.doc(M('g3')).set(todo({ pool: 'A', status: 'done', sets: sets2, enteredBy: 'pa', winner: 'pa' }));
    // tableau (créneaux 0-based) : r1s1 (pa-pb) alimente r2s0.p2 ; r1s2 (pc-pd) et r1s3 alimentent r2s1 (p1 et p2) ; r2s1 vide
    await db.doc(M('r1s1')).set(todo({ round: 1, slot: 1 }));
    await db.doc(M('r1s2')).set(todo({ round: 1, slot: 2, p1: 'pc', p2: 'pd', status: 'pending', sets: sets2, enteredBy: 'pc', winner: 'pc' }));
    await db.doc(M('r2s1')).set(todo({ round: 2, slot: 1, p1: null, p2: null }));
  });
}
beforeEach(() => seed());

const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const entry = (over) => ({ status: 'pending', sets: sets2, enteredBy: 'pa', winner: 'pa', ...over });

test('logins: public get ok, public list denied, admin list ok', async () => {
  await assertSucceeds(anon().doc('logins/younes').get());
  await assertFails(anon().collection('logins').get());
  await assertFails(anon().collection('logins').where('pid', '==', 'pa').get());
  await assertSucceeds(as('test-admin').collection('logins').get());
});

test('public reads pub and logins, not uids; cannot write', async () => {
  const db = anon();
  await assertSucceeds(db.doc('pub/main/players/pa').get());
  await assertSucceeds(db.doc(M('g1')).get());
  await assertSucceeds(db.doc('logins/younes').get());
  await assertFails(db.doc('uids/ua').get());
  await assertFails(db.doc('pub/main/players/pz').set({ name: 'Z' }));
  await assertFails(db.doc('logins/x').set({ pid: 'pa' }));
  await assertFails(db.doc('autre/doc').get());
});

test('player reads own uid doc only, writes nothing outside matches', async () => {
  const db = as('ua');
  await assertSucceeds(db.doc('uids/ua').get());
  await assertFails(db.doc('uids/ub').get());
  await assertFails(db.doc('uids/ua').set({ pid: 'pa', active: true }));
  await assertFails(db.doc('logins/younes').set({ pid: 'pa', email: 'x' }));
  await assertFails(db.doc('pub/main/tournaments/t2').set({ name: 'X' }));
  await assertFails(db.doc(T).update({ status: 'done' }));
  await assertFails(db.doc('pub/main/players/pa').update({ name: 'Z' }));
});

test('admin reads and writes everything', async () => {
  const db = as('test-admin');
  await assertSucceeds(db.doc('uids/ub').get());
  await assertSucceeds(db.doc('uids/new').set({ pid: 'pz', active: true }));
  await assertSucceeds(db.doc('logins/z').set({ pid: 'pz', email: 'z@joueurs.pingpong' }));
  await assertSucceeds(db.doc('pub/main/players/pz').set({ name: 'Z', active: true }));
  await assertSucceeds(db.doc('pub/main/tournaments/t2').set({ name: 'T2', status: 'live' }));
  await assertSucceeds(db.doc(M('g3')).update({ winner: 'pb', sets: [{ a: 3, b: 11 }, { a: 4, b: 11 }] }));
  await assertSucceeds(db.doc(M('g1')).delete());
  await assertSucceeds(db.doc(M('new')).set(todo({ pool: 'B' })));
});

test('entry: participant todo -> pending', async () => {
  await assertSucceeds(as('ua').doc(M('g1')).update(entry()));
});

test('entry: winner may be p2 and 3 sets accepted', async () => {
  await assertSucceeds(as('ub').doc(M('g1')).update(entry({ enteredBy: 'pb', winner: 'pb', sets: [{ a: 5, b: 11 }, { a: 11, b: 8 }, { a: 4, b: 11 }] })));
});

test('entry: non-participant denied', async () => {
  await assertFails(as('uc').doc(M('g1')).update(entry({ enteredBy: 'pc' })));
});

test('entry: unauthenticated denied', async () => {
  await assertFails(anon().doc(M('g1')).update(entry()));
});

test('entry: replaced account (active == false) denied', async () => {
  await assertFails(as('uold').doc(M('g1')).update(entry()));
});

test('deactivated player (pub players active false, uids active true) cannot enter, confirm or contest', async () => {
  await env.withSecurityRulesDisabled((c) => c.firestore().doc('pub/main/players/pb').update({ active: false }));
  await assertFails(as('ub').doc(M('g1')).update(entry({ enteredBy: 'pb', winner: 'pb' })));
  await assertFails(as('ub').doc(M('g2')).update({ status: 'done', confirmedAt: TS() }));
  await assertFails(as('ub').doc(M('g2')).update({ status: 'todo', sets: [], enteredBy: null, winner: null }));
  // le joueur resté actif n'est pas affecté
  await assertSucceeds(as('ua').doc(M('g1')).update(entry()));
});

test('entry: tournament not live denied', async () => {
  await seed('done');
  await assertFails(as('ua').doc(M('g1')).update(entry()));
});

test('entry: enteredBy must be myPid, winner must be p1 or p2', async () => {
  await assertFails(as('ua').doc(M('g1')).update(entry({ enteredBy: 'pb' })));
  await assertFails(as('ua').doc(M('g1')).update(entry({ winner: 'pc' })));
  await assertFails(as('ua').doc(M('g1')).update(entry({ winner: null })));
});

test('entry: cannot change p1, p2, bye, pool or add fields', async () => {
  await assertFails(as('ua').doc(M('g1')).update(entry({ p1: 'pc' })));
  await assertFails(as('ua').doc(M('g1')).update(entry({ p2: 'pc' })));
  await assertFails(as('ua').doc(M('g1')).update(entry({ bye: true })));
  await assertFails(as('ua').doc(M('g1')).update(entry({ pool: 'Z' })));
  await assertFails(as('ua').doc(M('r1s1')).update(entry({ round: 9 })));
  await assertFails(as('ua').doc(M('g1')).update(entry({ confirmedAt: TS() })));
});

test('entry: cannot go straight to done', async () => {
  await assertFails(as('ua').doc(M('g1')).update(entry({ status: 'done', confirmedAt: TS() })));
});

test('second entry on pending match is denied', async () => {
  await assertFails(as('ub').doc(M('g2')).update(entry({ enteredBy: 'pb', winner: 'pb', sets: [{ a: 3, b: 11 }, { a: 3, b: 11 }] })));
  await assertFails(as('ua').doc(M('g2')).update(entry({ sets: [{ a: 11, b: 0 }] })));
});

test('rejects malformed sets', async () => {
  const db = as('ua');
  const bad = [
    'texte', 5, null, {}, [],
    [{ a: 11, b: 1 }, { a: 11, b: 1 }, { a: 11, b: 1 }, { a: 11, b: 1 }, { a: 11, b: 1 }, { a: 11, b: 1 }],
    [{ a: 11.5, b: 3 }], [{ a: '11', b: 3 }], [{ a: 100, b: 3 }], [{ a: 11, b: -1 }],
    [{ a: 11 }], [{ a: 11, b: 3, c: 1 }], [11, 3], [null],
    [{ a: 11, b: 3 }, { a: 11, b: 3 }, { a: 11, b: 3 }, { a: 11, b: 3 }, { a: 11, b: 100 }],
  ];
  for (const sets of bad) await assertFails(db.doc(M('g1')).update(entry({ sets })));
  // bornes valides
  await assertSucceeds(db.doc(M('g1')).update(entry({ sets: [{ a: 99, b: 0 }] })));
});

test('entry: five valid sets accepted (rule stays under the expression limit)', async () => {
  const five = [{ a: 11, b: 1 }, { a: 1, b: 11 }, { a: 11, b: 1 }, { a: 1, b: 11 }, { a: 11, b: 1 }];
  await assertSucceeds(as('ua').doc(M('g1')).update(entry({ sets: five })));
});

test('confirm: other participant pending -> done with server time', async () => {
  await assertSucceeds(as('ub').doc(M('g2')).update({ status: 'done', confirmedAt: TS() }));
});

test('confirm: entering player, non-participant, arbitrary confirmedAt denied', async () => {
  await assertFails(as('ua').doc(M('g2')).update({ status: 'done', confirmedAt: TS() }));
  await assertFails(as('uc').doc(M('g2')).update({ status: 'done', confirmedAt: TS() }));
  await assertFails(as('ub').doc(M('g2')).update({ status: 'done', confirmedAt: firebase.firestore.Timestamp.fromMillis(1000) }));
  await assertFails(as('ub').doc(M('g2')).update({ status: 'done' }));
});

test('confirm: cannot touch sets or winner, nor confirm a todo match', async () => {
  await assertFails(as('ub').doc(M('g2')).update({ status: 'done', confirmedAt: TS(), winner: 'pb' }));
  await assertFails(as('ub').doc(M('g2')).update({ status: 'done', confirmedAt: TS(), sets: [{ a: 0, b: 11 }, { a: 0, b: 11 }] }));
  await assertFails(as('ub').doc(M('g1')).update({ status: 'done', confirmedAt: TS() }));
});

test('confirm: replaced account or finished tournament denied', async () => {
  await assertFails(as('uold').doc(M('g2')).update({ status: 'done', confirmedAt: TS() }));
  await seed('done');
  await assertFails(as('ub').doc(M('g2')).update({ status: 'done', confirmedAt: TS() }));
});

test('contest: other participant pending -> todo reset', async () => {
  await assertSucceeds(as('ub').doc(M('g2')).update({ status: 'todo', sets: [], enteredBy: null, winner: null }));
});

test('contest: entering player, non-participant or partial reset denied', async () => {
  const reset = { status: 'todo', sets: [], enteredBy: null, winner: null };
  await assertFails(as('ua').doc(M('g2')).update(reset));
  await assertFails(as('uc').doc(M('g2')).update(reset));
  await assertFails(as('ub').doc(M('g2')).update({ ...reset, sets: sets2 }));
  await assertFails(as('ub').doc(M('g2')).update({ ...reset, winner: 'pb' }));
  await assertFails(as('ub').doc(M('g2')).update({ ...reset, enteredBy: 'pb' }));
  await assertFails(as('ub').doc(M('g2')).update({ ...reset, p1: 'pc' }));
});

test('done matches: players cannot write at all', async () => {
  for (const uid of ['ua', 'ub', 'uc']) {
    await assertFails(as(uid).doc(M('g3')).update({ status: 'todo', sets: [], enteredBy: null, winner: null }));
    await assertFails(as(uid).doc(M('g3')).update({ winner: 'pb' }));
    await assertFails(as(uid).doc(M('g3')).update(entry()));
    await assertFails(as(uid).doc(M('g3')).update({ status: 'done', confirmedAt: TS() }));
  }
});

test('players can never create or delete matches', async () => {
  await assertFails(as('ua').doc(M('new')).set(todo({ pool: 'A' })));
  await assertFails(as('ua').doc(M('g1')).delete());
  await assertFails(as('ua').doc(M('g3')).delete());
});

test('elim advance: confirm r1s2 + set r2s1.p1 in one batch', async () => {
  const db = as('ud'); // le joueur pd confirme (pc a saisi)
  await env.withSecurityRulesDisabled((c) => c.firestore().doc('uids/ud').set({ pid: 'pd', active: true }));
  const b = db.batch();
  b.update(db.doc(M('r1s2')), { status: 'done', confirmedAt: TS() });
  b.update(db.doc(M('r2s1')), { p1: 'pc' });
  await assertSucceeds(b.commit());
});

test('elim advance: p2 side from feeder r1s3 (2S+1) works, p1 side from r1s3 does not', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc('uids/ud').set({ pid: 'pd', active: true });
    await db.doc(M('r1s3')).set(todo({ round: 1, slot: 3, p1: 'pc', p2: 'pd', status: 'pending', sets: sets2, enteredBy: 'pc', winner: 'pc' }));
  });
  const db = as('ud');
  let b = db.batch();
  b.update(db.doc(M('r1s3')), { status: 'done', confirmedAt: TS() });
  b.update(db.doc(M('r2s1')), { p1: 'pc' });
  await assertFails(b.commit());
  b = db.batch();
  b.update(db.doc(M('r1s3')), { status: 'done', confirmedAt: TS() });
  b.update(db.doc(M('r2s1')), { p2: 'pc' });
  await assertSucceeds(b.commit());
});

test('elim advance: wrong value, wrong side, both sides denied', async () => {
  await env.withSecurityRulesDisabled((c) => c.firestore().doc('uids/ud').set({ pid: 'pd', active: true }));
  const db = as('ud');
  const confirm = (b) => b.update(db.doc(M('r1s2')), { status: 'done', confirmedAt: TS() });
  let b = db.batch(); confirm(b); b.update(db.doc(M('r2s1')), { p1: 'pd' });
  await assertFails(b.commit());
  b = db.batch(); confirm(b); b.update(db.doc(M('r2s1')), { p2: 'pc' });
  await assertFails(b.commit());
  b = db.batch(); confirm(b); b.update(db.doc(M('r2s1')), { p1: 'pc', p2: 'pc' });
  await assertFails(b.commit());
  b = db.batch(); confirm(b); b.update(db.doc(M('r2s1')), { p1: 'pc', status: 'done' });
  await assertFails(b.commit());
});

test('elim advance: outside a batch with a non-done feeder denied', async () => {
  await assertFails(as('ua').doc(M('r2s1')).update({ p1: 'pc' })); // r1s2 pending
  await assertFails(as('ua').doc(M('r2s1')).update({ p1: 'pa' })); // mauvais feeder (r1s1 todo)
});

test('elim advance: after confirmation, a later separate write with the right winner passes; wrong still fails', async () => {
  await env.withSecurityRulesDisabled((c) => c.firestore().doc(M('r1s2')).update({ status: 'done', confirmedAt: new Date() }));
  await assertSucceeds(as('ua').doc(M('r2s1')).update({ p1: 'pc' }));
  await assertFails(as('ua').doc(M('r2s1')).update({ p2: 'pc' }));
});

test('elim advance: overwriting a non-null slot denied', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc(M('r1s2')).update({ status: 'done', confirmedAt: new Date() });
    await db.doc(M('r2s1')).update({ p1: 'pz' });
  });
  await assertFails(as('ua').doc(M('r2s1')).update({ p1: 'pc' }));
});

test('elim advance: round 1 and non r{R}s{S} ids have no feeder, denied', async () => {
  await assertFails(as('ua').doc(M('r1s1')).update({ p1: 'pa' }));
  await assertFails(as('ua').doc(M('g1')).update({ p1: 'pa' }));
});

test('elim advance: tournament not live, or inactive account, denied', async () => {
  await env.withSecurityRulesDisabled((c) => c.firestore().doc(M('r1s2')).update({ status: 'done', confirmedAt: new Date() }));
  await assertFails(as('uold').doc(M('r2s1')).update({ p1: 'pc' }));
  await assertFails(anon().doc(M('r2s1')).update({ p1: 'pc' }));
  await env.withSecurityRulesDisabled((c) => c.firestore().doc(T).update({ status: 'done' }));
  await assertFails(as('ua').doc(M('r2s1')).update({ p1: 'pc' }));
});

test('entry: match with an unknown opponent (p2 null) or a bye is denied', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc(M('r2s0')).set(todo({ round: 2, slot: 0, p1: 'pa', p2: null }));
    await db.doc(M('r1s9')).set(todo({ round: 1, slot: 9, p2: null, bye: true }));
  });
  await assertFails(as('ua').doc(M('r2s0')).update(entry()));
  await assertFails(as('ua').doc(M('r1s9')).update(entry()));
});

test('elim advance: target already past todo (pending) denied', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc(M('r1s2')).update({ status: 'done', confirmedAt: new Date() });
    await db.doc(M('r2s1')).update({ p2: 'pz', status: 'pending', sets: sets2, enteredBy: 'pz', winner: 'pz' });
  });
  await assertFails(as('ua').doc(M('r2s1')).update({ p1: 'pc' }));
});

test('authenticated user with no uids doc cannot enter a score', async () => {
  await assertFails(as('nobody').doc(M('g1')).update(entry()));
});

test('elim advance: a done feeder in another tournament does not count', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc('pub/main/tournaments/t2').set({ name: 'T2', status: 'live' });
    await db.doc('pub/main/tournaments/t2/matches/r1s2').set(todo({ round: 1, slot: 2, p1: 'pc', p2: 'pd', status: 'done', sets: sets2, enteredBy: 'pc', winner: 'pc' }));
  });
  await assertFails(as('ua').doc(M('r2s1')).update({ p1: 'pc' })); // r1s2 de t1 est pending
});

test('elim advance: odd ids r2s1x, r02s1, r2s99 are denied', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await db.doc(M('r1s2')).update({ status: 'done', confirmedAt: new Date() });
    for (const id of ['r2s1x', 'r02s1', 'r2s99']) await db.doc(M(id)).set(todo({ p1: null, p2: null }));
  });
  for (const id of ['r2s1x', 'r02s1', 'r2s99']) await assertFails(as('ua').doc(M(id)).update({ p1: 'pc' }));
});

test('production rules: real admin UID, no test-admin, no placeholder', () => {
  assert.match(PROD_ADMIN_UID, /^[A-Za-z0-9]{20,40}$/);
  assert.notEqual(PROD_ADMIN_UID, 'test-admin');
  assert.ok(!PROD_RULES.includes('test-admin'));
  assert.ok(!PROD_RULES.includes('ADMIN_UID'));
  assert.ok(RULES.includes("'test-admin'") && !RULES.includes(PROD_ADMIN_UID));
});

// ---- v1.1 : arbitre ----
async function makeReferee(pid) {
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc('pub/main/players/' + pid).update({ referee: true }));
}
const refScore = (pid, over) => ({ status: 'done', sets: sets2, enteredBy: pid, refereeBy: pid, winner: 'pa', confirmedAt: TS(), ...over });

test('referee (pc) validates a match he does not play, from todo or pending', async () => {
  await makeReferee('pc');
  await assertSucceeds(as('uc').doc(M('g1')).update(refScore('pc')));
  await assertSucceeds(as('uc').doc(M('g2')).update(refScore('pc', { winner: 'pb', sets: [{ a: 5, b: 11 }, { a: 7, b: 11 }] })));
});

test('referee refusals: not a referee, own match, already done, forged fields, player cannot set referee role', async () => {
  await assertFails(as('uc').doc(M('g1')).update(refScore('pc')));
  await makeReferee('pa');
  await assertFails(as('ua').doc(M('g1')).update(refScore('pa')));
  await makeReferee('pc');
  await assertFails(as('uc').doc(M('g3')).update(refScore('pc')));
  await assertFails(as('uc').doc(M('g1')).update(refScore('pc', { refereeBy: 'pd' })));
  await assertFails(as('uc').doc(M('g1')).update(refScore('pc', { winner: 'pz' })));
  await assertFails(as('uc').doc(M('g1')).update(refScore('pc', { confirmedAt: new Date(0) })));
  await assertFails(as('ub').doc('pub/main/players/pb').update({ referee: true }));
  await assertSucceeds(as('test-admin').doc('pub/main/players/pb').update({ referee: true }));
});

test('referee advancing an elimination winner in the same batch', async () => {
  await makeReferee('pa');
  const db = as('ua');
  const b = db.batch();
  b.update(db.doc(M('r1s2')), refScore('pa', { winner: 'pc' }));
  b.update(db.doc(M('r2s1')), { p1: 'pc' });
  await assertSucceeds(b.commit());
});

// ---- v1.4 : score en direct ----
const DEL = () => firebase.firestore.FieldValue.delete();
const live = (pid, over) => ({ live: { log: 'aab', first: 'a', by: pid, at: TS(), ...over } });

test('live: referee (not playing) writes and stops the live log; then validates and clears it', async () => {
  await makeReferee('pc');
  await assertSucceeds(as('uc').doc(M('g1')).update(live('pc')));
  await assertSucceeds(as('uc').doc(M('g1')).update(live('pc', { log: 'aabb' })));
  await assertSucceeds(as('uc').doc(M('g1')).update({ live: DEL() }));
  await assertSucceeds(as('uc').doc(M('g1')).update(live('pc')));
  await assertSucceeds(as('uc').doc(M('g1')).update({ ...refScore('pc'), live: DEL() }));
});

test('live refusals: non-referee, own match, forged by/log/keys, done match, player entry during live', async () => {
  await assertFails(as('uc').doc(M('g1')).update(live('pc')));
  await makeReferee('pa');
  await assertFails(as('ua').doc(M('g1')).update(live('pa')));
  await makeReferee('pc');
  await assertFails(as('uc').doc(M('g1')).update(live('pd')));
  await assertFails(as('uc').doc(M('g1')).update(live('pc', { log: 'abx' })));
  await assertFails(as('uc').doc(M('g1')).update(live('pc', { first: 'c' })));
  await assertFails(as('uc').doc(M('g1')).update(live('pc', { extra: 1 })));
  await assertFails(as('uc').doc(M('g1')).update({ ...live('pc'), status: 'done' }));
  await assertFails(as('uc').doc(M('g3')).update(live('pc')));
  await assertSucceeds(as('uc').doc(M('g1')).update(live('pc')));
  await assertFails(as('ua').doc(M('g1')).update({ status: 'pending', sets: sets2, enteredBy: 'pa', winner: 'pa' }));
  await assertFails(as('ub').doc(M('g1')).update({ live: DEL() }));
});

// ---- v1.1 : matchs amicaux ----
const F = (id) => 'pub/main/friendlies/' + id;
const friendly = (over) => ({ p1: 'pa', p2: 'pb', setsToWin: 1, sets: [{ a: 11, b: 6 }], status: 'pending', enteredBy: 'pa', winner: 'pa', createdAt: TS(), ...over });

test('friendly: a player creates, the opponent confirms; public reads', async () => {
  await assertSucceeds(as('ua').doc(F('f1')).set(friendly()));
  await assertFails(as('ua').doc(F('f1')).update({ status: 'done', confirmedAt: TS() }));
  await assertFails(as('uc').doc(F('f1')).update({ status: 'done', confirmedAt: TS() }));
  await assertSucceeds(as('ub').doc(F('f1')).update({ status: 'done', confirmedAt: TS() }));
  await assertSucceeds(anon().doc(F('f1')).get());
  await assertFails(as('ub').doc(F('f1')).delete());
});

test('friendly v1.9: the admin validates, corrects or deletes a pending friendly; a third player cannot', async () => {
  await assertSucceeds(as('ua').doc(F('fa1')).set(friendly()));
  await assertFails(as('uc').doc(F('fa1')).update({ status: 'done', confirmedAt: TS(), validatedBy: 'admin' }));
  await assertSucceeds(as('test-admin').doc(F('fa1')).update({ status: 'done', confirmedAt: TS(), validatedBy: 'admin' }));
  await assertSucceeds(as('ua').doc(F('fa2')).set(friendly()));
  await assertSucceeds(as('test-admin').doc(F('fa2')).update({ status: 'done', sets: [{ a: 6, b: 11 }], winner: 'pb', confirmedAt: TS(), validatedBy: 'admin' }));
  await assertSucceeds(as('test-admin').doc(F('fa2')).delete());
});

test('friendly refusals: not a participant, self match, unknown or inactive opponent, forged fields, anonymous', async () => {
  await assertFails(as('uc').doc(F('x1')).set(friendly()));
  await assertFails(as('ua').doc(F('x2')).set(friendly({ p2: 'pa' })));
  await assertFails(as('ua').doc(F('x3')).set(friendly({ p2: 'pz' })));
  await assertFails(as('ua').doc(F('x4')).set(friendly({ status: 'done' })));
  await assertFails(as('ua').doc(F('x5')).set(friendly({ enteredBy: 'pb' })));
  await assertFails(as('ua').doc(F('x6')).set(friendly({ setsToWin: 4 })));
  await assertFails(as('ua').doc(F('x7')).set(friendly({ extra: 1 })));
  await assertFails(anon().doc(F('x8')).set(friendly()));
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc('pub/main/players/pb').update({ active: false }));
  await assertFails(as('ua').doc(F('x9')).set(friendly()));
});

test('friendly: contest (delete) by a participant only while pending', async () => {
  await assertSucceeds(as('ua').doc(F('f2')).set(friendly()));
  await assertFails(as('uc').doc(F('f2')).delete());
  await assertSucceeds(as('ub').doc(F('f2')).delete());
});

// ---- v1.4 : amical en direct ----
const fLive = (over) => ({ p1: 'pa', p2: 'pb', setsToWin: 1, sets: [], status: 'live', enteredBy: 'pa', winner: null, createdAt: TS(),
  live: { log: '', first: 'a', by: 'pa', at: TS() }, ...over });

test('friendly live: start, both players update the log, end goes to the opponent for confirmation', async () => {
  await assertSucceeds(as('ua').doc(F('l1')).set(fLive()));
  await assertSucceeds(anon().doc(F('l1')).get());
  await assertSucceeds(as('ua').doc(F('l1')).update({ live: { log: 'aab', first: 'a', by: 'pa', at: TS() } }));
  await assertSucceeds(as('ub').doc(F('l1')).update({ live: { log: 'aabb', first: 'a', by: 'pb', at: TS() } }));
  await assertSucceeds(as('ub').doc(F('l1')).update({ status: 'pending', sets: [{ a: 11, b: 4 }], winner: 'pa', enteredBy: 'pb', live: DEL() }));
  await assertFails(as('ub').doc(F('l1')).update({ status: 'done', confirmedAt: TS() }));
  await assertSucceeds(as('ua').doc(F('l1')).update({ status: 'done', confirmedAt: TS() }));
});

test('friendly live refusals: outsider, forged log/by, scores at start, done directly; v1.5 keeps the log on end', async () => {
  await assertFails(as('uc').doc(F('l2')).set(fLive()));
  await assertFails(as('ua').doc(F('l3')).set(fLive({ sets: [{ a: 11, b: 4 }] })));
  await assertFails(as('ua').doc(F('l4')).set(fLive({ live: { log: 'x', first: 'a', by: 'pa', at: TS() } })));
  await assertSucceeds(as('ua').doc(F('l5')).set(fLive()));
  await assertFails(as('uc').doc(F('l5')).update({ live: { log: 'a', first: 'a', by: 'pc', at: TS() } }));
  await assertFails(as('ua').doc(F('l5')).update({ live: { log: 'a', first: 'a', by: 'pb', at: TS() } }));
  await assertFails(as('ua').doc(F('l5')).update({ status: 'done', sets: [{ a: 11, b: 4 }], winner: 'pa', live: DEL() }));
  await assertFails(as('ua').doc(F('l5')).update({ status: 'pending', sets: [{ a: 11, b: 4 }], winner: 'pa', live: { log: 'bbb', first: 'a', by: 'pa', at: TS() } }));
  await assertFails(as('uc').doc(F('l5')).delete());
  await assertSucceeds(as('ub').doc(F('l5')).delete());
  await assertSucceeds(as('ua').doc(F('l6')).set(fLive()));
  await assertSucceeds(as('ua').doc(F('l6')).update({ status: 'pending', sets: [{ a: 11, b: 4 }], winner: 'pa' }));
});

// ---- v1.4 : arbitre désigné par un des 2 joueurs ----
test('match ref: a participant names a referee, who can then run live and validate', async () => {
  await assertSucceeds(as('ua').doc(M('g1')).update({ ref: 'pc' }));
  await assertSucceeds(as('uc').doc(M('g1')).update(live('pc')));
  await assertSucceeds(as('uc').doc(M('g1')).update({ ...refScore('pc'), live: DEL() }));
});

test('match ref refusals: outsider, participant as ref, unknown/inactive player, other keys, ref not named elsewhere', async () => {
  await assertFails(as('uc').doc(M('g1')).update({ ref: 'pc' }));
  await assertFails(as('ua').doc(M('g1')).update({ ref: 'pb' }));
  await assertFails(as('ua').doc(M('g1')).update({ ref: 'pz' }));
  await assertFails(as('ua').doc(M('g1')).update({ ref: 'pc', status: 'done' }));
  await assertSucceeds(as('ub').doc(M('g1')).update({ ref: 'pc' }));
  await assertFails(as('uc').doc(M('g2')).update(refScore('pc')));
  await assertSucceeds(as('ua').doc(M('g1')).update({ ref: null }));
  await assertFails(as('uc').doc(M('g1')).update(live('pc')));
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc('pub/main/players/pc').update({ active: false }));
  await assertFails(as('ua').doc(M('g1')).update({ ref: 'pc' }));
});

// ---- v1.5 : match pour la 3e place ----
test('third place: the confirmer puts the semi loser into p3 (right side only)', async () => {
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(M('p3')).set(todo({ round: 2, slot: 1, third: true, p1: null, p2: null, from: ['r1s2', 'r1s3'] })));
  const dbd = as('ud');
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc('uids/ud').set({ pid: 'pd', active: true }));
  // r1s2 : pc gagne contre pd (saisi par pc) ; pd confirme et place pd (perdant) en p3.p1
  let b = dbd.batch();
  b.update(dbd.doc(M('r1s2')), { status: 'done', confirmedAt: TS() });
  b.update(dbd.doc(M('p3')), { p1: 'pc' });
  await assertFails(b.commit()); // le vainqueur ne va pas en 3e place
  b = dbd.batch();
  b.update(dbd.doc(M('r1s2')), { status: 'done', confirmedAt: TS() });
  b.update(dbd.doc(M('p3')), { p2: 'pd' });
  await assertFails(b.commit()); // mauvais côté (from[0] -> p1)
  b = dbd.batch();
  b.update(dbd.doc(M('r1s2')), { status: 'done', confirmedAt: TS() });
  b.update(dbd.doc(M('p3')), { p1: 'pa' });
  await assertFails(b.commit()); // pas un joueur de la demi
  b = dbd.batch();
  b.update(dbd.doc(M('r1s2')), { status: 'done', confirmedAt: TS() });
  b.update(dbd.doc(M('p3')), { p1: 'pd' });
  await assertSucceeds(b.commit());
  await assertFails(dbd.doc(M('p3')).update({ p1: 'pc' })); // déjà rempli
});

// ---- v1.7 : côté de départ dans le direct ----
test('live left: optional, only a or b', async () => {
  await makeReferee('pc');
  await assertSucceeds(as('uc').doc(M('g1')).update(live('pc', { left: 'b' })));
  await assertSucceeds(as('uc').doc(M('g1')).update(live('pc', { left: 'a', log: 'aab' })));
  await assertFails(as('uc').doc(M('g1')).update(live('pc', { left: 'c' })));
  await assertFails(as('uc').doc(M('g1')).update(live('pc', { left: 1 })));
  await assertSucceeds(as('ua').doc(F('lt1')).set(fLive({ live: { log: '', first: 'a', by: 'pa', at: TS(), left: 'b' } })));
  await assertFails(as('ua').doc(F('lt2')).set(fLive({ live: { log: '', first: 'a', by: 'pa', at: TS(), left: 'x' } })));
});

// ---- v1.12 : tournoi entre amis créé par un joueur ----
const FT = (over) => ({ name: 'Vendredi', date: '2026-12-20', format: 'pools', setsToWin: 1, playerIds: ['pa', 'pb'], status: 'live',
  createdAt: TS(), pools: { A: ['pa', 'pb'] }, friends: true, createdBy: 'pa', ...over });
const FM = { pool: 'A', p1: 'pa', p2: 'pb', sets: [], status: 'todo', enteredBy: null, winner: null, bye: false };

test('friends tournament: an active player creates it with its matches in one batch', async () => {
  const db = as('ua');
  const b = db.batch();
  b.set(db.doc('pub/main/tournaments/f1'), FT());
  b.set(db.doc('pub/main/tournaments/f1/matches/A1'), FM);
  await assertSucceeds(b.commit());
  // un bye déjà gagné est permis à la création, un score non
  await assertSucceeds(db.doc('pub/main/tournaments/f1/matches/r1s0').set({ round: 1, slot: 0, p1: 'pa', p2: null, bye: true, status: 'done', winner: 'pa', sets: [], enteredBy: null }));
  await assertFails(db.doc('pub/main/tournaments/f1/matches/A2').set({ ...FM, status: 'done', winner: 'pa' }));
  await assertFails(db.doc('pub/main/tournaments/f1/matches/A3').set({ ...FM, sets: [{ a: 11, b: 2 }] }));
  // un autre joueur ne peut pas ajouter de match au tournoi de pa
  await assertFails(as('ub').doc('pub/main/tournaments/f1/matches/A4').set(FM));
});

test('friends tournament refusals: not friends, someone else as creator, done, inactive, anonymous, no match on an official tournament', async () => {
  await assertFails(as('ua').doc('pub/main/tournaments/x1').set(FT({ friends: false })));
  await assertFails(as('ua').doc('pub/main/tournaments/x2').set(FT({ createdBy: 'pb' })));
  await assertFails(as('ua').doc('pub/main/tournaments/x3').set(FT({ status: 'done' })));
  await assertFails(as('ua').doc('pub/main/tournaments/x4').set(FT({ extra: 1 })));
  await assertFails(anon().doc('pub/main/tournaments/x5').set(FT()));
  await assertFails(as('ua').doc(M('zz')).set(FM)); // t1 = tournoi officiel de l'admin
  await env.withSecurityRulesDisabled((c) => c.firestore().doc('pub/main/players/pa').update({ active: false }));
  await assertFails(as('ua').doc('pub/main/tournaments/x6').set(FT()));
});

test('friends tournament: the organizer closes it or starts finals, nothing else; others cannot; the admin deletes', async () => {
  await assertSucceeds(as('ua').doc('pub/main/tournaments/f2').set(FT()));
  await assertFails(as('ub').doc('pub/main/tournaments/f2').update({ status: 'done' }));
  await assertFails(as('ua').doc('pub/main/tournaments/f2').update({ friends: false }));
  await assertFails(as('ua').doc('pub/main/tournaments/f2').update({ name: 'Autre' }));
  await assertSucceeds(as('ua').doc('pub/main/tournaments/f2').update({ finalsAt: TS() }));
  await assertSucceeds(as('ua').doc('pub/main/tournaments/f2').update({ status: 'done' }));
  await assertFails(as('ua').doc('pub/main/tournaments/f2').delete());
  await assertSucceeds(as('test-admin').doc('pub/main/tournaments/f2').delete());
  await assertSucceeds(as('test-admin').doc(M('g1')).delete());
});
