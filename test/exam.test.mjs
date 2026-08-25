// Automated test against the emulators (spec-3-1-3-2-client-side-start-attempt.md
// Verification, plus a review-gate hardening pass): covers the I/O &
// Edge-Case Matrix for starting/resuming a client-side Attempt — happy path,
// expired Access Window, exhausted Attempt Credits, resume-instead-of-
// recreate, Category shortfall (pure algorithm level), save-an-answer/reload
// resilience, the non-owner Firestore Rules denial, a *real* concurrent-
// double-start guarantee (review-gate fix #1), the attempts `create` rule's
// field allow-list and direct-write activation-state re-verification
// (review-gate fixes #2/#3), `assertActivationCanStartAttempt`'s
// NaN/non-integer/malformed-Timestamp hardening (fix #4), the per-question
// save queue's ordering guarantee (fix #5), and `drawQuestions`'
// insufficient-bank/malformed-input guards (fix #6). Also unit-tests
// exam-draw.js's pure shuffle/drawQuestions directly, with no emulator
// dependency at all.
//
// Requires `npm run emulators` (Auth + Firestore) to already be running —
// no Functions emulator (AD-16: no Cloud Function exists in v1).
//
// This is now the *second* test file alongside test/activation.test.mjs,
// which already does its own full-project emulator wipe in its own
// before(). This file does the same (own full wipe, own fixtures) rather
// than trying to coexist with leftover state — which is only safe because
// package.json's "test" script now runs with `--test-concurrency=1`
// (Node's test runner otherwise runs test *files* in parallel child
// processes by default, which would let this file's wipe race against
// activation.test.mjs's). With sequential file execution, whichever file
// runs first (alphabetically, "activation" before "exam") always finishes
// completely before the next file's before() ever touches the emulator.
//
// Rules are exercised for real via @firebase/rules-unit-testing's
// authenticated contexts (same as activation.test.mjs) — this is what
// actually proves the AD-16 client-authoritative model's Security Rules
// (questions readable by any signed-in Candidate, attempts owner-create/
// owner-read/answers-only-update, non-owner denied), not a hand-rolled
// reimplementation of them in the test.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

process.env.GCLOUD_PROJECT = 'demo-mauriexam';
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';

const { initializeTestEnvironment, assertSucceeds, assertFails } = await import(
  '@firebase/rules-unit-testing'
);
const { doc, getDoc, updateDoc, setDoc, serverTimestamp } = await import('firebase/firestore');
const { initializeApp: initAdminApp, deleteApp: deleteAdminApp } = await import(
  'firebase-admin/app'
);
const { getFirestore: getAdminFirestore, Timestamp } = await import('firebase-admin/firestore');

const { shuffle, drawQuestions, DrawError } = await import('../candidate-app/public/exam-draw.js');
const {
  startOrResumeAttempt,
  saveAnswer,
  queueSaveAnswer,
  createKeyedQueue,
  assertActivationCanStartAttempt,
  StartAttemptError,
} = await import('../candidate-app/public/exam-core.js');

const PROJECT_ID = 'demo-mauriexam';
const RULES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');
const TRACK_ID = 'exam-test-track';
const CATEGORY_QUOTAS = { 'cat-a': 2, 'cat-b': 2 };

let testEnv;
let adminApp;
let adminDb;

before(async () => {
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/accounts`, {
    method: 'DELETE',
  });
  await fetch(
    `http://127.0.0.1:8080/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' }
  );

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });

  adminApp = initAdminApp({ projectId: PROJECT_ID }, 'exam-test-admin');
  adminDb = getAdminFirestore(adminApp);

  await adminDb.collection('tracks').doc(TRACK_ID).set({
    name: { ar: 'مسار اختبار الامتحان', fr: 'Piste de test exam' },
    published: true,
    timeLimitMinutes: 30,
    categoryQuotas: CATEGORY_QUOTAS,
    createdAt: Timestamp.now(),
  });

  // Exactly 2 approved questions per Category — matches CATEGORY_QUOTAS
  // exactly, so the happy-path/resume/save tests never hit a shortfall
  // (shortfall itself is covered separately, at the pure drawQuestions
  // level, further below).
  const questionBatch = adminDb.batch();
  for (const category of Object.keys(CATEGORY_QUOTAS)) {
    for (let i = 0; i < 2; i += 1) {
      questionBatch.set(adminDb.collection('questions').doc(), {
        trackId: TRACK_ID,
        category,
        weight: 1.2,
        case: false,
        status: 'approved',
        question: { ar: `${category} question ${i}`, fr: `${category} question ${i}` },
        options: [
          { optionId: 'opt-0', text: { ar: 'A', fr: 'A' } },
          { optionId: 'opt-1', text: { ar: 'B', fr: 'B' } },
          { optionId: 'opt-2', text: { ar: 'C', fr: 'C' } },
        ],
        correctAnswers: ['opt-0'],
        explanation: { ar: 'exp', fr: 'exp' },
        createdAt: Timestamp.now(),
      });
    }
  }
  await questionBatch.commit();
});

after(async () => {
  await testEnv.cleanup();
  await deleteAdminApp(adminApp);
});

/** Seeds an already-Active candidates/{uid} + activations/{TRACK_ID} pair
 * directly via the Admin SDK (bypasses rules) — mirrors
 * activation.test.mjs's own seedActiveCandidate fixture shape. */
async function seedActiveCandidate(
  uid,
  { accessWindowEnd, attemptCreditsRemaining, inProgressAttemptId } = {}
) {
  await adminDb.collection('candidates').doc(uid).set({
    phone: `2222${uid}`.slice(0, 11),
    createdAt: Timestamp.now(),
  });
  const data = { trackId: TRACK_ID, status: 'active', createdAt: Timestamp.now() };
  if (accessWindowEnd) data.accessWindowEnd = accessWindowEnd;
  if (attemptCreditsRemaining !== undefined) data.attemptCreditsRemaining = attemptCreditsRemaining;
  if (inProgressAttemptId !== undefined) data.inProgressAttemptId = inProgressAttemptId;
  await adminDb.collection('candidates').doc(uid).collection('activations').doc(TRACK_ID).set(data);
}

async function readActivationAdmin(uid) {
  const snap = await adminDb
    .collection('candidates')
    .doc(uid)
    .collection('activations')
    .doc(TRACK_ID)
    .get();
  return snap.data();
}

/** A fully-shaped, rule-compliant attempts create payload — the same shape
 * exam-core.js's startOrResumeAttempt itself writes — for tests that need to
 * isolate exactly one violated condition rather than incidentally failing
 * for an unrelated shape reason. */
function validAttemptPayload(uid, overrides = {}) {
  return {
    candidateUid: uid,
    trackId: TRACK_ID,
    status: 'in_progress',
    startedAt: serverTimestamp(),
    timeLimitMinutes: 30,
    questions: [],
    answers: {},
    ...overrides,
  };
}

describe('exam-draw.js (pure, no emulator)', () => {
  it('shuffle returns a new array with the same elements, in some order, and does not mutate the input', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const result = shuffle(input);
    assert.notEqual(result, input, 'should return a new array instance');
    assert.deepEqual(input, [1, 2, 3, 4, 5, 6, 7, 8], 'input must be unmutated');
    assert.deepEqual([...result].sort(), [...input].sort());
  });

  it('shuffle with an injected deterministic rng produces a reproducible permutation', () => {
    const input = ['a', 'b', 'c', 'd'];
    const constantRng = () => 0; // always picks index 0 -> deterministic, known permutation
    const result1 = shuffle(input, constantRng);
    const result2 = shuffle(input, constantRng);
    assert.deepEqual(result1, result2);
  });

  it('drawQuestions draws exactly each Category quota when supply is sufficient, and shuffles option order without changing optionId identity (AD-14)', () => {
    const questions = [
      { questionId: 'q1', category: 'cat-a', options: [{ optionId: 'opt-0' }, { optionId: 'opt-1' }] },
      { questionId: 'q2', category: 'cat-a', options: [{ optionId: 'opt-0' }, { optionId: 'opt-1' }] },
      { questionId: 'q3', category: 'cat-a', options: [{ optionId: 'opt-0' }, { optionId: 'opt-1' }] },
      { questionId: 'q4', category: 'cat-b', options: [{ optionId: 'opt-0' }, { optionId: 'opt-1' }] },
      { questionId: 'q5', category: 'cat-b', options: [{ optionId: 'opt-0' }, { optionId: 'opt-1' }] },
    ];
    const quotas = { 'cat-a': 2, 'cat-b': 1 };
    const drawn = drawQuestions(questions, quotas);

    assert.equal(drawn.length, 3);
    const byCategory = { 'cat-a': 0, 'cat-b': 0 };
    for (const q of drawn) byCategory[q.category] += 1;
    assert.equal(byCategory['cat-a'], 2);
    assert.equal(byCategory['cat-b'], 1);

    for (const q of drawn) {
      const optionIds = q.options.map((o) => o.optionId).sort();
      assert.deepEqual(optionIds, ['opt-0', 'opt-1'], 'option identities must survive the shuffle');
    }
  });

  it('Category shortfall: fills the gap from elsewhere instead of erroring, drawing the full total whenever enough questions exist overall', () => {
    // cat-a has only 1 question but a quota of 3 (shortfall of 2); cat-b has
    // plenty of spare supply to fill the gap from.
    const questions = [
      { questionId: 'a1', category: 'cat-a', options: [] },
      { questionId: 'b1', category: 'cat-b', options: [] },
      { questionId: 'b2', category: 'cat-b', options: [] },
      { questionId: 'b3', category: 'cat-b', options: [] },
      { questionId: 'b4', category: 'cat-b', options: [] },
    ];
    const quotas = { 'cat-a': 3, 'cat-b': 1 };

    const drawn = drawQuestions(questions, quotas);

    // Total quota is 4; only 5 questions exist total, so the shortfall in
    // cat-a (2 missing) must be filled from cat-b's spare supply rather than
    // the draw silently coming up short or throwing.
    assert.equal(drawn.length, 4, 'the shortfall must be filled from elsewhere, not erroring or coming up short');
    const ids = drawn.map((q) => q.questionId).sort();
    // The single cat-a question must always be included (it's the entire
    // cat-a supply), plus exactly 3 of cat-b's 4 questions.
    assert.ok(ids.includes('a1'));
    assert.equal(ids.filter((id) => id.startsWith('b')).length, 3);
  });

  it('throws DrawError("insufficient-question-bank") instead of silently returning a short Attempt when the bank is too small even after shortfall-fill', () => {
    const questions = [
      { questionId: 'a1', category: 'cat-a', options: [] },
      { questionId: 'b1', category: 'cat-b', options: [] },
    ];
    const quotas = { 'cat-a': 3, 'cat-b': 3 }; // total 6, only 2 questions exist anywhere

    assert.throws(() => drawQuestions(questions, quotas), (error) => {
      assert.ok(error instanceof DrawError);
      assert.equal(error.code, 'insufficient-question-bank');
      return true;
    });
  });

  it('throws DrawError("no-quota-configured") instead of silently returning an empty Attempt when categoryQuotas is empty/missing', () => {
    const questions = [{ questionId: 'a1', category: 'cat-a', options: [] }];

    assert.throws(() => drawQuestions(questions, {}), (error) => {
      assert.ok(error instanceof DrawError);
      assert.equal(error.code, 'no-quota-configured');
      return true;
    });
    assert.throws(() => drawQuestions(questions, undefined), (error) => {
      assert.equal(error.code, 'no-quota-configured');
      return true;
    });
  });

  it('treats a missing/non-array options field as zero options instead of throwing', () => {
    const questions = [
      { questionId: 'a1', category: 'cat-a' }, // no `options` at all
      { questionId: 'a2', category: 'cat-a', options: 'not-an-array' },
    ];
    const drawn = drawQuestions(questions, { 'cat-a': 2 });
    assert.equal(drawn.length, 2);
    for (const question of drawn) {
      assert.ok(Array.isArray(question.options));
      assert.equal(question.options.length, 0);
    }
  });

  it('clamps a negative or non-integer categoryQuotas value to a safe non-negative integer rather than corrupting the draw via Array.slice', () => {
    const questions = [
      { questionId: 'a1', category: 'cat-a', options: [] },
      { questionId: 'a2', category: 'cat-a', options: [] },
      { questionId: 'b1', category: 'cat-b', options: [] },
      { questionId: 'b2', category: 'cat-b', options: [] },
      { questionId: 'b3', category: 'cat-b', options: [] },
    ];
    // A negative quota, unclamped, would make `pool.slice(0, -1)` drop the
    // *last* element instead of drawing zero/none — silently drawing the
    // wrong questions rather than erroring or safely drawing nothing.
    const quotas = { 'cat-a': -1, 'cat-b': 2.9 };
    const drawn = drawQuestions(questions, quotas);

    const byCategory = { 'cat-a': 0, 'cat-b': 0 };
    for (const q of drawn) byCategory[q.category] += 1;
    assert.equal(byCategory['cat-a'], 0, 'a negative quota must clamp to 0, not draw via a negative slice');
    assert.equal(byCategory['cat-b'], 2, 'a fractional quota must floor to an integer (2.9 -> 2)');
  });
});

describe('assertActivationCanStartAttempt (pure, no emulator)', () => {
  it('throws StartAttemptError with distinguishable codes for not-active / expired window / no credits, and does not throw when usable', () => {
    assert.throws(() => assertActivationCanStartAttempt(null), (error) => {
      assert.ok(error instanceof StartAttemptError);
      assert.equal(error.code, 'not-active');
      return true;
    });

    const past = { toDate: () => new Date(Date.now() - 1000) };
    assert.throws(
      () => assertActivationCanStartAttempt({ status: 'active', accessWindowEnd: past }),
      (error) => {
        assert.equal(error.code, 'access-window-expired');
        return true;
      }
    );

    assert.throws(
      () => assertActivationCanStartAttempt({ status: 'active', attemptCreditsRemaining: 0 }),
      (error) => {
        assert.equal(error.code, 'no-attempt-credits');
        return true;
      }
    );

    // Does not throw when usable.
    assertActivationCanStartAttempt({ status: 'active', attemptCreditsRemaining: 3 });
  });

  it('review-gate fix: treats NaN attemptCreditsRemaining as an invalid activation, not as "unlimited/available" (NaN <= 0 is false)', () => {
    assert.throws(
      () => assertActivationCanStartAttempt({ status: 'active', attemptCreditsRemaining: NaN }),
      (error) => {
        assert.ok(error instanceof StartAttemptError);
        assert.equal(error.code, 'invalid-activation');
        return true;
      }
    );
  });

  it('review-gate fix: treats a non-integer attemptCreditsRemaining (e.g. 2.5) as invalid, not as "credits available"', () => {
    assert.throws(
      () => assertActivationCanStartAttempt({ status: 'active', attemptCreditsRemaining: 2.5 }),
      (error) => {
        assert.equal(error.code, 'invalid-activation');
        return true;
      }
    );
  });

  it('review-gate fix: treats a present-but-malformed accessWindowEnd (not a Timestamp/Date) as invalid, not as "no window limit"', () => {
    assert.throws(
      () => assertActivationCanStartAttempt({ status: 'active', accessWindowEnd: 'not-a-date' }),
      (error) => {
        assert.equal(error.code, 'invalid-activation');
        return true;
      }
    );
  });

  it('a genuinely absent accessWindowEnd/attemptCreditsRemaining is still treated as "no limit on that axis"', () => {
    assertActivationCanStartAttempt({ status: 'active' });
    assertActivationCanStartAttempt({ status: 'active', accessWindowEnd: null, attemptCreditsRemaining: null });
  });
});

describe('createKeyedQueue / queueSaveAnswer (fix #5: serialized per-question saves)', () => {
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  it('runs same-key tasks strictly in call order, even when a later-enqueued task would otherwise resolve first', async () => {
    const order = [];
    const enqueue = createKeyedQueue();

    const slow = enqueue('question-1', async () => {
      await delay(30);
      order.push('slow');
    });
    const fast = enqueue('question-1', async () => {
      await delay(1);
      order.push('fast');
    });

    await Promise.all([slow, fast]);
    assert.deepEqual(order, ['slow', 'fast'], 'the second call must not start until the first settles');
  });

  it('does not serialize across different keys', async () => {
    const order = [];
    const enqueue = createKeyedQueue();

    const a = enqueue('question-a', async () => {
      await delay(30);
      order.push('a');
    });
    const b = enqueue('question-b', async () => {
      await delay(1);
      order.push('b');
    });

    await Promise.all([a, b]);
    assert.deepEqual(order, ['b', 'a'], 'different keys must not block each other');
  });

  it('one task rejecting does not permanently wedge that key\'s queue for later callers', async () => {
    const enqueue = createKeyedQueue();
    await assert.rejects(enqueue('k', async () => { throw new Error('boom'); }));
    const result = await enqueue('k', async () => 'ok');
    assert.equal(result, 'ok');
  });

  it('queueSaveAnswer against the real emulator: rapid same-question saves land in call order, with the last call\'s value winning', async () => {
    const uid = 'exam-queue-save-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 2 });
    const ownerDb = testEnv.authenticatedContext(uid).firestore();
    const { attemptId, data } = await startOrResumeAttempt({ user: { uid }, db: ownerDb, trackId: TRACK_ID });
    const questionId = data.questions[0].questionId;

    // Fired without awaiting the first before starting the second — exactly
    // the rapid-toggle shape the fix targets.
    const firstSave = queueSaveAnswer(ownerDb, attemptId, questionId, ['opt-0']);
    const secondSave = queueSaveAnswer(ownerDb, attemptId, questionId, ['opt-0', 'opt-1']);
    await Promise.all([firstSave, secondSave]);

    const finalSnap = await getDoc(doc(ownerDb, 'attempts', attemptId));
    assert.deepEqual(
      finalSnap.data().answers[questionId],
      ['opt-0', 'opt-1'],
      "the later selection must be what's actually stored, never overwritten back to the stale earlier one"
    );
  });
});

describe('Happy path: Activated Candidate starts an Attempt (against the emulator)', () => {
  it('creates a full attempts/{id} (including correctAnswers, AD-16), in_progress, server startedAt, decrements Attempt Credits by exactly 1, and records the lock on the activation doc', async () => {
    const uid = 'exam-happy-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 3 });
    const ownerDb = testEnv.authenticatedContext(uid).firestore();

    const result = await startOrResumeAttempt({ user: { uid }, db: ownerDb, trackId: TRACK_ID });

    assert.equal(result.resumed, false);
    assert.ok(result.attemptId);
    assert.equal(result.data.status, 'in_progress');
    assert.equal(result.data.candidateUid, uid);
    assert.equal(result.data.trackId, TRACK_ID);
    assert.ok(result.data.startedAt, 'startedAt should be set (server Timestamp)');
    assert.equal(typeof result.data.startedAt.toDate, 'function');

    const totalQuota = Object.values(CATEGORY_QUOTAS).reduce((a, b) => a + b, 0);
    assert.equal(result.data.questions.length, totalQuota);
    for (const question of result.data.questions) {
      assert.ok(Array.isArray(question.correctAnswers) && question.correctAnswers.length > 0, 'the answer key must be present, unredacted (AD-16)');
    }

    const stored = await readActivationAdmin(uid);
    assert.equal(stored.attemptCreditsRemaining, 2, 'Attempt Credits should decrease by exactly 1');
    assert.equal(stored.inProgressAttemptId, result.attemptId, 'the concurrency lock must point at the new Attempt (fix #1)');
  });
});

describe('Expired Access Window', () => {
  it('blocks Attempt creation client-side with a distinguishable reason, and creates no attempts document', async () => {
    const uid = 'exam-expired-window-uid';
    const past = Timestamp.fromDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
    await seedActiveCandidate(uid, { accessWindowEnd: past, attemptCreditsRemaining: 5 });
    const ownerDb = testEnv.authenticatedContext(uid).firestore();

    await assert.rejects(
      () => startOrResumeAttempt({ user: { uid }, db: ownerDb, trackId: TRACK_ID }),
      (error) => {
        assert.ok(error instanceof StartAttemptError);
        assert.equal(error.code, 'access-window-expired');
        return true;
      }
    );

    const stored = await readActivationAdmin(uid);
    assert.equal(stored.attemptCreditsRemaining, 5, 'no credit should be consumed by a blocked start');
    assert.equal('inProgressAttemptId' in stored, false, 'no lock should be set by a blocked start');

    const attemptsSnap = await adminDb
      .collection('attempts')
      .where('candidateUid', '==', uid)
      .get();
    assert.equal(attemptsSnap.size, 0, 'no attempts document should have been created');
  });
});

describe('No Attempt Credits', () => {
  it('blocks Attempt creation client-side with a distinguishable reason, distinct from the expired-window reason', async () => {
    const uid = 'exam-no-credits-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 0 });
    const ownerDb = testEnv.authenticatedContext(uid).firestore();

    await assert.rejects(
      () => startOrResumeAttempt({ user: { uid }, db: ownerDb, trackId: TRACK_ID }),
      (error) => {
        assert.ok(error instanceof StartAttemptError);
        assert.equal(error.code, 'no-attempt-credits');
        return true;
      }
    );

    const attemptsSnap = await adminDb.collection('attempts').where('candidateUid', '==', uid).get();
    assert.equal(attemptsSnap.size, 0);
  });
});

describe('Existing in-progress Attempt', () => {
  it('resumes the existing Attempt instead of starting a new one — never two concurrent Attempts for the same Candidate+Track', async () => {
    const uid = 'exam-resume-uid';

    const existingRef = adminDb.collection('attempts').doc();
    await existingRef.set({
      candidateUid: uid,
      trackId: TRACK_ID,
      status: 'in_progress',
      startedAt: Timestamp.now(),
      timeLimitMinutes: 30,
      questions: [],
      answers: {},
    });

    // The activation's own inProgressAttemptId field is now the sole source
    // of truth for resuming (fix #1) — no query against `attempts` is
    // consulted any more.
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 4, inProgressAttemptId: existingRef.id });

    const ownerDb = testEnv.authenticatedContext(uid).firestore();
    const result = await startOrResumeAttempt({ user: { uid }, db: ownerDb, trackId: TRACK_ID });

    assert.equal(result.resumed, true);
    assert.equal(result.attemptId, existingRef.id);

    const stored = await readActivationAdmin(uid);
    assert.equal(stored.attemptCreditsRemaining, 4, 'resuming must not consume another credit');

    const attemptsSnap = await adminDb.collection('attempts').where('candidateUid', '==', uid).get();
    assert.equal(attemptsSnap.size, 1, 'still exactly one attempts document for this Candidate+Track');
  });
});

describe('Two concurrent startOrResumeAttempt calls for the same Candidate+Track (fix #1: a real guarantee now)', () => {
  it('never produces two in_progress Attempts or a double credit-spend', async () => {
    const uid = 'exam-concurrent-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 5 });
    const ownerDb = testEnv.authenticatedContext(uid).firestore();

    const [resultA, resultB] = await Promise.all([
      startOrResumeAttempt({ user: { uid }, db: ownerDb, trackId: TRACK_ID }),
      startOrResumeAttempt({ user: { uid }, db: ownerDb, trackId: TRACK_ID }),
    ]);

    assert.equal(resultA.attemptId, resultB.attemptId, 'both calls must agree on a single Attempt');
    // Exactly one of the two calls actually created the Attempt; the other
    // must have resumed it (via the transaction's own retry-and-observe,
    // per exam-core.js's docstring) — never both "created", never both
    // "resumed" with two different ids.
    const resumedFlags = [resultA.resumed, resultB.resumed].sort();
    assert.deepEqual(resumedFlags, [false, true], 'exactly one call creates, the other resumes');

    const attemptsSnap = await adminDb.collection('attempts').where('candidateUid', '==', uid).get();
    assert.equal(attemptsSnap.size, 1, 'never two attempts documents from a concurrent double-start');

    const stored = await readActivationAdmin(uid);
    assert.equal(stored.attemptCreditsRemaining, 4, 'exactly one credit consumed, never a double-spend');
    assert.equal(stored.inProgressAttemptId, resultA.attemptId);
  });
});

describe('Save an answer, reload', () => {
  it('the same drawn/shuffled snapshot and previously-saved answers reappear unchanged, with no second attempts document', async () => {
    const uid = 'exam-save-reload-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 2 });
    const ownerDb = testEnv.authenticatedContext(uid).firestore();

    const first = await startOrResumeAttempt({ user: { uid }, db: ownerDb, trackId: TRACK_ID });
    const firstQuestionId = first.data.questions[0].questionId;

    await saveAnswer(ownerDb, first.attemptId, firstQuestionId, ['opt-0']);

    // Simulate a page reload: call startOrResumeAttempt again.
    const second = await startOrResumeAttempt({ user: { uid }, db: ownerDb, trackId: TRACK_ID });

    assert.equal(second.resumed, true);
    assert.equal(second.attemptId, first.attemptId);
    assert.deepEqual(
      second.data.questions.map((q) => q.questionId),
      first.data.questions.map((q) => q.questionId),
      'question/option order must be stable across reload, never a fresh draw'
    );
    assert.deepEqual(second.data.answers[firstQuestionId], ['opt-0']);

    const attemptsSnap = await adminDb.collection('attempts').where('candidateUid', '==', uid).get();
    assert.equal(attemptsSnap.size, 1, 'never a second attempts document for the same Candidate+Track');
  });
});

describe('Non-owner reads/writes an Attempt', () => {
  it('Firestore Rules deny both read and write to a Candidate who does not own the Attempt', async () => {
    const ownerUid = 'exam-owner-uid';
    const attackerUid = 'exam-attacker-uid';
    await seedActiveCandidate(ownerUid, { attemptCreditsRemaining: 2 });
    const ownerDb = testEnv.authenticatedContext(ownerUid).firestore();
    const { attemptId } = await startOrResumeAttempt({ user: { uid: ownerUid }, db: ownerDb, trackId: TRACK_ID });

    const attackerDb = testEnv.authenticatedContext(attackerUid).firestore();

    await assertFails(getDoc(doc(attackerDb, 'attempts', attemptId)));
    await assertFails(
      updateDoc(doc(attackerDb, 'attempts', attemptId), { answers: { hacked: ['opt-0'] } })
    );

    // The legitimate owner can still read/update their own Attempt (sanity
    // check that the denial above is about ownership, not a broken rule).
    await assertSucceeds(getDoc(doc(ownerDb, 'attempts', attemptId)));
    await assertSucceeds(saveAnswer(ownerDb, attemptId, 'some-question-id', ['opt-0']));
  });
});

describe('Firestore Rules: questions readable by any signed-in Candidate (AD-16 tradeoff)', () => {
  it('allows a signed-in Candidate to read a question document, including correctAnswers/feedback', async () => {
    const uid = 'exam-questions-read-uid';
    const candidateDb = testEnv.authenticatedContext(uid).firestore();
    const snap = await adminDb.collection('questions').where('trackId', '==', TRACK_ID).limit(1).get();
    const questionId = snap.docs[0].id;

    await assertSucceeds(getDoc(doc(candidateDb, 'questions', questionId)));
  });

  it('denies an unauthenticated read of questions', async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    const snap = await adminDb.collection('questions').where('trackId', '==', TRACK_ID).limit(1).get();
    const questionId = snap.docs[0].id;

    await assertFails(getDoc(doc(anonDb, 'questions', questionId)));
  });

  it('still denies a non-admin write to questions (AD-10 unchanged)', async () => {
    const uid = 'exam-questions-write-denied-uid';
    const candidateDb = testEnv.authenticatedContext(uid).firestore();
    await assertFails(setDoc(doc(candidateDb, 'questions', 'forged-question'), { trackId: TRACK_ID }));
  });
});

describe('Firestore Rules: attempts create is scoped to the owning, actually-activated Candidate', () => {
  it('denies creating an attempts document for a Track the Candidate holds no activation for', async () => {
    const uid = 'exam-no-activation-uid';
    // Candidate profile exists, but no activations/{TRACK_ID} document.
    await adminDb.collection('candidates').doc(uid).set({ phone: '22229999999', createdAt: Timestamp.now() });
    const candidateDb = testEnv.authenticatedContext(uid).firestore();

    await assertFails(
      setDoc(doc(candidateDb, 'attempts', 'forged-attempt'), validAttemptPayload(uid))
    );
  });

  it('denies creating an attempts document stamped with a different candidateUid than the caller, even if the caller holds their own valid activation', async () => {
    const attackerUid = 'exam-impersonation-uid';
    const victimUid = 'exam-impersonation-victim-uid';
    await seedActiveCandidate(victimUid, { attemptCreditsRemaining: 2 });
    await seedActiveCandidate(attackerUid, { attemptCreditsRemaining: 2 });
    const attackerDb = testEnv.authenticatedContext(attackerUid).firestore();

    await assertFails(
      setDoc(
        doc(attackerDb, 'attempts', 'forged-attempt-2'),
        validAttemptPayload(attackerUid, { candidateUid: victimUid })
      )
    );
  });

  it('review-gate fix #2: denies creating an attempts document with an extra/forged field (e.g. resultSummary), even with an otherwise fully valid activation and payload', async () => {
    const uid = 'exam-forged-field-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 2 });
    const candidateDb = testEnv.authenticatedContext(uid).firestore();

    await assertFails(
      setDoc(
        doc(candidateDb, 'attempts', 'forged-attempt-3'),
        validAttemptPayload(uid, { resultSummary: { score: 20 } })
      )
    );
  });

  it('review-gate fix #2: denies a status other than exactly in_progress at creation', async () => {
    const uid = 'exam-forged-status-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 2 });
    const candidateDb = testEnv.authenticatedContext(uid).firestore();

    await assertFails(
      setDoc(doc(candidateDb, 'attempts', 'forged-attempt-4'), validAttemptPayload(uid, { status: 'scored' }))
    );
  });

  it('review-gate fix #2: denies a non-empty answers map at creation', async () => {
    const uid = 'exam-forged-answers-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 2 });
    const candidateDb = testEnv.authenticatedContext(uid).firestore();

    await assertFails(
      setDoc(
        doc(candidateDb, 'attempts', 'forged-attempt-5'),
        validAttemptPayload(uid, { answers: { 'some-question': ['opt-0'] } })
      )
    );
  });

  it('review-gate fix #2: denies a trackId containing "/" (redirecting the activation lookup)', async () => {
    const uid = 'exam-slash-trackid-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 2 });
    const candidateDb = testEnv.authenticatedContext(uid).firestore();

    await assertFails(
      setDoc(
        doc(candidateDb, 'attempts', 'forged-attempt-6'),
        validAttemptPayload(uid, { trackId: `${TRACK_ID}/../other` })
      )
    );
  });

  it('review-gate fix #3: denies a direct create bypassing exam-core.js when the Access Window is already expired', async () => {
    const uid = 'exam-direct-expired-uid';
    const past = Timestamp.fromDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
    await seedActiveCandidate(uid, { accessWindowEnd: past, attemptCreditsRemaining: 5 });
    const candidateDb = testEnv.authenticatedContext(uid).firestore();

    await assertFails(
      setDoc(doc(candidateDb, 'attempts', 'forged-attempt-7'), validAttemptPayload(uid))
    );
  });

  it('review-gate fix #3: denies a direct create bypassing exam-core.js when Attempt Credits are already exhausted', async () => {
    const uid = 'exam-direct-nocredits-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 0 });
    const candidateDb = testEnv.authenticatedContext(uid).firestore();

    await assertFails(
      setDoc(doc(candidateDb, 'attempts', 'forged-attempt-8'), validAttemptPayload(uid))
    );
  });

  it('allows a fully rule-compliant direct create when the activation is genuinely active with room (positive control)', async () => {
    const uid = 'exam-direct-valid-uid';
    await seedActiveCandidate(uid, { attemptCreditsRemaining: 2 });
    const candidateDb = testEnv.authenticatedContext(uid).firestore();

    await assertSucceeds(
      setDoc(doc(candidateDb, 'attempts', 'valid-direct-attempt'), validAttemptPayload(uid))
    );
  });
});
