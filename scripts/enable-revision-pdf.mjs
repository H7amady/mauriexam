#!/usr/bin/env node
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { resolveTarget } from './lib/target-project.mjs';
import { buildPilotChange, REVISION_PDF_PILOT_TRACKS } from './revision-pdf-pilot-core.mjs';

const args = process.argv.slice(2);
const value = (name) => args[args.indexOf(name) + 1];
const trackIds = value('--track') === 'all' ? Object.keys(REVISION_PDF_PILOT_TRACKS) : [value('--track')].filter(Boolean);
const apply = args.includes('--apply');
const enable = !args.includes('--disable');
if (!trackIds.length) {
  console.error('Usage: node scripts/enable-revision-pdf.mjs --track <pilot-id|all> [--apply] [--disable]');
  process.exit(1);
}

const { projectId } = resolveTarget();
const app = initializeApp({ projectId }, `revision-pdf-${Date.now()}`);
const db = getFirestore(app);
const changes = [];
for (const trackId of trackIds) {
  const [trackSnapshot, sheetSnapshot] = await Promise.all([
    db.collection('tracks').doc(trackId).get(), db.collection('trackRevisionSheets').doc(trackId).get(),
  ]);
  const track = trackSnapshot.exists ? trackSnapshot.data() : null;
  const sheet = sheetSnapshot.exists ? sheetSnapshot.data() : null;
  changes.push({ trackId, ...buildPilotChange({ trackId, track, sheet, enable }), backup: { track, sheet } });
}

console.log(JSON.stringify({ projectId, mode: apply ? 'apply' : 'dry-run', enable, changes: changes.map(({ backup, ...change }) => change) }, null, 2));
if (apply) {
  const backupDir = path.join(process.cwd(), 'scripts', 'backups');
  mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `revision-pdf-pilot-${Date.now()}.json`);
  writeFileSync(backupPath, JSON.stringify(changes.map(({ trackId, backup }) => ({ trackId, ...backup })), null, 2));
  const batch = db.batch();
  for (const change of changes) {
    batch.set(db.collection('tracks').doc(change.trackId), { ...change.trackPatch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    batch.set(db.collection('trackRevisionSheets').doc(change.trackId), { ...change.sheetPatch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  await batch.commit();
  console.log(`Applied ${changes.length} pilot change(s); backup: ${backupPath}`);
}
await deleteApp(app);
