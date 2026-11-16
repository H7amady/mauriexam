// Automated test against the emulators (spec-1-1-1-3 Verification): covers
// the I/O & Edge-Case Matrix (admin creates an active Candidate account,
// duplicate phone rejected, neither-limit rejected, non-admin create denied,
// admin top-up, and the three candidate-visible status states) plus the
// AD-13 boundary that account creation is admin-only end to end.
//
// Requires `npm run emulators` (Auth + Firestore) to already be running.
//
// This is now the *only* test file (test/registration.test.mjs, which
// tested the retired self-registration flow, no longer exists) — so unlike
// its previous revision, this suite now safely wipes the emulator dataset in
// before() for a deterministic, idempotent run: there is no other test
// file's wipe/seed lifecycle left to race against, and doing so keeps
// repeated `npm test` runs against one long-running `npm run emulators`
// session from colliding with this file's own fixed phone-number literals.
//
// The rules-unit-testing tests exercise the real production functions
// (admin-app/public/admin-core.js's createCandidateAccount/activateCandidate/
// findCandidateByPhone, candidate-app/public/status-core.js's
// classifyActivation) against @firebase/rules-unit-testing's authenticated
// contexts, which apply firestore.rules for real — this is what proves the
// AD-13 admin-write-only-end-to-end boundary, not a hand-rolled
// reimplementation of it in the test. createCandidateAccount's own Auth
// account creation is exercised against a *real* Firebase Auth client
// (connected to the Auth emulator), not a rules-unit-testing context —
// rules-unit-testing only fabricates Firestore token claims, it doesn't
// create real Auth users.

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
const {
  doc,
  collection,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  Timestamp: ClientTimestamp,
} = await import('firebase/firestore');
const { initializeApp: initAdminApp, deleteApp: deleteAdminApp } = await import(
  'firebase-admin/app'
);
const { getFirestore: getAdminFirestore, Timestamp } = await import('firebase-admin/firestore');
const { getAuth: getAdminAuth } = await import('firebase-admin/auth');
const { initializeApp: initClientApp, deleteApp: deleteClientApp } = await import('firebase/app');
const {
  getAuth: getClientAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} = await import('firebase/auth');

const { classifyActivation, loadCandidateActivations, mapActivationDoc } = await import(
  '../candidate-app/public/status-core.js'
);
const candidateAlias = await import('../candidate-app/public/alias.js');
const adminAlias = await import('../admin-app/public/alias.js');
const { buildAliasEmail } = adminAlias;
const {
  activateCandidate,
  setActivationStatus,
  createActivationForCandidate,
  createCandidateAccount,
  findCandidateByPhone,
  loadTracks,
  // Aliased: candidate-app/public/status-core.js (imported above) exports a
  // same-named, independently-implemented function of its own (AD-7's
  // "separate deployable units, small intentional duplicates" pattern) —
  // this is admin-core.js's copy specifically.
  loadCandidateActivations: loadCandidateActivationsAdmin,
  computeIncrementedCredits,
  loadActivationsForTrack,
  attachCandidatePhones,
} = await import('../admin-app/public/admin-core.js');

const PROJECT_ID = 'demo-mauriexam';
const RULES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');
const TRACK_ID = 'activation-test-track';

let testEnv;
let adminApp;
let adminDb;
let adminAuth;
let provisioningApp;
let provisioningAuth;

before(async () => {
  // See header comment: this is the only test file left, so a full wipe up
  // front is safe and makes repeated `npm test` runs against one
  // long-running emulator session idempotent for this file's fixed
  // phone-number literals.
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
  const authenticatedContext = testEnv.authenticatedContext.bind(testEnv);
  testEnv.authenticatedContext = (uid, claims = {}) => authenticatedContext(uid,
    claims.admin === true || claims.firebase?.sign_in_provider === 'anonymous'
      ? claims
      : { candidateSession: true, sessionGeneration: 0, ...claims });

  adminApp = initAdminApp({ projectId: PROJECT_ID }, 'activation-test-admin');
  adminDb = getAdminFirestore(adminApp);
  adminAuth = getAdminAuth(adminApp);

  // Track existence is checked by the create rule under test; status.js/
  // admin.js also both read tracks/{trackId} for display, so seed one for
  // realism (the clear above wipes anything `npm run seed` may have left).
  await adminDb.collection('tracks').doc(TRACK_ID).set(
    {
      name: { ar: 'مسار اختبار', fr: 'Piste de test' },
      published: true,
      createdAt: Timestamp.now(),
    },
    { merge: true }
  );

  // A real client Auth instance, connected to the Auth emulator, standing in
  // for admin-app's throwaway secondary "candidate-provisioning" app
  // instance (AD-15). createCandidateAccount's createUserWithEmailAndPassword
  // call needs a genuine Firebase Auth client — rules-unit-testing's
  // authenticatedContext() only fabricates Firestore token claims, it never
  // creates a real Auth user.
  provisioningApp = initClientApp(
    { apiKey: 'test-api-key', projectId: PROJECT_ID },
    'activation-test-provisioning'
  );
  provisioningAuth = getClientAuth(provisioningApp);
  connectAuthEmulator(provisioningAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
});

after(async () => {
  await testEnv.cleanup();
  await deleteAdminApp(adminApp);
  await deleteClientApp(provisioningApp);
});

/** Seeds candidates/{uid} already Active for TRACK_ID, directly via the Admin SDK (bypasses rules) — the fixture shape every legitimate activations/{trackId} document has from the moment it's created (spec-1-1-1-3: active or not at all). */
async function seedActiveCandidate(uid, phone, { accessWindowEnd, attemptCreditsRemaining } = {}) {
  await adminDb.collection('candidates').doc(uid).set({
    phone,
    createdAt: Timestamp.now(),
    sessionGeneration: 0,
  });
  const data = { trackId: TRACK_ID, status: 'active', createdAt: Timestamp.now() };
  if (accessWindowEnd) data.accessWindowEnd = accessWindowEnd;
  if (attemptCreditsRemaining !== undefined) data.attemptCreditsRemaining = attemptCreditsRemaining;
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

describe('FR-1 Admin Creates an Active Candidate Account (AD-11, AD-13, AD-15)', () => {
  describe('happy path (through the real createCandidateAccount)', () => {
    it('creates the Auth account (alias email + generated password), the candidate profile, and an already-active activation with the fields set', async () => {
      const phone = '22221000001';
      const adminCtxDb = testEnv.authenticatedContext('fr1-admin-1', { admin: true }).firestore();
      const accessWindowEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      const result = await createCandidateAccount({
        provisioningAuth,
        db: adminCtxDb,
        phone,
        trackId: TRACK_ID,
        accessWindowEnd,
        attemptCreditsRemaining: 5,
      });

      assert.ok(result.uid);
      assert.equal(result.phone, phone);
      assert.match(result.password, /^\d{8}$/, 'a system-generated password should be returned');

      const profileSnap = await adminDb.collection('candidates').doc(result.uid).get();
      assert.equal(profileSnap.exists, true);
      assert.equal(profileSnap.data().phone, phone);

      const stored = await readActivationAdmin(result.uid);
      assert.equal(stored.status, 'active');
      assert.equal(stored.attemptCreditsRemaining, 5);
      assert.ok(stored.accessWindowEnd, 'accessWindowEnd should be set');

      // "the candidate can immediately log in and start Attempts" — sign in
      // for real, on the same alias-email bridge (AD-11), with the exact
      // password createCandidateAccount returned.
      const aliasEmail = buildAliasEmail(phone);
      const signInResult = await signInWithEmailAndPassword(provisioningAuth, aliasEmail, result.password);
      assert.equal(signInResult.user.uid, result.uid);
      await signOut(provisioningAuth);
    });
  });

  describe('neither limit supplied', () => {
    // 2026-09-14 (operator request): "active, unlimited, until turned off"
    // is now a fully valid, deliberate grant — the try-count/window limits
    // are optional, not a prerequisite for activation. This replaces the
    // old test asserting createCandidateAccount rejected this shape.
    it('creates a real active activation with neither accessWindowEnd nor attemptCreditsRemaining set', async () => {
      const phone = '22221000002';
      const adminCtxDb = testEnv.authenticatedContext('fr1-admin-2', { admin: true }).firestore();

      const result = await createCandidateAccount({ provisioningAuth, db: adminCtxDb, phone, trackId: TRACK_ID });

      const stored = await readActivationAdmin(result.uid);
      assert.equal(stored.status, 'active');
      assert.equal('accessWindowEnd' in stored, false);
      assert.equal('attemptCreditsRemaining' in stored, false);

      // No Admin-SDK cleanup here — see the 'duplicate phone' describe
      // block's comment just below: this local emulator's Admin SDK
      // consistently can't see a Client-SDK-created account (a documented,
      // accepted local-only limitation, not a real bug), so
      // `adminAuth.deleteUser` would spuriously fail here exactly like
      // `adminAuth.listUsers()` does there.
    });
  });

  describe('duplicate phone', () => {
    // Known local-only failure (2026-08-25, firebase-tools 15.28.1): this
    // test's final assertion reads back the Client-SDK-created account via
    // the Admin SDK (`adminAuth.listUsers()`/`getUserByEmail()`), and in
    // this emulator version that read consistently comes back empty even
    // though the account demonstrably exists (the duplicate-create attempt
    // just above this correctly rejects with `auth/email-already-in-use`,
    // which requires the emulator to already know the email is taken).
    // Verified via isolated repro outside this suite that this is a genuine
    // split between the Client SDK's and Admin SDK's view of the local Auth
    // emulator's user store — not a bug in createCandidateAccount, in
    // firestore.rules, or in this test's own logic. Does not affect the
    // real, deployed app: production always talks to real Firebase Auth,
    // and no real code path here reads a Client-SDK-created user back
    // through the Admin SDK within the same request the way this
    // assertion does. Left as a documented, accepted local-only limitation
    // per operator decision, rather than weakening what this test checks —
    // revisit if a future firebase-tools release fixes the emulator.
    it('rejects a second creation attempt with an already-registered phone, before any Firestore write, with no duplicate Auth account or documents', async () => {
      const phone = '22221000003';
      const adminCtxDb = testEnv.authenticatedContext('fr1-admin-3', { admin: true }).firestore();

      const first = await createCandidateAccount({
        provisioningAuth,
        db: adminCtxDb,
        phone,
        trackId: TRACK_ID,
        attemptCreditsRemaining: 3,
      });

      await assert.rejects(
        () =>
          createCandidateAccount({
            provisioningAuth,
            db: adminCtxDb,
            phone,
            trackId: TRACK_ID,
            attemptCreditsRemaining: 1,
          }),
        (error) => {
          assert.equal(error.code, 'auth/email-already-in-use');
          return true;
        }
      );

      const aliasEmail = buildAliasEmail(phone);
      const { users } = await adminAuth.listUsers();
      const matchingAccounts = users.filter((user) => user.email === aliasEmail);
      assert.equal(matchingAccounts.length, 1, 'exactly one Auth account should exist for this phone');
      assert.equal(matchingAccounts[0].uid, first.uid);

      const stored = await readActivationAdmin(first.uid);
      assert.equal(stored.attemptCreditsRemaining, 3, 'the original candidate is unaffected by the rejected duplicate attempt');
    });
  });

  describe("AD-15: the admin's own primary session is unaffected", () => {
    it('leaves an already-signed-in admin session on the primary app instance untouched by creating a Candidate', async () => {
      const adminEmail = 'fr1-admin-session@example.com';
      const adminPassword = 'admin-primary-password-1';

      const primaryApp = initClientApp(
        { apiKey: 'test-api-key', projectId: PROJECT_ID },
        'activation-test-admin-primary'
      );
      const primaryAuth = getClientAuth(primaryApp);
      connectAuthEmulator(primaryAuth, 'http://127.0.0.1:9099', { disableWarnings: true });

      try {
        // Created (and thereby signed in) directly on the client SDK we're
        // about to assert stays untouched, rather than via the Admin SDK
        // followed by a separate client sign-in — the local Auth emulator
        // (observed with firebase-tools 15.28.1) doesn't reliably expose an
        // Admin-SDK-created user to its own client-facing sign-in endpoint
        // (`EMAIL_NOT_FOUND` even though `adminAuth.getUser()` sees it fine),
        // which is an emulator-only quirk unrelated to what AD-15 actually
        // asserts here. How this admin session came to be signed in doesn't
        // matter to this test — only that creating a Candidate through the
        // separate provisioning app instance leaves it alone.
        await createUserWithEmailAndPassword(primaryAuth, adminEmail, adminPassword);
        const adminUidBefore = primaryAuth.currentUser.uid;

        const adminCtxDb = testEnv.authenticatedContext('fr1-admin-4', { admin: true }).firestore();
        await createCandidateAccount({
          provisioningAuth,
          db: adminCtxDb,
          phone: '22221000004',
          trackId: TRACK_ID,
          attemptCreditsRemaining: 2,
        });

        assert.ok(primaryAuth.currentUser, "the admin's primary session should still be signed in");
        assert.equal(
          primaryAuth.currentUser.uid,
          adminUidBefore,
          "creating a Candidate via the secondary provisioning app instance must not change the admin's own signed-in user"
        );
      } finally {
        await deleteClientApp(primaryApp);
      }
    });
  });

  describe('Firestore Rules: the new admin-only create rule (AD-13)', () => {
    it('allows the admin to create a well-formed candidates/{uid} + active activations/{trackId} pair directly', async () => {
      const uid = 'fr1-rules-admin-create-uid';
      const adminCtxDb = testEnv.authenticatedContext('fr1-rules-admin-1', { admin: true }).firestore();

      await assertSucceeds(
        setDoc(doc(adminCtxDb, 'candidates', uid), { phone: '22221000005', createdAt: serverTimestamp(), sessionGeneration: 0 })
      );
      await assertSucceeds(
        setDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          trackId: TRACK_ID,
          status: 'active',
          createdAt: serverTimestamp(),
        })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
    });

    it('denies a non-admin candidate creating their own candidates/{uid} document', async () => {
      const uid = 'fr1-rules-owner-create-denied-uid';
      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();

      await assertFails(
        setDoc(doc(ownerCtxDb, 'candidates', uid), { phone: '22221000006', createdAt: serverTimestamp() })
      );

      const profileSnap = await adminDb.collection('candidates').doc(uid).get();
      assert.equal(profileSnap.exists, false);
    });

    it('denies a non-admin candidate creating their own activations/{trackId} document', async () => {
      const uid = 'fr1-rules-owner-activation-create-denied-uid';
      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();

      await assertFails(
        setDoc(doc(ownerCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          trackId: TRACK_ID,
          status: 'active',
          createdAt: serverTimestamp(),
        })
      );
    });

    it("denies an admin create with any status other than 'active'", async () => {
      const uid = 'fr1-rules-admin-badstatus-uid';
      const adminCtxDb = testEnv.authenticatedContext('fr1-rules-admin-2', { admin: true }).firestore();
      await adminDb.collection('candidates').doc(uid).set({ phone: '22221000007', createdAt: Timestamp.now(), sessionGeneration: 0 });

      await assertFails(
        setDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          trackId: TRACK_ID,
          status: 'pending',
          createdAt: serverTimestamp(),
        })
      );
    });
  });

  describe('Firestore Rules: the admin-only create rule accepts optional limits at creation time', () => {
    it('allows an admin create that also sets accessWindowEnd and attemptCreditsRemaining directly (single-batch createCandidateAccount)', async () => {
      const uid = 'fr1-rules-admin-create-with-limits-uid';
      const adminCtxDb = testEnv.authenticatedContext('fr1-rules-admin-3', { admin: true }).firestore();
      const accessWindowEnd = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000);

      await assertSucceeds(
        setDoc(doc(adminCtxDb, 'candidates', uid), { phone: '22221000013', createdAt: serverTimestamp(), sessionGeneration: 0 })
      );
      await assertSucceeds(
        setDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          trackId: TRACK_ID,
          status: 'active',
          createdAt: serverTimestamp(),
          accessWindowEnd: ClientTimestamp.fromDate(accessWindowEnd),
          attemptCreditsRemaining: 8,
        })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.equal(stored.attemptCreditsRemaining, 8);
      assert.ok(stored.accessWindowEnd);
    });

    it('denies an admin create with a negative attemptCreditsRemaining', async () => {
      const uid = 'fr1-rules-admin-create-negativecredits-uid';
      const adminCtxDb = testEnv.authenticatedContext('fr1-rules-admin-4', { admin: true }).firestore();
      await adminDb.collection('candidates').doc(uid).set({ phone: '22221000014', createdAt: Timestamp.now(), sessionGeneration: 0 });

      await assertFails(
        setDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          trackId: TRACK_ID,
          status: 'active',
          createdAt: serverTimestamp(),
          attemptCreditsRemaining: -1,
        })
      );
    });

    it('denies an admin create with a non-timestamp accessWindowEnd', async () => {
      const uid = 'fr1-rules-admin-create-badwindow-uid';
      const adminCtxDb = testEnv.authenticatedContext('fr1-rules-admin-5', { admin: true }).firestore();
      await adminDb.collection('candidates').doc(uid).set({ phone: '22221000015', createdAt: Timestamp.now(), sessionGeneration: 0 });

      await assertFails(
        setDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          trackId: TRACK_ID,
          status: 'active',
          createdAt: serverTimestamp(),
          accessWindowEnd: '2099-01-01',
        })
      );
    });
  });
});

describe('admin loads Tracks (Create Candidate / top-up Track selects)', () => {
  it('returns both published and unpublished Tracks (admin is trusted, unlike the retired candidate-facing catalog filter)', async () => {
    const publishedId = 'load-tracks-published';
    const unpublishedId = 'load-tracks-unpublished';
    await adminDb.collection('tracks').doc(publishedId).set({
      name: { ar: 'مسار منشور', fr: 'Piste publiée' },
      published: true,
      createdAt: Timestamp.now(),
    });
    await adminDb.collection('tracks').doc(unpublishedId).set({
      name: { ar: 'مسار غير منشور', fr: 'Piste non publiée' },
      published: false,
      createdAt: Timestamp.now(),
    });

    const adminCtxDb = testEnv.authenticatedContext('load-tracks-admin', { admin: true }).firestore();
    const tracks = await loadTracks(adminCtxDb);
    const ids = tracks.map((t) => t.id);

    assert.ok(ids.includes(publishedId), 'published Track should be included');
    assert.ok(ids.includes(unpublishedId), 'unpublished Track should also be included');
  });
});

describe('candidate-app and admin-app alias.js copies stay in sync (AD-7, AD-11)', () => {
  it('buildAliasEmail and normalizePhone produce identical output from both hand-maintained copies', () => {
    const samplePhones = [
      '22212345678',
      '+222 12 34 56 78',
      '222-12-34-56-78',
      '(222) 12345678',
      '00000000',
      '999999999999',
    ];

    for (const phone of samplePhones) {
      assert.equal(
        candidateAlias.normalizePhone(phone),
        adminAlias.normalizePhone(phone),
        `normalizePhone diverged for input "${phone}"`
      );
      assert.equal(
        candidateAlias.buildAliasEmail(phone),
        adminAlias.buildAliasEmail(phone),
        `buildAliasEmail diverged for input "${phone}"`
      );
    }

    // Both copies should also agree on rejecting the same implausible input.
    assert.throws(() => candidateAlias.buildAliasEmail('123'), /invalid-phone/);
    assert.throws(() => adminAlias.buildAliasEmail('123'), /invalid-phone/);
  });
});

describe('FR-3 Admin Manages an Existing Candidate\'s Access (AD-13)', () => {
  describe('admin sets Access Window / Attempt Credits at Candidate creation (independently, per epics.md)', () => {
    it('creates the activation with Attempt Credits only when only that is supplied', async () => {
      const adminCtxDb = testEnv.authenticatedContext('create-independent-credits-admin', { admin: true }).firestore();
      const { uid } = await createCandidateAccount({
        provisioningAuth,
        db: adminCtxDb,
        phone: '22221000008',
        trackId: TRACK_ID,
        attemptCreditsRemaining: 4,
      });

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.equal(stored.attemptCreditsRemaining, 4);
      assert.equal('accessWindowEnd' in stored, false, 'accessWindowEnd should be absent when omitted');
    });

    it('creates the activation with an Access Window only when only that is supplied', async () => {
      const adminCtxDb = testEnv.authenticatedContext('create-independent-window-admin', { admin: true }).firestore();
      const accessWindowEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
      const { uid } = await createCandidateAccount({
        provisioningAuth,
        db: adminCtxDb,
        phone: '22221000009',
        trackId: TRACK_ID,
        accessWindowEnd,
      });

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.ok(stored.accessWindowEnd);
      assert.equal('attemptCreditsRemaining' in stored, false, 'attemptCreditsRemaining should be absent when omitted');
    });
  });

  describe('admin tops up an already-Active candidate (independently, per epics.md)', () => {
    it('updates attemptCreditsRemaining on an Active candidate without touching status', async () => {
      const uid = 'activation-admin-topup-credits-uid';
      await seedActiveCandidate(uid, '22220000013', { attemptCreditsRemaining: 2 });
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-topup-1', { admin: true }).firestore();

      await assertSucceeds(
        activateCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: 10 })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.equal(stored.attemptCreditsRemaining, 10);
    });

    it('extends accessWindowEnd on an Active candidate without touching status', async () => {
      const uid = 'activation-admin-topup-window-uid';
      const originalWindow = Timestamp.fromDate(new Date(Date.now() + 5 * 24 * 60 * 60 * 1000));
      await seedActiveCandidate(uid, '22220000014', { accessWindowEnd: originalWindow });
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-topup-2', { admin: true }).firestore();
      const newWindow = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

      await assertSucceeds(
        activateCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID, accessWindowEnd: newWindow })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.ok(stored.accessWindowEnd.toDate().getTime() > originalWindow.toDate().getTime());
    });
  });

  describe('admin grants an existing candidate a Track they have no activation for yet', () => {
    it('creates a fresh active activation document (createActivationForCandidate)', async () => {
      const uid = 'activation-admin-grant-new-track-uid';
      // A candidates/{uid} profile doc but deliberately NO activations/{TRACK_ID}
      // doc yet — the exact gap activateCandidate's updateDoc() can't cover.
      await adminDb.collection('candidates').doc(uid).set({
        phone: '22220000016',
        createdAt: Timestamp.now(),
        sessionGeneration: 0,
      });
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-grant-1', { admin: true }).firestore();

      await assertSucceeds(
        createActivationForCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: 7 })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.equal(stored.trackId, TRACK_ID);
      assert.equal(stored.attemptCreditsRemaining, 7);
      assert.ok(stored.createdAt, 'createdAt should be set on the new document');
    });

    it('creates a fresh active activation with neither field set (active, unlimited, until turned off)', async () => {
      const uid = 'activation-admin-grant-neither-uid';
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-grant-2', { admin: true }).firestore();

      await assertSucceeds(createActivationForCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID }));

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.equal('accessWindowEnd' in stored, false);
      assert.equal('attemptCreditsRemaining' in stored, false);
    });

    it('denies a non-admin candidate granting themselves a new Track activation', async () => {
      const uid = 'activation-owner-grant-denied-uid';
      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();

      await assertFails(
        createActivationForCandidate({ db: ownerCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: 3 })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored, undefined, 'no document should have been created');
    });
  });

  describe('activateCandidate with neither field set', () => {
    it('is a plain no-op reactivation (status stays/becomes active; no limits touched)', async () => {
      const uid = 'activation-admin-neither-uid';
      await seedActiveCandidate(uid, '22220000012');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-neither', { admin: true }).firestore();

      await assertSucceeds(activateCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID }));

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.equal('accessWindowEnd' in stored, false);
      assert.equal('attemptCreditsRemaining' in stored, false);
    });
  });

  describe("the admin's manual on/off switch (setActivationStatus)", () => {
    it('deactivates an active candidate, then reactivates them, without touching attemptCreditsRemaining/accessWindowEnd', async () => {
      const uid = 'activation-toggle-uid';
      const window = Timestamp.fromDate(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000));
      await seedActiveCandidate(uid, '22220000018', { attemptCreditsRemaining: 4, accessWindowEnd: window });
      const adminCtxDb = testEnv.authenticatedContext('activation-toggle-admin', { admin: true }).firestore();

      await assertSucceeds(setActivationStatus({ db: adminCtxDb, uid, trackId: TRACK_ID, active: false }));
      let stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'inactive');
      assert.equal(stored.attemptCreditsRemaining, 4);
      assert.ok(stored.accessWindowEnd);

      await assertSucceeds(setActivationStatus({ db: adminCtxDb, uid, trackId: TRACK_ID, active: true }));
      stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.equal(stored.attemptCreditsRemaining, 4);
      assert.ok(stored.accessWindowEnd);
    });

    it('denies the owning candidate from deactivating/reactivating themselves', async () => {
      const uid = 'activation-toggle-owner-denied-uid';
      await seedActiveCandidate(uid, '22220000019');
      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();

      await assertFails(setActivationStatus({ db: ownerCtxDb, uid, trackId: TRACK_ID, active: false }));

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
    });

    it("a deactivated candidate's attempt-creation is denied by firestore.rules (isActiveNonExpiredActivation)", async () => {
      const uid = 'activation-toggle-blocks-attempt-uid';
      await seedActiveCandidate(uid, '22220000020');
      const adminCtxDb = testEnv.authenticatedContext('activation-toggle-blocks-admin', { admin: true }).firestore();
      await assertSucceeds(setActivationStatus({ db: adminCtxDb, uid, trackId: TRACK_ID, active: false }));

      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();
      await assertFails(
        setDoc(doc(ownerCtxDb, 'attempts', 'activation-toggle-blocks-attempt'), {
          candidateUid: uid,
          trackId: TRACK_ID,
          status: 'in_progress',
          startedAt: serverTimestamp(),
          timeLimitMinutes: 60,
          questions: [],
          answers: {},
        })
      );
    });
  });

  describe('non-admin attempts activation write', () => {
    it('denies the owning candidate writing their own accessWindowEnd/attemptCreditsRemaining', async () => {
      const uid = 'activation-owner-denied-uid';
      await seedActiveCandidate(uid, '22220000003');
      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();

      await assertFails(
        activateCandidate({ db: ownerCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: 99 })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal('attemptCreditsRemaining' in stored, false);
    });

    it("denies a different authenticated candidate writing another candidate's activation", async () => {
      const victimUid = 'activation-victim-uid';
      await seedActiveCandidate(victimUid, '22220000004');
      const attackerCtxDb = testEnv.authenticatedContext('activation-attacker-uid').firestore();

      await assertFails(
        activateCandidate({
          db: attackerCtxDb,
          uid: victimUid,
          trackId: TRACK_ID,
          attemptCreditsRemaining: 99,
        })
      );

      const stored = await readActivationAdmin(victimUid);
      assert.equal('attemptCreditsRemaining' in stored, false);
    });
  });

  describe('admin-write-only allow-list boundaries', () => {
    it('denies an admin update that also touches an unrelated field', async () => {
      const uid = 'activation-admin-badfield-uid';
      await seedActiveCandidate(uid, '22220000005');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-3', { admin: true }).firestore();

      await assertFails(
        setDoc(
          doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID),
          { status: 'active', trackId: 'a-different-track' },
          { merge: true }
        )
      );
    });

    it('denies an admin flipping status to anything other than staying the same', async () => {
      const uid = 'activation-admin-badstatus-uid';
      await seedActiveCandidate(uid, '22220000006');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-4', { admin: true }).firestore();

      await assertFails(
        setDoc(
          doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID),
          { status: 'revoked' },
          { merge: true }
        )
      );
    });

    it('denies a negative attemptCreditsRemaining', async () => {
      const uid = 'activation-admin-negativecredits-uid';
      await seedActiveCandidate(uid, '22220000015');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-6', { admin: true }).firestore();

      await assertFails(
        updateDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          status: 'active',
          attemptCreditsRemaining: -1,
        })
      );
    });

    it('denies a non-timestamp accessWindowEnd', async () => {
      const uid = 'activation-admin-badwindow-uid';
      await seedActiveCandidate(uid, '22220000016');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-7', { admin: true }).firestore();

      await assertFails(
        updateDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          status: 'active',
          accessWindowEnd: '2099-01-01',
        })
      );
    });

    it('denies a non-merge set() that would silently drop an already-existing accessWindowEnd', async () => {
      const uid = 'activation-admin-dropfield-uid';
      const originalWindow = Timestamp.fromDate(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000));
      await seedActiveCandidate(uid, '22220000017', { accessWindowEnd: originalWindow });
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-8', { admin: true }).firestore();

      // A non-merge setDoc() replaces the whole document — accessWindowEnd
      // would silently disappear if the rule only allow-listed which keys
      // may change, without also guarding against a pre-existing key being
      // dropped entirely. Read the existing createdAt back through the same
      // client SDK context (not the Admin SDK) so its Timestamp type is
      // what a client setDoc() call actually expects.
      const existing = await getDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID));
      await assertFails(
        setDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          trackId: TRACK_ID,
          status: 'active',
          createdAt: existing.data().createdAt,
          attemptCreditsRemaining: 5,
        })
      );

      const stored = await readActivationAdmin(uid);
      assert.ok(stored.accessWindowEnd, 'accessWindowEnd should still be present, unmodified');
    });

    it('denies the admin deleting an activations document', async () => {
      const uid = 'activation-admin-delete-denied-uid';
      await seedActiveCandidate(uid, '22220000018');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-9', { admin: true }).firestore();

      await assertFails(deleteDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID)));

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
    });

    it('denies the admin updating a candidates/{uid} profile document', async () => {
      const uid = 'activation-admin-profile-denied-uid';
      await seedActiveCandidate(uid, '22220000019');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-10', { admin: true }).firestore();

      await assertFails(
        setDoc(doc(adminCtxDb, 'candidates', uid), { phone: '00000000000' }, { merge: true })
      );

      const profileSnap = await adminDb.collection('candidates').doc(uid).get();
      assert.equal(profileSnap.data().phone, '22220000019');
    });
  });

  describe('admin looks up an existing Candidate by phone (top-up flow)', () => {
    it('finds a created candidate by exact phone match', async () => {
      const adminCtxDb = testEnv.authenticatedContext('lookup-admin-1', { admin: true }).firestore();
      const phone = '22221000012';
      const { uid } = await createCandidateAccount({
        provisioningAuth,
        db: adminCtxDb,
        phone,
        trackId: TRACK_ID,
        attemptCreditsRemaining: 2,
      });

      const found = await findCandidateByPhone(adminCtxDb, phone);
      assert.ok(found);
      assert.equal(found.uid, uid);
      assert.equal(found.phone, phone);
    });

    it('returns null for an unknown phone number', async () => {
      const adminCtxDb = testEnv.authenticatedContext('lookup-admin-2', { admin: true }).firestore();
      const found = await findCandidateByPhone(adminCtxDb, '22229999999');
      assert.equal(found, null);
    });

    it('denies a non-admin candidate from querying the candidates collection by phone', async () => {
      const nonAdminCtxDb = testEnv.authenticatedContext('lookup-nonadmin-uid').firestore();
      await assertFails(
        getDocs(query(collection(nonAdminCtxDb, 'candidates'), where('phone', '==', '22221000012')))
      );
    });
  });

  describe('computeIncrementedCredits (pure) — top-up "add N more" semantics', () => {
    it('adds the delta on top of an existing positive balance', () => {
      assert.equal(computeIncrementedCredits(2, 3), 5);
    });

    it('treats a missing/null/undefined current balance as 0, not as unlimited or an error', () => {
      assert.equal(computeIncrementedCredits(undefined, 4), 4);
      assert.equal(computeIncrementedCredits(null, 4), 4);
    });

    it('adds correctly on top of an already-exhausted (0) balance', () => {
      assert.equal(computeIncrementedCredits(0, 5), 5);
    });

    it('a delta of 0 leaves the current balance unchanged', () => {
      assert.equal(computeIncrementedCredits(7, 0), 7);
    });
  });

  describe('admin sees the candidate\'s current balance before topping up (the increment-mechanism fix)', () => {
    it('loadCandidateActivations returns the Track activation with its current attemptCreditsRemaining/accessWindowEnd, for the top-up form\'s current-balance hint', async () => {
      const uid = 'increment-fix-candidate-1';
      const window = Timestamp.fromDate(new Date(Date.now() + 86_400_000));
      await seedActiveCandidate(uid, '22222000001', { attemptCreditsRemaining: 2, accessWindowEnd: window });

      const adminCtxDb = testEnv.authenticatedContext('increment-fix-admin-1', { admin: true }).firestore();
      const activations = await loadCandidateActivationsAdmin(adminCtxDb, uid);
      const mine = activations.find((a) => a.trackId === TRACK_ID);
      assert.ok(mine, 'the seeded activation should be returned');
      assert.equal(mine.attemptCreditsRemaining, 2);
      assert.ok(mine.accessWindowEnd);
    });

    it('a genuine top-up (lookup current balance, then activateCandidate with the incremented total) actually adds to the existing balance rather than replacing it', async () => {
      const uid = 'increment-fix-candidate-2';
      await seedActiveCandidate(uid, '22222000002', { attemptCreditsRemaining: 2 });

      const adminCtxDb = testEnv.authenticatedContext('increment-fix-admin-2', { admin: true }).firestore();
      const [mine] = (await loadCandidateActivationsAdmin(adminCtxDb, uid)).filter((a) => a.trackId === TRACK_ID);
      const newTotal = computeIncrementedCredits(mine.attemptCreditsRemaining, 3);
      assert.equal(newTotal, 5, 'admin-console flow should compute 2 + 3 = 5, never overwrite down to 3');

      await activateCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: newTotal });
      const stored = await readActivationAdmin(uid);
      assert.equal(stored.attemptCreditsRemaining, 5);
    });
  });

  describe('admin lists candidates by Track (see who still has attempts remaining)', () => {
    it('loadActivationsForTrack returns every candidate\'s activation for that Track, each annotated with the owning uid', async () => {
      const uidA = 'list-fix-candidate-a';
      const uidB = 'list-fix-candidate-b';
      await seedActiveCandidate(uidA, '22223000001', { attemptCreditsRemaining: 3 });
      await seedActiveCandidate(uidB, '22223000002', { attemptCreditsRemaining: 0 });

      const adminCtxDb = testEnv.authenticatedContext('list-fix-admin-1', { admin: true }).firestore();
      const activations = await loadActivationsForTrack(adminCtxDb, TRACK_ID);

      const forA = activations.find((a) => a.uid === uidA);
      const forB = activations.find((a) => a.uid === uidB);
      assert.ok(forA, 'candidate A\'s activation should be present');
      assert.ok(forB, 'candidate B\'s activation should be present');
      assert.equal(forA.attemptCreditsRemaining, 3);
      assert.equal(forB.attemptCreditsRemaining, 0);
    });

    it('attachCandidatePhones fills in each activation\'s phone number from candidates/{uid}', async () => {
      const uid = 'list-fix-candidate-c';
      await seedActiveCandidate(uid, '22223000003', { attemptCreditsRemaining: 1 });

      const adminCtxDb = testEnv.authenticatedContext('list-fix-admin-2', { admin: true }).firestore();
      const activations = await loadActivationsForTrack(adminCtxDb, TRACK_ID);
      const withPhones = await attachCandidatePhones(adminCtxDb, activations);

      const mine = withPhones.find((a) => a.uid === uid);
      assert.ok(mine);
      assert.equal(mine.phone, '22223000003');
    });

    it('denies a non-admin candidate from issuing the collectionGroup(activations) query the list view relies on', async () => {
      const nonAdminCtxDb = testEnv.authenticatedContext('list-fix-nonadmin-uid').firestore();
      await assertFails(loadActivationsForTrack(nonAdminCtxDb, TRACK_ID));
    });
  });
});

describe('FR-4 Candidate Views Own Activation Status', () => {
  describe('classifyActivation (pure)', () => {
    it('a Pending activation shows the pending state', () => {
      assert.deepEqual(classifyActivation({ status: 'pending' }), { state: 'pending' });
    });

    it('an Active activation with no limits set shows active with no window/credits', () => {
      const result = classifyActivation({ status: 'active' });
      assert.equal(result.state, 'active');
      assert.equal(result.accessWindowEnd, null);
      assert.equal(result.attemptCreditsRemaining, null);
    });

    it('an Active activation with a future access window and credits remaining shows active with both', () => {
      const future = { toDate: () => new Date(Date.now() + 86_400_000) };
      const result = classifyActivation({
        status: 'active',
        accessWindowEnd: future,
        attemptCreditsRemaining: 4,
      });
      assert.equal(result.state, 'active');
      assert.ok(result.accessWindowEnd instanceof Date);
      assert.equal(result.attemptCreditsRemaining, 4);
    });

    it('an Active activation whose access window is in the past shows expired, with a reason', () => {
      const past = { toDate: () => new Date(Date.now() - 86_400_000) };
      const result = classifyActivation({ status: 'active', accessWindowEnd: past, attemptCreditsRemaining: 4 });
      assert.equal(result.state, 'expired');
    });

    it('an Active activation with zero attempt credits shows exhausted, with a reason', () => {
      const future = { toDate: () => new Date(Date.now() + 86_400_000) };
      const result = classifyActivation({
        status: 'active',
        accessWindowEnd: future,
        attemptCreditsRemaining: 0,
      });
      assert.equal(result.state, 'exhausted');
    });

    it('treats the exact boundary instant (accessWindowEnd == now) as expired, not active', () => {
      const now = new Date();
      const exactlyNow = { toDate: () => now };
      const result = classifyActivation({ status: 'active', accessWindowEnd: exactlyNow }, now);
      assert.equal(result.state, 'expired');
    });

    it('when both accessWindowEnd is past AND attemptCreditsRemaining is 0, expired wins over exhausted (documented precedence)', () => {
      const past = { toDate: () => new Date(Date.now() - 86_400_000) };
      const result = classifyActivation({
        status: 'active',
        accessWindowEnd: past,
        attemptCreditsRemaining: 0,
      });
      assert.equal(result.state, 'expired');
    });

    it('an unfinished Attempt (inProgressAttemptId set) shows in_progress even with zero credits remaining — resume, not exhausted', () => {
      // Regression test: starting an Attempt decrements attemptCreditsRemaining
      // immediately (exam-core.js), so a candidate who leaves without
      // finishing their last credit's Attempt must still see a way back in,
      // not a dead-end "exhausted" card.
      const result = classifyActivation({
        status: 'active',
        attemptCreditsRemaining: 0,
        inProgressAttemptId: 'attempt-1',
      });
      assert.deepEqual(result, { state: 'in_progress', inProgressAttemptId: 'attempt-1' });
    });

    it('an unfinished Attempt shows in_progress even after the access window has closed', () => {
      const past = { toDate: () => new Date(Date.now() - 86_400_000) };
      const result = classifyActivation({
        status: 'active',
        accessWindowEnd: past,
        inProgressAttemptId: 'attempt-2',
      });
      assert.equal(result.state, 'in_progress');
    });

    it('an unfinished Attempt shows in_progress even when status is no longer active', () => {
      const result = classifyActivation({ status: 'pending', inProgressAttemptId: 'attempt-3' });
      assert.equal(result.state, 'in_progress');
    });
  });

  describe('candidate reads their own status immediately after admin creation — Active, never Pending', () => {
    it('shows Active as soon as the admin creates the account, with no Pending state ever rendered', async () => {
      const adminCtxDb = testEnv.authenticatedContext('fr4-create-admin', { admin: true }).firestore();
      const { uid } = await createCandidateAccount({
        provisioningAuth,
        db: adminCtxDb,
        phone: '22221000010',
        trackId: TRACK_ID,
        attemptCreditsRemaining: 6,
      });

      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();
      const activations = await loadCandidateActivations(ownerCtxDb, uid);
      const mine = activations.find((a) => a.trackId === TRACK_ID);
      assert.ok(mine, 'candidate should see their own activation immediately after creation');
      assert.equal(classifyActivation(mine).state, 'active');
    });
  });

  describe('real-time updates via onSnapshot (the code path status.js\'s watchActivations actually runs)', () => {
    it('reflects an admin top-up write through mapActivationDoc without a manual refetch', async () => {
      const adminCtxDb = testEnv.authenticatedContext('fr4-realtime-admin', { admin: true }).firestore();
      const { uid } = await createCandidateAccount({
        provisioningAuth,
        db: adminCtxDb,
        phone: '22221000011',
        trackId: TRACK_ID,
        attemptCreditsRemaining: 1,
      });

      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();

      const snapshots = [];
      let resolveNext;
      let nextSnapshotPromise = new Promise((resolve) => {
        resolveNext = resolve;
      });

      // Mirrors status.js's watchActivations exactly: onSnapshot on the
      // candidate's own activations collection, mapped via the shared
      // mapActivationDoc — this is the real production code path (not a
      // one-shot getDocs), which previously had zero test coverage of its
      // own.
      const unsubscribe = onSnapshot(collection(ownerCtxDb, 'candidates', uid, 'activations'), (snapshot) => {
        snapshots.push(snapshot.docs.map(mapActivationDoc));
        resolveNext();
      });

      try {
        await nextSnapshotPromise;
        const first = snapshots[0].find((a) => a.trackId === TRACK_ID);
        assert.ok(first, 'initial snapshot should include the just-created activation');
        assert.equal(first.status, 'active');
        assert.equal(first.attemptCreditsRemaining, 1);

        nextSnapshotPromise = new Promise((resolve) => {
          resolveNext = resolve;
        });
        await activateCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: 7 });

        await nextSnapshotPromise;
        const latest = snapshots[snapshots.length - 1].find((a) => a.trackId === TRACK_ID);
        assert.ok(latest, 'post-top-up snapshot should still include the activation');
        assert.equal(latest.status, 'active');
        assert.equal(latest.attemptCreditsRemaining, 7);
      } finally {
        unsubscribe();
      }
    });
  });
});

describe('Free-trial feature: anonymous sessions cannot read the questions collection directly (AD-16 hardening)', () => {
  it('allows an anonymous visitor to read and save only their own server-created trial attempt', async () => {
    const uid = 'trial-attempt-owner';
    const attemptId = `trial_${uid}_${TRACK_ID}`;
    await adminDb.collection('attempts').doc(attemptId).set({
      candidateUid: uid,
      trackId: TRACK_ID,
      status: 'in_progress',
      startedAt: Timestamp.now(),
      timeLimitMinutes: 5,
      questions: [{ questionId: 'embedded-trial-question' }],
      answers: {},
      isTrial: true,
    });
    await adminDb.collection('attempts').doc('paid-looking-anonymous-attempt').set({
      candidateUid: uid,
      trackId: TRACK_ID,
      status: 'in_progress',
      startedAt: Timestamp.now(),
      timeLimitMinutes: 120,
      questions: [],
      answers: {},
    });

    const anonymousDb = testEnv
      .authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } })
      .firestore();
    const ownTrial = doc(anonymousDb, 'attempts', attemptId);

    await assertSucceeds(getDoc(ownTrial));
    await assertSucceeds(updateDoc(ownTrial, { answers: { 'embedded-trial-question': ['a'] } }));
    await assertSucceeds(updateDoc(ownTrial, {
      status: 'completed',
      submittedAt: serverTimestamp(),
      score: { totalPoints: 0, maxPoints: 1, scaledOutOf20: 0 },
    }));
    await assertFails(getDoc(doc(anonymousDb, 'attempts', 'paid-looking-anonymous-attempt')));
  });

  it('denies an anonymous session reading a question document', async () => {
    const questionRef = adminDb.collection('questions').doc('trial-rule-test-question');
    await questionRef.set({
      trackId: TRACK_ID,
      category: 'general',
      weight: 1.8,
      status: 'approved',
      question: { ar: 'سؤال اختباري' },
      options: [{ optionId: 'a', text: { ar: 'خيار' } }],
      correctAnswers: ['a'],
      createdAt: Timestamp.now(),
    });

    const anonymousCtxDb = testEnv
      .authenticatedContext('trial-anon-uid', { firebase: { sign_in_provider: 'anonymous' } })
      .firestore();

    await assertFails(getDoc(doc(anonymousCtxDb, 'questions', 'trial-rule-test-question')));
  });

  it('still allows a real (non-anonymous) signed-in candidate to read a question document', async () => {
    await adminDb.collection('candidates').doc('trial-real-uid').set({
      phone: '22221111111', sessionGeneration: 0,
    });
    const questionRef = adminDb.collection('questions').doc('trial-rule-test-question-2');
    await questionRef.set({
      trackId: TRACK_ID,
      category: 'general',
      weight: 1.8,
      status: 'approved',
      question: { ar: 'سؤال اختباري آخر' },
      options: [{ optionId: 'a', text: { ar: 'خيار' } }],
      correctAnswers: ['a'],
      createdAt: Timestamp.now(),
    });

    const realCtxDb = testEnv.authenticatedContext('trial-real-uid').firestore();

    await assertSucceeds(getDoc(doc(realCtxDb, 'questions', 'trial-rule-test-question-2')));
  });
});
