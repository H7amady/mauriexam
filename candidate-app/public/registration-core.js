// Pure registration business logic (FR-1), extracted out of register.js so
// it has no top-level DOM dependency and can be exercised directly by the
// automated test suite (test/registration.test.mjs), not just re-implemented
// by hand there — a real bug here (wrong field, wrong write order, broken
// rollback) now shows up as a failing test.
//
// Imports use bare specifiers ("firebase/auth", "firebase/firestore") so
// this file resolves two different ways without a bundler (AD-8): in the
// browser via the import map declared in index.html (pointing these
// specifiers at the gstatic.com CDN builds), and in Node via the `firebase`
// npm package's native subpath exports.
//
// Zone A only (AD-1) — this is a direct client SDK -> Firestore write under
// Security Rules; nothing here touches secrets, scoring, or an Attempt
// state machine, so no Cloud Function is involved.

import { createUserWithEmailAndPassword } from 'firebase/auth';
import {
  collection,
  query,
  where,
  getDocs,
  doc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { buildAliasEmail } from './alias.js';

/**
 * Fetches the published Tracks a candidate may register for. Unpublished
 * (draft) Tracks are filtered out server-side by the query itself, not just
 * hidden in the UI, so they never reach the client at all.
 *
 * Returns an array of { id, ...data } objects.
 */
export async function loadTracks(db) {
  const tracksQuery = query(collection(db, 'tracks'), where('published', '==', true));
  const snapshot = await getDocs(tracksQuery);
  return snapshot.docs.map((trackDoc) => ({ id: trackDoc.id, ...trackDoc.data() }));
}

/**
 * Registers a new candidate: creates the Auth alias account (AD-11), then
 * writes the candidate's profile and a Pending activation entry to
 * Firestore in one batch.
 *
 * @param {object} params
 * @param {import('firebase/auth').Auth} params.auth
 * @param {import('firebase/firestore').Firestore} params.db
 * @param {string} params.phone
 * @param {string} params.password
 * @param {string} params.trackId
 * @returns {Promise<string>} the new candidate's uid
 */
export async function registerCandidate({ auth, db, phone, password, trackId }) {
  const aliasEmail = buildAliasEmail(phone);

  // Auth account creation first: Firebase Auth's native email-uniqueness
  // constraint is what rejects a duplicate phone number (AD-11) — if this
  // throws, no Firestore write is ever attempted (I/O matrix: "no partial
  // writes").
  const credential = await createUserWithEmailAndPassword(auth, aliasEmail, password);
  const uid = credential.user.uid;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'candidates', uid), {
      phone,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'candidates', uid, 'activations', trackId), {
      trackId,
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (firestoreError) {
    // The Auth account exists but the profile/activation didn't get
    // written — roll back the Auth account so a retry with the same phone
    // number isn't blocked by an orphaned account with no profile. If the
    // rollback itself fails, surface that loudly instead of swallowing it:
    // an orphaned Auth account is otherwise an invisible support problem.
    try {
      await credential.user.delete();
    } catch (rollbackError) {
      console.error(
        `registerCandidate: failed to roll back orphaned Auth account uid=${uid} after a Firestore write failure`,
        { originalError: firestoreError, rollbackError }
      );
    }
    throw firestoreError;
  }

  return uid;
}
