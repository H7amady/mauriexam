// Pure admin business logic (FR-1, FR-3), extracted out of admin.js so it
// has no top-level DOM dependency and can be exercised directly by the
// automated test suite (test/activation.test.mjs) — same pattern as
// candidate-app/public/status-core.js.
//
// Zone A only (AD-1, AD-10): both createCandidateAccount and
// activateCandidate are direct client SDK -> Firestore writes, gated by the
// admin-only Security Rules (AD-13) — no Cloud Function is involved. This
// file performs no authorization check of its own; the Security Rules are
// the actual enforcement point, exactly as intended.
//
// Imports use bare specifiers ("firebase/firestore", "firebase/auth") so
// this file resolves two different ways without a bundler, exactly like
// status-core.js: in the browser via the import map declared in index.html,
// and in Node via the `firebase` npm package's native subpath exports.

import { createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  collection,
  query,
  where,
  getDocs,
  doc,
  writeBatch,
  updateDoc,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { buildAliasEmail } from './alias.js';

const GENERATED_PASSWORD_DIGITS = 8;

/**
 * Generates a system password for a newly-created Candidate account. This is
 * a simple random digit string (Design Notes) — it is relayed manually by
 * the admin over a side channel (in person, phone call), not a
 * security-load-bearing secret transport; Firebase Auth's own
 * password-strength/uniqueness enforcement still applies on top of this.
 * Prefers crypto.getRandomValues where available (browsers, modern Node);
 * falls back to Math.random otherwise so this still runs in any environment.
 */
function generatePassword() {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const digits = new Uint32Array(GENERATED_PASSWORD_DIGITS);
    cryptoObj.getRandomValues(digits);
    return Array.from(digits, (n) => n % 10).join('');
  }
  let password = '';
  for (let i = 0; i < GENERATED_PASSWORD_DIGITS; i += 1) {
    password += Math.floor(Math.random() * 10);
  }
  return password;
}

/**
 * Loads every Track (FR-1's Create Candidate form / FR-3's top-up form Track
 * selects). Unlike the retired candidate-facing registration flow, this is
 * not filtered to `published == true` — the admin is a trusted operator who
 * may reasonably want to create/manage a Candidate's access on a Track that
 * isn't yet publicly visible to Candidates (Epic 2's readiness gate, AD-6,
 * is a Candidate-catalog-visibility concern, not an admin-capability one).
 *
 * @param {import('firebase/firestore').Firestore} db
 * @returns {Promise<Array<{id: string, [key: string]: unknown}>>}
 */
export async function loadTracks(db) {
  const snapshot = await getDocs(collection(db, 'tracks'));
  return snapshot.docs.map((trackDoc) => ({ id: trackDoc.id, ...trackDoc.data() }));
}

/**
 * Creates a new, already-Active Candidate account (FR-1, AD-11, AD-13,
 * AD-15) in one admin-console action:
 *
 *  1. Builds the phone-to-email-alias (AD-11) and a system-generated
 *     password.
 *  2. Creates the Firebase Auth account via the throwaway secondary App
 *     instance's Auth (`provisioningAuth`, AD-15) — never the admin's own
 *     `auth` — so the admin's own session is never hijacked. Firebase
 *     Auth's native email-uniqueness constraint is what rejects a duplicate
 *     phone number here; if this throws, no Firestore write is ever
 *     attempted (I/O matrix: "no partial writes").
 *  3. Writes `candidates/{uid}` and the *fully-formed* `active`
 *     `activations/{trackId}` document — status plus whichever of
 *     accessWindowEnd/attemptCreditsRemaining the admin supplied — in a
 *     single `writeBatch().commit()` via the *primary* (admin-authenticated)
 *     `db`. Firestore batches are atomic (all-or-nothing), so there is no
 *     partial-write window where a candidate's own status listener could
 *     ever observe "active with no limits at all", and no orphaned-document
 *     case to clean up beyond the whole batch failing outright (handled by
 *     the Auth rollback below). This replaced an earlier two-step
 *     create-then-`activateCandidate`-update design specifically to close
 *     that window — see the admin-only `create` rule in firestore.rules,
 *     which now allow-lists accessWindowEnd/attemptCreditsRemaining as
 *     optional creation-time fields (same type/range guards as the existing
 *     top-up `update` rule) to make this possible.
 *
 * If the batch fails, the Auth account created in step 2 is rolled back
 * (deleted) so a retry with the same phone number isn't blocked by an
 * orphaned account with no profile — same rollback rationale the retired
 * self-registration flow used.
 *
 * @param {object} params
 * @param {import('firebase/auth').Auth} params.auth primary (admin) Auth instance — accepted for
 *   signature symmetry with `db` (every call site already has both on hand
 *   together) and reserved for any future admin-identity-aware behavior in
 *   this flow (e.g. recording which admin created the account); not read
 *   today, since the admin claim enforcement itself happens Firestore-side
 *   via `db`'s own auth context, not by this function inspecting `auth`.
 * @param {import('firebase/auth').Auth} params.provisioningAuth secondary app instance's Auth (AD-15)
 * @param {import('firebase/firestore').Firestore} params.db primary (admin) Firestore instance
 * @param {string} params.phone
 * @param {string} params.trackId
 * @param {Date} [params.accessWindowEnd]
 * @param {number} [params.attemptCreditsRemaining]
 * @returns {Promise<{uid: string, phone: string, password: string}>}
 */
export async function createCandidateAccount({
  auth,
  provisioningAuth,
  db,
  phone,
  trackId,
  accessWindowEnd,
  attemptCreditsRemaining,
}) {
  // Validated before any Auth/Firestore call at all (I/O matrix: "Neither
  // limit supplied ... rejected client-side before any write"), matching
  // activateCandidate's own guard's business rule below — duplicated rather
  // than shared because activateCandidate is kept as-is (Story 1.3,
  // unmodified) and this check must run *before* the Auth account is ever
  // created, not after.
  if (
    (accessWindowEnd === undefined || accessWindowEnd === null) &&
    (attemptCreditsRemaining === undefined || attemptCreditsRemaining === null)
  ) {
    throw new Error(
      'createCandidateAccount requires at least one of accessWindowEnd or attemptCreditsRemaining.'
    );
  }

  const aliasEmail = buildAliasEmail(phone);
  const password = generatePassword();

  const credential = await createUserWithEmailAndPassword(provisioningAuth, aliasEmail, password);
  const uid = credential.user.uid;

  try {
    const activationData = { trackId, status: 'active', createdAt: serverTimestamp() };
    if (accessWindowEnd instanceof Date) {
      activationData.accessWindowEnd = Timestamp.fromDate(accessWindowEnd);
    }
    if (attemptCreditsRemaining !== undefined && attemptCreditsRemaining !== null) {
      activationData.attemptCreditsRemaining = attemptCreditsRemaining;
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'candidates', uid), {
      phone,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'candidates', uid, 'activations', trackId), activationData);
    await batch.commit();
  } catch (writeError) {
    try {
      await credential.user.delete();
    } catch (rollbackError) {
      console.error(
        `createCandidateAccount: failed to roll back orphaned Auth account uid=${uid} after a Firestore write failure`,
        { originalError: writeError, rollbackError }
      );
    }
    throw writeError;
  } finally {
    // The secondary app instance's Auth session is reused across calls
    // (see firebase-config.js's provisioningAuth) but signed out after every
    // use so no stray Candidate session lingers on it, regardless of whether
    // the Firestore batch above succeeded.
    try {
      await signOut(provisioningAuth);
    } catch {
      // Nothing meaningful to sign out of if createUserWithEmailAndPassword
      // itself never got this far — not worth surfacing.
    }
  }

  return { uid, phone, password };
}

/**
 * Looks up an existing Candidate by phone number (FR-3's top-up flow: "a
 * lookup-by-phone ... feeding into activateCandidate"). Matches the `phone`
 * field exactly as stored (the same literal string the admin typed at
 * creation time) — this is an internal admin tool, not a public search.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} phone
 * @returns {Promise<{uid: string, phone: string, [key: string]: unknown}|null>}
 */
export async function findCandidateByPhone(db, phone) {
  const candidatesQuery = query(collection(db, 'candidates'), where('phone', '==', phone));
  const snapshot = await getDocs(candidatesQuery);
  if (snapshot.empty) return null;
  const candidateDoc = snapshot.docs[0];
  return { uid: candidateDoc.id, ...candidateDoc.data() };
}

/**
 * Activates/tops-up a Candidate-Track pair (FR-3): sets whichever of
 * `accessWindowEnd` / `attemptCreditsRemaining` the admin supplied —
 * independently, matching epics.md's "Access Window only, Attempt Credits
 * only, or both". The write itself is gated server-side by the admin-only
 * Security Rule (AD-13); this function does not attempt its own
 * authorization check, and a non-admin caller's write is rejected by
 * Firestore regardless of what this function sends.
 *
 * Kept unchanged from Story 1.3 (spec-1-1-1-3's Boundaries): this works
 * identically whether `uid`/`trackId` point at a document
 * createCandidateAccount just created (status already 'active') or at an
 * existing Active Candidate being topped up later — the update rule and
 * this function were never actually about a 'pending' status at all, only
 * about which fields may change.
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
