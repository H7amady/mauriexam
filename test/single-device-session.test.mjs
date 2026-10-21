import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.GCLOUD_PROJECT = 'demo-mauriexam';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';

const { initializeApp: initializeAdminApp, deleteApp: deleteAdminApp } = await import('firebase-admin/app');
const { getAuth: getAdminAuth } = await import('firebase-admin/auth');
const { getFirestore: getAdminFirestore } = await import('firebase-admin/firestore');
const { initializeApp, deleteApp } = await import('firebase/app');
const {
  connectAuthEmulator,
  getAuth,
  signInWithEmailAndPassword,
  signInWithCustomToken,
} = await import('firebase/auth');
const { connectFunctionsEmulator, getFunctions, httpsCallable } = await import('firebase/functions');
const { connectFirestoreEmulator, doc, getDoc, getFirestore, updateDoc } = await import('firebase/firestore');
const { assertFails, assertSucceeds } = await import('@firebase/rules-unit-testing');

const projectId = 'demo-mauriexam';
const adminApp = initializeAdminApp({ projectId }, `single-device-admin-${Date.now()}`);
const adminAuth = getAdminAuth(adminApp);
const adminDb = getAdminFirestore(adminApp);
const email = 'single-device@candidates.mauriexam.internal';
const password = 'Single-device-test-987!';
let uid;
const clients = [];

async function client(name) {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, name);
  clients.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const functions = getFunctions(app, 'us-central1');
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  await signInWithEmailAndPassword(auth, email, password);
  return { auth, db, claim: httpsCallable(functions, 'claimCandidateSession') };
}

before(async () => {
  const account = await adminAuth.createUser({ email, password });
  uid = account.uid;
  await adminDb.collection('candidates').doc(uid).set({ phone: '49020001', sessionGeneration: 0 });
});

after(async () => {
  await Promise.all(clients.map((app) => deleteApp(app)));
  if (uid) await adminAuth.deleteUser(uid).catch(() => {});
  await deleteAdminApp(adminApp);
});

test('successive devices receive unique generations and only the latest is stored', async () => {
  const a = await client(`single-device-a-${Date.now()}`);
  const b = await client(`single-device-b-${Date.now()}`);
  const first = await a.claim({ deviceId: 'device-a', deviceLabel: 'Android · Chrome' });
  await signInWithCustomToken(a.auth, first.data.customToken);
  const second = await b.claim({ deviceId: 'device-b', deviceLabel: 'iPhone · Safari' });
  assert.deepEqual([first.data.generation, second.data.generation], [1, 2]);
  assert.equal((await adminDb.collection('candidates').doc(uid).get()).data().sessionGeneration, 2);

  await signInWithCustomToken(b.auth, second.data.customToken);
  const claims = (await b.auth.currentUser.getIdTokenResult(true)).claims;
  assert.equal(claims.candidateSession, true);
  assert.equal(claims.sessionGeneration, 2);
  await assertSucceeds(getDoc(doc(b.db, 'candidates', uid)));
  await assertFails(getDoc(doc(a.db, 'candidates', uid)));

  await adminDb.collection('attempts').doc('session-owned-attempt').set({
    candidateUid: uid, trackId: 'session-track', status: 'in_progress',
    startedAt: new Date(), timeLimitMinutes: 60, questions: [], answers: {},
  });
  await assertSucceeds(updateDoc(doc(b.db, 'attempts', 'session-owned-attempt'), { answers: { q: ['a'] } }));
  await assertFails(updateDoc(doc(a.db, 'attempts', 'session-owned-attempt'), { answers: { q: ['b'] } }));
});

test('concurrent claims serialize into unique generations', async () => {
  const c = await client(`single-device-c-${Date.now()}`);
  const d = await client(`single-device-d-${Date.now()}`);
  const [left, right] = await Promise.all([
    c.claim({ deviceId: 'device-c', deviceLabel: 'Windows · Edge' }),
    d.claim({ deviceId: 'device-d', deviceLabel: 'Mac · Safari' }),
  ]);
  const generations = [left.data.generation, right.data.generation].sort((x, y) => x - y);
  assert.deepEqual(generations, [3, 4]);
  assert.equal((await adminDb.collection('candidates').doc(uid).get()).data().sessionGeneration, 4);
});
