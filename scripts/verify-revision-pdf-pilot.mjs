#!/usr/bin/env node
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { resolveTarget } from './lib/target-project.mjs';
import { REVISION_PDF_PILOT_TRACKS } from './revision-pdf-pilot-core.mjs';

const { projectId } = resolveTarget();
const storageBucket = projectId === 'mauriexam'
  ? 'mauriexam.firebasestorage.app'
  : `${projectId}.firebasestorage.app`;
const app = initializeApp({ projectId, storageBucket }, `verify-revision-pdf-${Date.now()}`);
const db = getFirestore(app);
const bucket = getStorage(app).bucket();
const report = [];
for (const [trackId, language] of Object.entries(REVISION_PDF_PILOT_TRACKS)) {
  const [trackSnapshot, sheetSnapshot] = await Promise.all([
    db.collection('tracks').doc(trackId).get(), db.collection('trackRevisionSheets').doc(trackId).get(),
  ]);
  report.push({ trackId, language, published: trackSnapshot.data()?.published === true,
    trackPdfEnabled: trackSnapshot.data()?.revisionPdfEnabled === true,
    sheetPdfEnabled: sheetSnapshot.data()?.pdfEnabled === true,
    sheetLanguage: sheetSnapshot.data()?.language ?? null });
}
const [files] = await bucket.getFiles({ prefix: 'revision-pdfs/', autoPaginate: false, maxResults: 100 });
console.log(JSON.stringify({ projectId, tracks: report,
  artifactObjects: files.map((file) => ({ name: file.name, size: Number(file.metadata.size ?? 0) })) }, null, 2));
await deleteApp(app);
