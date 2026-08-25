// Pure status-view business logic (FR-4), extracted out of status.js so it
// has no top-level DOM dependency and can be exercised directly by the
// automated test suite (test/activation.test.mjs) — same split as
// admin-core.js for FR-1/FR-3.
//
// Zone A only (AD-1): reading the signed-in candidate's own activations is
// a direct client SDK -> Firestore read under Security Rules (isOwner).

import { collection, getDocs, query, where, orderBy } from 'firebase/firestore';

/**
 * Maps a single activations/{trackId} document snapshot to the plain shape
 * the rest of this module and status.js work with: `{trackId, ...fields}`.
 * Shared by both the one-shot `loadCandidateActivations` below and
 * status.js's real-time `onSnapshot` listener, so the exact same mapping
 * logic backs both the tested code path and the actual code path the
 * shipped page runs — there is only ever one implementation of "what an
 * activation doc snapshot means" to keep in sync.
 *
 * @param {import('firebase/firestore').DocumentSnapshot} docSnapshot
 * @returns {{trackId: string, [key: string]: unknown}}
 */
export function mapActivationDoc(docSnapshot) {
  return { trackId: docSnapshot.id, ...docSnapshot.data() };
}

/**
 * Loads every activation document under the signed-in candidate's own
 * profile (candidates/{uid}/activations/*) — one per Track they've
 * registered interest in or been activated for.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid
 * @returns {Promise<Array<{trackId: string, status: string, [key: string]: unknown}>>}
 */
export async function loadCandidateActivations(db, uid) {
  const snapshot = await getDocs(collection(db, 'candidates', uid, 'activations'));
  return snapshot.docs.map(mapActivationDoc);
}

/**
 * Classifies a single activation document into one of the three FR-4
 * display states (I/O & Edge-Case Matrix):
 *
 *  - 'pending'   — status isn't 'active' yet.
 *  - 'active'    — status is 'active' and neither limit (if set) is crossed.
 *  - 'expired'   — status is 'active' but accessWindowEnd is at or before now
 *                  (the exact boundary instant counts as expired, not active).
 *  - 'exhausted' — status is 'active' but attemptCreditsRemaining is 0.
 *
 * accessWindowEnd and attemptCreditsRemaining are independent, optional
 * limits (per epics.md: "an Access Window only, Attempt Credits only, or
 * both") — a limit that was never set is treated as "no limit on that
 * axis", not as already-expired/exhausted. If both limits are set and
 * crossed, 'expired' (the access-window reason) takes precedence, since a
 * closed access window is the more fundamental reason no new Attempt can
 * start.
 *
 * @param {{status?: string, accessWindowEnd?: unknown, attemptCreditsRemaining?: unknown}} activation
 * @param {Date} [now]
 */
export function classifyActivation(activation, now = new Date()) {
  if (activation?.status !== 'active') {
    return { state: 'pending' };
  }

  const accessWindowEnd = toDate(activation.accessWindowEnd);
  const hasWindow = accessWindowEnd instanceof Date && !Number.isNaN(accessWindowEnd.getTime());
  const hasCredits = typeof activation.attemptCreditsRemaining === 'number';

  if (hasWindow && accessWindowEnd.getTime() <= now.getTime()) {
    return { state: 'expired', accessWindowEnd };
  }
  if (hasCredits && activation.attemptCreditsRemaining <= 0) {
    return { state: 'exhausted', attemptCreditsRemaining: activation.attemptCreditsRemaining };
  }

  return {
    state: 'active',
    accessWindowEnd: hasWindow ? accessWindowEnd : null,
    attemptCreditsRemaining: hasCredits ? activation.attemptCreditsRemaining : null,
  };
}

/**
 * Maps an attempts/{id} document snapshot to the plain shape this module
 * and status.js's history list work with — same one-shared-mapping
 * rationale as `mapActivationDoc`.
 *
 * @param {import('firebase/firestore').DocumentSnapshot} docSnapshot
 * @returns {{attemptId: string, [key: string]: unknown}}
 */
export function mapAttemptDoc(docSnapshot) {
  return { attemptId: docSnapshot.id, ...docSnapshot.data() };
}

/**
 * Loads the signed-in candidate's own completed Attempts for one Track,
 * newest first — the "previous tries" history a candidate can revisit and
 * compare scores across (Story: attempt history). Scoped to `status ==
 * 'completed'` only: an `in_progress` Attempt isn't a "previous try" yet,
 * and exam.js/exam-core.js already own resuming it.
 *
 * The `where('candidateUid', '==', uid)` clause is also what authorizes
 * this as a Security-Rules-legal query (firestore.rules' attempts read
 * rule checks exactly that field) — same pattern exam-core.js's own
 * in-progress-Attempt lookup query relies on.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid
 * @param {string} trackId
 * @returns {Promise<Array<{attemptId: string, submittedAt: unknown, score: {totalPoints: number, maxPoints: number, scaledOutOf20: number}, [key: string]: unknown}>>}
 */
export async function loadCompletedAttempts(db, uid, trackId) {
  const attemptsQuery = query(
    collection(db, 'attempts'),
    where('candidateUid', '==', uid),
    where('trackId', '==', trackId),
    where('status', '==', 'completed'),
    orderBy('submittedAt', 'desc')
  );
  const snapshot = await getDocs(attemptsQuery);
  return snapshot.docs.map(mapAttemptDoc);
}

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  return null;
}
