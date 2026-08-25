// Shared by every scripts/*.mjs one-off tool: decides whether a script talks
// to the Local Emulator Suite (default, safe) or the real `mauriexam`
// Firebase project (only when explicitly opted into via
// GOOGLE_APPLICATION_CREDENTIALS pointing at a service account key).
//
// Never set GOOGLE_APPLICATION_CREDENTIALS globally in your shell profile —
// export it only for the single command you intend to run against the real
// project, e.g.:
//   GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json node scripts/seed-questions.mjs
// so an ordinary `node scripts/seed-questions.mjs` still safely defaults to
// the emulator.

const REAL_PROJECT_ID = 'mauriexam';
const EMULATOR_PROJECT_ID = 'demo-mauriexam';

export function resolveTarget() {
  const usingRealProject = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);
  const projectId = usingRealProject ? REAL_PROJECT_ID : EMULATOR_PROJECT_ID;

  if (usingRealProject) {
    console.log(
      `[target-project] GOOGLE_APPLICATION_CREDENTIALS is set — targeting the REAL project "${REAL_PROJECT_ID}", not the emulator.`
    );
  } else {
    process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
    process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
  }
  process.env.GCLOUD_PROJECT ??= projectId;

  return { projectId, usingRealProject };
}
