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
import { resolveTarget } from './lib/target-project.mjs';

const { projectId: PROJECT_ID, usingRealProject } = resolveTarget();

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

  console.log(`Seeded tracks/${TRACK_ID} into ${usingRealProject ? `the REAL project "${PROJECT_ID}"` : 'the Firestore emulator'}.`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Seeding failed:', error);
    process.exit(1);
  });
