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
  collectionGroup,
  query,
  where,
  orderBy,
  getDocs,
  doc,
  getDoc,
  setDoc,
  writeBatch,
  updateDoc,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { buildAliasEmail } from './alias.js';
import { httpsCallable } from 'firebase/functions';

const GENERATED_PASSWORD_DIGITS = 8;

/** Uses the idempotent server provisioner so an interrupted request is safe to retry. */
export async function createCandidateAccountSafely({
  functions,
  phone,
  trackId,
  accessWindowEnd,
  attemptCreditsRemaining,
}) {
  const response = await httpsCallable(functions, 'createCandidate')({
    phone,
    trackId,
    accessWindowEndMillis: accessWindowEnd instanceof Date ? accessWindowEnd.getTime() : null,
    attemptCreditsRemaining: attemptCreditsRemaining ?? null,
  });
  return response.data;
}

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

export function buildCandidateTrackRows(tracks, activationsByTrack) {
  return tracks.map((track) => ({
    trackId: track.id,
    track,
    activation: activationsByTrack?.get(track.id) || null,
  }));
}

export function candidateSessionSummary(profile = {}) {
  const label = typeof profile.activeSessionDeviceLabel === 'string'
    ? profile.activeSessionDeviceLabel.trim().slice(0, 80)
    : '';
  let claimedAt = null;
  try {
    const value = profile.activeSessionClaimedAt?.toDate?.() ?? profile.activeSessionClaimedAt;
    if (value) {
      const parsed = value instanceof Date ? value : new Date(value);
      if (Number.isFinite(parsed.getTime())) claimedAt = parsed;
    }
  } catch {}
  return { active: Boolean(label || claimedAt), label, claimedAt };
}

export async function forceCandidateSessionReset(functions, candidateUid, callFunction = httpsCallable) {
  if (typeof candidateUid !== 'string' || !candidateUid.trim()) throw new Error('candidate-uid-required');
  return (await callFunction(functions, 'resetCandidateSession')({ candidateUid: candidateUid.trim() })).data;
}

export async function loadExamLeaderboard(functions, params, callFunction = httpsCallable) {
  return (await callFunction(functions, 'getExamLeaderboard')(params)).data;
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
  // 2026-09-14 (operator request): access is no longer required to be
  // gated by a limit at creation time — an activation with neither
  // accessWindowEnd nor attemptCreditsRemaining is now a fully valid,
  // deliberate choice ("active, unlimited, until turned off"), gated purely
  // by `status` via setActivationStatus below instead of a countdown. Both
  // fields stay available for whoever still wants a window and/or a credit
  // count; neither is required any more.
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
      sessionGeneration: 0,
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
 * Loads every activation document (one per Track) for one specific
 * Candidate — the admin top-up flow's "show the current balance before
 * incrementing it" step (see `computeIncrementedCredits` below). Same query
 * shape as candidate-app/public/status-core.js's own
 * `loadCandidateActivations`; kept as a small intentional duplicate rather
 * than a cross-app import, matching alias.js's own two-copies rationale
 * (AD-7: candidate-app and admin-app are separate deployable units).
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid
 * @returns {Promise<Array<{trackId: string, [key: string]: unknown}>>}
 */
export async function loadCandidateActivations(db, uid) {
  const snapshot = await getDocs(collection(db, 'candidates', uid, 'activations'));
  return snapshot.docs.map((activationDoc) => ({ trackId: activationDoc.id, ...activationDoc.data() }));
}

/**
 * Loads one Candidate's completed-Attempt history across *every* Track,
 * newest first — the admin-side counterpart to candidate-app/public/
 * status-core.js's own `loadCompletedAttempts`, which is scoped to a
 * single Track because a candidate is always looking at one Track's own
 * status card. An admin looking up a candidate by phone has no such
 * per-Track framing yet, so this intentionally has no `trackId` filter —
 * the caller pairs each result's `trackId` with a track-name lookup
 * (`loadTracks`) to display it. Authorized by firestore.rules' `attempts`
 * read rule via its `isAdmin()` branch, same rule candidate-app's
 * `resource.data.candidateUid == request.auth.uid` branch uses for a
 * candidate's own query — Firestore validates a list query's legality
 * against the rule's *query shape*, and `isAdmin()` doesn't depend on which
 * candidateUid is being filtered on, so this is legal for any uid once the
 * signed-in admin custom claim is set (see firestore.rules).
 * `status == 'completed'` only, matching the candidate-facing history: an
 * in-progress Attempt isn't a "previous try" yet, and the topup flow's own
 * `inProgressAttemptId` per-Track hint already covers that state.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid
 * @returns {Promise<Array<{attemptId: string, trackId: string, [key: string]: unknown}>>}
 */
export async function loadCandidateAttemptHistory(db, uid) {
  const attemptsQuery = query(
    collection(db, 'attempts'),
    where('candidateUid', '==', uid),
    where('status', '==', 'completed'),
    orderBy('submittedAt', 'desc')
  );
  const snapshot = await getDocs(attemptsQuery);
  return snapshot.docs.map((attemptDoc) => ({ attemptId: attemptDoc.id, ...attemptDoc.data() }));
}

/**
 * Computes the new absolute `attemptCreditsRemaining` value for a top-up
 * "add N more attempts" action. Pure arithmetic, no Firestore.
 *
 * This exists because the top-up form's credits field is additive ("give
 * this candidate N *more* attempts"), not "set the new total" — the
 * original design took a bare new total directly, which was a real footgun:
 * an admin who didn't already know (or double-check) a candidate's current
 * balance could silently reset it *lower* than intended (e.g. meaning to
 * add 3 attempts to an existing 2, but instead typing "3" and wiping out
 * the 2 the candidate already had left). `activateCandidate` below is
 * unchanged and still just sets whatever absolute number it's given — this
 * function is what the UI calls first to turn "current + N" into that
 * absolute number, after showing the admin the current value so they're
 * never guessing at it.
 *
 * @param {number|null|undefined} currentValue absent/null/undefined (no credits tracked yet) is treated as 0
 * @param {number} delta the number of additional attempts to grant — must already be validated as a non-negative integer by the caller
 * @returns {number}
 */
export function computeIncrementedCredits(currentValue, delta) {
  const base = Number.isInteger(currentValue) ? currentValue : 0;
  return base + delta;
}

/**
 * Loads every Candidate's activation document for one specific Track (the
 * admin-facing "who still has attempts left on this Track" list), via the
 * `collectionGroup(db, 'activations')` query firestore.rules already
 * authorizes for the admin — that rule's own comment notes it was added
 * ahead of time for exactly this "future cross-candidate admin view", which
 * this function is. Each activation is annotated with its owning
 * candidate's uid, derived from the document's own parent path
 * (`candidates/{uid}/activations/{trackId}`), since the uid is not stored
 * as a field on the activation document itself.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} trackId
 * @returns {Promise<Array<{uid: string, trackId: string, [key: string]: unknown}>>}
 */
export async function loadActivationsForTrack(db, trackId) {
  const activationsQuery = query(collectionGroup(db, 'activations'), where('trackId', '==', trackId));
  const snapshot = await getDocs(activationsQuery);
  return snapshot.docs.map((activationDoc) => ({
    uid: activationDoc.ref.parent.parent.id,
    ...activationDoc.data(),
  }));
}

/**
 * Batch-attaches each candidate's `phone` field (candidates/{uid}) onto
 * their own activation record(s) from `loadActivationsForTrack`, so the
 * admin's candidate list can display a phone number instead of a bare uid.
 * One `getDoc` per distinct uid (deduplicated), fetched in parallel — fine
 * at this product's scale (an admin console for a paid exam-prep product,
 * not a mass-user consumer app); revisit with a denormalized `phone` field
 * on the activation document itself if the candidate count ever grows large
 * enough for this to matter.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {Array<{uid: string, [key: string]: unknown}>} activations
 * @returns {Promise<Array<{uid: string, phone: string|null, [key: string]: unknown}>>}
 */
export async function attachCandidatePhones(db, activations) {
  const uniqueUids = [...new Set(activations.map((activation) => activation.uid))];
  const phoneByUid = new Map();
  await Promise.all(
    uniqueUids.map(async (uid) => {
      const candidateSnap = await getDoc(doc(db, 'candidates', uid));
      phoneByUid.set(uid, candidateSnap.exists() ? candidateSnap.data()?.phone ?? null : null);
    })
  );
  return activations.map((activation) => ({ ...activation, phone: phoneByUid.get(activation.uid) ?? null }));
}

/**
 * Activates/tops-up a Candidate-Track pair (FR-3): sets whichever of
 * `accessWindowEnd` / `attemptCreditsRemaining` the admin supplied —
 * independently, matching epics.md's "Access Window only, Attempt Credits
 * only, both, or neither" (2026-09-14: neither is now a valid, deliberate
 * choice too — see setActivationStatus below for the actual on/off switch).
 * The write itself is gated server-side by the admin-only Security Rule
 * (AD-13); this function does not attempt its own authorization check, and
 * a non-admin caller's write is rejected by Firestore regardless of what
 * this function sends.
 *
 * Kept unchanged from Story 1.3 (spec-1-1-1-3's Boundaries): this works
 * identically whether `uid`/`trackId` point at a document
 * createCandidateAccount just created (status already 'active') or at an
 * existing Active Candidate being topped up later — the update rule and
 * this function were never actually about a 'pending' status at all, only
 * about which fields may change. Always sets `status: 'active'` as a side
 * effect, so calling this with neither field set (e.g. from the top-up form
 * with both inputs left blank) is a plain, valid "reactivate" — the same
 * transition setActivationStatus makes explicit.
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
  const update = { status: 'active' };

  if (accessWindowEnd instanceof Date) {
    update.accessWindowEnd = Timestamp.fromDate(accessWindowEnd);
  }
  if (attemptCreditsRemaining !== undefined && attemptCreditsRemaining !== null) {
    update.attemptCreditsRemaining = attemptCreditsRemaining;
  }

  await updateDoc(doc(db, 'candidates', uid, 'activations', trackId), update);
}

/**
 * The admin's manual on/off switch for an already-existing activation
 * (2026-09-14, replacing "let attemptCreditsRemaining reach zero" as the
 * only way to cut a Candidate off): flips `status` between 'active' and
 * 'inactive' and nothing else — accessWindowEnd/attemptCreditsRemaining are
 * left completely untouched either way, so deactivating then reactivating
 * later restores exactly the same window/credit state the Candidate had
 * before, rather than clearing it. Gated server-side by the same admin-only
 * Security Rule as `activateCandidate` (firestore.rules now allow-lists the
 * active<->inactive transition alongside the original pending->active one).
 *
 * Throws if the activation document doesn't exist yet (`updateDoc`'s
 * 'not-found') — there is nothing to turn off/on for a Track the Candidate
 * was never granted in the first place; the caller should offer
 * `createActivationForCandidate` instead in that case, exactly like
 * `activateCandidate`'s own not-found fallback.
 *
 * @param {object} params
 * @param {import('firebase/firestore').Firestore} params.db
 * @param {string} params.uid
 * @param {string} params.trackId
 * @param {boolean} params.active — true to (re)activate, false to deactivate.
 */
export async function setActivationStatus({ db, uid, trackId, active }) {
  await updateDoc(doc(db, 'candidates', uid, 'activations', trackId), {
    status: active ? 'active' : 'inactive',
  });
}

/**
 * Grants an existing Candidate access to a Track they have no activation
 * document for yet (e.g. selling them a second competition later) — the gap
 * `activateCandidate` above deliberately doesn't cover, since its `updateDoc`
 * throws 'not-found' when there's nothing to update. This is a plain `setDoc`
 * of a fresh 'active' activation document, matching the exact same shape
 * `createCandidateAccount`'s batch write already produces for a brand-new
 * candidate's first Track — same firestore.rules `create` rule authorizes
 * it, since that rule was never scoped to "only inside this one batch flow".
 *
 * Neither `accessWindowEnd` nor `attemptCreditsRemaining` is required
 * (2026-09-14) — an activation with neither is a valid "active, unlimited,
 * until turned off via setActivationStatus" grant, same as
 * `createCandidateAccount`.
 *
 * @param {object} params
 * @param {import('firebase/firestore').Firestore} params.db
 * @param {string} params.uid
 * @param {string} params.trackId
 * @param {Date} [params.accessWindowEnd]
 * @param {number} [params.attemptCreditsRemaining]
 */
export async function createActivationForCandidate({
  db,
  uid,
  trackId,
  accessWindowEnd,
  attemptCreditsRemaining,
}) {
  const activationData = { trackId, status: 'active', createdAt: serverTimestamp() };
  if (accessWindowEnd instanceof Date) {
    activationData.accessWindowEnd = Timestamp.fromDate(accessWindowEnd);
  }
  if (attemptCreditsRemaining !== undefined && attemptCreditsRemaining !== null) {
    activationData.attemptCreditsRemaining = attemptCreditsRemaining;
  }

  await setDoc(doc(db, 'candidates', uid, 'activations', trackId), activationData);
}

/**
 * Flips a Track's own `published` field — the admin console's "activate/
 * deactivate a track" control (operator request, 2026-09-21). This is
 * distinct from `setActivationStatus` above: that one is per-candidate,
 * per-track ("can *this* candidate use *this* track"); this one is the
 * Track's own public-discoverability switch — whether it shows up in
 * candidate-app's public trial picker / published-track listings at all
 * (firestore.rules' `allow list` on `tracks/{trackId}` gates exactly on this
 * field). Unpublishing a track does *not* revoke any candidate's existing
 * activation on it — an already-activated candidate can still resume/take
 * an attempt on an unpublished track exactly as before; this only removes it
 * from public discovery. Gated server-side by firestore.rules' own narrow
 * `tracks/{trackId}` update rule (admin-only, `published` is the only field
 * this write may ever touch) — this function sends nothing else.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} trackId
 * @param {boolean} published
 */
export async function setTrackPublished(db, trackId, published) {
  await updateDoc(doc(db, 'tracks', trackId), { published });
}

/**
 * Sums every daily counter doc in the `analytics` collection (candidate-app's
 * index.html writes one per UTC day via `recordVisit`, see status.js) into a
 * total-visits count, plus today's own count called out separately — the
 * admin dashboard's "visits" number (operator request, 2026-09-21). Reads
 * the whole collection rather than a single aggregate doc: at this
 * product's scale (a handful of docs per year of operation) a full collection
 * read is cheap, and it avoids a second write path (a running total doc)
 * that could drift out of sync with the per-day docs if a write ever
 * partially failed. Returns `{ total: 0, today: 0 }` (never throws) if the
 * collection is empty or a doc has a malformed `count` — a broken vanity
 * metric must never block the rest of the admin dashboard from rendering.
 *
 * @param {import('firebase/firestore').Firestore} db
 * @returns {Promise<{total: number, today: number}>}
 */
export async function loadVisitStats(db) {
  const snapshot = await getDocs(collection(db, 'analytics'));
  const todayId = new Date().toISOString().slice(0, 10);
  let total = 0;
  let today = 0;
  snapshot.forEach((analyticsDoc) => {
    const count = analyticsDoc.data()?.count;
    if (!Number.isFinite(count)) return;
    total += count;
    if (analyticsDoc.id === todayId) today = count;
  });
  return { total, today };
}

/**
 * Counts distinct Candidates who are currently "active" on at least one
 * Track — the admin dashboard's "active students" number (operator request,
 * 2026-09-21): status=='active' *and* not past any `accessWindowEnd` it may
 * have (an activation whose window already lapsed is not usably active,
 * even though nothing has flipped its `status` field yet — same "active but
 * expired" distinction candidate-app's own status-core.js `classifyActivation`
 * makes). One candidate activated on several Tracks counts once, not once
 * per Track — this answers "how many people can currently use the product",
 * not "how many activation documents exist".
 *
 * Uses the same `collectionGroup(db, 'activations')` read
 * `loadActivationsForTrack` already relies on (firestore.rules' matching
 * `allow read: if isAdmin();` rule was added with exactly this kind of
 * cross-candidate admin view in mind) — filtered to `status == 'active'`
 * server-side, then the access-window check applied client-side (Firestore
 * can't combine an equality filter on `status` with a range filter on a
 * field that may be entirely absent on some documents in the same query).
 *
 * @param {import('firebase/firestore').Firestore} db
 * @returns {Promise<number>}
 */
export async function countActiveCandidates(db) {
  const activeQuery = query(collectionGroup(db, 'activations'), where('status', '==', 'active'));
  const snapshot = await getDocs(activeQuery);
  const now = Date.now();
  const activeUids = new Set();
  snapshot.forEach((activationDoc) => {
    const data = activationDoc.data();
    const windowEnd = typeof data.accessWindowEnd?.toMillis === 'function' ? data.accessWindowEnd.toMillis() : null;
    if (windowEnd !== null && windowEnd <= now) return;
    activeUids.add(activationDoc.ref.parent.parent.id);
  });
  return activeUids.size;
}
