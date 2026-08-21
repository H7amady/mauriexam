// Automated test against the emulators (Story 1.3/1.4 Verification): covers
// the I/O & Edge-Case Matrix (admin activation succeeds, non-admin
// activation denied, admin pending-payments listing, and the three
// candidate-visible status states) plus the AD-13 boundary that Story 1.1's
// existing rules/tests must keep passing unmodified.
//
// Requires `npm run emulators` (Auth + Firestore) to already be running.
//
// Unlike registration.test.mjs, this suite does NOT wipe the entire
// emulator dataset in `before()` — it runs in the same `npm test` process
// alongside registration.test.mjs against one shared emulator instance, and
// a full wipe here would race with that file's own wipe/seed lifecycle.
// Every uid and the track id used below are unique to this file, so
// leftover data from other runs/files cannot make an assertion here pass or
// fail incorrectly (list assertions check "the expected row is present",
// never an exact count).
//
// The rules-unit-testing tests exercise the real production functions
// (admin-app/public/admin-core.js's activateCandidate/loadPendingActivations,
// candidate-app/public/status-core.js's classifyActivation) against
// @firebase/rules-unit-testing's authenticated contexts, which apply
// firestore.rules for real — this is what proves the AD-13 admin-write-only
// boundary, not a hand-rolled reimplementation of it in the test.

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
  collectionGroup,
  query,
  where,
  getDocs,
  onSnapshot,
} = await import('firebase/firestore');
const { initializeApp: initAdminApp, deleteApp: deleteAdminApp } = await import(
  'firebase-admin/app'
);
const { getFirestore: getAdminFirestore, Timestamp } = await import('firebase-admin/firestore');

const { classifyActivation, loadCandidateActivations, mapActivationDoc } = await import(
  '../candidate-app/public/status-core.js'
);
const { activateCandidate, loadPendingActivations } = await import(
  '../admin-app/public/admin-core.js'
);

const PROJECT_ID = 'demo-mauriexam';
const RULES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');
const TRACK_ID = 'activation-test-track';

let testEnv;
let adminApp;
let adminDb;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });

  adminApp = initAdminApp({ projectId: PROJECT_ID }, 'activation-test-admin');
  adminDb = getAdminFirestore(adminApp);

  // Track existence isn't checked by the `update` rule under test (only by
  // the `create` rule Story 1.1 already covers), but status.js/admin.js
  // both read tracks/{trackId} for display, so seed one for realism.
  await adminDb.collection('tracks').doc(TRACK_ID).set(
    {
      name: { ar: 'مسار اختبار', fr: 'Piste de test' },
      published: true,
      createdAt: Timestamp.now(),
    },
    { merge: true }
  );
});

after(async () => {
  await testEnv.cleanup();
  await deleteAdminApp(adminApp);
});

/** Seeds candidates/{uid} + candidates/{uid}/activations/{TRACK_ID} directly via the Admin SDK (bypasses rules), matching what Story 1.1's registration flow would have produced. */
async function seedPendingCandidate(uid, phone) {
  await adminDb.collection('candidates').doc(uid).set({
    phone,
    createdAt: Timestamp.now(),
  });
  await adminDb
    .collection('candidates')
    .doc(uid)
    .collection('activations')
    .doc(TRACK_ID)
    .set({
      trackId: TRACK_ID,
      status: 'pending',
      createdAt: Timestamp.now(),
    });
}

/** Seeds candidates/{uid} already Active for TRACK_ID, directly via the Admin SDK (bypasses rules). */
async function seedActiveCandidate(uid, phone, { accessWindowEnd, attemptCreditsRemaining } = {}) {
  await adminDb.collection('candidates').doc(uid).set({
    phone,
    createdAt: Timestamp.now(),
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

describe('FR-3 Admin Payment Review & Activation (AD-13)', () => {
  describe('admin activates a Pending candidate', () => {
    it('succeeds: status -> active, accessWindowEnd and attemptCreditsRemaining set, immediately visible to the candidate', async () => {
      const uid = 'activation-admin-success-uid';
      await seedPendingCandidate(uid, '22220000001');

      const adminCtxDb = testEnv.authenticatedContext('activation-admin-1', { admin: true }).firestore();
      const accessWindowEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      await assertSucceeds(
        activateCandidate({
          db: adminCtxDb,
          uid,
          trackId: TRACK_ID,
          accessWindowEnd,
          attemptCreditsRemaining: 5,
        })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.equal(stored.attemptCreditsRemaining, 5);
      assert.ok(stored.accessWindowEnd, 'accessWindowEnd should be set');

      // "the write succeeds and is immediately visible to that Candidate" —
      // no re-login, no admin SDK: the owner's own client context reads it
      // straight back through the real status-core.js code path.
      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();
      const activations = await loadCandidateActivations(ownerCtxDb, uid);
      const mine = activations.find((a) => a.trackId === TRACK_ID);
      assert.ok(mine, 'candidate should see their own updated activation');
      assert.equal(mine.status, 'active');
      assert.equal(mine.attemptCreditsRemaining, 5);
    });

    it('can set an Access Window only, Attempt Credits only, or both (independently)', async () => {
      const uid = 'activation-admin-independent-uid';
      await seedPendingCandidate(uid, '22220000002');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-2', { admin: true }).firestore();

      await assertSucceeds(
        activateCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: 3 })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'active');
      assert.equal(stored.attemptCreditsRemaining, 3);
      assert.equal('accessWindowEnd' in stored, false, 'accessWindowEnd should be untouched when omitted');
    });

    it('activateCandidate itself rejects a call that sets neither field, before any Firestore write', async () => {
      const uid = 'activation-admin-neither-uid';
      await seedPendingCandidate(uid, '22220000012');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-neither', { admin: true }).firestore();

      await assert.rejects(
        () => activateCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID }),
        /requires at least one of accessWindowEnd or attemptCreditsRemaining/
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'pending', 'no document change should occur');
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

  describe('non-admin attempts activation write', () => {
    it('denies the owning candidate writing their own accessWindowEnd/attemptCreditsRemaining', async () => {
      const uid = 'activation-owner-denied-uid';
      await seedPendingCandidate(uid, '22220000003');
      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();

      await assertFails(
        activateCandidate({ db: ownerCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: 99 })
      );

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'pending', 'no document change should occur');
      assert.equal('attemptCreditsRemaining' in stored, false);
    });

    it("denies a different authenticated candidate writing another candidate's activation", async () => {
      const victimUid = 'activation-victim-uid';
      await seedPendingCandidate(victimUid, '22220000004');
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
      assert.equal(stored.status, 'pending');
    });
  });

  describe('admin-write-only allow-list boundaries', () => {
    it('denies an admin update that also touches an unrelated field', async () => {
      const uid = 'activation-admin-badfield-uid';
      await seedPendingCandidate(uid, '22220000005');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-3', { admin: true }).firestore();

      await assertFails(
        setDoc(
          doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID),
          { status: 'active', trackId: 'a-different-track' },
          { merge: true }
        )
      );
    });

    it('denies an admin flipping status to anything other than pending -> active', async () => {
      const uid = 'activation-admin-badstatus-uid';
      await seedPendingCandidate(uid, '22220000006');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-4', { admin: true }).firestore();

      await assertFails(
        setDoc(
          doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID),
          { status: 'revoked' },
          { merge: true }
        )
      );
    });

    it('has no admin create path — only update on an already-existing Pending document', async () => {
      const uid = 'activation-admin-nocreate-uid';
      await adminDb.collection('candidates').doc(uid).set({ phone: '22220000007', createdAt: Timestamp.now() });
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-5', { admin: true }).firestore();

      await assertFails(
        setDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID), {
          trackId: TRACK_ID,
          status: 'active',
          createdAt: new Date(),
        })
      );
    });

    it('denies a negative attemptCreditsRemaining', async () => {
      const uid = 'activation-admin-negativecredits-uid';
      await seedPendingCandidate(uid, '22220000015');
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
      await seedPendingCandidate(uid, '22220000016');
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
      await seedPendingCandidate(uid, '22220000018');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-9', { admin: true }).firestore();

      await assertFails(deleteDoc(doc(adminCtxDb, 'candidates', uid, 'activations', TRACK_ID)));

      const stored = await readActivationAdmin(uid);
      assert.equal(stored.status, 'pending');
    });

    it('denies the admin updating a candidates/{uid} profile document', async () => {
      const uid = 'activation-admin-profile-denied-uid';
      await seedPendingCandidate(uid, '22220000019');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-10', { admin: true }).firestore();

      await assertFails(
        setDoc(doc(adminCtxDb, 'candidates', uid), { phone: '00000000000' }, { merge: true })
      );

      const profileSnap = await adminDb.collection('candidates').doc(uid).get();
      assert.equal(profileSnap.data().phone, '22220000019');
    });
  });

  describe('admin lists pending payments', () => {
    it('renders each Pending Candidate-Track pair with its phone number, via the real collectionGroup query', async () => {
      const uidA = 'activation-list-a-uid';
      const uidB = 'activation-list-b-uid';
      await seedPendingCandidate(uidA, '22220000008');
      await seedPendingCandidate(uidB, '22220000009');

      const adminCtxDb = testEnv.authenticatedContext('activation-admin-list', { admin: true }).firestore();
      const pending = await loadPendingActivations(adminCtxDb);
      const relevant = pending.filter((row) => row.trackId === TRACK_ID && [uidA, uidB].includes(row.uid));

      assert.equal(relevant.length, 2, 'both seeded pending rows should be present');
      const byUid = Object.fromEntries(relevant.map((row) => [row.uid, row]));
      assert.equal(byUid[uidA].phone, '22220000008');
      assert.equal(byUid[uidB].phone, '22220000009');
      assert.equal(byUid[uidA].status, 'pending');
      // Story 1.2 (payment reference submission) isn't built yet — no
      // activation doc has this field, so it must surface as null rather
      // than throwing or fabricating a value.
      assert.equal(byUid[uidA].paymentReference, null);
    });

    it('an activated candidate no longer appears in the pending list', async () => {
      const uid = 'activation-list-activated-uid';
      await seedPendingCandidate(uid, '22220000010');
      const adminCtxDb = testEnv.authenticatedContext('activation-admin-list-2', { admin: true }).firestore();

      await activateCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: 1 });

      const pending = await loadPendingActivations(adminCtxDb);
      assert.equal(
        pending.some((row) => row.uid === uid && row.trackId === TRACK_ID),
        false
      );
    });

    it('denies a non-admin candidate from running the same collection-group query', async () => {
      const candidateCtxDb = testEnv.authenticatedContext('activation-list-nonadmin-uid').firestore();
      await assertFails(
        getDocs(query(collectionGroup(candidateCtxDb, 'activations'), where('status', '==', 'pending')))
      );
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
  });

  describe('candidate reads their own status, still Pending', () => {
    it('shows Pending before any admin activation write', async () => {
      const uid = 'activation-status-pending-uid';
      await seedPendingCandidate(uid, '22220000011');
      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();

      const activations = await loadCandidateActivations(ownerCtxDb, uid);
      const mine = activations.find((a) => a.trackId === TRACK_ID);
      assert.ok(mine);
      assert.equal(classifyActivation(mine).state, 'pending');
    });
  });

  describe('real-time updates via onSnapshot (the code path status.js\'s watchActivations actually runs)', () => {
    it('reflects an admin activation write through mapActivationDoc without a manual refetch', async () => {
      const uid = 'activation-realtime-uid';
      await seedPendingCandidate(uid, '22220000020');
      const ownerCtxDb = testEnv.authenticatedContext(uid).firestore();

      const snapshots = [];
      let resolveNext;
      let nextSnapshotPromise = new Promise((resolve) => {
        resolveNext = resolve;
      });

      // Mirrors status.js's watchActivations exactly: onSnapshot on the
      // candidate's own activations collection, mapped via the shared
      // mapActivationDoc — this is the real production code path (not the
      // one-shot loadCandidateActivations/getDocs path), which previously
      // had zero test coverage of its own.
      const unsubscribe = onSnapshot(collection(ownerCtxDb, 'candidates', uid, 'activations'), (snapshot) => {
        snapshots.push(snapshot.docs.map(mapActivationDoc));
        resolveNext();
      });

      try {
        await nextSnapshotPromise;
        const first = snapshots[0].find((a) => a.trackId === TRACK_ID);
        assert.ok(first, 'initial snapshot should include the seeded activation');
        assert.equal(first.status, 'pending');

        nextSnapshotPromise = new Promise((resolve) => {
          resolveNext = resolve;
        });
        const adminCtxDb = testEnv.authenticatedContext('activation-admin-realtime', { admin: true }).firestore();
        await activateCandidate({ db: adminCtxDb, uid, trackId: TRACK_ID, attemptCreditsRemaining: 7 });

        await nextSnapshotPromise;
        const latest = snapshots[snapshots.length - 1].find((a) => a.trackId === TRACK_ID);
        assert.ok(latest, 'post-activation snapshot should still include the activation');
        assert.equal(latest.status, 'active');
        assert.equal(latest.attemptCreditsRemaining, 7);
      } finally {
        unsubscribe();
      }
    });
  });
});
