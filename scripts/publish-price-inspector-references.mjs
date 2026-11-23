#!/usr/bin/env node
import { applicationDefault, deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { validateRevisionPdfSheet } from '../functions/revision-pdf-core.js';
import { PRICE_INSPECTOR_REFERENCE_SPECS } from './price-inspector-reference-content.mjs';

const apply = process.argv.includes('--apply');
const targets = [
  { trackId: 'mufattish-asaar', language: 'ar' },
  { trackId: 'inspecteur-prix-fr', language: 'fr' },
];
let credentialPath;

if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  const require = createRequire(import.meta.url);
  const root = path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'firebase-tools', 'lib');
  const auth = require(path.join(root, 'auth.js'));
  const api = require(path.join(root, 'api.js'));
  const account = auth.getProjectDefaultAccount(process.cwd()) || auth.getGlobalDefaultAccount();
  if (!account?.tokens?.refresh_token) throw new Error('Firebase CLI login required.');
  credentialPath = path.join(os.tmpdir(), `mauriexam-price-reference-${randomUUID()}.json`);
  writeFileSync(credentialPath, JSON.stringify({
    type: 'authorized_user', client_id: api.clientId(), client_secret: api.clientSecret(),
    refresh_token: account.tokens.refresh_token,
  }), { mode: 0o600 });
  process.env.GOOGLE_APPLICATION_CREDENTIALS = credentialPath;
}

const app = initializeApp({ projectId: 'mauriexam', credential: applicationDefault() }, `price-reference-${Date.now()}`);
try {
  const db = getFirestore(app);
  const reviewed = [];
  for (const target of targets) {
    const [trackSnapshot, sheetSnapshot] = await Promise.all([
      db.collection('tracks').doc(target.trackId).get(),
      db.collection('trackRevisionSheets').doc(target.trackId).get(),
    ]);
    if (!trackSnapshot.exists || trackSnapshot.data()?.published !== true) {
      throw new Error(`published track missing: ${target.trackId}`);
    }
    const sheet = validateRevisionPdfSheet(PRICE_INSPECTOR_REFERENCE_SPECS[target.language]);
    if (!sheet) throw new Error(`invalid canonical sheet: ${target.trackId}`);
    reviewed.push({ target, sheet, oldTrack: trackSnapshot.data(), oldSheet: sheetSnapshot.data() ?? null });
  }

  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', projectId: 'mauriexam', targets: reviewed.map(({ target, sheet }) => ({
    ...target, sections: sheet.sections.length, glossary: sheet.glossary.length, distinctions: sheet.distinctionCards.length,
  })) }, null, 2));

  if (apply) {
    const backupDir = path.join(process.cwd(), 'scripts', 'backups');
    mkdirSync(backupDir, { recursive: true });
    const backupPath = path.join(backupDir, `price-inspector-references-${Date.now()}.json`);
    writeFileSync(backupPath, JSON.stringify(reviewed.map(({ target, oldTrack, oldSheet }) => ({ ...target, track: oldTrack, sheet: oldSheet })), null, 2));
    const batch = db.batch();
    for (const { target, sheet } of reviewed) {
      batch.set(db.collection('trackRevisionSheets').doc(target.trackId), { ...sheet, updatedAt: FieldValue.serverTimestamp() });
      batch.set(db.collection('tracks').doc(target.trackId), { revisionPdfEnabled: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    await batch.commit();
    console.log(`Published both protected handbooks; backup: ${backupPath}`);
  }
} finally {
  await deleteApp(app);
  if (credentialPath) try { unlinkSync(credentialPath); } catch { /* already removed */ }
}
