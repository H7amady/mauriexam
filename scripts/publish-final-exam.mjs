#!/usr/bin/env node
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { validateFinalExamDefinition } from '../candidate-app/public/final-exam-core.js';
import { resolveTarget } from './lib/target-project.mjs';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const production = args.includes('--production');
const positional = args.filter((value) => !['--dry-run', '--production'].includes(value));
const [trackId, file] = positional;
if (!trackId || !file) {
  console.error('Usage: node scripts/publish-final-exam.mjs <trackId> <file.json> [--dry-run] [--production]');
  process.exit(1);
}

const input = JSON.parse(readFileSync(file, 'utf8'));
if (input.trackId !== trackId || input.finalExamId !== trackId) {
  throw new Error('trackId and finalExamId must both equal the target Track id.');
}
validateFinalExamDefinition(input);

const positionCounts = [0, 0, 0, 0, 0];
const nCounts = [0, 0, 0, 0, 0];
let frontLoaded = 0;
for (const question of input.questions) {
  if (!question.explanation || typeof question.explanation[input.language] !== 'string' || !question.explanation[input.language].trim()) {
    throw new Error(`Missing ${input.language} explanation on ${question.questionId}`);
  }
  if (!Array.isArray(question.sources) || question.sources.length === 0) {
    throw new Error(`Missing source on ${question.questionId}`);
  }
  const correctPositions = question.correctAnswers
    .map((answer) => question.options.findIndex((option) => option.optionId === answer))
    .sort((a, b) => a - b);
  correctPositions.forEach((position) => { positionCounts[position] += 1; });
  nCounts[correctPositions.length] += 1;
  if (correctPositions.every((position, index) => position === index)) frontLoaded += 1;
}
const correctSlots = positionCounts.reduce((sum, count) => sum + count, 0);
for (const [index, count] of positionCounts.entries()) {
  const share = count / correctSlots;
  if (share < 0.15 || share > 0.25) throw new Error(`Correct-position ${index} share ${(share * 100).toFixed(1)}% is outside 15–25%.`);
}
if (frontLoaded > 9) throw new Error(`Too many front-loaded questions: ${frontLoaded}/60.`);
for (let n = 1; n <= 4; n += 1) {
  if (nCounts[n] < 6) throw new Error(`Correct-answer count n=${n} is underrepresented (${nCounts[n]}/60).`);
}

console.log(`Validated ${trackId}: 60 questions; weights 20/20/20; n=${nCounts.slice(1).join('/')}; positions=${positionCounts.join('/')}.`);
if (dryRun) process.exit(0);

let projectId;
let firebaseCredential;
let temporaryCredentialPath;
if (production) {
  projectId = 'mauriexam';
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    firebaseCredential = applicationDefault();
  } else {
    // Reuse the already-authorized local Firebase CLI account without ever
    // printing or persisting its refresh token in this repository.
    const require = createRequire(import.meta.url);
    const firebaseToolsRoot = path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'firebase-tools', 'lib');
    const auth = require(path.join(firebaseToolsRoot, 'auth.js'));
    const api = require(path.join(firebaseToolsRoot, 'api.js'));
    const account = auth.getProjectDefaultAccount(process.cwd()) || auth.getGlobalDefaultAccount();
    if (!account?.tokens?.refresh_token) throw new Error('No Firebase CLI login is available for production publication.');
    temporaryCredentialPath = path.join(os.tmpdir(), `mauriexam-firebase-${randomUUID()}.json`);
    writeFileSync(temporaryCredentialPath, JSON.stringify({
      type: 'authorized_user',
      client_id: api.clientId(),
      client_secret: api.clientSecret(),
      refresh_token: account.tokens.refresh_token,
    }), { mode: 0o600 });
    process.env.GOOGLE_APPLICATION_CREDENTIALS = temporaryCredentialPath;
    process.on('exit', () => {
      try { unlinkSync(temporaryCredentialPath); } catch { /* already removed */ }
    });
    firebaseCredential = applicationDefault();
  }
} else {
  ({ projectId } = resolveTarget());
}
const db = getFirestore(initializeApp({ projectId, ...(firebaseCredential ? { credential: firebaseCredential } : {}) }));
const track = await db.collection('tracks').doc(trackId).get();
if (!track.exists) throw new Error(`Unknown Track: ${trackId}`);

const definitionRef = db.collection('finalExams').doc(trackId);
const oldDefinition = await definitionRef.get();
const oldQuestions = await db.collection('finalExamQuestions').where('finalExamId', '==', trackId).get();
if (oldDefinition.exists || !oldQuestions.empty) {
  const backupDir = path.join(process.cwd(), 'scripts', 'backups');
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(path.join(backupDir, `final-exam-${trackId}-${Date.now()}.json`), JSON.stringify({
    definition: oldDefinition.exists ? oldDefinition.data() : null,
    questions: oldQuestions.docs.map((item) => ({ questionId: item.id, ...item.data() })),
  }, null, 2));
}

const batch = db.batch();
oldQuestions.docs.forEach((item) => batch.delete(item.ref));
const { questions, ...metadata } = input;
batch.set(definitionRef, { ...metadata, publishedAt: FieldValue.serverTimestamp() });
questions.forEach((question) => {
  const ref = db.collection('finalExamQuestions').doc(`${trackId}--${question.questionId}`);
  batch.set(ref, { ...question, finalExamId: trackId, trackId, status: 'approved' });
});
await batch.commit();
console.log(`Published finalExams/${trackId} and ${questions.length} final questions.`);
