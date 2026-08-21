// Automated test against the emulators (Story 1.1 Verification): covers the
// I/O & Edge-Case Matrix (happy path, duplicate phone, weak password,
// unknown/invalid Track id) plus the Security Rules acceptance criterion
// that a candidate can never read/write another candidate's document.
//
// Requires `npm run emulators` (Auth + Firestore) to already be running.
//
// The happy-path, duplicate-phone, and weak-password cases call the real
// `registerCandidate` from candidate-app/public/registration-core.js against
// a client Firebase app instance pointed at the emulators — the exact same
// code path register.js runs in the browser (via the import map in
// index.html) — so a real bug in that function (wrong field, wrong write
// order, broken rollback) fails a test instead of shipping undetected.
//
// The rules-only tests (update/delete-denied, cross-uid, unknown-track,
// public tracks read) exercise @firebase/rules-unit-testing's
// authenticated/unauthenticated contexts directly, which apply
// firestore.rules for real (unlike the Admin SDK, which bypasses rules
// entirely) — this is what proves ownership boundaries and the
// pending-only/track-exists activation constraints, independent of the app
// code above.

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
const { doc, setDoc, getDoc, deleteDoc, serverTimestamp } = await import('firebase/firestore');
const { initializeApp: initAdminApp, deleteApp: deleteAdminApp } = await import(
  'firebase-admin/app'
);
const { getAuth } = await import('firebase-admin/auth');
const { getFirestore: getAdminFirestore, Timestamp } = await import('firebase-admin/firestore');
const { initializeApp: initClientApp, deleteApp: deleteClientApp } = await import('firebase/app');
const { getAuth: getClientAuth, connectAuthEmulator } = await import('firebase/auth');
const { getFirestore: getClientFirestore, connectFirestoreEmulator } = await import(
  'firebase/firestore'
);
const { buildAliasEmail } = await import('../candidate-app/public/alias.js');
const { registerCandidate } = await import('../candidate-app/public/registration-core.js');

const PROJECT_ID = 'demo-mauriexam';
const SEEDED_TRACK_ID = 'water-engineer';
const RULES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'firestore.rules');

let testEnv;
let adminApp;
let adminAuth;
let clientApp;
let clientAuth;
let clientDb;

before(async () => {
  // This suite uses fixed phone numbers (22210000001, 22210000002, ...) so
  // failures are easy to read. That only stays repeatable across multiple
  // `npm test` runs against one long-running `npm run emulators` session if
  // each run starts from a clean slate — otherwise the second run's Auth
  // account creations collide with the first run's leftover accounts. Clear
  // both emulators' state up front via their REST admin endpoints.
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
  adminApp = initAdminApp({ projectId: PROJECT_ID }, 'registration-test-admin');
  adminAuth = getAuth(adminApp);

  // The candidates/{uid}/activations create rule requires the referenced
  // Track to actually exist, and the clear above just wiped it if it was
  // seeded by `npm run seed` — re-seed it here (idempotent, via the Admin
  // SDK which bypasses rules) so this suite is self-contained either way.
  const adminDb = getAdminFirestore(adminApp);
  await adminDb.collection('tracks').doc(SEEDED_TRACK_ID).set(
    {
      name: { ar: 'مهندس مياه', fr: 'Ingénieur Eau' },
      published: true,
      createdAt: Timestamp.now(),
    },
    { merge: true }
  );

  // A real client app instance, pointed at the emulators, for the
  // registerCandidate()/loadTracks() tests below — this is the same setup
  // firebase-config.js does in the browser.
  clientApp = initClientApp(
    { apiKey: 'test-api-key', projectId: PROJECT_ID },
    'registration-test-client'
  );
  clientAuth = getClientAuth(clientApp);
  clientDb = getClientFirestore(clientApp);
  connectAuthEmulator(clientAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(clientDb, '127.0.0.1', 8080);
});

after(async () => {
  await testEnv.cleanup();
  await deleteAdminApp(adminApp);
  await deleteClientApp(clientApp);
});

describe('FR-1 Candidate Self-Registration', () => {
  describe('AD-11 phone-to-email-alias bridge', () => {
    it('normalizes different phone formats to the same alias email', () => {
      assert.equal(buildAliasEmail('+222 12 34 56 78'), buildAliasEmail('22212345678'));
      assert.equal(buildAliasEmail('22212345678'), '22212345678@candidates.mauriexam.internal');
    });

    it('rejects an implausible phone number before ever reaching Auth/Firestore', () => {
      assert.throws(() => buildAliasEmail('123'), /invalid-phone/);
    });
  });

  describe('happy path (through the real registerCandidate)', () => {
    it('creates the Auth alias account, then the candidate profile and a Pending activation', async () => {
      const phone = '22210000001';
      const password = 'correct-horse-battery';
      const trackId = SEEDED_TRACK_ID;

      const uid = await registerCandidate({ auth: clientAuth, db: clientDb, phone, password, trackId });
      assert.ok(uid);

      const profileSnap = await getDoc(doc(clientDb, 'candidates', uid));
      assert.equal(profileSnap.exists(), true);
      assert.equal(profileSnap.data().phone, phone);

      const activationSnap = await getDoc(doc(clientDb, 'candidates', uid, 'activations', trackId));
      assert.equal(activationSnap.exists(), true);
      assert.equal(activationSnap.data().status, 'pending');
      assert.equal(activationSnap.data().trackId, trackId);
    });
  });

  describe('duplicate phone (through the real registerCandidate)', () => {
    it('rejects a second registration with an already-registered phone, before any Firestore write, with no duplicate account', async () => {
      const phone = '22210000002';
      const trackId = SEEDED_TRACK_ID;
      const aliasEmail = buildAliasEmail(phone);

      await registerCandidate({
        auth: clientAuth,
        db: clientDb,
        phone,
        password: 'first-password-1',
        trackId,
      });

      await assert.rejects(
        () =>
          registerCandidate({
            auth: clientAuth,
            db: clientDb,
            phone,
            password: 'second-password-1',
            trackId,
          }),
        (error) => {
          assert.equal(error.code, 'auth/email-already-in-use');
          return true;
        }
      );

      const { users } = await adminAuth.listUsers();
      const matchingAccounts = users.filter((user) => user.email === aliasEmail);
      assert.equal(matchingAccounts.length, 1, 'exactly one Auth account should exist for this phone');
    });
  });

  describe('weak password (through the real registerCandidate)', () => {
    it('rejects registration and creates no Auth user when the password is below the minimum', async () => {
      const phone = '22210000003';
      const trackId = SEEDED_TRACK_ID;
      const aliasEmail = buildAliasEmail(phone);

      await assert.rejects(
        () =>
          registerCandidate({ auth: clientAuth, db: clientDb, phone, password: '123', trackId }),
        (error) => {
          assert.equal(error.code, 'auth/weak-password');
          return true;
        }
      );

      const { users } = await adminAuth.listUsers();
      assert.equal(
        users.some((user) => user.email === aliasEmail),
        false,
        'no Auth account should have been created for a rejected weak password'
      );
    });
  });

  describe('unknown / invalid Track id', () => {
    it('Firestore Rules reject an activation create with an empty trackId', async () => {
      const uid = 'rules-track-empty-uid';
      const db = testEnv.authenticatedContext(uid).firestore();

      await assertFails(
        setDoc(doc(db, 'candidates', uid, 'activations', 'placeholder'), {
          trackId: '',
          status: 'pending',
          createdAt: serverTimestamp(),
        })
      );
    });

    it('Firestore Rules reject an activation create whose trackId does not reference an existing Track', async () => {
      const uid = 'rules-track-nonexistent-uid';
      const db = testEnv.authenticatedContext(uid).firestore();

      await assertFails(
        setDoc(doc(db, 'candidates', uid, 'activations', 'no-such-track'), {
          trackId: 'no-such-track',
          status: 'pending',
          createdAt: serverTimestamp(),
        })
      );
    });

    it('Firestore Rules reject an activation create with any status other than "pending"', async () => {
      const uid = 'rules-track-status-uid';
      const db = testEnv.authenticatedContext(uid).firestore();

      await assertFails(
        setDoc(doc(db, 'candidates', uid, 'activations', SEEDED_TRACK_ID), {
          trackId: SEEDED_TRACK_ID,
          status: 'active',
          createdAt: serverTimestamp(),
        })
      );
    });
  });

  describe('tracks/{trackId} - public read', () => {
    it('allows an unauthenticated client to read a track document', async () => {
      const unauthedDb = testEnv.unauthenticatedContext().firestore();
      const snap = await assertSucceeds(getDoc(doc(unauthedDb, 'tracks', SEEDED_TRACK_ID)));
      assert.equal(snap.exists(), true);
    });
  });

  describe('Firestore Security Rules - ownership boundaries', () => {
    it('denies an unauthenticated client reading another uid\'s candidate document', async () => {
      const ownerUid = 'rules-owner-uid';
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'candidates', ownerUid), {
          phone: '22210000004',
          createdAt: serverTimestamp(),
        });
      });

      const unauthedDb = testEnv.unauthenticatedContext().firestore();
      await assertFails(getDoc(doc(unauthedDb, 'candidates', ownerUid)));
    });

    it('denies an authenticated candidate writing another candidate\'s document', async () => {
      const attackerDb = testEnv.authenticatedContext('rules-attacker-uid').firestore();

      await assertFails(
        setDoc(doc(attackerDb, 'candidates', 'rules-victim-uid'), {
          phone: '22210000005',
          createdAt: serverTimestamp(),
        })
      );
    });

    it('denies an authenticated candidate creating another candidate\'s activation document', async () => {
      const attackerDb = testEnv.authenticatedContext('rules-attacker-activation-uid').firestore();

      await assertFails(
        setDoc(doc(attackerDb, 'candidates', 'rules-victim-activation-uid', 'activations', SEEDED_TRACK_ID), {
          trackId: SEEDED_TRACK_ID,
          status: 'pending',
          createdAt: serverTimestamp(),
        })
      );
    });

    it('denies an authenticated candidate reading another candidate\'s activation document', async () => {
      const victimUid = 'rules-victim-activation-read-uid';
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(
          doc(context.firestore(), 'candidates', victimUid, 'activations', SEEDED_TRACK_ID),
          {
            trackId: SEEDED_TRACK_ID,
            status: 'pending',
            createdAt: serverTimestamp(),
          }
        );
      });

      const attackerDb = testEnv.authenticatedContext('rules-attacker-activation-read-uid').firestore();
      await assertFails(getDoc(doc(attackerDb, 'candidates', victimUid, 'activations', SEEDED_TRACK_ID)));
    });
  });

  describe('Firestore Security Rules - update/delete always denied', () => {
    it('denies the owner updating an existing candidate profile', async () => {
      const uid = 'rules-profile-update-denied-uid';
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'candidates', uid), {
          phone: '22210000006',
          createdAt: serverTimestamp(),
        });
      });

      const ownerDb = testEnv.authenticatedContext(uid).firestore();
      await assertFails(
        setDoc(doc(ownerDb, 'candidates', uid), { phone: '22210099999' }, { merge: true })
      );
    });

    it('denies the owner deleting an existing candidate profile', async () => {
      const uid = 'rules-profile-delete-denied-uid';
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'candidates', uid), {
          phone: '22210000007',
          createdAt: serverTimestamp(),
        });
      });

      const ownerDb = testEnv.authenticatedContext(uid).firestore();
      await assertFails(deleteDoc(doc(ownerDb, 'candidates', uid)));
    });

    it('denies the owner updating an existing activation document', async () => {
      const uid = 'rules-activation-update-denied-uid';
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'candidates', uid, 'activations', SEEDED_TRACK_ID), {
          trackId: SEEDED_TRACK_ID,
          status: 'pending',
          createdAt: serverTimestamp(),
        });
      });

      const ownerDb = testEnv.authenticatedContext(uid).firestore();
      await assertFails(
        setDoc(
          doc(ownerDb, 'candidates', uid, 'activations', SEEDED_TRACK_ID),
          { status: 'active' },
          { merge: true }
        )
      );
    });

    it('denies the owner deleting an existing activation document', async () => {
      const uid = 'rules-activation-delete-denied-uid';
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'candidates', uid, 'activations', SEEDED_TRACK_ID), {
          trackId: SEEDED_TRACK_ID,
          status: 'pending',
          createdAt: serverTimestamp(),
        });
      });

      const ownerDb = testEnv.authenticatedContext(uid).firestore();
      await assertFails(deleteDoc(doc(ownerDb, 'candidates', uid, 'activations', SEEDED_TRACK_ID)));
    });
  });
});
