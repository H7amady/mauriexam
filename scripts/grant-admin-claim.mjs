#!/usr/bin/env node
// One-off, manually-run script (AD-12): sets the `admin: true` custom claim
// on a Firebase Auth account, targeted at the Local Emulator Suite exactly
// like scripts/seed-emulator.mjs. This is the *only* path that can ever
// grant the admin claim (AD-12) — it is never imported or invoked by
// admin-app, candidate-app, or any Function; the operator runs it by hand.
//
// Without this, nothing gated by isAdmin() in firestore.rules is testable
// (Story 1.3/1.4's Intent), since Security Rules read the claim from
// request.auth.token.admin, which only Admin SDK's setCustomUserClaims can
// set.
//
// Usage:
//   node scripts/grant-admin-claim.mjs <email-or-uid> [password]
//
// If no Auth account exists yet for the given email, one is created (using
// the given password, or a default) so a single run of this script is
// enough to produce a working admin login against the emulator — no
// separate registration step needed for the operator's own account.
//
// The admin claim only takes effect on the client after the ID token
// refreshes (re-login, or a forced getIdTokenResult(true)) — see the
// spec's Design Notes.

import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const PROJECT_ID = 'demo-mauriexam';
const EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
process.env.FIREBASE_AUTH_EMULATOR_HOST = EMULATOR_HOST;
// firebase-admin refuses to talk to a real project without credentials
// unless it detects it's targeting the emulator; GCLOUD_PROJECT keeps the
// project id consistent with .firebaserc's "demo-mauriexam" everywhere.
process.env.GCLOUD_PROJECT ??= PROJECT_ID;

const DEFAULT_PASSWORD = 'admin-password-123';

async function main() {
  const identifier = process.argv[2];
  const password = process.argv[3] || DEFAULT_PASSWORD;

  if (!identifier) {
    console.error('Usage: node scripts/grant-admin-claim.mjs <email-or-uid> [password]');
    process.exit(1);
    return;
  }

  const app = initializeApp({ projectId: PROJECT_ID });
  const auth = getAuth(app);
  const isEmail = identifier.includes('@');

  let userRecord;
  try {
    userRecord = isEmail ? await auth.getUserByEmail(identifier) : await auth.getUser(identifier);
  } catch (error) {
    if (error.code !== 'auth/user-not-found') {
      throw error;
    }
    if (!isEmail) {
      throw new Error(
        `No Auth account exists with uid "${identifier}". Pass an email address instead so one can be created.`
      );
    }
    userRecord = await auth.createUser({ email: identifier, password });
    console.log(`Created a new Auth account for ${identifier} (password: ${password}).`);
  }

  await auth.setCustomUserClaims(userRecord.uid, {
    ...(userRecord.customClaims || {}),
    admin: true,
  });

  console.log(
    `Granted the admin custom claim to uid=${userRecord.uid} (${userRecord.email || 'no email'}).`
  );
  console.log(
    'The claim only takes effect on the client after the ID token refreshes (re-login, or a forced getIdTokenResult(true)).'
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Failed to grant admin claim:', error);
    process.exit(1);
  });
