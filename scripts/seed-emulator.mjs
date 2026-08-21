#!/usr/bin/env node
// One-off script: writes a single tracks/{trackId} doc into the running
// Firestore emulator so the admin console's "Create Candidate" Track select
// (and, before spec-1-1-1-3, the now-retired self-registration page's Track
// dropdown) is non-empty for manual/automated testing (Epic 2 builds the
// real admin authoring UI; this story seeds directly per epics.md's note
// that Epic 1 does not require Epic 2 first).
//
// Run against the emulator only: this script talks to the Firestore
// emulator via FIRESTORE_EMULATOR_HOST and never touches a real project.

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const PROJECT_ID = 'demo-mauriexam';
const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
process.env.FIRESTORE_EMULATOR_HOST = EMULATOR_HOST;
// firebase-admin refuses to talk to a real project without credentials
// unless it detects it's targeting the emulator; GCLOUD_PROJECT keeps the
// project id consistent with .firebaserc's "demo-mauriexam" everywhere.
process.env.GCLOUD_PROJECT ??= PROJECT_ID;

const TRACK_ID = 'water-engineer';

async function main() {
  const app = initializeApp({ projectId: PROJECT_ID });
  const db = getFirestore(app);

  await db
    .collection('tracks')
    .doc(TRACK_ID)
    .set({
      name: { ar: 'مهندس مياه', fr: 'Ingénieur Eau' },
      published: true,
      createdAt: Timestamp.now(),
    });

  console.log(`Seeded tracks/${TRACK_ID} into the Firestore emulator at ${EMULATOR_HOST}.`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Seeding failed:', error);
    process.exit(1);
  });
