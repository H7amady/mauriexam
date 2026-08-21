#!/usr/bin/env node
// One-off, manually-run script (AD-12), the counterpart to
// scripts/grant-admin-claim.mjs: clears the `admin` custom claim from a
// Firebase Auth account, targeted at the Local Emulator Suite the same way.
// Grant-only with no revoke path would leave no way to audit or undo an
// admin claim once set; this closes that gap without adding any new
// in-app path (it's still never imported or invoked by either app — the
// operator runs it by hand, same as the grant script).
//
// Usage:
//   node scripts/revoke-admin-claim.mjs <email-or-uid>
//
// Unlike the grant script, this never creates an account — revoking a
// claim from an account that doesn't exist is always an error, not a
// no-op to silently paper over.
//
// Firebase Auth ID tokens only reflect this change after they refresh
// (re-login, or a forced getIdTokenResult(true)) — same caveat as granting.

import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const PROJECT_ID = 'demo-mauriexam';
const EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
process.env.FIREBASE_AUTH_EMULATOR_HOST = EMULATOR_HOST;
process.env.GCLOUD_PROJECT ??= PROJECT_ID;

async function main() {
  const identifier = process.argv[2];

  if (!identifier) {
    console.error('Usage: node scripts/revoke-admin-claim.mjs <email-or-uid>');
    process.exit(1);
    return;
  }

  const app = initializeApp({ projectId: PROJECT_ID });
  const auth = getAuth(app);
  const isEmail = identifier.includes('@');

  const userRecord = isEmail ? await auth.getUserByEmail(identifier) : await auth.getUser(identifier);

  const remainingClaims = { ...(userRecord.customClaims || {}) };
  delete remainingClaims.admin;

  await auth.setCustomUserClaims(userRecord.uid, remainingClaims);

  console.log(
    `Revoked the admin custom claim from uid=${userRecord.uid} (${userRecord.email || 'no email'}).`
  );
  console.log(
    'The change only takes effect on the client after the ID token refreshes (re-login, or a forced getIdTokenResult(true)).'
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Failed to revoke admin claim:', error);
    process.exit(1);
  });
