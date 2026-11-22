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
  getDocsFromServer,
  query,
  where,
  setDoc,
  updateDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { drawQuestions, drawFromCategory, DrawError } from './exam-draw.js';
import { retryTransientRead } from './review-access.js';
import { scoreAttempt } from './exam-score.js';
import { buildBankCoverage } from './bank-coverage.js';
import { loadCompletedAttempts } from './status-core.js';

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
 * `checkCredits` (default `true`) exists for مراجعة خاصة (chapter-focused
 * free practice, 2026-09-14): that mode is free and unlimited by design and
 * must never be blocked by (or decrement) `attemptCreditsRemaining`, but it
 * still needs the exact same active/non-expired-window checks a real
 * attempt gets — passing `false` here reuses this logic instead of
 * duplicating the window-validation branch in a second function.
 *
 * @param {{status?: string, accessWindowEnd?: unknown, attemptCreditsRemaining?: unknown}|null|undefined} activation
 * @param {Date} [now]
 * @param {boolean} [checkCredits]
 */
export function assertActivationCanStartAttempt(activation, now = new Date(), checkCredits = true) {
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

  if (checkCredits && isPresent(activation.attemptCreditsRemaining)) {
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
 * @param {typeof loadCompletedAttempts} [params.loadHistory] injectable history
 *   reader; production defaults to server-confirmed completed attempts.
 * @returns {Promise<{attemptId: string, resumed: boolean, data: object}>}
 */
export async function startOrResumeAttempt({ user, db, trackId, loadHistory = loadCompletedAttempts }) {
  if (globalThis.navigator?.onLine === false) throw new StartAttemptError('offline', 'اتصل بالإنترنت لبدء محاولة.');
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
  if (track.questionBankType === 'private' &&
      (user.isAnonymous || typeof track.ownerUid !== 'string' || !track.ownerUid || track.ownerUid !== uid)) {
    throw new StartAttemptError('permission-denied', 'هذا المسار خاص بحساب آخر.');
  }

  const questionsQuery = query(
    track.questionBankType === 'private'
      ? collection(db, 'privateQuestionBanks', trackId, 'questions')
      : collection(db, 'questions'),
    where('trackId', '==', trackId),
    where('status', '==', 'approved')
  );
  let questionsSnapshot;
  try {
    questionsSnapshot = await retryTransientRead(() => getDocsFromServer(questionsQuery));
  } catch (error) {
    throw Object.assign(new StartAttemptError('history-load-failed', 'تعذر تحميل الأسئلة أو سجل المحاولات. تحقق من الاتصال وأعد المحاولة؛ لم تُستهلك أي محاولة.'), { cause: error });
  }
  const approvedQuestions = questionsSnapshot.docs.map(mapQuestionDoc);

  const newAttemptRef = doc(collection(db, 'attempts'));

  let outcome;
  for (let retry = 0; ; retry += 1) {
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

        // Enclose history in the activation's transaction version. Another tab
        // can start AND finish while this query runs, leaving the lock null
        // again. Its activation writes invalidate this read, so a retry must
        // reload history and redraw rather than reuse an earlier selection.
        let history = [];
        try {
          if (!user.isAnonymous) history = await loadHistory(db, uid, trackId, { requireServer: true });
        } catch (error) {
          throw Object.assign(new StartAttemptError('history-load-failed', 'تعذر تحميل سجل المحاولات. تحقق من الاتصال وأعد المحاولة؛ لم تُستهلك أي محاولة.'), { cause: error });
        }
        let drawnQuestions;
        try {
          drawnQuestions = drawQuestions(approvedQuestions, track.categoryQuotas || {}, Math.random,
            user.isAnonymous ? null : buildBankCoverage(approvedQuestions, history, uid, trackId), track.weightDrawPolicy);
        } catch (error) {
          if (error instanceof DrawError) throw new StartAttemptError(error.code, error.message);
          throw error;
        }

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
      break;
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
      // Rules may reject stale credit values before Firestore reports version
      // contention. A completed intervening attempt has already cleared its
      // lock, so bounded fresh transactions must reload history in this case.
      if (transactionError.code === 'permission-denied' && retry < 2) continue;
      throw transactionError;
    }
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
 * مراجعة خاصة (chapter-focused free practice, 2026-09-14): starts a new,
 * always-fresh Attempt scoped to ONE Category of one Track, drawing exactly
 * `count` questions via `drawFromCategory` rather than the full mixed-exam
 * `drawQuestions`. Unlike `startOrResumeAttempt`, this:
 *
 *  - Never touches `attemptCreditsRemaining` or the activation's
 *    `inProgressAttemptId` lock (`assertActivationCanStartAttempt` is called
 *    with `checkCredits = false`) — this mode is free, unlimited practice a
 *    Candidate can start as many times as they want, so there's nothing
 *    scarce here for a transaction to protect; a plain `setDoc` is enough,
 *    with firestore.rules' `canCreateChapterReviewAttempt` as the real
 *    enforcement boundary regardless of what this client sends.
 *  - Has no resume path — calling this again always creates another fresh
 *    Attempt rather than finding an existing one. An abandoned session
 *    simply sits `in_progress` unfinished, exactly like an abandoned real
 *    Attempt already can; nothing about resuming a real Attempt changes.
 *  - Still requires an active, non-expired activation for the Track (same
 *    check a real Attempt gets, minus the credits clause) — a Candidate
 *    with no activation at all, or an expired one, still can't start one.
 *
 * @param {object} params
 * @param {import('firebase/auth').User} params.user signed-in Candidate (needs `.uid`)
 * @param {import('firebase/firestore').Firestore} params.db
 * @param {string} params.trackId
 * @param {string} params.category exact Category name to draw from
 * @param {number} params.count how many questions to draw
 * @param {typeof loadCompletedAttempts} [params.loadHistory] injectable
 *   history reader, same default/purpose as `startOrResumeAttempt`'s.
 * @returns {Promise<{attemptId: string, data: object}>}
 */
export async function startChapterReview({ user, db, trackId, category, count, loadHistory = loadCompletedAttempts }) {
  if (globalThis.navigator?.onLine === false) throw new StartAttemptError('offline', 'اتصل بالإنترنت لبدء المراجعة الخاصة.');
  const uid = user.uid;

  const activationSnap = await getDoc(doc(db, 'candidates', uid, 'activations', trackId));
  const activation = activationSnap.exists() ? activationSnap.data() : null;
  assertActivationCanStartAttempt(activation, new Date(), false);

  const trackSnap = await getDoc(doc(db, 'tracks', trackId));
  if (!trackSnap.exists()) {
    throw new StartAttemptError('track-not-found', 'هذا المسار غير موجود.');
  }
  const track = trackSnap.data();
  if (track.questionBankType === 'private' &&
      (user.isAnonymous || typeof track.ownerUid !== 'string' || !track.ownerUid || track.ownerUid !== uid)) {
    throw new StartAttemptError('permission-denied', 'هذا المسار خاص بحساب آخر.');
  }

  const questionsQuery = query(
    track.questionBankType === 'private'
      ? collection(db, 'privateQuestionBanks', trackId, 'questions')
      : collection(db, 'questions'),
    where('trackId', '==', trackId),
    where('status', '==', 'approved')
  );
  let questionsSnapshot;
  try {
    questionsSnapshot = await retryTransientRead(() => getDocsFromServer(questionsQuery));
  } catch (error) {
    throw Object.assign(new StartAttemptError('history-load-failed', 'تعذر تحميل الأسئلة. تحقق من الاتصال وأعد المحاولة.'), { cause: error });
  }
  const approvedQuestions = questionsSnapshot.docs.map(mapQuestionDoc);

  let history = [];
  try {
    if (!user.isAnonymous) history = await loadHistory(db, uid, trackId, { requireServer: true });
  } catch (error) {
    throw Object.assign(new StartAttemptError('history-load-failed', 'تعذر تحميل سجل المحاولات. تحقق من الاتصال وأعد المحاولة.'), { cause: error });
  }

  let drawnQuestions;
  try {
    drawnQuestions = drawFromCategory(approvedQuestions, category, count, Math.random,
      user.isAnonymous ? null : buildBankCoverage(approvedQuestions, history, uid, trackId));
  } catch (error) {
    if (error instanceof DrawError) throw new StartAttemptError(error.code, error.message);
    throw error;
  }

  const newAttemptRef = doc(collection(db, 'attempts'));
  await setDoc(newAttemptRef, {
    candidateUid: uid,
    trackId,
    status: 'in_progress',
    startedAt: serverTimestamp(),
    // No per-track timeLimitMinutes applies to a chapter-only session — the
    // same ~2 minutes/question budget the full 60-question/120-minute exam
    // uses, floored so a very small count still gets a workable amount of
    // time.
    timeLimitMinutes: Math.max(5, Math.round(count * 2)),
    questions: drawnQuestions,
    answers: {},
    isChapterReview: true,
    category,
  });

  const createdSnap = await getDoc(newAttemptRef);
  return { attemptId: newAttemptRef.id, data: createdSnap.data() };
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
const pendingAnswerSaves = new Map();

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
  const task = answerSaveQueue(`${attemptId}:${questionId}`, () =>
    saveAnswer(db, attemptId, questionId, optionIds)
  );
  const tasks = pendingAnswerSaves.get(attemptId) || new Map();
  const record = { task, db, questionId, optionIds: [...optionIds] };
  tasks.set(questionId, record); pendingAnswerSaves.set(attemptId, tasks);
  task.then(() => {
    if (tasks.get(questionId) === record) tasks.delete(questionId);
    if (!tasks.size) pendingAnswerSaves.delete(attemptId);
  }, () => { record.task = null; }); // Retry the latest values, not a rejected promise.
  return task;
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
  while (pendingAnswerSaves.get(attemptId)?.size) {
    await Promise.all([...pendingAnswerSaves.get(attemptId).values()].map(record =>
      record.task || queueSaveAnswer(record.db, attemptId, record.questionId, record.optionIds)));
  }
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

    const lockField = attempt.attemptKind === 'final_exam'
      ? 'inProgressFinalAttemptId'
      : 'inProgressAttemptId';
    if (activationSnap.exists() && activationSnap.data()[lockField] === attemptId) {
      transaction.update(activationRef, { [lockField]: null });
    }

    return { alreadySubmitted: false, score: persistedScore };
  });
}

// Each call reconciles and performs one rules-compatible transaction: save
// latest choices first, then a subsequent call confirms submission. A
// completed server attempt always wins. No extra credit is consumed.
export async function commitAttemptSnapshot({ user, db, snapshot }) {
  if (!user || user.uid !== snapshot.uid) throw new Error('invalid-owner');
  const ref = doc(db, 'attempts', snapshot.attemptId);
  const equal = (a = {}, b = {}) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('attempt-not-found');
    const remote = snap.data();
    if (remote.candidateUid !== user.uid || remote.trackId !== snapshot.trackId) throw new Error('invalid-owner');
    const normalized = { ...remote, startedAt: remote.startedAt.toMillis() };
    if (remote.status === 'completed') return normalized;
    if (!snapshot.dirty && !snapshot.pending) return normalized;
    // Not while finishing (`pending`): a genuinely different, newer remote
    // answer set is a real signal something else already wrote to this
    // Attempt, and blindly taking local over it could silently discard that
    // other write — the existing, deliberate protection this throw exists
    // for (see its own test).
    //
    // While finishing, though, that same throw was a dead end: "reload and
    // retry" (the only UI response to it) changes nothing about *why* it
    // failed, since the divergence itself never resolves — reloading just
    // replays the identical commit against the identical remote state and
    // fails the identical way, locking the candidate out of an exam they'd
    // already finished (operator report, 2026-09-16, and confirmed by
    // tracing exactly this replay). A candidate who is submitting has
    // already made their final choice; there is no legitimate "other write"
    // for a same-candidate final submit to defer to, so this proceeds
    // instead of erroring.
    if (!snapshot.pending && !equal(remote.answers, snapshot.baseAnswers) && !equal(remote.answers, snapshot.data.answers)) {
      throw new Error('remote-conflict');
    }
    // Merge, never replace: a stale local snapshot (a second tab/device that
    // never saw this attempt's later progress, or a reopened tab whose own
    // cache predates it) must not erase answers only the *other* session
    // synced — regression found 2026-09-17 (live "finished with zero score,
    // no answers stored" reports): the first version of this fix used local
    // answers outright as authoritative on finish, so a stale session's own
    // near-empty view of `answers` silently overwrote a richer remote map on
    // completion. Local still wins per-question it actually touched (that is
    // this session's genuine "final choice" for that question), but any
    // question this session's local map has no entry for at all keeps
    // whatever the server already has for it.
    const answers = { ...(remote.answers || {}), ...(snapshot.data.answers || {}) };
    // Rules intentionally separate answer saves from lifecycle updates.
    // The controller drains this acknowledged save before retrying submit.
    if (!snapshot.pending || !equal(remote.answers, answers)) { tx.update(ref, { answers }); return { ...normalized, answers }; }
    const activationRef = doc(db, 'candidates', user.uid, 'activations', remote.trackId);
    const activation = await tx.get(activationRef);
    const score = scoreAttempt(remote.questions || [], answers);
    const aggregate = { totalPoints: score.totalPoints, maxPoints: score.maxPoints, scaledOutOf20: score.scaledOutOf20 };
    tx.update(ref, { status: 'completed', score: aggregate, submittedAt: serverTimestamp() });
    const lockField = remote.attemptKind === 'final_exam'
      ? 'inProgressFinalAttemptId'
      : 'inProgressAttemptId';
    if (activation.exists() && activation.data()[lockField] === snapshot.attemptId) {
      tx.update(activationRef, { [lockField]: null });
    }
    return { ...normalized, answers, status: 'completed', score: aggregate };
  });
}
