#!/usr/bin/env node
// Publishes (creates or replaces) one Track's ورقات المراجعة (revision
// sheet) document at trackRevisionSheets/{trackId} — spec-track-revision-
// sheets.md. Backup-first (2026-09-20 spec Task list requirement): if a
// sheet already exists for this trackId, it is written to
// scripts/backups/ before being overwritten, so a bad publish can always be
// reverted by hand.
//
// Input file shape (what a content-prep agent should produce) — validated
// with the exact same pure validator the candidate app itself uses
// (revision-core.js), so anything this script accepts is guaranteed to
// actually render, and anything it would silently drop on read is instead
// caught here at publish time:
//   {
//     "title": "...",
//     "updatedLabel": "...",            // optional, e.g. "20 سبتمبر 2026"
//     "sections": [
//       { "category": "...", "bullets": ["...", "..."],
//         "sources": [{ "label": "...", "url": "https://..." }] }  // sources optional
//     ]
//   }
//
// Answer-free by construction (Boundaries: "Never expose question-bank
// documents, correct answers, ... through this feature") — this script
// never reads the `questions` collection at all, only writes exactly the
// JSON file it's given.
//
// Usage:
//   node scripts/publish-revision-sheet.mjs <trackId> <jsonFile>

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { resolveTarget } from './lib/target-project.mjs';
import { validateRevisionSheet } from '../candidate-app/public/revision-core.js';

const { projectId: PROJECT_ID } = resolveTarget();

const [trackId, jsonFile] = process.argv.slice(2);
if (!trackId || !jsonFile) {
  console.error('Usage: node scripts/publish-revision-sheet.mjs <trackId> <jsonFile>');
  process.exit(1);
}

const raw = JSON.parse(readFileSync(jsonFile, 'utf8'));
const sheet = validateRevisionSheet(raw);
if (!sheet) {
  console.error('Input file failed validation (missing title, or no section survived — see revision-core.js\'s rules). Nothing published.');
  process.exit(1);
}
if (sheet.sections.length < raw.sections?.length) {
  console.warn(`Warning: ${raw.sections.length - sheet.sections.length} malformed section(s) were dropped during validation.`);
}

const app = initializeApp({ projectId: PROJECT_ID });
const db = getFirestore(app);

const trackSnap = await db.collection('tracks').doc(trackId).get();
if (!trackSnap.exists) {
  console.error(`No tracks/${trackId} document exists — refusing to publish a sheet for an unknown Track.`);
  process.exit(1);
}

const ref = db.collection('trackRevisionSheets').doc(trackId);
const existing = await ref.get();
if (existing.exists) {
  const backupDir = path.join(process.cwd(), 'scripts', 'backups');
  if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `revision-sheet-${trackId}-${Date.now()}.json`);
  writeFileSync(backupPath, JSON.stringify(existing.data(), null, 2));
  console.log(`Backed up existing sheet to ${backupPath}`);
}

await ref.set({ ...sheet, updatedAt: FieldValue.serverTimestamp() });
console.log(`Published trackRevisionSheets/${trackId}: "${sheet.title}", ${sheet.sections.length} section(s).`);
