// Verification for spec-candidate-sample-mvp.md: the narrow, fully-public
// read allowance on `questions/{questionId}` for documents an admin script
// has explicitly hand-flagged `sampleEligible: true`, and that every other
// question stays exactly as gated as before — no `list` permission is
// granted, and no other read path widens.
//
// Requires `npm run emulators` (Auth + Firestore) to already be running.

import { describe, it, before, after } from 'node:test';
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
const { doc, getDoc, updateDoc, collection, getDocs } = await import('firebase/firestore');
const { initializeApp: initAdminApp, deleteApp: deleteAdminApp } = await import('firebase-admin/app');
const { getFirestore: getAdminFirestore } = await import('firebase-admin/firestore');

const RULES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');
const SAMPLE_Q_ID = 'sample-mvp-test-sample-q';
const REGULAR_Q_ID = 'sample-mvp-test-regular-q';

let testEnv, adminApp, adminDb;

before(async () => {
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
  });

  adminApp = initAdminApp({ projectId: PROJECT_ID }, 'sample-mvp-test-admin');
  adminDb = getAdminFirestore(adminApp);
  await adminDb.collection('candidates').doc('real-candidate').set({
    phone: '22220000000', sessionGeneration: 1,
  });

  await adminDb.collection('questions').doc(SAMPLE_Q_ID).set({
    trackId: 'sample-mvp-track', status: 'approved', weight: 1.2,
    question: { ar: 'سؤال عيّنة' }, options: [], correctAnswers: [],
    sampleEligible: true,
  });
  await adminDb.collection('questions').doc(REGULAR_Q_ID).set({
    trackId: 'sample-mvp-track', status: 'approved', weight: 1.2,
    question: { ar: 'سؤال عادي' }, options: [], correctAnswers: [],
  });
});

after(async () => {
  await testEnv.cleanup();
  await deleteAdminApp(adminApp);
});

describe('firestore.rules: questions/{questionId} sampleEligible public-read carve-out', () => {
  it('a fully unauthenticated visitor can read a sampleEligible question directly by ID', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(db, 'questions', SAMPLE_Q_ID)));
  });

  it('a fully unauthenticated visitor cannot read a non-flagged question', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'questions', REGULAR_Q_ID)));
  });

  it('an anonymous-provider session can also read a sampleEligible question (same public carve-out)', async () => {
    const db = testEnv.authenticatedContext('anon', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
    await assertSucceeds(getDoc(doc(db, 'questions', SAMPLE_Q_ID)));
  });

  it('an anonymous-provider session still cannot read a non-flagged question (trial protection unchanged)', async () => {
    const db = testEnv.authenticatedContext('anon', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
    await assertFails(getDoc(doc(db, 'questions', REGULAR_Q_ID)));
  });

  it('a real signed-in candidate still reads the full bank unchanged', async () => {
    const db = testEnv.authenticatedContext('real-candidate', {
      candidateSession: true, sessionGeneration: 1,
    }).firestore();
    await assertSucceeds(getDoc(doc(db, 'questions', REGULAR_Q_ID)));
    await assertSucceeds(getDoc(doc(db, 'questions', SAMPLE_Q_ID)));
  });

  it('no list/query permission is granted — an unauthenticated collection scan still fails', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDocs(collection(db, 'questions')));
  });

  it('write access is still admin-only, even for a sampleEligible document', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(updateDoc(doc(db, 'questions', SAMPLE_Q_ID), { weight: 99 }));
  });
});
