#!/usr/bin/env node
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { writeFileSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { validateFinalExamDefinition } from '../candidate-app/public/final-exam-core.js';

const TRACK_IDS = [
  'cnss-cadre-economique',
  'cnss-cadre-economique-fr',
  'cnss-cadre-juridique',
  'cnss-cadre-juridique-fr',
  'cnss-gestionnaire-rh',
  'cnss-gestionnaire-rh-fr',
];

let temporaryCredentialPath;
if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  const require = createRequire(import.meta.url);
  const firebaseToolsRoot = path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'firebase-tools', 'lib');
  const auth = require(path.join(firebaseToolsRoot, 'auth.js'));
  const api = require(path.join(firebaseToolsRoot, 'api.js'));
  const account = auth.getProjectDefaultAccount(process.cwd()) || auth.getGlobalDefaultAccount();
  if (!account?.tokens?.refresh_token) throw new Error('No Firebase CLI login is available for live verification.');
  temporaryCredentialPath = path.join(os.tmpdir(), `mauriexam-verify-${randomUUID()}.json`);
  writeFileSync(temporaryCredentialPath, JSON.stringify({
    type: 'authorized_user',
    client_id: api.clientId(),
    client_secret: api.clientSecret(),
    refresh_token: account.tokens.refresh_token,
  }), { mode: 0o600 });
  process.env.GOOGLE_APPLICATION_CREDENTIALS = temporaryCredentialPath;
}

try {
  const db = getFirestore(initializeApp({ projectId: 'mauriexam', credential: applicationDefault() }));
  for (const trackId of TRACK_IDS) {
    const definitionSnapshot = await db.collection('finalExams').doc(trackId).get();
    if (!definitionSnapshot.exists) throw new Error(`Missing finalExams/${trackId}`);
    const questionsSnapshot = await db.collection('finalExamQuestions').where('finalExamId', '==', trackId).get();
    const definition = definitionSnapshot.data();
    const questions = questionsSnapshot.docs.map((doc) => doc.data());
    validateFinalExamDefinition({ ...definition, questions });
    console.log(`OK ${trackId}: status=${definition.status}; questions=${questions.length}; duration=${definition.timeLimitMinutes}m.`);
  }
} finally {
  if (temporaryCredentialPath) {
    try { unlinkSync(temporaryCredentialPath); } catch { /* already removed */ }
  }
}
