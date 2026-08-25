// Pure(ish) exam business logic (Story 3.1/3.2,
// spec-3-1-3-2-client-side-start-attempt.md) — same split as status-core.js/
// admin-core.js: DOM-free so it can be exercised directly by the automated
// test suite, but unlike those, this module *does* import Firestore client
// SDK functions directly (it has no meaningful DOM-free/DB-free split of its
// own the way status-core.js's classifyActivation does — the whole point of
// this story is the Firestore read/transaction logic itself).
//
// AD-16 (v1 tradeoff, accepted and recorded in ARCHITECTURE-SPINE.md): no
// startAttempt/submitAttempt Cloud Function exists. Everything here is a
// direct, client-authoritative Firestore read/transaction. The answer key
// (`correctAnswers`, per-option `feedback`) is intentionally NOT redacted
// anywhere in this module — that protection doesn't exist in v1.

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  updateDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { drawQuestions, DrawError } from './exam-draw.js';
import { scoreAttempt } from './exam-score.js';

/**
 * Thrown by `startOrResumeAttempt` when starting a *new* Attempt is blocked
 * (I/O & Edge-Case Matrix: Expired Access Window / No Attempt Credits / not
 * an Active Candidate for this Track / a malformed activation / an
 * under-provisioned question bank). `code` is a stable, switchable
 * identifier for the UI layer (exam.js) to render a distinguishable,
 * bilingual-friendly message from — mirrors the old Cloud-Function design's
 * `failed-precondition`/`resource-exhausted` HttpsError codes (Design Notes),
 * just as a plain Error subclass instead of a callable Function error.
 */
export class StartAttemptError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'StartAttemptError';
    this.code = code;
  }
}

function isPresent(value) {
  return value !== undefined && value !== null;
}

function toDateOrNull(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  return null;
}

/**
 * Validates a `candidates/{uid}/activations/{trackId}` document against the
 * Access-Window / Attempt-Credits rules `startAttempt` was always meant to
 * enforce (Design Notes, carried over unchanged from
 * spec-3-1-3-2-start-attempt.md): a genuinely *absent* limit means "no limit
 * on that axis" (matches status-core.js's classifyActivation semantics
 * exactly, so the two never disagree about what "still usable" means), a
 * past `accessWindowEnd` blocks with `access-window-expired`, and
 * `attemptCreditsRemaining <= 0` blocks with `no-attempt-credits`.
 *
 * Review-gate hardening: a limit that is *present but malformed* (a
 * non-Timestamp/Date `accessWindowEnd`, or a non-integer/NaN
 * `attemptCreditsRemaining` — `typeof x === 'number'` alone lets `NaN`
 * through unnoticed, since `NaN <= 0` is `false`) is now treated as an
 * error in its own right (`invalid-activation`), never silently treated as
 * "no limit" or silently allowed through.
 *
 * Throws `StartAttemptError` on failure; returns normally (no return value)
 * when the activation is usable.
 *
 * @param {{status?: string, accessWindowEnd?: unknown, attemptCreditsRemaining?: unknown}|null|undefined} activation
 * @param {Date} [now]
 */
export function assertActivationCanStartAttempt(activation, now = new Date()) {
  if (!activation || activation.status !== 'active') {
    throw new StartAttemptError('not-active', 'هذا المترشح غير مفعل لهذا المسار.');
  }

  if (isPresent(activation.accessWindowEnd)) {
    const accessWindowEnd = toDateOrNull(activation.accessWindowEnd);
    if (!accessWindowEnd) {
      throw new StartAttemptError(
        'invalid-activation',
        'نافذة الوصول الخاصة بهذا المترشح غير صالحة.'
      );
    }
    if (accessWindowEnd.getTime() <= now.getTime()) {
      throw new StartAttemptError(
        'access-window-expired',
        'انتهت صلاحية نافذة الوصول الخاصة بهذا المترشح لهذا المسار.'
      );
    }
  }

  if (isPresent(activation.attemptCreditsRemaining)) {
    if (!Number.isInteger(activation.attemptCreditsRemaining)) {
      throw new StartAttemptError(
        'invalid-activation',
        'عدد المحاولات المتبقية لهذا المترشح غير صالح.'
      );
    }
    if (activation.attemptCreditsRemaining <= 0) {
      throw new StartAttemptError(
        'no-attempt-credits',
        'لم يعد لدى هذا المترشح محاولات متاحة لهذا المسار.'
      );
    }
  }
}

/**
 * Maps a `questions` collection snapshot to the plain `{questionId, ...}`
 * shape `drawQuestions` (exam-draw.js) expects — same pattern as
 * status-core.js's `mapActivationDoc`.
 */
function mapQuestionDoc(questionDoc) {
  return { questionId: questionDoc.id, ...questionDoc.data() };
}

async function loadAttempt(db, attemptId) {
  const snap = await getDoc(doc(db, 'attempts', attemptId));
  if (!snap.exists()) return null;
  return { attemptId, resumed: true, data: snap.data() };
}

/**
 * Starts a new Attempt, or resumes the Candidate's existing `in_progress`
 * one for this Track if they already have one (Code Map). Never creates a
 * second concurrent Attempt for the same Candidate+Track — enforced for
 * real (review-gate fix), not just best-effort:
 *
 * Review-gate finding this replaced: the Firestore *client* SDK's
 * `Transaction.get()` only accepts a document reference, not a query
 * (unlike the Admin SDK the abandoned Cloud Function design would have
 * used), so the "is there already an in-progress Attempt" check cannot run
 * as a `where('candidateUid', ...)` query *inside* a transaction. Running
 * that query *before* the transaction (the original implementation) is not
 * a real concurrency guarantee: two near-simultaneous calls can each
 * observe "no existing attempt" and both proceed to create one, each
 * independently decrementing a credit.
 *
 * The fix: the lock lives as a single field, `inProgressAttemptId`
 * (nullable), directly on `candidates/{uid}/activations/{trackId}` — a
 * single *document*, which the client SDK's transaction *can* read/write
 * atomically, and which firestore.rules' own additive owner-update rule for
 * that document enforces a `null -> id` transition on (see that rule's
 * comment). `runTransaction` below (a) reads that document, (b) if
 * `inProgressAttemptId` is already set, resumes that Attempt instead of
 * writing anything, (c) otherwise validates the Activation and, in the same
 * transaction, both creates the new `attempts/{id}` document and sets
 * `inProgressAttemptId` (plus decrements `attemptCreditsRemaining`) on the
 * activation document.
 *
 * What actually makes two concurrent calls safe is *not* a transparent
 * SDK-level retry (that was this function's first, incorrect draft of this
 * fix): when two transactions both read the activation doc while
 * `inProgressAttemptId` is still null, only one of their commits can
 * succeed — but the *other* one doesn't quietly get its callback re-run by
 * the SDK and resolve gracefully on its own. Firestore evaluates the losing
 * transaction's write against the activation document's *already-changed*
 * data at commit time, and the rule's own `inProgressAttemptId == null`
 * precondition then legitimately fails, which surfaces as this whole
 * function's `runTransaction` call *rejecting* with `permission-denied` —
 * a non-retryable code the SDK does not retry on its own. The `catch` block
 * below is therefore the actual second half of the guarantee: on any
 * `runTransaction` failure, it re-reads the activation document plainly: if
 * `inProgressAttemptId` is now set (someone else's transaction won),
 * resume that Attempt instead of propagating a spurious failure; only a
 * failure that leaves the lock genuinely unset (a real validation error, a
 * real permission issue) is rethrown as-is. This is a real guarantee, not
 * an accepted gap — unlike the old Cloud-Function-based spec's now-obsolete
 * "concurrent double-call" caveat — it's just enforced by this function's
 * own catch-and-recheck rather than by transaction contention alone.
 *
 * A `getDoc` read of the activation document happens *before* the
 * transaction purely as a fast path (skip the Track/questions read and the
 * draw entirely when we already know we're resuming) — it has no bearing on
 * correctness; the transaction (and, on failure, the catch block below)
 * re-derive the authoritative state regardless of what this fast path saw.
 *
 * @param {object} params
 * @param {import('firebase/auth').User} params.user signed-in Candidate (needs `.uid`)
 * @param {import('firebase/firestore').Firestore} params.db
 * @param {string} params.trackId
 * @returns {Promise<{attemptId: string, resumed: boolean, data: object}>}
 */
export async function startOrResumeAttempt({ user, db, trackId }) {
  const uid = user.uid;
  const activationRef = doc(db, 'candidates', uid, 'activations', trackId);

  // Fast path only (see docstring) — not the source of truth.
  const preSnap = await getDoc(activationRef);
  const preActivation = preSnap.exists() ? preSnap.data() : null;
  if (preActivation?.inProgressAttemptId) {
    const resumed = await loadAttempt(db, preActivation.inProgressAttemptId);
    if (resumed) return resumed;
    // Stale pointer with no backing document — shouldn't normally happen,
    // but fall through to a fresh start rather than getting stuck; the
    // transaction below re-derives the authoritative state regardless.
  }

  const trackSnap = await getDoc(doc(db, 'tracks', trackId));
  if (!trackSnap.exists()) {
    throw new StartAttemptError('track-not-found', 'هذا المسار غير موجود.');
  }
  const track = trackSnap.data();

  const questionsQuery = query(
    collection(db, 'questions'),
    where('trackId', '==', trackId),
    where('status', '==', 'approved')
  );
  const questionsSnapshot = await getDocs(questionsQuery);
  const approvedQuestions = questionsSnapshot.docs.map(mapQuestionDoc);

  let drawnQuestions;
  try {
    drawnQuestions = drawQuestions(approvedQuestions, track.categoryQuotas || {});
  } catch (error) {
    if (error instanceof DrawError) {
      throw new StartAttemptError(error.code, error.message);
    }
    throw error;
  }

  const newAttemptRef = doc(collection(db, 'attempts'));

  let outcome;
  try {
    outcome = await runTransaction(db, async (transaction) => {
      const activationSnap = await transaction.get(activationRef);
      const activation = activationSnap.exists() ? activationSnap.data() : null;

      // The actual atomicity guarantee (see docstring): whichever concurrent
      // transaction's *read* here already observes a lock, resumes instead
      // of writing anything.
      if (activation?.inProgressAttemptId) {
        return { resumed: true, attemptId: activation.inProgressAttemptId };
      }

      assertActivationCanStartAttempt(activation);

      transaction.set(newAttemptRef, {
        candidateUid: uid,
        trackId,
        status: 'in_progress',
        startedAt: serverTimestamp(),
        timeLimitMinutes: track.timeLimitMinutes,
        questions: drawnQuestions,
        answers: {},
      });

      const activationUpdate = { inProgressAttemptId: newAttemptRef.id };
      if (Number.isInteger(activation.attemptCreditsRemaining)) {
        activationUpdate.attemptCreditsRemaining = activation.attemptCreditsRemaining - 1;
      }
      transaction.update(activationRef, activationUpdate);

      return { resumed: false, attemptId: newAttemptRef.id };
    });
  } catch (transactionError) {
    // Concurrency correction (this catch, not an SDK-internal retry, is what
    // actually completes the atomicity guarantee — see docstring "the
    // losing side's commit is denied, not silently retried"). If our own
    // transaction lost the race — another call's transaction committed
    // first, moving `inProgressAttemptId` from null to *their* Attempt's id
    // between our read and our own commit attempt — Firestore evaluates our
    // commit's write against that now-changed document, and our rule's own
    // `inProgressAttemptId == null` precondition (firestore.rules,
    // activations/{trackId}) legitimately no longer holds. That surfaces as
    // this transaction's own commit being denied (`permission-denied`), not
    // as a transparently-retried version-mismatch — Firestore's
    // conflict-vs-rules-denial distinction, and the client SDK only retries
    // the former automatically. So: re-read the activation document plainly
    // (outside any transaction) and, if a lock is now held, resume whatever
    // Attempt actually won — rather than surfacing a spurious failure to a
    // Candidate who, from their own perspective, simply started an Attempt.
    // Any other failure (a genuine validation error from
    // assertActivationCanStartAttempt, a real permission issue, ...) is
    // rethrown unchanged: the lock will still be unset in that case, so the
    // check below naturally falls through to the original error.
    const postSnap = await getDoc(activationRef);
    const postActivation = postSnap.exists() ? postSnap.data() : null;
    if (postActivation?.inProgressAttemptId) {
      const resumed = await loadAttempt(db, postActivation.inProgressAttemptId);
      if (resumed) return resumed;
    }
    throw transactionError;
  }

  if (outcome.resumed) {
    const resumed = await loadAttempt(db, outcome.attemptId);
    if (resumed) return resumed;
    throw new StartAttemptError(
      'attempt-not-found',
      'المحاولة الجارية المشار إليها في التفعيل غير موجودة.'
    );
  }

  const createdSnap = await getDoc(newAttemptRef);
  return { attemptId: newAttemptRef.id, resumed: false, data: createdSnap.data() };
}

/**
 * Saves the Candidate's current selection for one question of an
 * `in_progress` Attempt — a direct, scoped `answers` map write (AD-4/AD-16),
 * keyed by the stable `questionId`, never by array position (AD-14).
 * Overwrites any prior selection for that question (re-selecting/
 * deselecting options is expected to just replace the whole `optionIds`
 * list for that question, not merge with it).
 *
 * Callers that may fire this rapidly for the *same* question (e.g. a
 * Candidate quickly toggling two checkboxes) should use `queueSaveAnswer`
 * below instead of calling this directly — see its docstring.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} attemptId
 * @param {string} questionId
 * @param {string[]} optionIds
 */
export async function saveAnswer(db, attemptId, questionId, optionIds) {
  await updateDoc(doc(db, 'attempts', attemptId), {
    [`answers.${questionId}`]: optionIds,
  });
}

/**
 * A tiny per-key serial async queue: each call for a given `key` awaits
 * every earlier call for that *same* key before its own `task` starts, so
 * tasks for the same key always begin — and therefore reach the network —
 * in call order, regardless of how long any individual task takes. A
 * different key runs independently, with no cross-key ordering or
 * blocking.
 *
 * @returns {(key: string, task: () => Promise<unknown>) => Promise<unknown>}
 */
export function createKeyedQueue() {
  const tails = new Map();
  return function enqueue(key, task) {
    const previous = tails.get(key) || Promise.resolve();
    // `.catch(() => {})` so one task's rejection never permanently wedges
    // that key's queue for every later caller.
    const next = previous.catch(() => {}).then(task);
    tails.set(key, next);
    return next;
  };
}

const answerSaveQueue = createKeyedQueue();

/**
 * Review-gate fix: exam.js's per-checkbox change handler previously called
 * `saveAnswer` directly, with no serialization. Rapidly toggling two
 * options on the *same* question fired two independent, unordered network
 * writes — if the request for the *earlier* selection happened to complete
 * *after* the request for the later one (out-of-order network response), the
 * stale earlier selection would silently win and overwrite the Candidate's
 * actual final choice.
 *
 * `queueSaveAnswer` is the serialized entry point exam.js should call
 * instead: saves for the same `(attemptId, questionId)` pair are queued via
 * `createKeyedQueue` above and always reach Firestore in the order they
 * were requested, so the last selection the Candidate actually made is
 * always the last (and therefore final) write.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} attemptId
 * @param {string} questionId
 * @param {string[]} optionIds
 */
export function queueSaveAnswer(db, attemptId, questionId, optionIds) {
  return answerSaveQueue(`${attemptId}:${questionId}`, () =>
    saveAnswer(db, attemptId, questionId, optionIds)
  );
}

/**
 * Thrown by `submitAttempt` for a genuine failure (not found / not the
 * owner) — same stable-`code` pattern as `StartAttemptError`.
 */
export class SubmitAttemptError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SubmitAttemptError';
    this.code = code;
  }
}

/**
 * Story 3.3 (AD-16 client-authoritative model, same tradeoff as
 * startOrResumeAttempt): scores the Attempt client-side via exam-score.js's
 * `scoreAttempt` using the questions/answers already embedded in the
 * Attempt document, persists only the aggregate (`score: {totalPoints,
 * maxPoints, scaledOutOf20}`) — not a per-option review breakdown, which the
 * results page recomputes on read from the same embedded data — and flips
 * `status` to `completed`. Also clears `inProgressAttemptId` back to null on
 * the activation document so a Candidate with remaining credits can start a
 * fresh Attempt (firestore.rules' activation update rule only allows this
 * exact null <-> id toggle, matching startOrResumeAttempt's own lock).
 *
 * Idempotent: if the Attempt is already `completed` (a duplicate submit —
 * e.g. two tabs, or a double-click before the button disables), this simply
 * returns the already-persisted score instead of erroring or re-scoring.
 *
 * Both reads happen before any write inside the transaction (Firestore
 * requires reads-before-writes within a single transaction), so this is a
 * single atomic commit, not two independent updates that could partially
 * apply.
 *
 * @param {object} params
 * @param {import('firebase/auth').User} params.user
 * @param {import('firebase/firestore').Firestore} params.db
 * @param {string} params.attemptId
 * @returns {Promise<{alreadySubmitted: boolean, score: {totalPoints: number, maxPoints: number, scaledOutOf20: number}}>}
 */
export async function submitAttempt({ user, db, attemptId }) {
  const attemptRef = doc(db, 'attempts', attemptId);

  return runTransaction(db, async (transaction) => {
    const attemptSnap = await transaction.get(attemptRef);
    if (!attemptSnap.exists()) {
      throw new SubmitAttemptError('attempt-not-found', 'المحاولة غير موجودة.');
    }
    const attempt = attemptSnap.data();
    if (attempt.candidateUid !== user.uid) {
      throw new SubmitAttemptError('not-owner', 'لا يمكنك إنهاء محاولة مترشح آخر.');
    }
    if (attempt.status !== 'in_progress') {
      return { alreadySubmitted: true, score: attempt.score };
    }

    const activationRef = doc(db, 'candidates', user.uid, 'activations', attempt.trackId);
    const activationSnap = await transaction.get(activationRef);

    const score = scoreAttempt(attempt.questions || [], attempt.answers || {});
    const persistedScore = {
      totalPoints: score.totalPoints,
      maxPoints: score.maxPoints,
      scaledOutOf20: score.scaledOutOf20,
    };

    transaction.update(attemptRef, {
      status: 'completed',
      submittedAt: serverTimestamp(),
      score: persistedScore,
    });

    if (activationSnap.exists() && activationSnap.data().inProgressAttemptId === attemptId) {
      transaction.update(activationRef, { inProgressAttemptId: null });
    }

    return { alreadySubmitted: false, score: persistedScore };
  });
}
