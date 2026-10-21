// Pure status-view business logic (FR-4), extracted out of status.js so it
// has no top-level DOM dependency and can be exercised directly by the
// automated test suite (test/activation.test.mjs) — same split as
// admin-core.js for FR-1/FR-3.
//
// Zone A only (AD-1): reading the signed-in candidate's own activations is
// a direct client SDK -> Firestore read under Security Rules (isOwner).

import { collection, getDocs, getDocsFromServer, query, where } from 'firebase/firestore';
import { compareCompletedAttempts } from './bank-coverage.js';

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
 * Classifies a single activation document into one of the six FR-4
 * display states (I/O & Edge-Case Matrix):
 *
 *  - 'in_progress' — the candidate already has an unfinished Attempt for
 *                     this Track (`inProgressAttemptId` is set). Takes
 *                     precedence over every other state below, including
 *                     'pending'/'inactive' and a crossed window/credits
 *                     limit — see rationale in the block comment further
 *                     down.
 *  - 'inactive'  — status is exactly 'inactive': the admin manually cut off
 *                  a Candidate who *was* active (2026-09-14 — the operator's
 *                  own on/off switch for access, independent of and not
 *                  requiring either limit below; see setActivationStatus in
 *                  admin-core.js). Distinct from 'pending' (which means
 *                  "never activated yet") so the Candidate sees an accurate
 *                  message rather than being told their account was never
 *                  set up at all.
 *  - 'pending'   — status isn't 'active' (or 'inactive') yet (and there's no
 *                  in-progress Attempt).
 *  - 'active'    — status is 'active' and neither limit (if set) is crossed.
 *  - 'expired'   — status is 'active' but accessWindowEnd is at or before now
 *                  (the exact boundary instant counts as expired, not active).
 *  - 'exhausted' — status is 'active' but attemptCreditsRemaining is 0.
 *
 * accessWindowEnd and attemptCreditsRemaining are independent, optional
 * limits (per epics.md: "an Access Window only, Attempt Credits only, or
 * both, or neither") — a limit that was never set is treated as "no limit on
 * that axis", not as already-expired/exhausted; an activation with neither
 * limit set relies solely on status (active/inactive) to gate access. If
 * both limits are set and crossed, 'expired' (the access-window reason)
 * takes precedence, since a closed access window is the more fundamental
 * reason no new Attempt can start.
 *
 * @param {{status?: string, accessWindowEnd?: unknown, attemptCreditsRemaining?: unknown, inProgressAttemptId?: string|null}} activation
 * @param {Date} [now]
 */
export function classifyActivation(activation, now = new Date()) {
  // Bug this fixes: exam-core.js's startOrResumeAttempt decrements
  // attemptCreditsRemaining (and can leave accessWindowEnd in the past by
  // the time the candidate returns) the moment an Attempt *starts*, not
  // when it's submitted. Without this check running first, a candidate who
  // starts an Attempt and closes the tab before finishing — with their last
  // credit, or right as their window closes — would come back to this page
  // and see 'exhausted'/'expired' with no link back into their own
  // still-fully-resumable-at-the-URL-level Attempt (exam.js's
  // startOrResumeAttempt never re-checks window/credits on resume, only on
  // a genuinely *new* Attempt) — stranding them outside the exam they
  // legitimately already started and already paid a credit for. So: an
  // in-progress Attempt always wins here, even over 'pending' (an admin
  // could in principle flip status back off mid-Attempt; the Attempt is
  // still just as resumable regardless, since exam.js's fast-path resume
  // doesn't check status either).
  if (activation?.inProgressAttemptId) {
    return { state: 'in_progress', inProgressAttemptId: activation.inProgressAttemptId };
  }

  if (activation?.status === 'inactive') {
    return { state: 'inactive' };
  }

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
 * Sort locally so legacy documents lacking submittedAt remain included.
 * New draws require server confirmation; pending local writes never count.
 * One query per new draw, reused to build all category priorities. Read cost
 * grows with completed history; no persistent cache can safely replace it.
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
export async function loadCompletedAttempts(db, uid, trackId, { requireServer = false } = {}) {
  const attemptsQuery = query(
    collection(db, 'attempts'),
    where('candidateUid', '==', uid),
    where('trackId', '==', trackId),
    where('status', '==', 'completed')
  );
  const snapshot = await (requireServer ? getDocsFromServer : getDocs)(attemptsQuery);
  return snapshot.docs.filter(doc => !doc.metadata.hasPendingWrites).map(mapAttemptDoc).sort((a, b) => compareCompletedAttempts(b, a));
}

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  return null;
}
