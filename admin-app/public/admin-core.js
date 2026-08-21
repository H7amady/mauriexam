// Pure admin business logic (FR-3), extracted out of admin.js so it has no
// top-level DOM dependency and can be exercised directly by the automated
// test suite (test/activation.test.mjs) — same pattern as
// candidate-app/public/registration-core.js for FR-1.
//
// Zone A only (AD-1, AD-10): activation is a direct client SDK -> Firestore
// write, gated by the admin-only Security Rule (AD-13) — no Cloud Function
// is involved. This file performs no authorization check of its own; the
// Security Rule is the actual enforcement point, exactly as intended.
//
// Imports use bare specifiers ("firebase/firestore") so this file resolves
// two different ways without a bundler, exactly like registration-core.js:
// in the browser via the import map declared in index.html, and in Node
// via the `firebase` npm package's native subpath exports.

import {
  collectionGroup,
  query,
  where,
  getDocs,
  getDoc,
  doc,
  updateDoc,
  Timestamp,
} from 'firebase/firestore';

/**
 * Loads every Pending Candidate-Track activation across all candidates
 * (FR-3), via a Firestore collectionGroup query rather than a denormalized
 * top-level collection (Design Notes) — filtered server-side by
 * `status == 'pending'`, and joined with each candidate's phone number for
 * display.
 *
 * Story 1.2 (payment reference submission) is a separate story and is not
 * guaranteed to exist yet on any given activation document; `paymentReference`
 * is surfaced only if present, never assumed.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @returns {Promise<Array<{
 *   uid: string,
 *   trackId: string,
 *   status: string,
 *   phone: string|null,
 *   paymentReference: unknown,
 *   createdAt: unknown,
 * }>>}
 */
export async function loadPendingActivations(db) {
  const pendingQuery = query(collectionGroup(db, 'activations'), where('status', '==', 'pending'));
  const snapshot = await getDocs(pendingQuery);

  const rows = await Promise.all(
    snapshot.docs.map(async (activationDoc) => {
      const data = activationDoc.data();
      const candidateRef = activationDoc.ref.parent.parent;

      // A collectionGroup(db, 'activations') match is always expected to be
      // nested exactly two levels under a candidates/{uid} document per the
      // current schema, so .parent.parent should never be null in practice
      // — but a query result should never be able to crash the whole list
      // (and fail every OTHER row's Promise.all) on a shape assumption. If
      // it's ever missing, drop just this one row instead.
      if (!candidateRef) {
        return null;
      }
      const uid = candidateRef.id;

      let phone = null;
      try {
        const candidateSnap = await getDoc(candidateRef);
        phone = candidateSnap.exists() ? candidateSnap.data().phone ?? null : null;
      } catch {
        // The admin-only read rule on candidates/{uid} should always allow
        // this; if it ever fails for one row, don't let it break the whole
        // list — just show that row without a phone number.
        phone = null;
      }

      return {
        uid,
        trackId: data.trackId,
        status: data.status,
        phone,
        paymentReference: data.paymentReference ?? null,
        createdAt: data.createdAt ?? null,
      };
    })
  );

  return rows.filter((row) => row !== null);
}

/**
 * Activates a Pending Candidate-Track pair (FR-3): transitions `status` to
 * 'active' and sets whichever of `accessWindowEnd` / `attemptCreditsRemaining`
 * the admin supplied — independently, matching epics.md's "Access Window
 * only, Attempt Credits only, or both". The write itself is gated
 * server-side by the admin-only Security Rule (AD-13); this function does
 * not attempt its own authorization check, and a non-admin caller's write
 * is rejected by Firestore regardless of what this function sends.
 *
 * Throws (before any Firestore call) if neither `accessWindowEnd` nor
 * `attemptCreditsRemaining` is supplied — an activation that sets nothing
 * is never a meaningful admin action, and this check must live here rather
 * than only in the DOM handler so any caller (UI, script, test) gets it for
 * free.
 *
 * @param {object} params
 * @param {import('firebase/firestore').Firestore} params.db
 * @param {string} params.uid
 * @param {string} params.trackId
 * @param {Date} [params.accessWindowEnd]
 * @param {number} [params.attemptCreditsRemaining]
 */
export async function activateCandidate({
  db,
  uid,
  trackId,
  accessWindowEnd,
  attemptCreditsRemaining,
}) {
  if (
    (accessWindowEnd === undefined || accessWindowEnd === null) &&
    (attemptCreditsRemaining === undefined || attemptCreditsRemaining === null)
  ) {
    throw new Error(
      'activateCandidate requires at least one of accessWindowEnd or attemptCreditsRemaining.'
    );
  }

  const update = { status: 'active' };

  if (accessWindowEnd instanceof Date) {
    update.accessWindowEnd = Timestamp.fromDate(accessWindowEnd);
  }
  if (attemptCreditsRemaining !== undefined && attemptCreditsRemaining !== null) {
    update.attemptCreditsRemaining = attemptCreditsRemaining;
  }

  await updateDoc(doc(db, 'candidates', uid, 'activations', trackId), update);
}
