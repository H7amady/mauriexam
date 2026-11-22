import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.GCLOUD_PROJECT = 'demo-mauriexam';
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';

const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
const { collection, doc, getDoc, setDoc, updateDoc, writeBatch } = await import('firebase/firestore');
const { startOrResumeFinalExam } = await import('../candidate-app/public/final-exam-core.js');
const { submitAttempt, commitAttemptSnapshot } = await import('../candidate-app/public/exam-core.js');
const { snapshotOf } = await import('../candidate-app/public/attempt-storage.js');

let environment;
const uid = 'final-exam-candidate';
const trackId = 'cnss-cadre-economique';

function candidateDb() {
  return environment.authenticatedContext(uid, {
    firebase: { sign_in_provider: 'password' },
    candidateSession: true,
    sessionGeneration: 1,
  }).firestore();
}

function question(index) {
  const options = ['a', 'b', 'c', 'd', 'e'].map((suffix) => ({
    optionId: `q${index}-${suffix}`,
    text: { ar: `${suffix}-${index}` },
  }));
  return {
    finalExamId: trackId,
    trackId,
    status: 'approved',
    category: `c${index % 5}`,
    question: { ar: `سؤال ${index}` },
    options,
    correctAnswers: options.slice(0, (index % 4) + 1).map((item) => item.optionId),
    explanation: { ar: `شرح ${index}` },
    weight: index < 20 ? 1.2 : index < 40 ? 1.8 : 3,
  };
}

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-mauriexam',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'candidates', uid), { phone: '31794724', sessionGeneration: 1 });
    await setDoc(doc(db, 'candidates', uid, 'activations', trackId), {
      trackId,
      status: 'active',
      attemptCreditsRemaining: 0,
      inProgressAttemptId: null,
      inProgressFinalAttemptId: null,
    });
    await setDoc(doc(db, 'finalExams', trackId), {
      trackId,
      language: 'ar',
      status: 'live',
      questionCount: 60,
      timeLimitMinutes: 120,
    });
    for (let start = 0; start < 60; start += 20) {
      const batch = writeBatch(db);
      for (let index = start; index < start + 20; index += 1) {
        batch.set(doc(db, 'finalExamQuestions', `final-q-${index}`), question(index));
      }
      await batch.commit();
    }
  });
});

after(async () => environment?.cleanup());

test('starts, resumes, submits, and repeats a final exam without consuming ordinary credits', async () => {
  const db = candidateDb();
  const user = { uid, isAnonymous: false };
  const first = await startOrResumeFinalExam({ user, db, trackId });
  assert.equal(first.resumed, false);
  assert.equal(first.data.questions.length, 60);
  assert.equal(first.data.attemptKind, 'final_exam');

  const resumed = await startOrResumeFinalExam({ user, db, trackId });
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.attemptId, first.attemptId);

  await submitAttempt({ user, db, attemptId: first.attemptId });
  const activationAfterSubmit = (await getDoc(doc(db, 'candidates', uid, 'activations', trackId))).data();
  assert.equal(activationAfterSubmit.attemptCreditsRemaining, 0);
  assert.equal(activationAfterSubmit.inProgressFinalAttemptId, null);
  assert.equal(activationAfterSubmit.inProgressAttemptId, null);

  const repeated = await startOrResumeFinalExam({ user, db, trackId });
  assert.notEqual(repeated.attemptId, first.attemptId);
  assert.equal((await getDoc(doc(db, 'candidates', uid, 'activations', trackId))).data().attemptCreditsRemaining, 0);

  // The browser does not call submitAttempt directly. It completes through
  // attempt-session -> commitAttemptSnapshot, including online attempts.
  // That real path must clear the final lock too, otherwise the next click
  // resumes this now-completed attempt and sends the candidate back to its
  // correction instead of creating another unlimited final attempt.
  const snapshot = snapshotOf(uid, repeated.attemptId, repeated.data);
  snapshot.pending = true;
  const completed = await commitAttemptSnapshot({ user, db, snapshot });
  assert.equal(completed.status, 'completed');
  assert.equal((await getDoc(doc(db, 'candidates', uid, 'activations', trackId))).data().inProgressFinalAttemptId, null);

  // Heal candidates affected before this fix: their completed attempt may
  // still be stored in the final lock. Starting again must clear that stale
  // lock and create a new attempt, not reopen the old correction forever.
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'candidates', uid, 'activations', trackId), {
      inProgressFinalAttemptId: repeated.attemptId,
    });
  });
  const third = await startOrResumeFinalExam({ user, db, trackId });
  assert.notEqual(third.attemptId, repeated.attemptId);
});

