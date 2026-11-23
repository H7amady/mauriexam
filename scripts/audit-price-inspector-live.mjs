import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { writeFileSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let credentialPath;
if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  const require = createRequire(import.meta.url);
  const root = path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'firebase-tools', 'lib');
  const auth = require(path.join(root, 'auth.js'));
  const api = require(path.join(root, 'api.js'));
  const account = auth.getProjectDefaultAccount(process.cwd()) || auth.getGlobalDefaultAccount();
  if (!account?.tokens?.refresh_token) throw new Error('Firebase CLI login required.');
  credentialPath = path.join(os.tmpdir(), `mauriexam-audit-${randomUUID()}.json`);
  writeFileSync(credentialPath, JSON.stringify({
    type: 'authorized_user', client_id: api.clientId(), client_secret: api.clientSecret(),
    refresh_token: account.tokens.refresh_token,
  }), { mode: 0o600 });
  process.env.GOOGLE_APPLICATION_CREDENTIALS = credentialPath;
}

try {
  const db = getFirestore(initializeApp({ projectId: 'mauriexam', credential: applicationDefault() }));
  for (const trackId of ['mufattish-asaar', 'inspecteur-prix-fr']) {
    const [track, questions, revision] = await Promise.all([
      db.collection('tracks').doc(trackId).get(),
      db.collection('questions').where('trackId', '==', trackId).get(),
      db.collection('trackRevisionSheets').doc(trackId).get(),
    ]);
    console.log(JSON.stringify({
      trackId,
      exists: track.exists,
      published: track.data()?.published,
      contentStatus: track.data()?.contentStatus,
      bankSize: track.data()?.bankSize,
      bankVersion: track.data()?.bankVersion,
      quotaTotal: Object.values(track.data()?.categoryQuotas ?? {}).reduce((sum, value) => sum + value, 0),
      questions: questions.size,
      approved: questions.docs.filter((doc) => doc.data().status === 'approved').length,
      revisionExists: revision.exists,
      revisionSections: revision.data()?.sections?.length ?? 0,
      glossary: revision.data()?.glossary?.length ?? 0,
      distinctions: revision.data()?.distinctionCards?.length ?? 0,
      revisionPdfEnabled: track.data()?.revisionPdfEnabled === true,
      sheetPdfEnabled: revision.data()?.pdfEnabled === true,
      sheetLanguage: revision.data()?.language ?? null,
    }, null, 2));
  }
} finally {
  if (credentialPath) try { unlinkSync(credentialPath); } catch { /* already removed */ }
}
