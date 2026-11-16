import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Storage rules deny every direct client operation on personalized PDFs', () => {
  const rules = readFileSync(new URL('../storage.rules', import.meta.url), 'utf8');
  assert.match(rules, /match \/revision-pdfs\/\{allPaths=\*\*\}/);
  assert.match(rules, /allow read, list, create, update, delete:\s*if false/);
});

test('Firestore artifact metadata is admin-only', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(rules, /match \/revisionPdfArtifacts\/\{artifactId\}/);
  assert.match(rules, /allow read, create, update, delete:\s*if isAdmin\(\)/);
});

test('production upload marks an expiry time and removes obsolete per-track objects', () => {
  const source = readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  assert.match(source, /customTime:\s*new Date\(deleteAtMillis\)\.toISOString\(\)/);
  assert.match(source, /prefix:\s*`revision-pdfs\/\$\{uid\}\/\$\{trackId\}\//);
  assert.match(source, /file\.name !== keepStoragePath/);
});
