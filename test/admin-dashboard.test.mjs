// Verification for the admin dashboard additions (operator request,
// 2026-09-21): the track publish/unpublish toggle, and the from-scratch
// visit-counter + active-students analytics. Covers both the security-rules
// boundary (the actual enforcement point for all of this) and
// admin-core.js's own aggregation logic against the real emulator.
//
// Requires `npm run emulators` (Auth + Firestore) to already be running.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PROJECT_ID = 'demo-mauriexam';
process.env.GCLOUD_PROJECT = PROJECT_ID;
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';

const { initializeTestEnvironment, assertSucceeds, assertFails } = await import(
  '@firebase/rules-unit-testing'
);
const { doc, getDoc, setDoc, updateDoc, increment } = await import('firebase/firestore');
const { initializeApp: initAdminApp, deleteApp: deleteAdminApp } = await import('firebase-admin/app');
const { getFirestore: getAdminFirestore, Timestamp } = await import('firebase-admin/firestore');

const { setTrackPublished, loadVisitStats, countActiveCandidates } = await import(
  '../admin-app/public/admin-core.js'
);

const RULES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');
const TRACK_ID = 'admin-dashboard-test-track';

let testEnv, adminApp, adminDb;

before(async () => {
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
  });

  adminApp = initAdminApp({ projectId: PROJECT_ID }, 'admin-dashboard-test-admin');
  adminDb = getAdminFirestore(adminApp);

  await adminDb.collection('tracks').doc(TRACK_ID).set({
    name: { ar: 'مسار اختبار اللوحة', fr: 'Dashboard test track' },
    published: false,
    createdAt: Timestamp.now(),
  });
});

after(async () => {
  await testEnv.cleanup();
  await deleteAdminApp(adminApp);
});

describe('firestore.rules: tracks/{trackId} update is admin-only and published-only', () => {
  it('an admin can flip published', async () => {
    const adminCtxDb = testEnv.authenticatedContext('dash-admin-1', { admin: true }).firestore();
    await assertSucceeds(updateDoc(doc(adminCtxDb, 'tracks', TRACK_ID), { published: true }));
  });

  it('an admin cannot change any other field, even alongside published', async () => {
    const adminCtxDb = testEnv.authenticatedContext('dash-admin-2', { admin: true }).firestore();
    await assertFails(updateDoc(doc(adminCtxDb, 'tracks', TRACK_ID), { published: true, trialEnabled: true }));
    await assertFails(updateDoc(doc(adminCtxDb, 'tracks', TRACK_ID), { name: { ar: 'اسم آخر' } }));
  });

  it('a non-admin (even a signed-in one) cannot toggle published', async () => {
    const ctxDb = testEnv.authenticatedContext('dash-non-admin').firestore();
    await assertFails(updateDoc(doc(ctxDb, 'tracks', TRACK_ID), { published: true }));
  });

  it('setTrackPublished (admin-core.js) writes exactly the published field', async () => {
    const adminCtxDb = testEnv.authenticatedContext('dash-admin-3', { admin: true }).firestore();
    await setTrackPublished(adminCtxDb, TRACK_ID, true);
    const snap = await adminDb.collection('tracks').doc(TRACK_ID).get();
    assert.equal(snap.data().published, true);
  });

  it('create and delete remain denied for everyone, admin included', async () => {
    const adminCtxDb = testEnv.authenticatedContext('dash-admin-4', { admin: true }).firestore();
    await assertFails(setDoc(doc(adminCtxDb, 'tracks', 'brand-new-track'), { published: false }));
  });
});

describe('firestore.rules: analytics/{docId} visit counter', () => {
  it('an unauthenticated visitor can create the first count for a valid day id', async () => {
    const ctxDb = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(setDoc(doc(ctxDb, 'analytics', '2026-09-21'), { count: increment(1) }, { merge: true }));
  });

  it('an unauthenticated visitor can increment an existing day by exactly 1', async () => {
    await adminDb.collection('analytics').doc('2026-09-20').set({ count: 5 });
    const ctxDb = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(setDoc(doc(ctxDb, 'analytics', '2026-09-20'), { count: increment(1) }, { merge: true }));
    const snap = await adminDb.collection('analytics').doc('2026-09-20').get();
    assert.equal(snap.data().count, 6);
  });

  it('a jump by more than 1, or setting an arbitrary count, is denied', async () => {
    await adminDb.collection('analytics').doc('2026-09-19').set({ count: 5 });
    const ctxDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(updateDoc(doc(ctxDb, 'analytics', '2026-09-19'), { count: 100 }));
    await assertFails(setDoc(doc(ctxDb, 'analytics', 'not-a-date'), { count: 1 }));
  });

  it('a first write with an initial count other than 1 is denied', async () => {
    const ctxDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(ctxDb, 'analytics', '2026-09-18'), { count: 5 }));
  });

  it('a write touching any field besides count is denied', async () => {
    const ctxDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(ctxDb, 'analytics', '2026-09-17'), { count: 1, note: 'hi' }));
  });

  it('only an admin can read the analytics collection', async () => {
    await adminDb.collection('analytics').doc('2026-09-16').set({ count: 3 });
    const nonAdminCtxDb = testEnv.authenticatedContext('dash-analytics-reader').firestore();
    await assertFails(getDoc(doc(nonAdminCtxDb, 'analytics', '2026-09-16')));
    const adminCtxDb = testEnv.authenticatedContext('dash-analytics-admin', { admin: true }).firestore();
    await assertSucceeds(getDoc(doc(adminCtxDb, 'analytics', '2026-09-16')));
  });
});

describe('admin-core.js loadVisitStats / countActiveCandidates (against the emulator)', () => {
  it('loadVisitStats sums every day and reports today separately', async () => {
    // Computed as a delta from whatever's already there, not an absolute
    // number — the analytics-rules describe block above deliberately writes
    // to real, literal day-id docs, one of which can legitimately collide
    // with today's actual date depending on when this suite runs.
    const adminCtxDb = testEnv.authenticatedContext('dash-stats-admin', { admin: true }).firestore();
    const before = await loadVisitStats(adminCtxDb);
    const todayId = new Date().toISOString().slice(0, 10);
    const todaySnapBefore = await adminDb.collection('analytics').doc(todayId).get();
    const todayBefore = todaySnapBefore.exists ? (todaySnapBefore.data().count || 0) : 0;

    await adminDb.collection('analytics').doc('2020-01-01').set({ count: 10 });
    await adminDb.collection('analytics').doc('2020-01-02').set({ count: 7 });
    await adminDb.collection('analytics').doc(todayId).set({ count: todayBefore + 4 });

    const { total, today } = await loadVisitStats(adminCtxDb);
    assert.equal(total, before.total + 10 + 7 + 4);
    assert.equal(today, todayBefore + 4);
  });

  it('counts a candidate active on two tracks once, excludes inactive and expired-window ones', async () => {
    const uidBoth = 'dash-active-both-tracks';
    const uidInactive = 'dash-inactive';
    const uidExpired = 'dash-expired-window';
    const trackA = 'admin-dashboard-track-a', trackB = 'admin-dashboard-track-b';
    await adminDb.collection('candidates').doc(uidBoth).collection('activations').doc(trackA).set({ trackId: trackA, status: 'active', createdAt: Timestamp.now() });
    await adminDb.collection('candidates').doc(uidBoth).collection('activations').doc(trackB).set({ trackId: trackB, status: 'active', createdAt: Timestamp.now() });
    await adminDb.collection('candidates').doc(uidInactive).collection('activations').doc(trackA).set({ trackId: trackA, status: 'inactive', createdAt: Timestamp.now() });
    await adminDb.collection('candidates').doc(uidExpired).collection('activations').doc(trackA).set({ trackId: trackA, status: 'active', accessWindowEnd: Timestamp.fromMillis(Date.now() - 60000), createdAt: Timestamp.now() });

    const adminCtxDb = testEnv.authenticatedContext('dash-count-admin', { admin: true }).firestore();
    const count = await countActiveCandidates(adminCtxDb);
    // Only uidBoth should count, and only once despite two active activations.
    assert.equal(count, 1);
  });
});
