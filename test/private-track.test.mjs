import { before, after, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, where, setDoc, serverTimestamp } from 'firebase/firestore';

let env;
const owner = 'private-owner';
const privateTrack = { published: false, questionBankType: 'private', ownerUid: owner };
const sessionClaims = { candidateSession: true, sessionGeneration: 1 };
const candidateDb = uid => env.authenticatedContext(uid, sessionClaims).firestore();
const adminDb = () => env.authenticatedContext('admin', { admin: true }).firestore();
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-private-tracks', firestore: {
    host: '127.0.0.1', port: 8080, rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'),
  } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'tracks/public'), { published: true });
    await setDoc(doc(db, 'tracks/legacy-hidden'), { published: false });
    await setDoc(doc(db, 'tracks/private'), privateTrack);
    for (const [id, data] of Object.entries({ missing: {}, empty: { ownerUid: '' }, wrong: { ownerUid: 12 } })) {
      await setDoc(doc(db, `tracks/${id}`), { published: false, questionBankType: 'private', ...data });
      await setDoc(doc(db, `privateQuestionBanks/${id}/questions/q`), { status: 'approved' });
    }
    await setDoc(doc(db, 'privateQuestionBanks/private/questions/q'), { status: 'approved' });
    await setDoc(doc(db, 'questions/public-q'), { trackId: 'public', status: 'approved' });
    for (const uid of [owner, 'other', 'anon']) {
      await setDoc(doc(db, `candidates/${uid}`), { sessionGeneration: 1 });
      await setDoc(doc(db, `candidates/${uid}/activations/private`), { status: 'active', attemptCreditsRemaining: 3 });
    }
  });
});
after(async () => { await env?.cleanup(); });

it('private metadata and content are owner/admin readable and deny every other caller', async () => {
  for (const db of [candidateDb(owner), adminDb()]) {
    await assertSucceeds(getDoc(doc(db, 'tracks/private')));
    await assertSucceeds(getDocs(collection(db, 'privateQuestionBanks/private/questions')));
  }
  for (const db of [env.unauthenticatedContext().firestore(), env.authenticatedContext('other').firestore(),
    env.authenticatedContext('anon', { firebase: { sign_in_provider: 'anonymous' } }).firestore()]) {
    await assertFails(getDoc(doc(db, 'tracks/private')));
    await assertFails(getDoc(doc(db, 'privateQuestionBanks/private/questions/q')));
    await assertFails(getDocs(collection(db, 'privateQuestionBanks/private/questions')));
  }
});

it('legacy published catalog query remains legal and excludes hidden private metadata; admin can list all', async () => {
  const db = env.unauthenticatedContext().firestore();
  const catalog = await assertSucceeds(getDocs(query(collection(db, 'tracks'), where('published', '==', true))));
  assert.deepEqual(catalog.docs.map(d => d.id), ['public']);
  await assertFails(getDocs(collection(db, 'tracks')));
  assert.equal((await assertSucceeds(getDocs(collection(env.authenticatedContext('admin', { admin: true }).firestore(), 'tracks')))).size, 6);
  await assertSucceeds(getDoc(doc(db, 'tracks/legacy-hidden')));
});

it('missing or malformed private owner fails closed', async () => {
  const db = candidateDb(owner);
  for (const id of ['missing', 'empty', 'wrong']) {
    await assertFails(getDoc(doc(db, `tracks/${id}`)));
    await assertFails(getDocs(collection(db, `privateQuestionBanks/${id}/questions`)));
  }
});

it('anonymous provider cannot access private content or create attempts even with the owner UID', async () => {
  const db = env.authenticatedContext(owner, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
  await assertFails(getDoc(doc(db, 'tracks/private')));
  await assertFails(getDoc(doc(db, 'privateQuestionBanks/private/questions/q')));
  await assertFails(getDocs(collection(db, 'privateQuestionBanks/private/questions')));
  await assertFails(setDoc(doc(db, 'attempts/anonymous-matching-owner'), {
    candidateUid: owner, trackId: 'private', status: 'in_progress', startedAt: serverTimestamp(),
    timeLimitMinutes: 120, questions: [], answers: {},
  }));
  assert.equal((await getDoc(doc(adminDb(), `candidates/${owner}/activations/private`))).data().attemptCreditsRemaining, 3);
});

it('accidental activation cannot authorize private attempt creation', async () => {
  for (const uid of ['other', 'anon']) {
    const db = uid === 'anon'
      ? env.authenticatedContext(uid, { ...sessionClaims, firebase: { sign_in_provider: 'anonymous' } }).firestore()
      : candidateDb(uid);
    await assertFails(setDoc(doc(db, `attempts/forged-${uid}`), {
      candidateUid: uid, trackId: 'private', status: 'in_progress', startedAt: serverTimestamp(),
      timeLimitMinutes: 120, questions: [], answers: {},
    }));
    assert.equal((await getDoc(doc(adminDb(), `candidates/${uid}/activations/private`))).data().attemptCreditsRemaining, 3);
  }
});

it('public bank read behavior and admin content maintenance remain unchanged', async () => {
  await assertSucceeds(getDocs(collection(candidateDb('other'), 'questions')));
  await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(), 'questions')));
  await assertFails(getDocs(collection(env.authenticatedContext('anon', { firebase: { sign_in_provider: 'anonymous' } }).firestore(), 'questions')));
  await assertSucceeds(setDoc(doc(adminDb(), 'privateQuestionBanks/private/questions/admin-q'), { status: 'draft' }));
  await assertFails(setDoc(doc(candidateDb(owner), 'privateQuestionBanks/private/questions/owner-q'), { status: 'draft' }));
});

it('startTrial rejects private tracks despite enabled flags and an existing trial', async () => {
  process.env.GCLOUD_PROJECT = 'demo-private-tracks';
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
  const { startTrial } = await import('../functions/index.js');
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'tracks/private-trial'), { questionBankType: 'private', ownerUid: owner,
      published: true, trialEnabled: true, questionCount: 60 });
    await setDoc(doc(db, `attempts/trial_${owner}_private-trial`), { status: 'in_progress' });
  });
  for (const uid of [owner, 'other', 'anon']) {
    await assert.rejects(startTrial.run({ auth: { uid }, data: { trackId: 'private-trial' } }),
      error => error.code === 'failed-precondition');
  }
});
