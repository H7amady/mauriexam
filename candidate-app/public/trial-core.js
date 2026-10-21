// Pure logic for the free-trial flow — same DOM-free split as
// exam-core.js/status-core.js so this can be exercised directly by a Node
// test suite too.
//
// The actual question draw never happens here or anywhere client-side —
// see functions/index.js's startTrial callable for why (an anonymous
// session can't be trusted to draw from the full question pool without
// first being able to read the whole pool). This module only calls that
// callable and reads back its result; exam-core.js's queueSaveAnswer and
// submitAttempt are reused unchanged for the rest of the trial's lifecycle,
// since neither of those touch the `questions` collection at all — they
// only read/write the `questions` array already embedded on the attempt
// document itself by the Cloud Function.

import { signInAnonymously } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

export class StartTrialError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'StartTrialError';
    this.code = code;
  }
}

/**
 * Ensures an anonymous session exists, then starts (or reconnects to) the
 * caller's one free trial Attempt via the startTrial Cloud Function.
 * Deliberately never trusts the function's own `alreadyUsed` flag as the
 * final word on UI state — always re-reads the Attempt document itself
 * afterward (a plain owner-read, always permitted regardless of status) so
 * the caller has one source of truth (`data.status`) instead of two
 * possibly-stale signals.
 *
 * @param {object} params
 * @param {import('firebase/auth').Auth} params.auth
 * @param {import('firebase/firestore').Firestore} params.db
 * @param {import('firebase/functions').Functions} params.functions
 * @param {string} params.trackId which Track's trial to start — re-validated
 *   server-side (must be a real, published Track) rather than trusted.
 * @returns {Promise<{attemptId: string, data: object}>}
 */
export async function startOrResumeTrial({ auth, db, functions, trackId }) {
  if (globalThis.navigator?.onLine === false) throw new StartTrialError('offline', 'اتصل بالإنترنت لبدء التجربة.');
  if (!auth.currentUser) {
    await signInAnonymously(auth);
  }

  const startTrial = httpsCallable(functions, 'startTrial');
  let result;
  try {
    result = await startTrial({ trackId });
  } catch (error) {
    throw new StartTrialError(error?.code || 'unknown', error?.message || 'تعذر بدء التجربة المجانية.');
  }

  const { attemptId } = result.data;

  const snap = await getDoc(doc(db, 'attempts', attemptId));
  if (!snap.exists()) {
    throw new StartTrialError('attempt-not-found', 'تعذر تحميل بيانات التجربة المجانية.');
  }
  return { attemptId, data: snap.data() };
}
